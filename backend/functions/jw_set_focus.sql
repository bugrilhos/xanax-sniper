CREATE OR REPLACE FUNCTION public.jw_set_focus(p_country text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
    INSERT INTO jw_meta VALUES ('focus_cc', CASE WHEN p_country IN ('jap', 'uni', 'sou') THEN p_country ELSE 'jap' END || '|' || now()::text)
    ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
$function$;
