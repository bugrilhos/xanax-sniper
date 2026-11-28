CREATE OR REPLACE FUNCTION public.jw_call(p_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE k public.jw_keys; st int; body text; j jsonb; code int;
BEGIN
    k := public.jw_take_key();
    IF k.id IS NULL THEN RETURN NULL; END IF;
    BEGIN
        PERFORM http_set_curlopt('CURLOPT_TIMEOUT_MS', '6000');
        SELECT status, content INTO st, body
        FROM http_get(p_url || CASE WHEN p_url LIKE '%?%' THEN '&' ELSE '?' END || 'key=' || k.api_key || '&comment=japanwatch');
        j := body::jsonb;
    EXCEPTION WHEN OTHERS THEN
        UPDATE public.jw_keys SET last_error = 'http: ' || left(SQLERRM, 200), last_error_at = now() WHERE id = k.id;
        RETURN NULL;
    END;
    IF st <> 200 OR j IS NULL THEN
        UPDATE public.jw_keys SET last_error = 'status ' || st, last_error_at = now() WHERE id = k.id;
        RETURN NULL;
    END IF;
    IF j ? 'error' THEN
        code := (j -> 'error' ->> 'code')::int;
        UPDATE public.jw_keys SET
            last_error = code || ': ' || (j -> 'error' ->> 'error'), last_error_at = now(),
            -- 2 bad key, 10 owner in fed jail, 13 owner inactive, 16 access too low, 18 key paused: stop using it
            active = CASE WHEN code IN (2, 10, 13, 16, 18) THEN false ELSE active END,
            backoff_until = CASE WHEN code IN (5, 8, 9, 14, 17) THEN now() + interval '2 minutes' ELSE backoff_until END,
            -- 5 = too many requests (the owner's own tools + ours over Torn's 100/min): count them per hour
            rl_hits  = CASE WHEN code <> 5 THEN rl_hits WHEN rl_since > now() - interval '1 hour' THEN rl_hits + 1 ELSE 1 END,
            rl_since = CASE WHEN code <> 5 THEN rl_since WHEN rl_since > now() - interval '1 hour' THEN rl_since ELSE now() END,
            rl_last  = CASE WHEN code = 5 THEN now() ELSE rl_last END,
            calls_per_min = CASE WHEN code = 5 AND rl_since > now() - interval '1 hour' AND rl_hits + 1 >= 3
                                 THEN LEAST(calls_per_min, 30) ELSE calls_per_min END
        WHERE id = k.id;
        RETURN NULL;
    END IF;
    RETURN j;
END $function$;
