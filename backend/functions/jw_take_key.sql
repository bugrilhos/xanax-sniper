CREATE OR REPLACE FUNCTION public.jw_take_key()
 RETURNS jw_keys
 LANGUAGE plpgsql
AS $function$
DECLARE r public.jw_keys;
BEGIN
    -- new minute: reset counters; a throttled key that's been clean for 24h goes back to its max
    UPDATE public.jw_keys SET minute_start = date_trunc('minute', now()), minute_calls = 0,
        calls_per_min = CASE WHEN calls_per_min < cpm_max AND (rl_last IS NULL OR rl_last < now() - interval '24 hours')
                             THEN cpm_max ELSE calls_per_min END
    WHERE minute_start IS DISTINCT FROM date_trunc('minute', now());

    SELECT * INTO r FROM public.jw_keys
    WHERE active AND (backoff_until IS NULL OR backoff_until < now()) AND minute_calls < calls_per_min
    ORDER BY minute_calls::real / calls_per_min, id
    LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;

    UPDATE public.jw_keys SET minute_calls = minute_calls + 1, total_calls = total_calls + 1 WHERE id = r.id;
    RETURN r;
END $function$;
