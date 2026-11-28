CREATE OR REPLACE FUNCTION public.jw_pin_step()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; j jsonb; fid int; n int := 0; nowt timestamptz := date_trunc('minute', now());
BEGIN
    FOR r IN SELECT pn.player_id FROM jw_pins pn LEFT JOIN jw_players p USING (player_id)
             WHERE p.player_id IS NULL OR COALESCE(p.faction_id, 0) = 0 OR p.last_seen < now() - interval '40 minutes'
             ORDER BY p.last_seen NULLS FIRST LIMIT 30 LOOP
        j := jw_call('https://api.torn.com/user/' || r.player_id || '?selections=profile');
        CONTINUE WHEN j IS NULL OR NOT (j ? 'status');
        fid := NULLIF((j -> 'faction' ->> 'faction_id')::int, 0);
        IF NOT EXISTS (SELECT 1 FROM jw_players WHERE player_id = r.player_id) THEN
            INSERT INTO jw_players (player_id, faction_id, loc, description, since, last_seen, name, level,
                visits, hosp_visits, self_hosp_visits, cur_visit_hosp, cur_visit_self)
            VALUES (r.player_id, COALESCE(fid, 0), 'other', j -> 'status' ->> 'description', nowt, nowt, j ->> 'name', (j ->> 'level')::int,
                0, 0, 0, false, false);
        END IF;
        PERFORM jw_ingest(COALESCE(fid, 0), jsonb_build_array(jsonb_build_object(
            'id', r.player_id, 'name', j ->> 'name', 'level', (j ->> 'level')::int,
            'status', jsonb_build_object('description', j -> 'status' ->> 'description', 'details', j -> 'status' ->> 'details',
                                         'plane_image_type', j -> 'status' ->> 'plane_image_type'))), nowt);
        -- the ingest skips unchanged Torn rows; mark this one as seen so it isn't re-checked every minute
        UPDATE jw_players SET last_seen = nowt, faction_id = COALESCE(fid, 0) WHERE player_id = r.player_id;
        UPDATE jw_pins SET label = j ->> 'name' WHERE player_id = r.player_id;
        n := n + 1;
    END LOOP;
    RETURN n;
END $function$;
