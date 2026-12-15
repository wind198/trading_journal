-- Stop future executions; this does not cancel a running job or restore data.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('cleanup-expired-ticks','cleanup-tick-cron-history');
