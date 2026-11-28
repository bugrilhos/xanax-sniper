CREATE OR REPLACE FUNCTION public.jw_landing(p_minutes integer DEFAULT 15, p_country text DEFAULT 'jap')
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH
cc AS (SELECT CASE WHEN p_country IN ('jap', 'uni', 'sou') THEN p_country ELSE 'jap' END c),
win AS (SELECT LEAST(GREATEST(COALESCE(p_minutes, 15), 5), 60) m),
fly AS MATERIALIZED (
  SELECT p.player_id, p.name, p.level, p.faction_id, p.visits, p.hosp_visits, p.self_hosp_visits,
         p.legs -> (SELECT c FROM cc) ->> 'p' my_plane,
         ARRAY(SELECT jsonb_array_elements_text(p.legs -> (SELECT c FROM cc) -> 's')::int) my_legs,
         p.last_hosp_details, p.last_seen, p.bz, p.la_status, p.la_ts, d.at dep_at, d.prev_seen dep_prev, d.plane dep_plane,
         p.job_type, c.rating job_rating, c.name job_name,
         (p.job_type = 32 AND c.rating >= 10) biz, (p.job_type = 5 AND c.rating >= 7) mugprot
  FROM jw_players p
  LEFT JOIN jw_companies c ON c.company_id = p.job_cid AND p.job_type IN (5, 32)
  CROSS JOIN LATERAL (SELECT at, prev_seen, plane FROM jw_transitions t
                      WHERE t.player_id = p.player_id AND t.to_loc = 'inbound' AND t.to_cc = (SELECT c FROM cc) AND t.at > now() - interval '7 hours'
                      ORDER BY at DESC LIMIT 1) d
  WHERE p.loc = 'inbound' AND p.cc = (SELECT c FROM cc) AND p.last_seen > now() - interval '10 minutes'),
cand AS (
  SELECT f.*, c.dur_s, c.src, f.dep_at + make_interval(secs => c.dur_s) eta
  FROM fly f
  CROSS JOIN LATERAL (SELECT (SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(f.my_legs) x) own) o
  CROSS JOIN LATERAL (
    SELECT o.own dur_s, 'own' src WHERE o.own IS NOT NULL AND f.my_plane IS NOT DISTINCT FROM f.dep_plane
    UNION ALL
    -- airliner = business or standard; a 10★ lingerie employee always gets business
    SELECT v, CASE WHEN f.biz AND f.dep_plane = 'airliner' THEN 'job' ELSE 'plane' END
    FROM unnest(jw_durs((SELECT c FROM cc), f.dep_plane, COALESCE(f.biz, false))) v
    WHERE NOT (o.own IS NOT NULL AND f.my_plane IS NOT DISTINCT FROM f.dep_plane)) c),
soon AS MATERIALIZED (
  SELECT DISTINCT ON (player_id) * FROM cand
  WHERE eta >= now() - interval '3 minutes' AND eta - (dep_at - dep_prev) <= now() + make_interval(mins => (SELECT m FROM win))
  ORDER BY player_id, eta),
dep7 AS MATERIALIZED (
  SELECT at, count(*) n FROM jw_transitions
  WHERE from_loc = 'here' AND from_cc = (SELECT c FROM cc) AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes' AND at > now() - interval '7 days'
  GROUP BY at),
-- one burst per restock: drop the tail (within 5 min) and aftershocks (within 60 min, no bigger)
drops AS MATERIALIZED (
  SELECT at FROM (SELECT at, n, lag(at) OVER (ORDER BY at) prev_at,
                         max(n) OVER (ORDER BY at RANGE BETWEEN interval '60 minutes' PRECEDING AND interval '1 microsecond' PRECEDING) prev_max
                  FROM dep7 WHERE n >= 3) w
  WHERE (prev_at IS NULL OR prev_at < at - interval '5 minutes') AND (prev_max IS NULL OR prev_max < n)),
-- drop buys of the players about to land: their departures (one index-only scan) matched to drops
buys AS MATERIALIZED (
  SELECT t.player_id, count(DISTINCT dr.at) n
  FROM jw_transitions t JOIN drops dr ON t.at BETWEEN dr.at AND dr.at + interval '3 minutes'
  WHERE t.from_loc = 'here' AND t.to_loc = 'returning' AND t.from_cc = (SELECT c FROM cc) AND t.at > now() - interval '7 days'
    AND t.player_id IN (SELECT player_id FROM soon)
  GROUP BY t.player_id)
SELECT jsonb_build_object(
  'now', now(), 'window', (SELECT m FROM win), 'country', (SELECT c FROM cc),
  'flying', (SELECT count(*) FROM fly),
  -- landed in the last 90 min and still there: where they are now (in the open / in hospital and why) + mugs since landing
  'landed', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.player_id, 'name', p.name, 'level', p.level, 'fid', p.faction_id, 'faction', fa.name,
      'arr', a.at, 'arr_unc_s', extract(epoch FROM a.at - a.prev_seen)::int, 'status', p.description, 'last_seen', p.last_seen,
      'hosp_now', p.description ILIKE '%hospital%', 'self_now', COALESCE(p.cur_visit_self, false), 'hosp_reason_now', CASE WHEN p.cur_visit_hosp THEN p.last_hosp_details END,
      'mugs', p.cur_mugs, 'mug_at', p.cur_mug_at, 'mug_by', p.cur_mug_by, 'bz', p.bz, 'la', p.la_status, 'la_ts', p.la_ts, 'pin', EXISTS (SELECT 1 FROM jw_pins pn WHERE pn.player_id = p.player_id),
      'mine', (SELECT jsonb_build_object('n', count(*), 'total', sum(mm.money), 'best', max(mm.money), 'last', max(mm.ts)) FROM me_mugs mm WHERE mm.defender = p.player_id HAVING count(*) > 0),
      'visits', p.visits, 'hosp_visits', p.hosp_visits, 'self_hosp_visits', p.self_hosp_visits, 'hosp_reason', p.last_hosp_details,
      'job_type', p.job_type, 'job_rating', jc.rating, 'job_name', jc.name,
      'biz', COALESCE(p.job_type = 32 AND jc.rating >= 10, false), 'mugprot', COALESCE(p.job_type = 5 AND jc.rating >= 7, false)
    ) ORDER BY a.at DESC), '[]')
    FROM jw_players p
    CROSS JOIN LATERAL (SELECT at, prev_seen FROM jw_transitions t WHERE t.player_id = p.player_id AND t.from_loc = 'inbound'
                        AND t.to_loc = 'here' AND t.to_cc = (SELECT c FROM cc) AND t.at > now() - interval '90 minutes' ORDER BY at DESC LIMIT 1) a
    LEFT JOIN jw_factions fa ON fa.faction_id = p.faction_id
    LEFT JOIN jw_companies jc ON jc.company_id = p.job_cid AND p.job_type IN (5, 32)
    WHERE p.loc = 'here' AND p.cc = (SELECT c FROM cc) AND p.last_seen > now() - interval '10 minutes'),
  'players', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', s.player_id, 'name', s.name, 'level', s.level, 'fid', s.faction_id, 'faction', fa.name,
      'plane', s.dep_plane, 'dep', s.dep_at, 'dep_unc_s', extract(epoch FROM s.dep_at - s.dep_prev)::int,
      'dur_s', s.dur_s, 'src', s.src, 'legs', COALESCE(array_length(s.my_legs, 1), 0), 'eta', s.eta,
      'visits', s.visits, 'hosp_visits', s.hosp_visits, 'self_hosp_visits', s.self_hosp_visits, 'hosp_reason', s.last_hosp_details,
      'job_type', s.job_type, 'job_rating', s.job_rating, 'job_name', s.job_name, 'biz', COALESCE(s.biz, false), 'mugprot', COALESCE(s.mugprot, false),
      'bz', s.bz, 'la', s.la_status, 'la_ts', s.la_ts, 'last_seen', s.last_seen, 'pin', EXISTS (SELECT 1 FROM jw_pins pn WHERE pn.player_id = s.player_id), 'mine', (SELECT jsonb_build_object('n', count(*), 'total', sum(mm.money), 'best', max(mm.money), 'last', max(mm.ts)) FROM me_mugs mm WHERE mm.defender = s.player_id HAVING count(*) > 0),
      'buys', COALESCE((SELECT b.n FROM buys b WHERE b.player_id = s.player_id), 0)
    ) ORDER BY s.eta), '[]')
    FROM soon s LEFT JOIN jw_factions fa ON fa.faction_id = s.faction_id)
);
$function$;