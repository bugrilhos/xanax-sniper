CREATE OR REPLACE FUNCTION public.me_mug_series(p_unit text DEFAULT 'day'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH u AS (SELECT CASE WHEN p_unit IN ('day', 'week', 'month') THEN p_unit ELSE 'day' END u),
nowu AS (SELECT now() AT TIME ZONE 'UTC' n),
rng AS (SELECT CASE (SELECT u FROM u)
            WHEN 'day'   THEN date_trunc('day', (SELECT n FROM nowu)) - interval '29 days'
            WHEN 'week'  THEN date_trunc('week', (SELECT n FROM nowu)) - interval '25 weeks'
            ELSE date_trunc('month', (SELECT min(ts) FROM me_mugs) AT TIME ZONE 'UTC') END a,
        date_trunc((SELECT u FROM u), (SELECT n FROM nowu)) b),
g AS (SELECT generate_series((SELECT a FROM rng), (SELECT b FROM rng), ('1 ' || (SELECT u FROM u))::interval) t),
m AS (SELECT date_trunc((SELECT u FROM u), ts AT TIME ZONE 'UTC') t, money, abroad FROM me_mugs_loc
      WHERE ts AT TIME ZONE 'UTC' >= (SELECT a FROM rng))
SELECT COALESCE(jsonb_agg(jsonb_build_object('t', g.t AT TIME ZONE 'UTC', 'n', COALESCE(x.n, 0), 'money', COALESCE(x.money, 0),
        'torn', COALESCE(x.torn, 0), 'abroad', COALESCE(x.abroad, 0)) ORDER BY g.t), '[]')
FROM g LEFT JOIN (SELECT t, count(*) n, sum(money) money, sum(money) FILTER (WHERE NOT abroad) torn, sum(money) FILTER (WHERE abroad) abroad
                  FROM m GROUP BY t) x ON x.t = g.t;
$function$;
