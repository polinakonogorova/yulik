-- Neon / PostgreSQL. Run once. Copy the actual ID types without reading user rows.
BEGIN;
CREATE TABLE public.polly_attempts AS
  SELECT u.telegram_id, g.day_no
  FROM public.polly_users u CROSS JOIN public.polly_games g
  WITH NO DATA;

ALTER TABLE public.polly_attempts
  ALTER COLUMN telegram_id SET NOT NULL,
  ALTER COLUMN day_no SET NOT NULL,
  ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ADD COLUMN attempt_no smallint NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
  ADD COLUMN started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN deadline timestamptz NOT NULL CHECK (deadline > started_at),
  ADD COLUMN finished_at timestamptz,
  ADD COLUMN status text NOT NULL DEFAULT 'playing' CHECK (status IN ('playing','won','timeout')),
  ADD COLUMN board jsonb NOT NULL,
  ADD COLUMN score integer NOT NULL DEFAULT 0 CHECK (score >= 0),
  ADD UNIQUE (telegram_id, day_no, attempt_no),
  ADD CHECK ((status = 'playing') = (finished_at IS NULL)),
  ADD CHECK (finished_at IS NULL OR finished_at >= started_at),
  ADD CHECK (status = 'won' OR score = 0),
  ADD CHECK (status <> 'won' OR
    (finished_at < deadline AND score = floor(extract(epoch FROM deadline - finished_at)))),
  ADD CHECK (status <> 'timeout' OR finished_at >= deadline);

CREATE UNIQUE INDEX polly_one_active_round
  ON public.polly_attempts (telegram_id, day_no) WHERE status = 'playing';

CREATE VIEW public.polly_bests AS
  SELECT telegram_id, day_no, max(score) AS best_score
  FROM public.polly_attempts WHERE status = 'won'
  GROUP BY telegram_id, day_no;
COMMIT;
