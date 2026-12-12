-- Apply once after 001_attempts.sql, as the schema owner.
BEGIN;
SET LOCAL TIME ZONE 'Europe/Moscow';
CREATE ROLE yulik_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE SCHEMA yulik_private;
REVOKE ALL ON SCHEMA yulik_private FROM PUBLIC;
GRANT USAGE ON SCHEMA yulik_private TO yulik_api;

-- Require a single parent for each ID. Reuse an existing single-column unique key.
DO $$
DECLARE t regclass; col text;
BEGIN
  FOR t,col IN SELECT * FROM (VALUES
    ('public.polly_users'::regclass,'telegram_id'),('public.polly_games'::regclass,'day_no')
  ) v LOOP
    IF NOT EXISTS (SELECT FROM pg_index i JOIN pg_attribute a
      ON a.attrelid=i.indrelid AND a.attnum=i.indkey[0]
      WHERE i.indrelid=t AND a.attname=col AND i.indisunique AND i.indisvalid
      AND i.indnkeyatts=1 AND i.indpred IS NULL AND i.indimmediate) THEN
      EXECUTE format('ALTER TABLE %s ADD UNIQUE (%I)',t,col);
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.polly_attempts
  ADD FOREIGN KEY (telegram_id) REFERENCES public.polly_users(telegram_id) ON DELETE CASCADE,
  ADD FOREIGN KEY (day_no) REFERENCES public.polly_games(day_no),
  ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK (revision>=0),
  ADD COLUMN matched integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN shown integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN hide_at timestamptz,
  ADD COLUMN last_move timestamptz,
  ADD CHECK (cardinality(shown)<=2 AND cardinality(matched)<=12),
  ADD CHECK (day_no<>1 OR (deadline=started_at+interval '60 seconds'
    AND score<=60 AND jsonb_typeof(board)='array'
    AND (jsonb_array_length(board)=12 OR (status<>'playing' AND board='[]'::jsonb))));

REVOKE ALL ON public.polly_attempts, public.polly_bests FROM PUBLIC, yulik_api;
REVOKE ALL ON public.polly_users, public.polly_games FROM yulik_api;
-- Abort instead of silently installing a privileged runtime role.
DO $$
BEGIN
 IF has_any_column_privilege('yulik_api','public.polly_users','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('yulik_api','public.polly_games','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('yulik_api','public.polly_users','DELETE,TRUNCATE,TRIGGER')
 OR has_table_privilege('yulik_api','public.polly_games','DELETE,TRUNCATE,TRIGGER')
 THEN RAISE EXCEPTION 'Review PUBLIC grants before allowing API access'; END IF;
END $$;

-- One call = one database transaction. Never expose this function through a public Data API.
CREATE FUNCTION yulik_private.memory(uid bigint, action text, expected integer,
                                    round_id uuid, version integer, pos integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET timezone = 'Europe/Moscow'
AS $$
DECLARE
  player public.polly_users.telegram_id%TYPE := uid;
  a public.polly_attempts%ROWTYPE;
  registered timestamptz; closes timestamptz; t timestamptz;
  best integer; faces jsonb; first_card integer;
BEGIN
  IF uid IS NULL OR uid<=0 OR action IS NULL OR action NOT IN ('state','start','flip') THEN
    RETURN jsonb_build_object('error','invalid');
  END IF;
  -- Serialize all requests from this player, including the very first start.
  SELECT joined_at INTO registered FROM public.polly_users WHERE telegram_id=player FOR UPDATE;
  IF registered IS NULL THEN RETURN jsonb_build_object('error','register'); END IF;
  t:=clock_timestamp();
  closes:=((registered AT TIME ZONE 'Europe/Moscow')::date + 1 + time '12:00') AT TIME ZONE 'Europe/Moscow';
  SELECT * INTO a FROM public.polly_attempts
    WHERE telegram_id=player AND day_no=1 ORDER BY attempt_no DESC LIMIT 1 FOR UPDATE;

  IF a.status='playing' AND t>=a.deadline THEN
    UPDATE public.polly_attempts SET status='timeout',finished_at=t,board='[]',
      shown='{}',hide_at=NULL,revision=revision+1 WHERE id=a.id RETURNING * INTO a;
  END IF;
  IF t<registered OR t>=closes OR NOT EXISTS (
    SELECT FROM public.polly_games WHERE day_no=1 AND game_type='memory'
      AND is_active IS TRUE AND duration_seconds=60) THEN
    RETURN jsonb_build_object('error','closed');
  END IF;

  -- expected = number of previously consumed attempts, so stale retries never spend a new one.
  IF action='start' AND a.status IS DISTINCT FROM 'playing'
    AND expected=coalesce(a.attempt_no,0) AND expected BETWEEN 0 AND 2 THEN
    IF t+interval '60 seconds'>=closes THEN RETURN jsonb_build_object('error','closed'); END IF;
    SELECT jsonb_agg(face ORDER BY gen_random_uuid()) INTO faces
      FROM unnest(ARRAY['mouse','apple','cheese','ball','lion','sock']) face
      CROSS JOIN generate_series(1,2);
    INSERT INTO public.polly_attempts(telegram_id,day_no,attempt_no,started_at,deadline,board)
      VALUES(player,1,expected+1,t,t+interval '60 seconds',faces) RETURNING * INTO a;
  END IF;

  IF a.status='playing' AND a.hide_at<=t THEN
    a.shown:='{}'; a.hide_at:=NULL;
  END IF;
  IF action='flip' AND a.status='playing' AND round_id=a.id AND version=a.revision
    AND pos BETWEEN 0 AND 11 AND NOT pos=ANY(a.matched) AND NOT pos=ANY(a.shown)
    AND a.hide_at IS NULL AND (a.last_move IS NULL OR t>=a.last_move+interval '150 milliseconds') THEN
    IF cardinality(a.shown)=0 THEN
      a.shown:=ARRAY[pos];
    ELSE
      first_card:=a.shown[1];
      IF (a.board->>first_card)=(a.board->>pos) THEN
        a.matched:=a.matched || ARRAY[first_card,pos]; a.shown:='{}';
      ELSE
        a.shown:=ARRAY[first_card,pos]; a.hide_at:=t+interval '750 milliseconds';
      END IF;
    END IF;
    IF cardinality(a.matched)=12 THEN
      a.status:='won'; a.finished_at:=t;
      a.score:=floor(extract(epoch FROM a.deadline-t))::integer;
      a.board:='[]';
    END IF;
    UPDATE public.polly_attempts SET matched=a.matched,shown=a.shown,hide_at=a.hide_at,
      last_move=t,revision=revision+1,status=a.status,finished_at=a.finished_at,
      score=a.score,board=a.board WHERE id=a.id RETURNING * INTO a;
  END IF;
  SELECT coalesce(max(score),0) INTO best FROM public.polly_attempts
    WHERE telegram_id=player AND day_no=1 AND status='won';
  SELECT jsonb_agg(CASE WHEN a.status='playing' AND (i=ANY(a.shown) OR i=ANY(a.matched))
    THEN a.board->i ELSE NULL END ORDER BY i) INTO faces FROM generate_series(0,11) i;
  RETURN jsonb_build_object(
    'screen',CASE WHEN a.status='playing' THEN 'play' WHEN a.status='won' THEN 'win'
      WHEN a.attempt_no=3 THEN 'end' WHEN a.status='timeout' THEN 'timeout' ELSE 'home' END,
    'round',a.id,'version',coalesce(a.revision,0),'attempts',coalesce(a.attempt_no,0),
    'deck',faces,'found',coalesce(a.matched,'{}'),'open',coalesce(a.shown,'{}'),
    'remaining',greatest(0,floor(extract(epoch FROM a.deadline-t)*1000)),
    'hide',greatest(0,floor(extract(epoch FROM a.hide_at-t)*1000)),
    'score',coalesce(a.score,0),'best',best);
END $$;
REVOKE ALL ON FUNCTION yulik_private.memory(bigint,text,integer,uuid,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION yulik_private.memory(bigint,text,integer,uuid,integer,integer) TO yulik_api;
COMMIT;
