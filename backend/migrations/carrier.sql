-- Carrier profile: per player and country, trips and usual stay over the last 14 days
ALTER TABLE jw_players ADD COLUMN IF NOT EXISTS stay_prof jsonb;

CREATE OR REPLACE FUNCTION public.jw_stay_prof_refresh()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n int;
BEGIN
    WITH s AS (
        SELECT player_id, cc, count(*) trips,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM left_at - arrived_at) / 60))::int med
        FROM jw_stays
        WHERE left_at IS NOT NULL AND left_at > now() - interval '14 days' AND cc IN ('jap', 'uni', 'sou')
        GROUP BY player_id, cc),
    agg AS (SELECT player_id, jsonb_object_agg(cc, jsonb_build_object('n', trips, 'm', med)) prof FROM s GROUP BY player_id)
    UPDATE jw_players p SET stay_prof = agg.prof
    FROM agg WHERE agg.player_id = p.player_id AND p.stay_prof IS DISTINCT FROM agg.prof;
    GET DIAGNOSTICS n = ROW_COUNT;
    -- players with no stays left in the window
    UPDATE jw_players p SET stay_prof = NULL
    WHERE p.stay_prof IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM jw_stays s WHERE s.player_id = p.player_id AND s.left_at > now() - interval '14 days');
    RETURN n;
END $function$;

-- jw_landing: return the profile for the selected country as 'sp' {n: trips, m: usual stay minutes}
DO $do$
DECLARE d text := pg_get_functiondef('jw_landing'::regproc); d2 text;
BEGIN
    d2 := replace(d, 'p.bz, p.la_status, p.la_ts, d.at dep_at',
                     'p.bz, p.la_status, p.la_ts, p.stay_prof -> (SELECT c FROM cc) sp, d.at dep_at');
    d2 := replace(d2, '''la'', p.la_status, ''la_ts'', p.la_ts, ''pin''',
                      '''la'', p.la_status, ''la_ts'', p.la_ts, ''sp'', p.stay_prof -> (SELECT c FROM cc), ''pin''');
    d2 := replace(d2, '''la_ts'', s.la_ts, ''last_seen''', '''la_ts'', s.la_ts, ''sp'', s.sp, ''last_seen''');
    IF d2 = d OR (length(d2) - length(d)) <> 91 THEN RAISE EXCEPTION 'jw_landing patch did not apply (% chars added)', length(d2) - length(d); END IF;
    EXECUTE d2;
END $do$;

SELECT jw_stay_prof_refresh();
SELECT cron.schedule('jw-stay-prof', '7-59/15 * * * *', 'SELECT public.jw_stay_prof_refresh()');
