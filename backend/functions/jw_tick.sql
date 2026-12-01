CREATE OR REPLACE FUNCTION public.jw_tick()
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
    t0 timestamptz := clock_timestamp();
    nowt timestamptz := date_trunc('minute', now());
    f record; j jsonb; e jsonb; off int; pages int := 0;
    hot int := 0; disc int := 0; fails int := 0; calls0 bigint; hot_ids int[]; pin_only int[];
BEGIN
    IF NOT pg_try_advisory_xact_lock(424242) THEN RETURN; END IF;
    SELECT COALESCE(sum(total_calls), 0) INTO calls0 FROM public.jw_keys;

    -- 1. Faction list from the hall of fame, 2 pages per tick, refreshed weekly
    off := COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hof_offset'), 0);
    IF off >= 0 THEN
        WHILE pages < 2 LOOP
            j := public.jw_call('https://api.torn.com/v2/torn/factionhof?cat=rank&limit=100&offset=' || off);
            EXIT WHEN j IS NULL;
            FOR e IN SELECT jsonb_array_elements(j -> 'factionhof') LOOP
                INSERT INTO public.jw_factions (faction_id, name, members)
                VALUES ((e ->> 'id')::int, e ->> 'name', (e ->> 'members')::int)
                ON CONFLICT (faction_id) DO UPDATE SET name = EXCLUDED.name, members = EXCLUDED.members;
            END LOOP;
            pages := pages + 1;
            IF jsonb_array_length(COALESCE(j -> 'factionhof', '[]')) < 100 OR off >= 9900 THEN
                off := -1;
                INSERT INTO public.jw_meta VALUES ('hof_done_at', now()::text) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
                EXIT;
            END IF;
            off := off + 100;
        END LOOP;
        INSERT INTO public.jw_meta VALUES ('hof_offset', off::text) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
    ELSIF (SELECT v::timestamptz FROM public.jw_meta WHERE k = 'hof_done_at') < now() - interval '7 days' THEN
        INSERT INTO public.jw_meta VALUES ('hof_offset', '0') ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v;
    END IF;

    -- 1b. Pinned players: make sure each one's faction is known (it then joins the every-minute list);
    --     factionless pins are checked one by one
    BEGIN PERFORM public.jw_pin_step(); EXCEPTION WHEN OTHERS THEN NULL; END;

    -- 2. Hot set: pinned players' factions + factions where Japan / UK / South Africa runners keep turning up, every minute
    hot_ids := public.jw_hot_ids();
    pin_only := public.jw_pin_only_ids();
    FOR f IN SELECT unnest(hot_ids) AS fid LOOP
        EXIT WHEN clock_timestamp() - t0 > interval '40 seconds';
        -- pin-only factions: every 3rd minute, a third of them each minute (by faction id)
        CONTINUE WHEN f.fid = ANY (pin_only) AND f.fid % 3 <> extract(minute FROM nowt)::int % 3;
        IF public.jw_scan_faction(f.fid, nowt) THEN hot := hot + 1; fails := 0; ELSE fails := fails + 1; EXIT WHEN fails >= 3; END IF;
    END LOOP;

    -- 2a. Bazaar open/closed for players flying out / abroad, once per trip
    BEGIN PERFORM public.jw_bazaar_step(); EXCEPTION WHEN OTHERS THEN NULL; END;

    -- 2c. Last action + status for players in your country whose faction is checked rarely (every 5 min each)
    BEGIN PERFORM public.jw_la_step(); EXCEPTION WHEN OTHERS THEN NULL; END;

    -- 2b. Job lookups (weekly sweep Sunday 23:00 TCT, new regulars in between)
    BEGIN PERFORM public.jw_job_step(); EXCEPTION WHEN OTHERS THEN NULL; END;

    -- 3. Discovery with leftover budget: never-scanned first, then stalest (5+ members only)
    LOOP
        EXIT WHEN clock_timestamp() - t0 > interval '45 seconds';
        SELECT faction_id INTO f FROM public.jw_factions
        WHERE (members >= 5 OR last_scanned IS NULL OR last_japan_at IS NOT NULL OR last_scanned < now() - interval '7 days') AND NOT (faction_id = ANY (hot_ids))
        ORDER BY last_scanned NULLS FIRST LIMIT 1;
        EXIT WHEN NOT FOUND;
        EXIT WHEN NOT public.jw_scan_faction(f.faction_id, nowt);
        disc := disc + 1;
    END LOOP;

    -- 4. Minute snapshot of the hot set: Japan (old table, + tick stats) and per country
    INSERT INTO public.jw_minutes
    SELECT nowt,
        count(*) FILTER (WHERE p.loc = 'here' AND p.cc = 'jap'),
        count(*) FILTER (WHERE p.loc = 'inbound' AND p.cc = 'jap'),
        count(*) FILTER (WHERE p.loc = 'returning' AND p.cc = 'jap'),
        (SELECT count(*) FROM public.jw_transitions t WHERE t.at = nowt AND t.from_loc = 'here' AND t.from_cc = 'jap' AND t.to_loc = 'returning'
             AND t.faction_id = ANY (hot_ids)),
        (SELECT count(*) FROM public.jw_transitions t WHERE t.at = nowt AND t.from_loc = 'inbound' AND t.to_loc = 'here' AND t.to_cc = 'jap'
             AND t.faction_id = ANY (hot_ids)),
        hot, disc,
        (SELECT COALESCE(sum(total_calls), 0) FROM public.jw_keys) - calls0
    FROM public.jw_players p
    WHERE p.faction_id = ANY (hot_ids) AND p.last_seen = nowt
    ON CONFLICT (at) DO NOTHING;

    INSERT INTO public.jw_minutes_cc
    SELECT nowt, c.cc,
        (SELECT count(*) FROM public.jw_players p WHERE p.faction_id = ANY (hot_ids) AND p.last_seen = nowt AND p.cc = c.cc AND p.loc = 'here'),
        (SELECT count(*) FROM public.jw_players p WHERE p.faction_id = ANY (hot_ids) AND p.last_seen = nowt AND p.cc = c.cc AND p.loc = 'inbound'),
        (SELECT count(*) FROM public.jw_players p WHERE p.faction_id = ANY (hot_ids) AND p.last_seen = nowt AND p.cc = c.cc AND p.loc = 'returning'),
        (SELECT count(*) FROM public.jw_transitions t WHERE t.at = nowt AND t.from_loc = 'here' AND t.from_cc = c.cc AND t.to_loc = 'returning'
             AND t.faction_id = ANY (hot_ids)),
        (SELECT count(*) FROM public.jw_transitions t WHERE t.at = nowt AND t.from_loc = 'inbound' AND t.to_loc = 'here' AND t.to_cc = c.cc
             AND t.faction_id = ANY (hot_ids))
    FROM (VALUES ('jap'), ('uni'), ('sou')) c(cc)
    ON CONFLICT DO NOTHING;
END $function$;
