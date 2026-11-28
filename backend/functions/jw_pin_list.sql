CREATE OR REPLACE FUNCTION public.jw_pin_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pn.player_id, 'name', COALESCE(p.name, pn.label), 'loc', p.loc, 'cc', p.cc,
        'status', p.description, 'since', p.since, 'last_seen', p.last_seen,
        'mine', (SELECT jsonb_build_object('n', count(*), 'total', sum(mm.money)) FROM me_mugs mm WHERE mm.defender = pn.player_id HAVING count(*) > 0))
        ORDER BY CASE p.loc WHEN 'here' THEN 0 WHEN 'inbound' THEN 1 WHEN 'returning' THEN 2 ELSE 3 END, lower(COALESCE(p.name, pn.label))), '[]')
    FROM jw_pins pn LEFT JOIN jw_players p USING (player_id)
$function$;
