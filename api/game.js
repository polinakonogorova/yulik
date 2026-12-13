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
  const {TELEGRAM_BOT_TOKEN}=process.env
  const DATABASE_URL=process.env.DATABASE_URL || process.env.DB
  if(!DATABASE_URL || !TELEGRAM_BOT_TOKEN) return fail(503,'setup')
  let b
  try { b=req.body } catch { return fail(400,'invalid') }
  if(!validBody(b)) return fail(400,'invalid')
  const uid=telegramId(b.initData,TELEGRAM_BOT_TOKEN)
  if(!uid) return fail(401,'auth')
  try {
    const connection=new URL(DATABASE_URL)
    if(!['postgresql:','postgres:'].includes(connection.protocol) ||
       !['neondb_owner','yulik_api'].includes(connection.username)) return fail(503,'setup')
    const sql=neon(DATABASE_URL,{fetchOptions:{signal:AbortSignal.timeout(7000)}})
    // Keep deployments on migration 002 from starting another round after a win.
    if(b.action==='start' && b.expected>0){
      const [state]=await sql`SELECT yulik_private.memory(
        ${uid}::bigint,'state',NULL,NULL,NULL,NULL) AS game`
      if(state.game.completed || state.game.screen==='win' || state.game.best>0 && !state.game.today)
        return res.status(200).json({...state.game,screen:'home',completed:true})
    }
    const [row]=await sql`SELECT yulik_private.memory(
      ${uid}::bigint,${b.action}::text,${b.expected??null}::integer,
      ${b.round??null}::uuid,${b.version??null}::integer,${b.pos??null}::integer
    ) AS game`
    const g=row.game
    if(g.error) return fail(403,g.error)
    return res.status(200).json(g)
  } catch (err) {
    if(['42883','42P01','3F000','42501','28P01'].includes(err?.code)) return fail(503,'setup')
    // Errors may contain query parameters. Never log the body, connection URL or Telegram data.
    return fail(503,'offline')
  }
}
