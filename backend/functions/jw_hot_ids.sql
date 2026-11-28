CREATE OR REPLACE FUNCTION public.jw_hot_ids()
 RETURNS integer[]
 LANGUAGE sql
 STABLE
AS $function$
    SELECT COALESCE(array_agg(faction_id ORDER BY pr, sc DESC), '{}') FROM (
        SELECT DISTINCT ON (faction_id) faction_id, pr, sc FROM (
            (SELECT DISTINCT p.faction_id, 0 pr, 1e9::real sc FROM public.jw_pins pn JOIN public.jw_players p USING (player_id) WHERE p.faction_id > 0)
            UNION ALL
            (SELECT faction_id, 1 pr, score sc FROM public.jw_factions WHERE score >= 0.5 ORDER BY score DESC
                LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n'), 25))
            UNION ALL
            (SELECT faction_id, 2, score_uni FROM public.jw_factions WHERE score_uni >= 0.5 ORDER BY score_uni DESC
                LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n_uni'), 10))
            UNION ALL
            (SELECT faction_id, 3, score_sou FROM public.jw_factions WHERE score_sou >= 0.5 ORDER BY score_sou DESC
                LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n_sou'), 10))) u
        ORDER BY faction_id, pr) h
$function$;
