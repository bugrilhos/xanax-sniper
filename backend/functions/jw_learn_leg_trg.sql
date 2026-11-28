CREATE OR REPLACE FUNCTION public.jw_learn_leg_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.from_loc = 'inbound' AND NEW.to_loc = 'here' AND NEW.from_cc = NEW.to_cc THEN
    PERFORM jw_learn_leg(NEW.player_id, NEW.at, NEW.prev_seen, NEW.to_cc);
  END IF;
  RETURN NULL;
END $function$;
