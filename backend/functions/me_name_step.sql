CREATE OR REPLACE FUNCTION public.me_name_step(p_max integer DEFAULT 20)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; j jsonb; n int := 0;
BEGIN
    -- known to Japan Watch: free
    INSERT INTO me_names (player_id, name)
    SELECT DISTINCT m.defender, p.name FROM me_mugs m JOIN jw_players p ON p.player_id = m.defender
    WHERE p.name IS NOT NULL AND NOT EXISTS (SELECT 1 FROM me_names x WHERE x.player_id = m.defender)
    ON CONFLICT DO NOTHING;
    -- the rest: newest mugs first, through the friend-key pool
    FOR r IN SELECT m.defender, max(m.ts) last FROM me_mugs m
             WHERE m.defender IS NOT NULL AND NOT EXISTS (SELECT 1 FROM me_names x WHERE x.player_id = m.defender)
             GROUP BY m.defender ORDER BY last DESC LIMIT p_max LOOP
        j := jw_call('https://api.torn.com/user/' || r.defender || '?selections=basic');
        CONTINUE WHEN j IS NULL OR j ->> 'name' IS NULL;
        INSERT INTO me_names VALUES (r.defender, j ->> 'name', now()) ON CONFLICT (player_id) DO UPDATE SET name = EXCLUDED.name, at = now();
        n := n + 1;
    END LOOP;
    RETURN n;
END $function$;
