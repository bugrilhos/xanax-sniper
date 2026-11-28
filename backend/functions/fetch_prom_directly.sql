CREATE OR REPLACE FUNCTION public.fetch_prom_directly()
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
    response_json jsonb;
    status_code integer;
    last_stock int;
    last_time timestamptz;
    new_update_time bigint;
    cnt RECORD;
    stk RECORD;
BEGIN
    SELECT content::jsonb, status INTO response_json, status_code
    FROM http_get('https://api.prombot.co.uk/api/travel');

    IF status_code != 200 THEN RAISE EXCEPTION 'API error: %', status_code; END IF;

    FOR cnt IN SELECT * FROM jsonb_each(response_json->'stocks') LOOP
        IF cnt.key NOT IN ('uni', 'jap', 'can', 'haw', 'arg', 'sou') THEN CONTINUE; END IF;

        new_update_time := (cnt.value->>'update')::bigint;

        FOR stk IN SELECT * FROM jsonb_array_elements(cnt.value->'stocks') LOOP
            -- Updated with correct Shark Fin (1485) and Meteorite (1488) IDs
            IF (stk.value->>'id')::int NOT IN (206, 1485, 1488) THEN CONTINUE; END IF;

            SELECT quantity, created_at INTO last_stock, last_time
            FROM public.prom_stock_history
            WHERE country_code = cnt.key AND item_id = (stk.value->>'id')::int
            ORDER BY created_at DESC LIMIT 1;

            INSERT INTO public.prom_stock_history 
                (country_code, item_id, item_name, quantity, cost, prom_update_time)
            VALUES (
                cnt.key,
                (stk.value->>'id')::int,
                (stk.value->>'name'),
                (stk.value->>'quantity')::int,
                (stk.value->>'cost')::bigint,
                new_update_time
            )
            ON CONFLICT (country_code, item_id, prom_update_time) DO NOTHING;

            -- Restock Log Trigger
            IF FOUND AND last_stock IS NOT NULL AND (stk.value->>'quantity')::int > (last_stock + 10) THEN
                INSERT INTO public.prom_restock_logs 
                    (country_code, item_id, item_name, restock_amount, time_since_last_restock)
                VALUES (
                    cnt.key,
                    (stk.value->>'id')::int,
                    (stk.value->>'name'),
                    (stk.value->>'quantity')::int - last_stock,
                    now() - last_time
                );
            END IF;

        END LOOP;
    END LOOP;
END;
$function$;
