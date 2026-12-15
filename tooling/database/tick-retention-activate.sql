-- MANUAL STEP. Do not run before initial cleanup and integration validation.
-- Enable Supabase Cron in Dashboard > Integrations first.
DO $$
DECLARE zone text := current_setting('cron.timezone',true); expr text; history_expr text;
BEGIN
 IF to_regclass('cron.job') IS NULL THEN RAISE EXCEPTION 'Enable pg_cron first'; END IF;
 IF EXISTS (SELECT 1 FROM public.list_expired_tick_partitions()) THEN RAISE EXCEPTION 'Complete initial backlog cleanup first'; END IF;
 IF zone IN ('UTC','GMT','Etc/UTC','Etc/GMT') THEN expr := '0 22 * * *'; history_expr := '45 22 * * 6';
 ELSIF zone = 'Asia/Bangkok' THEN expr := '0 5 * * *'; history_expr := '45 5 * * 0';
 ELSE RAISE EXCEPTION 'Unsupported cron.timezone: %',zone;
 END IF;
 IF EXISTS (SELECT 1 FROM cron.job WHERE jobname <> 'cleanup-expired-ticks' AND command ~* '(cleanup_expired_tick_partitions|tick_maintenance[.]run_job)') THEN RAISE EXCEPTION 'Existing retention job: inspect before activation'; END IF;
 PERFORM cron.schedule('cleanup-expired-ticks',expr,$job$SET lock_timeout='3s'; SET statement_timeout='60s'; SELECT tick_maintenance.run_job();$job$);
 PERFORM cron.schedule('cleanup-tick-cron-history',history_expr,$job$DELETE FROM cron.job_run_details WHERE end_time < now()-interval '14 days' AND status IN ('succeeded','failed');$job$);
END;
$$;
SELECT jobid,jobname,schedule,active FROM cron.job WHERE jobname IN ('cleanup-expired-ticks','cleanup-tick-cron-history');
