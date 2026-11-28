-- Pinned players (your list of Japan regulars): always tracked every minute
CREATE TABLE IF NOT EXISTS public.jw_pins (player_id int PRIMARY KEY, label text, added_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.jw_pins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.jw_hot_ids()
 RETURNS int[] LANGUAGE sql STABLE AS $$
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
$$;

-- pins we don't know yet, factionless pins, or pins missing from their faction's list for 40+ min (left it?): one profile call each
CREATE OR REPLACE FUNCTION public.jw_pin_step() RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
        UPDATE jw_pins SET label = COALESCE(label, j ->> 'name') WHERE player_id = r.player_id;
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.jw_pin_step() FROM PUBLIC, anon, authenticated;

-- add / remove pins from the script (capped at 200)
CREATE OR REPLACE FUNCTION public.jw_pin_set(p_ids int[], p_on boolean DEFAULT true) RETURNS int
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
    IF p_on THEN
        INSERT INTO jw_pins (player_id) SELECT DISTINCT unnest(p_ids) WHERE (SELECT count(*) FROM jw_pins) < 200
        ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM jw_pins WHERE player_id = ANY (p_ids);
    END IF;
    RETURN (SELECT count(*) FROM jw_pins);
END $$;
CREATE OR REPLACE FUNCTION public.jw_pin_list() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', pn.player_id, 'name', COALESCE(p.name, pn.label), 'loc', p.loc, 'cc', p.cc,
        'status', p.description, 'last_seen', p.last_seen) ORDER BY lower(COALESCE(p.name, pn.label))), '[]')
    FROM jw_pins pn LEFT JOIN jw_players p USING (player_id)
$$;
GRANT EXECUTE ON FUNCTION public.jw_pin_set(int[], boolean), public.jw_pin_list() TO anon, authenticated;

INSERT INTO public.jw_pins (player_id) VALUES
 (3866430),(4165131),(2447907),(4047071),(3512302),(2423671),(4367405),(3905368),(2153534),(4480659),(4290573),(4330723),(4604448),(3426361),(3677963),(4378970),(2397090),(2687363),(497312),(3442338),(3934598),(3208499),(4596881),(4384416),(3724225),(4597020),(3838787),(3889522),(4558288),(4035016),(2389738),(3308050),(4017477),(4467983),(4261196),(2875236),(3798599)
ON CONFLICT DO NOTHING;
