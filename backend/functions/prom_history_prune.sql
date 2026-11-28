CREATE OR REPLACE FUNCTION public.prom_history_prune(p_table regclass DEFAULT 'prom_stock_history'::regclass, p_keep interval DEFAULT '30 days'::interval)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE n bigint;
BEGIN
    EXECUTE format($q$
        WITH s AS MATERIALIZED (
            SELECT id, created_at, quantity q,
                   lag(quantity) OVER w pq, lead(quantity) OVER w nq,
                   row_number() OVER (PARTITION BY country_code, item_id, date_trunc('hour', created_at) ORDER BY created_at) hr
            FROM %1$s
            WHERE created_at < now() - $1 + interval '1 day'      -- a day past the cutoff so its neighbours are seen
            WINDOW w AS (PARTITION BY country_code, item_id ORDER BY created_at))
        DELETE FROM %1$s t USING s
        WHERE t.id = s.id AND s.created_at < now() - $1
          AND s.hr > 1 AND s.pq IS NOT NULL AND s.nq IS NOT NULL
          AND s.q <= s.pq AND s.nq <= s.q                        -- not a restock, not the reading just before one
          AND NOT (s.q <= 5 AND s.pq > 5) AND NOT (s.q = 0 AND s.pq <> 0)   -- not the shelf emptying
    $q$, p_table) USING p_keep;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $function$;
