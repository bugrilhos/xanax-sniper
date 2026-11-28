-- Stars: add drop buys (left within 3 min of a detected restock, last 14 days) per country to stay_prof as 'b'
CREATE OR REPLACE FUNCTION public.jw_stay_prof_refresh()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_rows int;
BEGIN
    WITH s AS (
        SELECT player_id, cc, count(*) trips,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM left_at - arrived_at) / 60))::int med
        FROM jw_stays
        WHERE left_at IS NOT NULL AND left_at > now() - interval '14 days' AND cc IN ('jap', 'uni', 'sou')
        GROUP BY player_id, cc),
    dep AS (
        SELECT from_cc cc, at, count(*) n FROM jw_transitions
        WHERE from_loc = 'here' AND to_loc = 'returning' AND from_cc IN ('jap', 'uni', 'sou')
          AND at - prev_seen <= interval '2 minutes' AND at > now() - interval '14 days'
        GROUP BY from_cc, at),
    drops AS (
        SELECT cc, at FROM (
            SELECT cc, at, n, lag(at) OVER (PARTITION BY cc ORDER BY at) prev_at,
                   max(n) OVER (PARTITION BY cc ORDER BY at RANGE BETWEEN interval '60 minutes' PRECEDING AND interval '1 microsecond' PRECEDING) prev_max
            FROM dep WHERE n >= 3) w
        WHERE (prev_at IS NULL OR prev_at < at - interval '5 minutes') AND (prev_max IS NULL OR prev_max < n)),
    b AS (
        SELECT t.player_id, t.from_cc cc, count(DISTINCT d.at) buys
        FROM jw_transitions t JOIN drops d ON d.cc = t.from_cc AND t.at BETWEEN d.at AND d.at + interval '3 minutes'
        WHERE t.from_loc = 'here' AND t.to_loc = 'returning' AND t.at > now() - interval '14 days'
        GROUP BY 1, 2),
    j AS (
        SELECT COALESCE(s.player_id, b.player_id) player_id, COALESCE(s.cc, b.cc) cc,
               jsonb_build_object('n', COALESCE(s.trips, 0), 'm', s.med, 'b', COALESCE(b.buys, 0)) v
        FROM s FULL JOIN b ON b.player_id = s.player_id AND b.cc = s.cc),
    agg AS (SELECT player_id, jsonb_object_agg(cc, v) prof FROM j GROUP BY player_id)
    UPDATE jw_players p SET stay_prof = agg.prof
    FROM agg WHERE agg.player_id = p.player_id AND p.stay_prof IS DISTINCT FROM agg.prof;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    UPDATE jw_players p SET stay_prof = NULL
    WHERE p.stay_prof IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM jw_stays s WHERE s.player_id = p.player_id AND s.left_at > now() - interval '14 days');
    RETURN v_rows;
END $function$;
