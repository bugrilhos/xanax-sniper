CREATE OR REPLACE FUNCTION public.me_log_page(p_to bigint, OUT n integer, OUT fresh integer, OUT oldest bigint)
 RETURNS record
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE j jsonb; e jsonb; st int; body text; c int;
BEGIN
    n := 0; fresh := 0; oldest := NULL;
    PERFORM http_set_curlopt('CURLOPT_TIMEOUT_MS', '8000');
    SELECT status, content INTO st, body FROM http_get('https://api.torn.com/v2/user/log?log=8155,6000,6003&limit=100'
        || CASE WHEN p_to IS NOT NULL THEN '&to=' || p_to ELSE '' END || '&comment=mugstats&key=' || me_key());
    IF st <> 200 THEN n := -1; RETURN; END IF;
    j := body::jsonb;
    IF j ? 'error' THEN n := -1; RETURN; END IF;
    FOR e IN SELECT jsonb_array_elements(COALESCE(j -> 'log', '[]')) LOOP
        n := n + 1;
        oldest := LEAST(COALESCE(oldest, (e ->> 'timestamp')::bigint), (e ->> 'timestamp')::bigint);
        IF (e -> 'details' ->> 'id') = '8155' THEN
            INSERT INTO me_mugs VALUES (e ->> 'id', to_timestamp((e ->> 'timestamp')::bigint), (e -> 'data' ->> 'defender')::int,
                COALESCE((e -> 'data' ->> 'money_mugged')::bigint, 0), (e -> 'data' ->> 'anonymous') = '1')
            ON CONFLICT DO NOTHING;
        ELSE
            INSERT INTO me_travel VALUES (e ->> 'id', to_timestamp((e ->> 'timestamp')::bigint),
                CASE WHEN (e -> 'details' ->> 'id') = '6000' THEN 'depart' ELSE 'arrive' END,
                (e -> 'data' ->> 'origin')::int, (e -> 'data' ->> 'destination')::int)
            ON CONFLICT DO NOTHING;
        END IF;
        GET DIAGNOSTICS c = ROW_COUNT; fresh := fresh + c;
    END LOOP;
END $function$;
