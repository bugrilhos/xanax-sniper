CREATE OR REPLACE FUNCTION public.jw_durs(p_cc text, p_plane text, p_biz boolean)
 RETURNS integer[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
    WITH f AS (SELECT CASE p_cc WHEN 'uni' THEN 159.0 / 225 WHEN 'sou' THEN 297.0 / 225 ELSE 1.0 END f)
    SELECT ARRAY(SELECT round(v * f)::int FROM f, unnest(CASE
        WHEN p_plane = 'private_jet' THEN ARRAY[6600]
        WHEN p_plane = 'airliner' AND p_biz THEN ARRAY[3900]
        WHEN p_plane = 'airliner' THEN ARRAY[3900, 12660]
        ELSE ARRAY[8940] END) v)
$function$;
