CREATE OR REPLACE FUNCTION public.jw_pin_only_ids()
 RETURNS integer[]
 LANGUAGE sql
 STABLE
AS $function$
    SELECT COALESCE(array_agg(DISTINCT p.faction_id), '{}') FROM public.jw_pins pn JOIN public.jw_players p USING (player_id)
    WHERE p.faction_id > 0
      AND p.faction_id NOT IN (
        (SELECT faction_id FROM public.jw_factions WHERE score >= 0.5 ORDER BY score DESC
            LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n'), 25))
        UNION ALL
        (SELECT faction_id FROM public.jw_factions WHERE score_uni >= 0.5 ORDER BY score_uni DESC
            LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n_uni'), 10))
        UNION ALL
        (SELECT faction_id FROM public.jw_factions WHERE score_sou >= 0.5 ORDER BY score_sou DESC
            LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n_sou'), 10)))
$function$;
