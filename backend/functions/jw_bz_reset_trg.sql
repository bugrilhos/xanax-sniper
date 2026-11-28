CREATE OR REPLACE FUNCTION public.jw_bz_reset_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    IF NEW.from_loc IN ('other', 'returning') AND NEW.to_loc IN ('inbound', 'here') THEN
        UPDATE jw_players SET bz = NULL, bz_at = NULL, bz_try = NULL WHERE player_id = NEW.player_id;
    END IF;
    RETURN NULL;
END $function$;
