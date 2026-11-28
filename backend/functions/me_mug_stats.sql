CREATE OR REPLACE FUNCTION public.me_mug_stats()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH m AS MATERIALIZED (SELECT * FROM me_mugs_loc),
agg AS (
    SELECT p.k, count(m.*) n, COALESCE(sum(m.money), 0) money,
           count(m.*) FILTER (WHERE NOT m.abroad) n_torn, COALESCE(sum(m.money) FILTER (WHERE NOT m.abroad), 0) torn,
           count(m.*) FILTER (WHERE m.abroad) n_abroad, COALESCE(sum(m.money) FILTER (WHERE m.abroad), 0) abroad,
           COALESCE(max(m.money), 0) best
    FROM (VALUES ('today', date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),
                 ('d7', now() - interval '7 days'), ('d30', now() - interval '30 days'), ('life', '-infinity'::timestamptz)) p(k, since)
    LEFT JOIN m ON m.ts >= p.since
    GROUP BY p.k)
SELECT jsonb_build_object(
    'now', now(),
    'torn_stat', (SELECT v::bigint FROM jw_meta WHERE k = 'me_moneymugged'),
    'since', (SELECT min(ts) FROM me_mugs), 'last', (SELECT max(ts) FROM me_mugs),
    'complete', COALESCE((SELECT v FROM jw_meta WHERE k = 'me_bf_done'), '') = '1',
    'recent', (SELECT COALESCE(jsonb_agg(jsonb_build_object('t', r.ts, 'money', r.money, 'abroad', r.abroad, 'defender', r.defender,
                                         'name', nm.name, 'anon', r.anonymous) ORDER BY r.ts DESC), '[]')
               FROM (SELECT * FROM m ORDER BY ts DESC LIMIT 15) r LEFT JOIN me_names nm ON nm.player_id = r.defender))
 || (SELECT jsonb_object_agg(k, to_jsonb(agg) - 'k') FROM agg);
$function$;
