import {randomInt} from 'node:crypto'
import {furniture} from '../shared/furniture.js'

function deal(){
  const deck=Object.keys(furniture).flatMap(face=>[face,face])
  for(let i=deck.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[deck[i],deck[j]]=[deck[j],deck[i]]
  }
  return JSON.stringify(deck)
}

// Day six shares the memory columns with day one. The installed day-one
// function is scoped to its own calendar window and stays unchanged.
export async function furnitureRound(sql,uid,b,daily){
  const queries=[
    sql`SET LOCAL TIME ZONE 'Europe/Moscow'`,
    sql`SELECT 1 FROM public.polly_users WHERE telegram_id=${uid} FOR UPDATE`,
    sql`UPDATE public.polly_attempts SET status='timeout',finished_at=statement_timestamp(),
          shown='{}',hide_at=NULL,board='[]',revision=revision+1
        WHERE telegram_id=${uid} AND day_no=6 AND status='playing' AND deadline<=statement_timestamp()`,
    sql`UPDATE public.polly_attempts SET shown='{}',hide_at=NULL
        WHERE telegram_id=${uid} AND day_no=6 AND status='playing' AND hide_at<=statement_timestamp()`
  ]
  if(b.action==='furnitureStart'){
    queries.push(sql`
      WITH player AS (
        SELECT telegram_id,((joined_at AT TIME ZONE 'Europe/Moscow')::date+5+
          time '12:00') AT TIME ZONE 'Europe/Moscow' AS opens
        FROM public.polly_users WHERE telegram_id=${uid}
      )
      INSERT INTO public.polly_attempts(telegram_id,day_no,attempt_no,started_at,deadline,board)
      SELECT telegram_id,6,${b.expected+1},statement_timestamp(),
        statement_timestamp()+interval '60 seconds',${deal()}::jsonb
      FROM player WHERE statement_timestamp()>=opens
        AND statement_timestamp()+interval '60 seconds'<opens+interval '24 hours'
        AND EXISTS(SELECT FROM public.polly_games WHERE day_no=6 AND is_active AND duration_seconds=60)
        AND (SELECT count(*) FROM public.polly_attempts WHERE telegram_id=${uid} AND day_no=6)=${b.expected}
      ON CONFLICT DO NOTHING`)
  }
  if(b.action==='furnitureFlip'){
    queries.push(sql`
      WITH move AS (
        SELECT id,shown||ARRAY[${b.pos}::int] AS cards,
          cardinality(shown)=1 AND (board->>shown[1])=(board->>${b.pos}::int) AS pair
        FROM public.polly_attempts
        WHERE telegram_id=${uid} AND day_no=6 AND id=${b.round} AND revision=${b.version}
          AND status='playing' AND deadline>statement_timestamp() AND hide_at IS NULL
          AND NOT ${b.pos}::int=ANY(matched||shown)
          AND (last_move IS NULL OR statement_timestamp()>=last_move+interval '150 milliseconds')
          AND EXISTS(SELECT FROM public.polly_games WHERE day_no=6 AND is_active AND duration_seconds=60)
      )
      UPDATE public.polly_attempts a SET
        matched=CASE WHEN pair THEN matched||cards ELSE matched END,
        shown=CASE WHEN pair THEN '{}'::int[] ELSE cards END,
        hide_at=CASE WHEN NOT pair AND cardinality(cards)=2 THEN statement_timestamp()+interval '750 milliseconds' END,
        revision=revision+1,last_move=statement_timestamp()
      FROM move WHERE a.id=move.id`)
    queries.push(sql`
      UPDATE public.polly_attempts SET status='won',finished_at=last_move,
        score=floor(extract(epoch FROM deadline-last_move)),board='[]'
      WHERE telegram_id=${uid} AND day_no=6 AND id=${b.round} AND status='playing' AND cardinality(matched)=12`)
  }
  queries.push(daily('state'),sql`
    SELECT jsonb_build_object('active',g.is_active AND g.duration_seconds=60,
      'timeLeft',statement_timestamp()+interval '60 seconds'<
        (((u.joined_at AT TIME ZONE 'Europe/Moscow')::date+6+time '12:00') AT TIME ZONE 'Europe/Moscow'),
      'round',a.id,'version',a.revision,'attempts',a.attempt_no,'score',a.score,
      'found',a.matched,'open',a.shown,'status',a.status,
      'deck',(SELECT jsonb_agg(CASE WHEN i=ANY(a.matched||a.shown) THEN a.board->i END ORDER BY i)
        FROM generate_series(0,11) i),
      'remaining',greatest(0,ceil(extract(epoch FROM a.deadline-statement_timestamp())*1000)),
      'hide',CASE WHEN a.hide_at IS NULL THEN 0 ELSE greatest(1,ceil(extract(epoch FROM a.hide_at-statement_timestamp())*1000)) END
    ) AS game FROM public.polly_users u JOIN public.polly_games g ON g.day_no=6
      LEFT JOIN public.polly_attempts a ON a.telegram_id=u.telegram_id AND a.day_no=6
      WHERE u.telegram_id=${uid} ORDER BY a.attempt_no DESC LIMIT 1`)
  const results=await sql.transaction(queries)
  const g=results.at(-2)[0].game
  const a=results.at(-1)[0]?.game
  if(g.today?.day_no!==6||!a?.active) return g
  if(!a.round) return {...g,available:a.timeLeft}
  const {round,version,attempts,score,deck,found,open,remaining,hide}=a
  const screen=a.status==='won'?'win':a.status==='playing'&&remaining?'play':attempts===3?'end':'timeout'
  return {...g,screen,round,version,attempts,score,deck,found,open,remaining,hide,
    available:a.timeLeft||screen==='play'}
}
