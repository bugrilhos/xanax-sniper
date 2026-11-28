CREATE OR REPLACE FUNCTION public.trg_update_radar()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    prev_qty int;
    drop_thresh int;
BEGIN
    IF NEW.country_code = 'haw' THEN drop_thresh := 25; ELSE drop_thresh := 100; END IF;

    SELECT quantity INTO prev_qty
    FROM public.prom_stock_history
    WHERE country_code = NEW.country_code AND item_id = NEW.item_id AND created_at < NEW.created_at
    ORDER BY created_at DESC LIMIT 1;

    IF prev_qty IS NOT NULL THEN
        IF NEW.quantity <= 5 AND prev_qty > 5 THEN
            -- Ignore blips: only a real drop since the last empty can start a new empty
            UPDATE public.prom_country_radar SET last_emptied_at = NEW.created_at
            WHERE country_code = NEW.country_code
              AND (last_emptied_at IS NULL OR last_dropped_at > last_emptied_at);
        END IF;
        IF NEW.quantity >= prev_qty + drop_thresh THEN
            UPDATE public.prom_country_radar SET last_dropped_at = NEW.created_at
            WHERE country_code = NEW.country_code;
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;
