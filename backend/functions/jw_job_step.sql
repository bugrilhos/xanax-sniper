CREATE OR REPLACE FUNCTION public.jw_job_step()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  sweep timestamptz := COALESCE((SELECT v::timestamptz FROM jw_meta WHERE k = 'job_sweep_at'), '-infinity');
  t0 timestamptz := clock_timestamp(); n int := 0; mx int; r record; j jsonb; jt int;
BEGIN
  mx := CASE WHEN EXISTS (SELECT 1 FROM jw_players WHERE job_tries < 3 AND (job_checked IS NULL OR job_checked < sweep)
                          AND (visits > 0 OR array_length(jp_legs, 1) > 0 OR loc IN ('here', 'inbound', 'returning')) LIMIT 1)
             AND sweep > '-infinity' THEN 25 ELSE 3 END;
  FOR r IN SELECT player_id FROM jw_players
           WHERE (visits > 0 OR array_length(jp_legs, 1) > 0 OR loc IN ('here', 'inbound', 'returning'))
             AND job_tries < 3 AND (job_checked IS NULL OR (job_checked < sweep AND mx = 25))
           ORDER BY job_checked NULLS FIRST, player_id LIMIT mx LOOP
    EXIT WHEN clock_timestamp() - t0 > interval '10 seconds';
    j := jw_call('https://api.torn.com/user/' || r.player_id || '?selections=profile');
    IF j IS NULL THEN UPDATE jw_players SET job_tries = job_tries + 1 WHERE player_id = r.player_id; EXIT; END IF;
    jt := NULLIF((j -> 'job' ->> 'company_type')::int, 0);
    UPDATE jw_players SET job_cid = NULLIF((j -> 'job' ->> 'company_id')::int, 0), job_type = jt, job_checked = now(), job_tries = 0
    WHERE player_id = r.player_id;
    IF jt IN (5, 32) THEN
      INSERT INTO jw_companies (company_id, type, name) VALUES ((j -> 'job' ->> 'company_id')::int, jt, j -> 'job' ->> 'company_name')
      ON CONFLICT (company_id) DO UPDATE SET type = EXCLUDED.type, name = EXCLUDED.name;
    END IF;
    n := n + 1;
  END LOOP;
  FOR r IN SELECT company_id FROM jw_companies WHERE checked IS NULL OR checked < GREATEST(sweep, now() - interval '8 days')
           ORDER BY checked NULLS FIRST LIMIT GREATEST(mx - n, 1) LOOP
    EXIT WHEN clock_timestamp() - t0 > interval '12 seconds';
    j := jw_call('https://api.torn.com/company/' || r.company_id || '?selections=profile');
    EXIT WHEN j IS NULL;
    UPDATE jw_companies SET rating = (j -> 'company' ->> 'rating')::int, name = COALESCE(j -> 'company' ->> 'name', name), checked = now()
    WHERE company_id = r.company_id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;
