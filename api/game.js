import {tripleGames} from '../shared/triples.js'
import {furnitureRound} from '../server/furniture.js'
import {boardGame} from '../server/apple.js'
import {triple} from '../server/triple.js'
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
    const owner=connection.username==='neondb_owner'
    const daily=(action)=>sql`SELECT yulik_private.memory(
      ${uid}::bigint,${action}::text,${b.expected??null}::integer,
      ${b.round??null}::uuid,${b.version??null}::integer,${b.pos??null}::integer
    ) AS game`
    // The day summary locks a completed game on Home. A retry from the
    // result dialog may still use the remaining attempts in the round engine.
    // Read the balance in the same transaction, after applying the action.
    const requestedTriple=tripleGames.find(t=>t.start===b.action||t.pick===b.action)
    let g
    if(b.action==='furnitureStart'||b.action==='furnitureFlip'){
      if(!owner) return fail(503,'setup')
      g=await furnitureRound(sql,uid,b,daily)
    }else if(['appleStart','swap','fridgeStart','transfer'].includes(b.action)){
      if(!owner) return fail(503,'setup')
      g=await boardGame(sql,uid,b,daily,['appleStart','swap'].includes(b.action)?4:3)
    }else if(requestedTriple){
      if(!owner) return fail(503,'setup')
      g=await triple(sql,uid,b,daily,requestedTriple)
    }else if(owner && (b.action==='flip'||(b.action==='start' && b.expected>0))){
      const [round,summary]=await sql.transaction([
        sql`SELECT yulik_private.memory_round(
          ${uid}::bigint,${b.action}::text,${b.expected??null}::integer,
          ${b.round??null}::uuid,${b.version??null}::integer,${b.pos??null}::integer
        ) AS game`,daily('state')
      ])
      g=round[0].game.error ? round[0].game : summary[0].game
    }else{
      const [row]=await daily(b.action)
      g=row.game
      const currentTriple=tripleGames.find(t=>t.day===g.today?.day_no)
      if(owner && g.today?.day_no===6) g=await furnitureRound(sql,uid,b,daily)
      else if(owner && [3,4].includes(g.today?.day_no)) g=await boardGame(sql,uid,b,daily,g.today.day_no)
      else if(owner && currentTriple) g=await triple(sql,uid,b,daily,currentTriple)
    }
    if(!owner && g.completed) g.replayDisabled=true
    if(g.error) return fail(403,g.error)
    return res.status(200).json(g)
  } catch (err) {
    if(['42883','42P01','3F000','42501','28P01'].includes(err?.code)) return fail(503,'setup')
    // Errors may contain query parameters. Never log the body, connection URL or Telegram data.
    return fail(503,'offline')
  }
}
