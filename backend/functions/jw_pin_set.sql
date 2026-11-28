CREATE OR REPLACE FUNCTION public.jw_pin_set(p_ids integer[], p_on boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    IF p_on THEN
        INSERT INTO jw_pins (player_id) SELECT DISTINCT x FROM unnest(p_ids) x WHERE x > 0 AND (SELECT count(*) FROM jw_pins) < 200
        ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM jw_pins WHERE player_id = ANY (p_ids);
    END IF;
    RETURN (SELECT count(*) FROM jw_pins);
END $function$;
