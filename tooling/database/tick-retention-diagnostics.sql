-- Safe to execute as postgres. Does not change records, functions, or partitions.
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size,
       public.tick_retention_cutoff_msc() AS cutoff_msc,
       to_timestamp(public.tick_retention_cutoff_msc()/1000.0) AT TIME ZONE 'Asia/Bangkok' AS cutoff_local;
SELECT count(*) AS candidates, pg_size_pretty(coalesce(sum(size_bytes),0)::bigint) AS reclaimable FROM public.list_expired_tick_partitions();
SELECT * FROM public.cleanup_expired_tick_partitions(true,1000);
SELECT symbol,timeframe,min(bucket_start),max(bucket_start),count(*) FROM public.candles GROUP BY 1,2 ORDER BY 1,2;
SELECT collector_name,symbol,to_timestamp(last_time_msc/1000.0) AS checkpoint_time,updated_at FROM public.collector_checkpoints;
SELECT extname,extversion FROM pg_extension WHERE extname='pg_cron';
-- If pg_cron is installed, additionally inspect cron.job and cron.job_run_details.
