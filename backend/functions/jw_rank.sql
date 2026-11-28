CREATE OR REPLACE FUNCTION public.jw_rank(p_days integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH
since AS (SELECT now() - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 7), 1), 30)) t),
dep AS (
    SELECT at, count(*) n FROM jw_transitions
    WHERE from_loc = 'here' AND from_cc = 'jap' AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes' AND at > (SELECT t FROM since)
    GROUP BY at),
drops AS (
    SELECT d.at FROM dep d WHERE d.n >= 3
      AND NOT EXISTS (SELECT 1 FROM dep d0 WHERE d0.n >= 3 AND d0.at < d.at
            AND (d0.at >= d.at - interval '5 minutes' OR (d0.at >= d.at - interval '60 minutes' AND d0.n >= d.n)))),
buyers AS (
    SELECT DISTINCT ON (t.player_id, dr.at) t.player_id, t.faction_id, dr.at drop_at,
           (SELECT st.self_hosp FROM jw_stays st WHERE st.player_id = t.player_id AND st.left_at = t.at LIMIT 1) self_hosp
    FROM drops dr JOIN jw_transitions t
      ON t.at BETWEEN dr.at AND dr.at + interval '3 minutes'
     AND t.from_loc = 'here' AND t.from_cc = 'jap' AND t.to_loc = 'returning' AND t.at - t.prev_seen <= interval '2 minutes'),
nd AS (SELECT count(*) n FROM drops)
SELECT jsonb_build_object(
    'days', LEAST(GREATEST(COALESCE(p_days, 7), 1), 30),
    'drops', (SELECT n FROM nd),
    'since', (SELECT min(at) FROM drops),
    'buys', (SELECT count(*) FROM buyers), 'buys_self', (SELECT count(*) FROM buyers WHERE self_hosp), 'buys_open', (SELECT count(*) FROM buyers WHERE self_hosp = false),
    'factions', (SELECT COALESCE(jsonb_agg(x ORDER BY x.buys DESC, x.drops DESC), '[]') FROM (
        SELECT b.faction_id id, f.name, f.members, count(*) buys, count(DISTINCT b.drop_at) drops,
               count(DISTINCT b.player_id) players, count(*) FILTER (WHERE b.self_hosp) buys_self, count(*) FILTER (WHERE b.self_hosp = false) buys_open, round(count(*)::numeric / NULLIF((SELECT n FROM nd), 0), 1) per_drop
        FROM buyers b LEFT JOIN jw_factions f ON f.faction_id = b.faction_id
        GROUP BY b.faction_id, f.name, f.members ORDER BY count(*) DESC LIMIT 40) x),
    'players', (SELECT COALESCE(jsonb_agg(to_jsonb(y) - 'rn' - 'cc' ORDER BY y.buys DESC, y.last_buy DESC), '[]') FROM (SELECT * FROM (
        SELECT b.player_id id, p.name, p.level, p.faction_id fid, f.name faction, count(*) buys, count(*) FILTER (WHERE b.self_hosp) buys_self, count(*) FILTER (WHERE b.self_hosp = false) buys_open, max(b.drop_at) last_buy,
               p.visits, p.hosp_visits, p.self_hosp_visits, p.last_hosp_details hosp_reason,
               CASE WHEN p.cc = 'jap' THEN p.loc ELSE 'other' END loc, p.cc, p.description status, p.last_seen,
               (p.job_type = 32 AND jc.rating >= 10) biz, (p.job_type = 5 AND jc.rating >= 7) mugprot, jc.name job_name, jc.rating job_rating, p.job_type,
               row_number() OVER (ORDER BY count(*) DESC, max(b.drop_at) DESC) rn
        FROM buyers b JOIN jw_players p ON p.player_id = b.player_id LEFT JOIN jw_factions f ON f.faction_id = p.faction_id
             LEFT JOIN jw_companies jc ON jc.company_id = p.job_cid AND p.job_type IN (5, 32)
        GROUP BY b.player_id, p.name, p.level, p.faction_id, f.name, p.visits, p.hosp_visits, p.self_hosp_visits, p.last_hosp_details, p.loc, p.cc, p.description, p.last_seen, p.job_type, jc.rating, jc.name
        ) z0 WHERE z0.rn <= 100 OR (z0.loc IN ('here', 'inbound'))) y)
);
$function$;
