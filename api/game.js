import {neon} from '@neondatabase/serverless'
import {telegramId,validBody} from '../server/auth.js'

export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  res.setHeader('X-Content-Type-Options','nosniff')
  const fail=(status,error)=>res.status(status).json({error})
  if(req.method!=='POST') return fail(405,'method')
  if(req.headers['sec-fetch-site']==='cross-site') return fail(403,'invalid')
  if(req.headers['content-type']?.split(';')[0].trim()!=='application/json') return fail(415,'invalid')
  if(Number(req.headers['content-length'])>16384) return fail(413,'invalid')
  const {DATABASE_URL,TELEGRAM_BOT_TOKEN}=process.env
  if(!DATABASE_URL || !TELEGRAM_BOT_TOKEN) return fail(503,'offline')
  let b
  try { b=req.body } catch { return fail(400,'invalid') }
  if(!validBody(b)) return fail(400,'invalid')
  const uid=telegramId(b.initData,TELEGRAM_BOT_TOKEN)
  if(!uid) return fail(401,'auth')
  try {
    // Refuse to run under a Neon owner or administrator account.
    if(new URL(DATABASE_URL).username!=='yulik_api') return fail(503,'offline')
    const sql=neon(DATABASE_URL,{fetchOptions:{signal:AbortSignal.timeout(7000)}})
    const [row]=await sql`SELECT yulik_private.memory(
      ${uid}::bigint,${b.action}::text,${b.expected??null}::integer,
      ${b.round??null}::uuid,${b.version??null}::integer,${b.pos??null}::integer
    ) AS game`
    const g=row.game
    if(g.error) return fail(403,g.error)
    return res.status(200).json(g)
  } catch {
    // Errors may contain query parameters. Never log the body, connection URL or Telegram data.
    return fail(503,'offline')
  }
}
