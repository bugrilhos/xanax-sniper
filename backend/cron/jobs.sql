-- pg_cron jobs used by the Xanax Sniper backend (secrets redacted: re-insert from the live job before re-creating)

-- fetch-prom-stock-job
SELECT cron.schedule('fetch-prom-stock-job', '* * * * *', $cmd$SELECT fetch_prom_directly();$cmd$);

-- fetch-torn-purchases
SELECT cron.schedule('fetch-torn-purchases', '*/5 * * * *', $cmd$SELECT net.http_get(url:='https://api.torn.com/user/?selections=log&log=4201,6003&key=<REDACTED>');$cmd$);

-- job-run-details-cleanup
SELECT cron.schedule('job-run-details-cleanup', '0 0 * * *', $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day';
   DELETE FROM net._http_response WHERE created < now() - interval '1 hour';$cmd$);

-- jw-job-sweep
SELECT cron.schedule('jw-job-sweep', '0 23 * * 0', $cmd$INSERT INTO public.jw_meta VALUES ('job_sweep_at', now()::text) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v; UPDATE public.jw_players SET job_tries = 0 WHERE job_tries > 0;$cmd$);

-- jw-stay-prof
SELECT cron.schedule('jw-stay-prof', '7-59/15 * * * *', $cmd$SELECT public.jw_stay_prof_refresh()$cmd$);

-- jw_cleanup
SELECT cron.schedule('jw_cleanup', '37 4 * * *', $cmd$delete from public.jw_transitions where at < now() - interval '30 days';
    delete from public.jw_transitions where at < now() - interval '3 days' and not (from_loc = 'here' and to_loc = 'returning');
    delete from public.jw_stays where left_at < now() - interval '30 days';
    delete from public.jw_minutes where at < now() - interval '30 days';
    delete from public.jw_players where loc = 'other' and last_seen < now() - interval '14 days';$cmd$);

-- jw_sync_keys
SELECT cron.schedule('jw_sync_keys', '11 5 * * *', $cmd$select net.http_post(
  url := 'https://ciypcijbvyybqastkadl.supabase.co/functions/v1/jw-sync-keys',
  headers := jsonb_build_object('Content-Type','application/json','x-jw-token', (select v from public.jw_meta where k='sync_token')),
  body := '{}'::jsonb, timeout_milliseconds := 30000)$cmd$);

-- jw_tick
SELECT cron.schedule('jw_tick', '* * * * *', $cmd$select public.jw_tick()$cmd$);

-- me-mug-sync
SELECT cron.schedule('me-mug-sync', '3-59/5 * * * *', $cmd$select public.me_mug_sync_all()$cmd$);

-- parse-torn-purchases
SELECT cron.schedule('parse-torn-purchases', '1-59/5 * * * *', $cmd$SELECT process_torn_purchases();$cmd$);

-- prom-history-prune
SELECT cron.schedule('prom-history-prune', '0 4 * * *', $cmd$select public.prom_history_prune()$cmd$);

