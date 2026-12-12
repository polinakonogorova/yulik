-- Apply once after 002. Preserves existing attempts and the entry point used by the API.
BEGIN;
ALTER FUNCTION yulik_private.memory(bigint,text,integer,uuid,integer,integer)
  RENAME TO memory_round;
REVOKE ALL ON FUNCTION yulik_private.memory_round(bigint,text,integer,uuid,integer,integer)
  FROM PUBLIC, yulik_api;

CREATE FUNCTION yulik_private.memory(uid bigint, action text, expected integer,
                                    round_id uuid, version integer, pos integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET timezone = 'Europe/Moscow'
AS $$
DECLARE
  player public.polly_users.telegram_id%TYPE := uid;
  registered timestamptz;
  at_time timestamptz;
  second_day timestamptz;
  n integer;
  current_game public.polly_games%ROWTYPE;
  view_state jsonb;
  total integer;
  completed boolean;
  available boolean;
  ended boolean;
BEGIN
  IF uid IS NULL OR uid<=0 OR action IS NULL OR action NOT IN ('state','start','flip') THEN
    RETURN jsonb_build_object('error','invalid');
  END IF;
  SELECT joined_at INTO registered FROM public.polly_users WHERE telegram_id=player FOR UPDATE;
  IF registered IS NULL THEN RETURN jsonb_build_object('error','register'); END IF;
  at_time:=clock_timestamp();
  second_day:=((registered AT TIME ZONE 'Europe/Moscow')::date + 1 + time '12:00') AT TIME ZONE 'Europe/Moscow';
  n:=CASE WHEN at_time<second_day THEN 1
     ELSE 2+floor(extract(epoch FROM at_time-second_day)/86400)::integer END;
  ended:=n>7;
  n:=least(7,n);
  SELECT * INTO current_game FROM public.polly_games WHERE day_no=n;
  -- A zero-second win still completes the game. Lock the player before checking.
  SELECT EXISTS(SELECT FROM public.polly_attempts
    WHERE telegram_id=player AND day_no=n AND status='won') INTO completed;
  available:=n=1 AND registered<=at_time AND current_game.is_active IS TRUE
    AND current_game.game_type='memory' AND current_game.duration_seconds=60;
  IF available THEN
    view_state:=yulik_private.memory_round(uid,
      CASE WHEN completed THEN 'state' ELSE action END, expected,round_id,version,pos);
    IF view_state->>'error'='closed' THEN available:=false; view_state:=NULL; END IF;
  END IF;
  IF view_state IS NULL THEN
    view_state:=jsonb_build_object('screen','home','attempts',0,'found','[]'::jsonb,
      'open','[]'::jsonb,'score',0,'version',0,'remaining',0,'hide',0,'round',NULL,
      'deck',to_jsonb(array_fill(NULL::text,ARRAY[12])));
  END IF;
  SELECT coalesce(sum(best_score),0),count(*) FILTER(WHERE day_no=n)>0
    INTO total,completed FROM public.polly_bests WHERE telegram_id=player;
  RETURN view_state || jsonb_build_object(
    'best',total,'completed',completed,'ended',ended,
    'available',coalesce(available AND (at_time+interval '60 seconds'<second_day
      OR view_state->>'screen'='play'),false),
    'today',jsonb_build_object('day_no',n,'days',7,
      'title',coalesce(current_game.title,'Игра дня'),
      'body',coalesce(current_game.body,'Загляни в чат с Юликом.')));
END $$;
REVOKE ALL ON FUNCTION yulik_private.memory(bigint,text,integer,uuid,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION yulik_private.memory(bigint,text,integer,uuid,integer,integer) TO yulik_api;
COMMIT;
