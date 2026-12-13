import {deal,swap} from '../shared/apples.js'
import {shelves,transfer} from '../shared/fridge.js'

// Only the API dispatcher selects the day. Both games use the same timed rounds.
export async function boardGame(sql,uid,b,daily,day){
  const fridge=day===3
  const counter=fridge?'groups':'apples'

  // Read only the player's current revision. The write below checks it again
  // under the user lock, so concurrent requests cannot award the same move.
  let next
  if(b.action===(fridge?'transfer':'swap')){
    const [row]=await sql`SELECT board AS game FROM public.polly_attempts
      WHERE telegram_id=${uid} AND day_no=${day} AND id=${b.round}
        AND revision=${b.version} AND status='playing' AND deadline>statement_timestamp()`
    if(row?.game) next=fridge?transfer(row.game[0],b.pos,b.target):
      swap(row.game[0],row.game[1],b.pos,b.target)
  }
  const queries=[
    sql`SET LOCAL TIME ZONE 'Europe/Moscow'`,
    sql`SELECT 1 FROM public.polly_users WHERE telegram_id=${uid} FOR UPDATE`,
    sql`UPDATE public.polly_attempts SET status='timeout',finished_at=statement_timestamp()
        WHERE telegram_id=${uid} AND day_no=${day} AND status='playing' AND deadline<=statement_timestamp()`
  ]
  if(b.action===(fridge?'fridgeStart':'appleStart')){
    queries.push(sql`
      WITH player AS (
        SELECT telegram_id, ((joined_at AT TIME ZONE 'Europe/Moscow')::date + ${day-1}::int
          + time '12:00') AT TIME ZONE 'Europe/Moscow' AS opens
        FROM public.polly_users WHERE telegram_id=${uid}
      )
      INSERT INTO public.polly_attempts(telegram_id,day_no,attempt_no,started_at,deadline,board)
      SELECT telegram_id,${day},${b.expected+1},statement_timestamp(),
        statement_timestamp()+interval '60 seconds',${JSON.stringify([fridge?shelves:deal(b.expected),0])}::jsonb
      FROM player WHERE statement_timestamp()>=opens
        AND statement_timestamp()+interval '60 seconds'<opens+interval '24 hours'
        AND EXISTS(SELECT FROM public.polly_games WHERE day_no=${day} AND is_active
          AND duration_seconds=60)
        AND (SELECT count(*) FROM public.polly_attempts WHERE telegram_id=${uid} AND day_no=${day})=${b.expected}
      ON CONFLICT DO NOTHING`)
  }
  if(next){
    const won=next[counter]===(fridge?7:12)
    queries.push(sql`
      UPDATE public.polly_attempts SET board=${JSON.stringify([next.cells,next[counter]])}::jsonb,
        revision=revision+1,last_move=statement_timestamp(),
        status=CASE WHEN ${won}::boolean THEN 'won' ELSE 'playing' END,
        finished_at=CASE WHEN ${won}::boolean THEN statement_timestamp() END,
        score=CASE WHEN ${won}::boolean THEN floor(extract(epoch FROM deadline-statement_timestamp())) ELSE 0 END
      WHERE telegram_id=${uid} AND day_no=${day} AND id=${b.round} AND revision=${b.version}
        AND status='playing' AND deadline>statement_timestamp()
        AND (last_move IS NULL OR statement_timestamp()>=last_move+interval '150 milliseconds')
        AND EXISTS(SELECT FROM public.polly_games WHERE day_no=${day} AND is_active AND duration_seconds=60)`)
  }
  queries.push(daily('state'),sql`
    SELECT jsonb_build_object('active',g.is_active AND g.duration_seconds=60,
      'timeLeft',statement_timestamp()+interval '60 seconds'<
        (((u.joined_at AT TIME ZONE 'Europe/Moscow')::date+${day}::int+time '12:00') AT TIME ZONE 'Europe/Moscow'),
      'round',a.id,'version',a.revision,'attempts',a.attempt_no,'score',a.score,
      'cells',a.board->0,'count',a.board->1,'status',a.status,
      'remaining',greatest(0,ceil(extract(epoch FROM a.deadline-statement_timestamp())*1000))
    ) AS game FROM public.polly_users u JOIN public.polly_games g ON g.day_no=${day}
      LEFT JOIN public.polly_attempts a ON a.telegram_id=u.telegram_id AND a.day_no=${day}
      WHERE u.telegram_id=${uid} ORDER BY a.attempt_no DESC LIMIT 1`)
  const results=await sql.transaction(queries)
  const g=results.at(-2)[0].game
  const a=results.at(-1)[0]?.game
  if(g.today?.day_no!==day||!a?.active) return g
  if(!a.round) return {...g,available:a.timeLeft}
  const {round,version,attempts,score,cells,count,remaining}=a
  const screen=a.status==='won'?'win':a.status==='playing'&&remaining?'play':
    attempts===3?'end':'timeout'
  return {...g,screen,round,version,attempts,score,cells,[counter]:count,remaining,
    available:a.timeLeft||screen==='play'}
}
