BEGIN;
SET LOCAL lock_timeout = '3s';
-- Installation is non-destructive. Cron activation and partition drops are separate.
CREATE SCHEMA tick_maintenance;
REVOKE ALL ON SCHEMA tick_maintenance FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.tick_retention_cutoff_msc() RETURNS bigint
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT public.tick_day_start_msc((extract(epoch FROM now()) * 1000)::bigint) - 13::bigint * 86400000
$$;
REVOKE ALL ON FUNCTION public.tick_retention_cutoff_msc() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tick_retention_cutoff_msc() TO service_role;

CREATE FUNCTION public.assert_tick_range_available(p_from_msc bigint, p_to_msc bigint) RETURNS void
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
 IF p_from_msc IS NULL OR p_to_msc IS NULL OR p_from_msc >= p_to_msc THEN
   RAISE EXCEPTION 'INVALID_TIME_RANGE' USING ERRCODE = '22023';
 END IF;
 IF p_from_msc < public.tick_retention_cutoff_msc() THEN
   RAISE EXCEPTION 'TICK_HISTORY_EXPIRED' USING ERRCODE = 'P0001', DETAIL = public.tick_retention_cutoff_msc()::text;
 END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_tick_range_available(bigint,bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assert_tick_range_available(bigint,bigint) TO service_role;

-- Preserve the deployed candle algorithm and RPC signatures; tick profile access is backend-only.
-- Abort if the expected function body anchors are absent (schema drift).
DO $migration$
DECLARE sig text; def text; src text; patched text; prefix text;
BEGIN
 SELECT pg_get_functiondef('public.refresh_candles(text,bigint,bigint)'::regprocedure) INTO def;
 IF position('CREATE OR REPLACE FUNCTION public.refresh_candles(' IN def) = 0 THEN RAISE EXCEPTION 'Unexpected refresh_candles definition'; END IF;
 EXECUTE replace(def, 'CREATE OR REPLACE FUNCTION public.refresh_candles(', 'CREATE FUNCTION tick_maintenance.refresh_candles_internal(');
 REVOKE ALL ON FUNCTION tick_maintenance.refresh_candles_internal(text,bigint,bigint) FROM PUBLIC, anon, authenticated, service_role;
 FOREACH sig IN ARRAY ARRAY['public.refresh_candles(text,bigint,bigint)', 'public.ensure_tick_partitions(integer,bigint,bigint)', 'public.ingest_ticks_and_checkpoint(text,text,jsonb,bigint)', 'public.ingest_ticks_fast_and_checkpoint(text,text,jsonb,bigint)'] LOOP
   SELECT pg_get_functiondef(p.oid), p.prosrc INTO STRICT def,src FROM pg_proc p WHERE p.oid = sig::regprocedure;
   IF position(src IN def) = 0 THEN RAISE EXCEPTION 'Unexpected function body encoding: %', sig; END IF;
   prefix := E'begin\n    PERFORM pg_catalog.pg_advisory_xact_lock_shared(182731, 14);\n';
   IF sig LIKE 'public.refresh_candles(%' THEN
     prefix := prefix || E'    IF p_from_msc IS NULL OR p_to_msc IS NULL OR p_from_msc > p_to_msc THEN RAISE EXCEPTION ''INVALID_TIME_RANGE'' USING ERRCODE = ''22023''; END IF;\n    IF p_from_msc < public.tick_retention_cutoff_msc() THEN RAISE EXCEPTION ''TICK_HISTORY_EXPIRED'' USING ERRCODE = ''P0001''; END IF;\n';
   ELSIF sig LIKE 'public.ensure_tick_partitions(%' THEN
     prefix := prefix || E'    IF p_from_ms IS NOT NULL AND p_from_ms < public.tick_retention_cutoff_msc() THEN RAISE EXCEPTION ''TICK_RETENTION_EXCEEDED'' USING ERRCODE = ''P0001''; END IF;\n';
   END IF;
   patched := regexp_replace(src, '\mbegin\M', prefix, 'i');
   IF patched = src THEN RAISE EXCEPTION 'Missing BEGIN: %', sig; END IF;
   IF sig LIKE 'public.ensure_tick_partitions(%' THEN
     IF position('end_ms :=' IN patched) = 0 THEN RAISE EXCEPTION 'Missing partition creation anchor'; END IF;
     patched := replace(patched, 'end_ms :=', E'day_ms := greatest(day_ms, public.tick_retention_cutoff_msc());\n    end_ms :=');
   ELSIF sig LIKE 'public.ingest_ticks%' THEN
     IF position('if v_lo is not null and v_hi is not null then' IN patched) = 0 THEN RAISE EXCEPTION 'Missing ingestion anchor: %', sig; END IF;
     patched := replace(patched, 'if v_lo is not null and v_hi is not null then', E'IF v_lo < public.tick_retention_cutoff_msc() THEN RAISE EXCEPTION ''TICK_RETENTION_EXCEEDED'' USING ERRCODE = ''P0001''; END IF;\n    if v_lo is not null and v_hi is not null then');
   END IF;
   EXECUTE replace(def, src, patched);
 END LOOP;
 FOREACH sig IN ARRAY ARRAY['public.volume_profile_tick_counts(text,bigint,bigint,numeric)', 'public.volume_profile_time_tick_counts(text,bigint,bigint,integer)', 'public.volume_profile_range_tick_counts(text,bigint,bigint,numeric,numeric,integer)'] LOOP
   SELECT pg_get_functiondef(p.oid), p.prosrc INTO STRICT def,src FROM pg_proc p WHERE p.oid = sig::regprocedure;
   IF position(src IN def) = 0 THEN RAISE EXCEPTION 'Unexpected function body encoding: %', sig; END IF;
   IF position('LANGUAGE sql' IN def) = 0 THEN RAISE EXCEPTION 'Unexpected volume profile language: %', sig; END IF;
   patched := E'\n#variable_conflict use_column\nBEGIN\n PERFORM public.assert_tick_range_available(p_from_msc,p_to_msc);\n RETURN QUERY\n' || rtrim(btrim(src, E' \n\r\t'), ';') || E';\nEND;\n';
   EXECUTE replace(replace(def, 'LANGUAGE sql', 'LANGUAGE plpgsql'), src, patched);
   EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated',sig);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',sig);
 END LOOP;
END;
$migration$;

CREATE FUNCTION public.list_expired_tick_partitions()
RETURNS TABLE(partition_name text, partition_oid oid, from_msc bigint, to_msc bigint, size_bytes bigint)
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE r record; b text[]; lo bigint; hi bigint;
BEGIN
 IF pg_get_partkeydef('public.ticks'::regclass) IS DISTINCT FROM 'RANGE (time_msc)' THEN RAISE EXCEPTION 'Unexpected tick partition key'; END IF;
 FOR r IN SELECT c.oid, c.relname, c.relkind, c.relispartition, n.nspname, pg_get_expr(c.relpartbound,c.oid) AS bounds
   FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE i.inhparent='public.ticks'::regclass ORDER BY c.relname
 LOOP
   b := regexp_match(r.bounds, '^FOR VALUES FROM \(''?(\d+)''?\) TO \(''?(\d+)''?\)$');
   IF b IS NULL OR r.relkind <> 'r' OR NOT r.relispartition OR r.nspname <> 'public' THEN RAISE EXCEPTION 'Unsupported partition: %', r.relname; END IF;
   lo := b[1]::bigint; hi := b[2]::bigint;
   IF hi-lo <> 86400000 OR lo <> public.tick_day_start_msc(lo) OR r.relname <> 'ticks_' || to_char(to_timestamp(lo/1000.0) AT TIME ZONE 'Asia/Bangkok','YYYY_MM_DD') THEN RAISE EXCEPTION 'Unexpected partition bounds/name: %', r.relname; END IF;
   IF hi <= public.tick_retention_cutoff_msc() THEN
     RETURN QUERY SELECT r.relname::text,r.oid,lo,hi,pg_total_relation_size(r.oid);
   END IF;
 END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.list_expired_tick_partitions() FROM PUBLIC, anon, authenticated, service_role;

-- Independent expected OHLC/counts, directly from raw ticks for all four aligned timeframes.
CREATE FUNCTION tick_maintenance.expected_candles(lo bigint, hi bigint)
RETURNS TABLE(symbol text,timeframe text,bucket_start timestamptz,open numeric,high numeric,low numeric,close numeric,tick_count bigint)
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT t.symbol,f.tf,public.candle_bucket(t.time_msc,f.tf),
   (array_agg(t.bid ORDER BY t.time_msc,t.id))[1],max(t.bid),min(t.bid),
   (array_agg(t.bid ORDER BY t.time_msc DESC,t.id DESC))[1],count(*)
 FROM public.ticks t CROSS JOIN (VALUES ('3m'),('15m'),('1h'),('4h')) f(tf)
 WHERE t.time_msc >= lo AND t.time_msc < hi GROUP BY 1,2,3
$$;
REVOKE ALL ON FUNCTION tick_maintenance.expected_candles(bigint,bigint) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.cleanup_expired_tick_partitions(p_dry_run boolean DEFAULT true,p_max_partitions integer DEFAULT 3)
RETURNS TABLE(partition_name text,from_msc bigint,to_msc bigint,size_bytes bigint,status text,message text)
LANGUAGE plpgsql SET search_path = '' SET lock_timeout = '3s' AS $$
DECLARE r record; s record; populated boolean; mismatch record; err text;
BEGIN
 IF p_dry_run IS NULL OR p_max_partitions IS NULL OR p_max_partitions < 1 OR p_max_partitions > (CASE WHEN p_dry_run THEN 1000 ELSE 3 END) THEN RAISE EXCEPTION 'Invalid cleanup limit'; END IF;
 IF NOT p_dry_run AND NOT pg_try_advisory_xact_lock(182731,14) THEN
   RETURN QUERY SELECT NULL::text,NULL::bigint,NULL::bigint,0::bigint,'SKIPPED_BUSY'::text,'Ingestion or maintenance active'::text; RETURN;
 END IF;
 FOR r IN SELECT * FROM public.list_expired_tick_partitions() p ORDER BY p.from_msc LIMIT p_max_partitions LOOP
   partition_name := r.partition_name; from_msc := r.from_msc; to_msc := r.to_msc; size_bytes := r.size_bytes;
   IF p_dry_run THEN status := 'CANDIDATE'; message := 'No writes performed'; RETURN NEXT; CONTINUE; END IF;
   BEGIN
     -- Block direct writers as well as cooperative RPC writers. Reads are allowed until final DDL.
     LOCK TABLE ONLY public.ticks IN SHARE ROW EXCLUSIVE MODE;
     EXECUTE format('LOCK TABLE ONLY public.%I IN SHARE ROW EXCLUSIVE MODE',r.partition_name);
     LOCK TABLE public.candles IN SHARE ROW EXCLUSIVE MODE;
     IF NOT EXISTS (SELECT 1 FROM public.list_expired_tick_partitions() p WHERE p.partition_oid=r.partition_oid AND p.from_msc=r.from_msc AND p.to_msc=r.to_msc) THEN RAISE EXCEPTION 'Partition changed during maintenance'; END IF;
     SELECT EXISTS (SELECT 1 FROM public.ticks t WHERE t.time_msc>=r.from_msc AND t.time_msc<r.to_msc) INTO populated;
     IF populated THEN
       -- Never overwrite a candle that may represent more complete historical data.
       SELECT a.symbol,a.timeframe,a.bucket_start INTO mismatch FROM public.candles a
       LEFT JOIN tick_maintenance.expected_candles(r.from_msc,r.to_msc) e USING(symbol,timeframe,bucket_start)
       WHERE a.bucket_start>=to_timestamp(r.from_msc/1000.0) AND a.bucket_start<to_timestamp(r.to_msc/1000.0)
       AND (e.symbol IS NULL OR a.tick_count>e.tick_count) LIMIT 1;
       IF FOUND THEN RAISE EXCEPTION 'Existing candle exceeds raw coverage: %',row_to_json(mismatch) USING ERRCODE='P0002'; END IF;
       FOR s IN SELECT DISTINCT t.symbol FROM public.ticks t WHERE t.time_msc>=r.from_msc AND t.time_msc<r.to_msc LOOP
         PERFORM tick_maintenance.refresh_candles_internal(s.symbol,r.from_msc,r.to_msc-1);
       END LOOP;
       SELECT e.symbol,e.timeframe,e.bucket_start INTO mismatch FROM tick_maintenance.expected_candles(r.from_msc,r.to_msc) e
       LEFT JOIN public.candles a USING(symbol,timeframe,bucket_start)
       WHERE a.symbol IS NULL OR (a.open,a.high,a.low,a.close,a.tick_count) IS DISTINCT FROM (e.open,e.high,e.low,e.close,e.tick_count) LIMIT 1;
       IF FOUND THEN RAISE EXCEPTION 'Candle validation failed: %',row_to_json(mismatch) USING ERRCODE='P0002'; END IF;
     END IF;
     EXECUTE format('DROP TABLE public.%I RESTRICT',r.partition_name);
     status := 'DROPPED'; message := 'Validated and dropped (commits with caller transaction)'; RETURN NEXT;
   EXCEPTION WHEN lock_not_available THEN status := 'SKIPPED_LOCK_TIMEOUT'; message := SQLERRM; RETURN NEXT; RETURN;
     WHEN no_data_found THEN status := 'SKIPPED_VALIDATION'; message := SQLERRM; RETURN NEXT; RETURN;
     WHEN OTHERS THEN GET STACKED DIAGNOSTICS err = MESSAGE_TEXT; status := 'FAILED'; message := err; RETURN NEXT; RETURN;
   END;
 END LOOP;
 IF NOT FOUND THEN RETURN QUERY SELECT NULL::text,NULL::bigint,NULL::bigint,0::bigint,'NOOP'::text,'No expired partitions'::text; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.cleanup_expired_tick_partitions(boolean,integer) FROM PUBLIC, anon, authenticated, service_role;
-- Surface unsuccessful scheduled runs as failures in cron.job_run_details.
CREATE FUNCTION tick_maintenance.run_job() RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE failed text;
BEGIN
 SELECT string_agg(coalesce(r.partition_name,'job') || ': ' || r.status || ' ' || r.message, '; ')
 INTO failed FROM public.cleanup_expired_tick_partitions(false,3) r WHERE r.status NOT IN ('DROPPED','NOOP');
 IF failed IS NOT NULL THEN RAISE EXCEPTION '%',failed; END IF;
END;
$$;
REVOKE ALL ON FUNCTION tick_maintenance.run_job() FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
