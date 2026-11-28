CREATE OR REPLACE FUNCTION public.jw_la_step()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; j jsonb; n int := 0; f text; cc text; nowt timestamptz := date_trunc('minute', now()); t0 timestamptz := clock_timestamp();
        hot int[] := jw_hot_ids();
BEGIN
    f := (SELECT v FROM jw_meta WHERE k = 'focus_cc');
    cc := CASE WHEN f IS NOT NULL AND split_part(f, '|', 2)::timestamptz > now() - interval '3 hours' THEN split_part(f, '|', 1) ELSE 'jap' END;
    FOR r IN SELECT player_id, faction_id FROM jw_players
             WHERE loc = 'here' AND jw_players.cc = jw_la_step.cc AND last_seen > now() - interval '3 hours'
               AND NOT (COALESCE(faction_id, 0) = ANY (hot))
               AND (last_seen < now() - interval '5 minutes')
             ORDER BY last_seen LIMIT 12 LOOP
        EXIT WHEN clock_timestamp() - t0 > interval '6 seconds';
        j := jw_call('https://api.torn.com/user/' || r.player_id || '?selections=profile');
        CONTINUE WHEN j IS NULL OR NOT (j ? 'status');
        PERFORM jw_ingest(COALESCE(NULLIF((j -> 'faction' ->> 'faction_id')::int, 0), 0), jsonb_build_array(jsonb_build_object(
            'id', r.player_id, 'name', j ->> 'name', 'level', (j ->> 'level')::int, 'last_action', j -> 'last_action',
            'status', jsonb_build_object('description', j -> 'status' ->> 'description', 'details', j -> 'status' ->> 'details',
                                         'plane_image_type', j -> 'status' ->> 'plane_image_type'))), nowt);
        UPDATE jw_players SET last_seen = nowt WHERE player_id = r.player_id;
        n := n + 1;
    END LOOP;
    RETURN n;
END $function$;
