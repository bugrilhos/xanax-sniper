CREATE OR REPLACE FUNCTION public.process_torn_purchases()
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
    latest_response record;
    e record;
BEGIN
    SELECT * INTO latest_response
    FROM net._http_response
    WHERE status_code = 200 AND content::text LIKE '%"log":%'
    ORDER BY created DESC LIMIT 1;
    IF latest_response.content IS NULL THEN RETURN; END IF;

    FOR e IN SELECT key, value FROM jsonb_each((latest_response.content)::jsonb -> 'log')
             WHERE (value ->> 'log')::int = 4201
    LOOP
        PERFORM public.ingest_purchase_log_entry(e.key, e.value);
    END LOOP;
END;
$function$;
