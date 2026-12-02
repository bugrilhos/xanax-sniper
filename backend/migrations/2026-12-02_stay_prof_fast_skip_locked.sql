-- 2026-12-02: HTTP 500s (anon 3 s timeouts) + jw_tick deadlocks at :22/:37.
-- jw-stay-prof's bulk UPDATE of jw_players deadlocked with jw_ingest, and its 4-7 s drop-buy join loaded the DB while ticks ran.
-- Fix: equi-join on the 4 exact minutes after a drop (same result, md5-checked; 3.9-7 s -> 0.7 s) + FOR UPDATE SKIP LOCKED.
CREATE OR REPLACE FUNCTION public.jw_stay_prof_refresh()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_rows int;
BEGIN
    -- Rows the tick has locked are skipped (picked up next run): never waits on jw_tick, so no deadlocks.
    WITH s AS (
        SELECT player_id, cc, count(*) trips,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM left_at - arrived_at) / 60))::int med
        FROM jw_stays
        WHERE left_at IS NOT NULL AND left_at > now() - interval '14 days' AND cc IN ('jap', 'uni', 'sou')
        GROUP BY player_id, cc),
    dep AS MATERIALIZED (
        SELECT player_id, from_cc cc, at, prev_seen FROM jw_transitions
        WHERE from_loc = 'here' AND to_loc = 'returning' AND from_cc IN ('jap', 'uni', 'sou')
          AND at > now() - interval '14 days'),
    cnt AS (
        SELECT cc, at, count(*) n FROM dep WHERE at - prev_seen <= interval '2 minutes' GROUP BY cc, at),
    drops AS (
        SELECT cc, at FROM (
            SELECT cc, at, n, lag(at) OVER (PARTITION BY cc ORDER BY at) prev_at,
                   max(n) OVER (PARTITION BY cc ORDER BY at RANGE BETWEEN interval '60 minutes' PRECEDING AND interval '1 microsecond' PRECEDING) prev_max
            FROM cnt WHERE n >= 3) w
        WHERE (prev_at IS NULL OR prev_at < at - interval '5 minutes') AND (prev_max IS NULL OR prev_max < n)),
    -- transition times are whole minutes, so "within 3 min of the drop" = one of 4 exact minutes (hash join)
    win AS (SELECT d.cc, d.at drop_at, d.at + make_interval(secs => s) ts FROM drops d CROSS JOIN unnest(ARRAY[0, 60, 120, 180]) s),
    b AS (
        SELECT dep.player_id, dep.cc, count(DISTINCT win.drop_at) buys
        FROM dep JOIN win ON win.cc = dep.cc AND win.ts = dep.at
        GROUP BY 1, 2),
    j AS (
        SELECT COALESCE(s.player_id, b.player_id) player_id, COALESCE(s.cc, b.cc) cc,
               jsonb_build_object('n', COALESCE(s.trips, 0), 'm', s.med, 'b', COALESCE(b.buys, 0)) v
        FROM s FULL JOIN b ON b.player_id = s.player_id AND b.cc = s.cc),
    agg AS (SELECT player_id, jsonb_object_agg(cc, v) prof FROM j GROUP BY player_id),
    lk AS (
        SELECT p.player_id, agg.prof FROM jw_players p JOIN agg ON agg.player_id = p.player_id
        WHERE p.stay_prof IS DISTINCT FROM agg.prof
        FOR UPDATE OF p SKIP LOCKED)
    UPDATE jw_players p SET stay_prof = lk.prof
    FROM lk WHERE lk.player_id = p.player_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    WITH lk AS (
        SELECT p.player_id FROM jw_players p
        WHERE p.stay_prof IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM jw_stays s WHERE s.player_id = p.player_id AND s.left_at > now() - interval '14 days')
        FOR UPDATE OF p SKIP LOCKED)
    UPDATE jw_players p SET stay_prof = NULL FROM lk WHERE lk.player_id = p.player_id;
    RETURN v_rows;
END $function$
;
