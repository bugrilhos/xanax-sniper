CREATE OR REPLACE FUNCTION public.jw_bursts(p_since timestamp with time zone DEFAULT (now() - '26:00:00'::interval), p_country text DEFAULT 'jap'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH dep AS MATERIALIZED (
    SELECT at, count(*) n FROM jw_transitions
    WHERE from_loc = 'here' AND from_cc = COALESCE(p_country, 'jap') AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes'
      AND at > LEAST(COALESCE(p_since, now() - interval '26 hours'), now() - interval '24 hours') - interval '1 hour'
    GROUP BY at),
thr AS MATERIALIZED (
    SELECT GREATEST(3, ceil(COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY COALESCE(d.n, 0)), 0) * 1.5))::int t
    FROM jw_minutes m LEFT JOIN dep d ON d.at = m.at
    WHERE m.at > now() - interval '24 hours' AND m.hot_polled > 0),
b AS MATERIALIZED (SELECT at, n FROM dep WHERE n >= (SELECT t FROM thr))
SELECT COALESCE(jsonb_agg(jsonb_build_object('t', at, 'n', n) ORDER BY at), '[]')
FROM b WHERE at > GREATEST(COALESCE(p_since, now() - interval '26 hours'), now() - interval '7 days')
  AND NOT EXISTS (SELECT 1 FROM b b0 WHERE b0.at < b.at AND (b0.at >= b.at - interval '5 minutes'
                                                            OR (b0.at >= b.at - interval '60 minutes' AND b0.n >= b.n)));
$function$;
