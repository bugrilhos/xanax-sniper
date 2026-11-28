CREATE OR REPLACE FUNCTION public.me_mug_sync_all()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r text;
BEGIN
    r := me_mug_sync();
    BEGIN PERFORM me_name_step(20); EXCEPTION WHEN OTHERS THEN NULL; END;
    RETURN r;
END $function$;
