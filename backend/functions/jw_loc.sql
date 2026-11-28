CREATE OR REPLACE FUNCTION public.jw_loc(d text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
    SELECT CASE
        WHEN d ILIKE 'In Japan%' OR d ILIKE '%Japanese hospital%' THEN 'here'
        WHEN d ILIKE 'Traveling from Japan%' OR d ILIKE 'Returning to Torn from Japan%' THEN 'returning'
        WHEN d ILIKE 'Traveling%to Japan%' THEN 'inbound'      -- Torn's wording: "Traveling from Torn to Japan"
        ELSE 'other' END
$function$;
