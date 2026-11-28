CREATE OR REPLACE FUNCTION public.jw_bazaar_step()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r record; j jsonb; n int := 0; t0 timestamptz := clock_timestamp();
BEGIN
    -- landed first (most recent first), then those in the air (soonest to land first)
    FOR r IN SELECT player_id FROM jw_players
             WHERE bz IS NULL AND loc IN ('here', 'inbound') AND cc IS NOT NULL AND last_seen > now() - interval '10 minutes'
               AND (bz_try IS NULL OR bz_try < now() - interval '5 minutes')
             ORDER BY loc = 'here' DESC, CASE WHEN loc = 'here' THEN -extract(epoch FROM since) ELSE extract(epoch FROM since) END
             LIMIT 25 LOOP
        EXIT WHEN clock_timestamp() - t0 > interval '8 seconds';
        UPDATE jw_players SET bz_try = now() WHERE player_id = r.player_id;
        j := jw_call('https://api.torn.com/user/' || r.player_id || '?selections=bazaar');
        CONTINUE WHEN j IS NULL OR NOT (j ? 'bazaar_exists');
        UPDATE jw_players SET bz_at = now(),
            bz = CASE WHEN NOT (j ->> 'bazaar_exists')::boolean THEN 'none'
                      WHEN (j ->> 'bazaar_is_open')::boolean THEN 'open' ELSE 'closed' END
        WHERE player_id = r.player_id;
        n := n + 1;
    END LOOP;
    RETURN n;
END $function$;
