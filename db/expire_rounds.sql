-- Optional housekeeping, run as owner on a schedule. No new player data collected.
UPDATE public.polly_attempts
   SET status='timeout', finished_at=deadline, board='[]'::jsonb,
       shown='{}', hide_at=NULL, revision=revision+1
 WHERE day_no=1 AND status='playing' AND deadline<=statement_timestamp();
