import {randomInt} from 'node:crypto'
import {layout,cookies,trayFor} from '../shared/triples.js'

// Keep the first layout as drawn. Shuffle subsequent attempts on the server.
function deal(attempts,day){
  const foods=day===5?[...cookies]:[...layout]
  if(attempts) for(let i=foods.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[foods[i],foods[j]]=[foods[j],foods[i]]
  }
  return JSON.stringify([foods,[]])
}

export async function triple(sql,uid,b,daily,day){
  const queries=[
    sql`SET LOCAL TIME ZONE 'Europe/Moscow'`,
    sql`SELECT 1 FROM public.polly_users WHERE telegram_id=${uid} FOR UPDATE`,
    sql`UPDATE public.polly_attempts SET status='timeout',finished_at=statement_timestamp()
        WHERE telegram_id=${uid} AND day_no=${day} AND status='playing' AND deadline<=statement_timestamp()`
  ]
  if(b.action===(day===5?'cookieStart':'tripleStart')){
    queries.push(sql`
      WITH player AS (
        SELECT telegram_id, ((joined_at AT TIME ZONE 'Europe/Moscow')::date + ${day-1}::int
          + time '12:00') AT TIME ZONE 'Europe/Moscow' AS opens
        FROM public.polly_users WHERE telegram_id=${uid}
      )
      INSERT INTO public.polly_attempts(telegram_id,day_no,attempt_no,started_at,deadline,board)
      SELECT telegram_id,${day},${b.expected+1},statement_timestamp(),
        statement_timestamp()+interval '60 seconds',${deal(b.expected,day)}::jsonb
      FROM player WHERE statement_timestamp()>=opens
        AND statement_timestamp()+interval '60 seconds'<opens+interval '24 hours'
        AND EXISTS(SELECT FROM public.polly_games WHERE day_no=${day} AND is_active
          AND (day_no=5 OR game_type='triple_match') AND duration_seconds=60)
        AND (SELECT count(*) FROM public.polly_attempts WHERE telegram_id=${uid} AND day_no=${day})=${b.expected}
      ON CONFLICT DO NOTHING`)
  }
  if(b.action===(day===5?'cookiePick':'pick')){
    // board = [food IDs, ordered picks]. Only incomplete groups occupy slots.
    // On overflow the deadline is shortened to the instant the tray filled.
    queries.push(sql`
      WITH move AS (
        SELECT id,board->0 foods,(board->1)||to_jsonb(${b.pos}::int) picks
        FROM public.polly_attempts WHERE telegram_id=${uid} AND day_no=${day}
          AND id=${b.round} AND revision=${b.version} AND status='playing'
          AND (last_move IS NULL OR statement_timestamp()>=last_move+interval '150 milliseconds')
          AND deadline>statement_timestamp() AND NOT ((board->1) @> to_jsonb(${b.pos}::int))
          AND EXISTS(SELECT FROM public.polly_games WHERE day_no=${day} AND is_active
            AND (day_no=5 OR game_type='triple_match') AND duration_seconds=60)
      ), result AS (
        SELECT *,jsonb_array_length(picks)=24 AS won,
          (SELECT sum(n%3) FROM (
            SELECT count(*) n FROM jsonb_array_elements_text(picks) p
            GROUP BY foods->(p.value::int)
          ) counts)=7 AS filled FROM move
      )
      UPDATE public.polly_attempts a SET board=jsonb_build_array(foods,picks),
        revision=revision+1,last_move=statement_timestamp(),
        status=CASE WHEN won THEN 'won' WHEN filled THEN 'timeout' ELSE 'playing' END,
        finished_at=CASE WHEN won OR filled THEN statement_timestamp() END,
        deadline=CASE WHEN filled THEN statement_timestamp() ELSE deadline END,
        score=CASE WHEN won THEN floor(extract(epoch FROM deadline-statement_timestamp())) ELSE 0 END
      FROM result WHERE a.id=result.id`)
  }
  queries.push(daily('state'),sql`
    SELECT jsonb_build_object('active',g.is_active AND (g.day_no=5 OR g.game_type='triple_match') AND g.duration_seconds=60,
      'timeLeft',statement_timestamp()+interval '60 seconds'<
        (((u.joined_at AT TIME ZONE 'Europe/Moscow')::date+${day}::int+time '12:00') AT TIME ZONE 'Europe/Moscow'),
      'round',a.id,'version',a.revision,'attempts',a.attempt_no,'score',a.score,
      'foods',a.board->0,'picked',a.board->1,'status',a.status,
      'remaining',greatest(0,ceil(extract(epoch FROM a.deadline-statement_timestamp())*1000)),
      'frozen',ceil(extract(epoch FROM a.started_at+interval '60 seconds'-a.finished_at))
    ) AS game FROM public.polly_users u JOIN public.polly_games g ON g.day_no=${day}
      LEFT JOIN public.polly_attempts a ON a.telegram_id=u.telegram_id AND a.day_no=${day}
      WHERE u.telegram_id=${uid} ORDER BY a.attempt_no DESC LIMIT 1`)
  const results=await sql.transaction(queries)
  const g=results.at(-2)[0].game
  const a=results.at(-1)[0]?.game
  if(g.today?.day_no!==day||!a?.active) return g
  if(!a.round) return {...g,available:a.timeLeft}
  const {round,version,attempts,score,foods,picked,remaining}=a
  const full=trayFor(foods,picked).length===7
  const screen=a.status==='won'?'win':a.status==='playing'&&remaining?'play':
    attempts===3?'end':'timeout'
  return {...g,screen,round,version,attempts,score,foods,picked,remaining,
    available:a.timeLeft||screen==='play',frozen:full?a.frozen:undefined}
}
