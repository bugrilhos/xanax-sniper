CREATE OR REPLACE FUNCTION public.jw_where(d text, OUT loc text, OUT cc text)
 RETURNS record
 LANGUAGE sql
 IMMUTABLE
AS $function$
    WITH x AS (SELECT COALESCE(d, '') d,
        CASE WHEN d ~* '(Japan|Japanese)' THEN 'jap'
             WHEN d ~* '(United Kingdom|British)' THEN 'uni'
             WHEN d ~* '(South Africa)' THEN 'sou' END c)
    SELECT CASE
        WHEN x.c IS NOT NULL AND x.d ~* '^In (Japan|United Kingdom|South Africa)\M' THEN 'here'
        WHEN x.c IS NOT NULL AND x.d ~* '^In an? .*hospital' THEN 'here'
        WHEN x.c IS NOT NULL AND x.d ~* '^(Traveling from (Japan|United Kingdom|South Africa) to|Returning to Torn from)' THEN 'returning'
        WHEN x.c IS NOT NULL AND x.d ~* '^Traveling (from Torn )?to ' THEN 'inbound'
        WHEN x.c IS NULL AND x.d ~* '^In an? \S.*hospital' THEN 'hosp?'
        ELSE 'other' END,
        CASE WHEN x.c IS NOT NULL AND x.d ~* '^(In |Traveling|Returning)' THEN x.c END
    FROM x
$function$;
