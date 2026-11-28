CREATE OR REPLACE FUNCTION public.jw_panel(p_hours integer DEFAULT 3, p_country text DEFAULT 'jap'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH
cc AS (SELECT CASE WHEN p_country IN ('jap', 'uni', 'sou') THEN p_country ELSE 'jap' END c),
hrs AS (SELECT LEAST(GREATEST(COALESCE(p_hours, 3), 1), 12) h),
lt AS MATERIALIZED (SELECT max(at) t FROM jw_minutes),
hot AS MATERIALIZED (SELECT unnest(jw_hot_ids()) faction_id),
dep AS MATERIALIZED (
    SELECT at, count(*) n FROM jw_transitions
    WHERE from_loc = 'here' AND from_cc = (SELECT c FROM cc) AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes'
      AND at > now() - interval '24 hours'
    GROUP BY at),
prom AS MATERIALIZED (
    SELECT date_trunc('minute', created_at) m, max(quantity) q FROM prom_stock_history
    WHERE country_code = (SELECT c FROM cc) AND item_id = 206
      AND prom_update_time > extract(epoch FROM now() - interval '24 hours 5 minutes')
      AND created_at > now() - interval '24 hours'
    GROUP BY 1),
prom_rs AS MATERIALIZED (
    SELECT m FROM (SELECT m, q, lag(q) OVER (ORDER BY m) pq FROM prom) x WHERE pq <= 5 AND q > 5),
buys AS MATERIALIZED (
    SELECT date_trunc('minute', "timestamp") m, sum(quantity) q FROM items_bought_abroad
    WHERE item_id = 206 AND country_code = (SELECT c FROM cc) AND "timestamp" > now() - interval '24 hours' GROUP BY 1),
mcc AS MATERIALIZED (SELECT * FROM jw_minutes_cc WHERE cc = (SELECT c FROM cc) AND at > now() - interval '13 hours'),
base AS MATERIALIZED (
    SELECT COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(d.n, 0)), 0) med,
           COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY COALESCE(d.n, 0)), 0) p95
    FROM jw_minutes mm LEFT JOIN dep d ON d.at = mm.at
    WHERE mm.at > now() - interval '24 hours' AND mm.hot_polled > 0),
thr AS MATERIALIZED (SELECT GREATEST(3, ceil((SELECT p95 FROM base) * 1.5))::int t)
SELECT jsonb_build_object(
    'now', now(), 'country', (SELECT c FROM cc),
    'last_tick', (SELECT t FROM lt),
    'keys_active', (SELECT count(*) FROM jw_keys WHERE active),
    'keys_total', (SELECT count(*) FROM jw_keys WHERE owner <> 'Bugrilhos'),
    'factions_total', (SELECT count(*) FROM jw_factions),
    'factions_scanned', (SELECT count(*) FROM jw_factions WHERE last_scanned IS NOT NULL),
    'factions_japan', (SELECT count(*) FROM jw_factions WHERE CASE (SELECT c FROM cc) WHEN 'uni' THEN score_uni WHEN 'sou' THEN score_sou ELSE score END >= 0.5),
    'tracked_players', (SELECT count(*) FROM jw_players WHERE loc <> 'other' AND cc = (SELECT c FROM cc)),
    'here_hosp', (SELECT count(*) FROM jw_players p WHERE p.loc = 'here' AND p.cc = (SELECT c FROM cc) AND p.description ILIKE '%hospital%'
                  AND p.last_seen = (SELECT t FROM lt) AND p.faction_id IN (SELECT faction_id FROM hot)),
    'threshold', (SELECT t FROM thr),
    'background', (SELECT med FROM base),
    'current', (SELECT to_jsonb(m) || jsonb_build_object('hot_polled', mm.hot_polled, 'calls', mm.calls)
                FROM mcc m LEFT JOIN jw_minutes mm ON mm.at = m.at ORDER BY m.at DESC LIMIT 1),
    'ago10', (SELECT to_jsonb(m) FROM mcc m WHERE at <= now() - interval '10 minutes' ORDER BY at DESC LIMIT 1),
    'series', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            't', g.m, 'here', mm.here, 'inb', mm.inbound, 'lv', mm.leaving,
            'dep', COALESCE(d.n, 0), 'pq', p.q, 'buy', b.q) ORDER BY g.m), '[]')
        FROM generate_series(date_trunc('minute', now()) - make_interval(hours => (SELECT h FROM hrs)), date_trunc('minute', now()), interval '1 minute') g(m)
        LEFT JOIN mcc mm ON mm.at = g.m
        LEFT JOIN dep d ON d.at = g.m
        LEFT JOIN prom p ON p.m = g.m
        LEFT JOIN buys b ON b.m = g.m),
    'bursts', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            't', d.at, 'n', (SELECT sum(d3.n) FROM dep d3 WHERE d3.at BETWEEN d.at AND d.at + interval '3 minutes'),
            'prom_at', (SELECT max(r.m) FROM prom_rs r WHERE r.m BETWEEN d.at - interval '6 minutes' AND d.at + interval '1 minute'),
            'buy', (SELECT sum(b.q) FROM buys b WHERE b.m BETWEEN d.at - interval '6 minutes' AND d.at + interval '1 minute')
        ) ORDER BY d.at DESC), '[]')
        FROM dep d WHERE d.n >= (SELECT t FROM thr) AND NOT EXISTS (SELECT 1 FROM dep d0 WHERE d0.n >= (SELECT t FROM thr) AND d0.at < d.at
            AND (d0.at >= d.at - interval '5 minutes' OR (d0.at >= d.at - interval '60 minutes' AND d0.n >= d.n)))),
    'prom_restocks', (SELECT COALESCE(jsonb_agg(m ORDER BY m DESC), '[]') FROM prom_rs)
);
$function$;
