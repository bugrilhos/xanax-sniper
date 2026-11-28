CREATE OR REPLACE FUNCTION public.jw_ingest(p_faction integer, p_members jsonb, p_now timestamptz)
 RETURNS int[]
 LANGUAGE plpgsql
AS $function$
DECLARE m jsonb; pid int; d text; det text; nloc text; ncc text; pl text; nm text; lv int; hosp boolean; selfh boolean;
        mugd boolean; newmug boolean; mby text; found_old boolean; las text; lat timestamptz;
        old public.jw_players; cnt int[] := ARRAY[0, 0, 0];
BEGIN
    FOR m IN SELECT jsonb_array_elements(p_members) LOOP
        pid := (m ->> 'id')::int;
        d   := m -> 'status' ->> 'description';
        det := NULLIF(m -> 'status' ->> 'details', '');
        pl  := m -> 'status' ->> 'plane_image_type';
        nm  := m ->> 'name';
        lv  := (m ->> 'level')::int;
        las := m -> 'last_action' ->> 'status';
        lat := to_timestamp(NULLIF(m -> 'last_action' ->> 'timestamp', '')::bigint);
        SELECT w.loc, w.cc INTO nloc, ncc FROM public.jw_where(d) w;

        SELECT * INTO old FROM public.jw_players WHERE player_id = pid;
        found_old := FOUND;
        IF nloc = 'hosp?' THEN
            -- unknown hospital wording: if they were in one of our countries, they're in its hospital
            IF found_old AND old.loc = 'here' THEN nloc := 'here'; ncc := old.cc;
                INSERT INTO public.jw_meta VALUES ('unk_hosp', d) ON CONFLICT (k) DO NOTHING;
            ELSE nloc := 'other'; ncc := NULL; END IF;
        END IF;

        hosp := nloc = 'here' AND d ILIKE '%hospital%';
        -- "by <name>" = someone put them there; anything else (Ipecac, wrong blood bag, "Lost to") is their own doing
        selfh := hosp AND COALESCE(det, '') !~* '\mby\M';
        mugd  := hosp AND COALESCE(det, '') ILIKE 'Mugged by%';
        mby   := CASE WHEN mugd THEN substring(det FROM '(?i)^Mugged by\s+(.*)$') END;
        IF ncc = 'jap' THEN cnt[1] := cnt[1] + 1; ELSIF ncc = 'uni' THEN cnt[2] := cnt[2] + 1; ELSIF ncc = 'sou' THEN cnt[3] := cnt[3] + 1; END IF;

        IF NOT found_old THEN
            IF nloc <> 'other' THEN
                INSERT INTO public.jw_players (player_id, faction_id, loc, cc, description, plane, since, last_seen, name, level,
                    visits, hosp_visits, self_hosp_visits, cur_visit_hosp, cur_visit_self, last_hosp_details, last_hosp_at,
                    cur_mugs, cur_mug_at, cur_mug_by, la_status, la_ts)
                VALUES (pid, p_faction, nloc, ncc, d, pl, p_now, p_now, nm, lv,
                    CASE WHEN nloc = 'here' THEN 1 ELSE 0 END, CASE WHEN hosp THEN 1 ELSE 0 END, CASE WHEN selfh THEN 1 ELSE 0 END,
                    hosp, selfh, CASE WHEN hosp THEN det END, CASE WHEN hosp THEN p_now END,
                    CASE WHEN mugd THEN 1 ELSE 0 END, CASE WHEN mugd THEN p_now END, mby, las, lat);
            END IF;
            CONTINUE;
        END IF;

        IF old.loc <> nloc OR old.cc IS DISTINCT FROM ncc THEN
            INSERT INTO public.jw_transitions (at, prev_seen, player_id, faction_id, from_loc, to_loc, plane, from_cc, to_cc)
            VALUES (p_now, old.last_seen, pid, p_faction, old.loc, nloc, pl, old.cc, ncc);
            IF old.loc = 'here' THEN   -- a stay abroad just ended
                INSERT INTO public.jw_stays (player_id, faction_id, arrived_at, left_at, prev_seen, hosp, self_hosp, hosp_details, cc)
                VALUES (pid, p_faction, old.since, p_now, old.last_seen, old.cur_visit_hosp, old.cur_visit_self,
                        CASE WHEN old.cur_visit_hosp THEN old.last_hosp_details END, old.cc);
            END IF;
            UPDATE public.jw_players SET loc = nloc, cc = ncc, description = d, plane = pl, faction_id = p_faction, since = p_now, last_seen = p_now,
                name = nm, level = lv,
                visits = visits + CASE WHEN nloc = 'here' THEN 1 ELSE 0 END,
                hosp_visits = hosp_visits + CASE WHEN hosp THEN 1 ELSE 0 END,
                self_hosp_visits = self_hosp_visits + CASE WHEN selfh THEN 1 ELSE 0 END,
                cur_visit_hosp = hosp, cur_visit_self = selfh,
                last_hosp_details = CASE WHEN hosp THEN det ELSE last_hosp_details END,
                last_hosp_at = CASE WHEN hosp THEN p_now ELSE last_hosp_at END,
                cur_mugs = CASE WHEN mugd THEN 1 ELSE 0 END,   -- new stay: mug count starts over
                cur_mug_at = CASE WHEN mugd THEN p_now END,
                cur_mug_by = mby,
                la_status = COALESCE(las, la_status), la_ts = COALESCE(lat, la_ts)
            WHERE player_id = pid;
        ELSE
            -- still in Torn (or anywhere we don't track), same faction, seen in the last 30 min: nothing worth writing.
            -- Skipping these is most of the per-minute write load (every member of every scanned faction).
            IF nloc = 'other' AND old.last_seen > p_now - interval '30 minutes' AND old.faction_id IS NOT DISTINCT FROM p_faction THEN
                CONTINUE;
            END IF;
            -- a mug is new unless we already saw them in hospital for this exact same mug
            newmug := mugd AND NOT (COALESCE(old.description, '') ILIKE '%hospital%'
                                    AND old.last_hosp_details IS NOT DISTINCT FROM det);
            UPDATE public.jw_players SET description = d, plane = pl, faction_id = p_faction, last_seen = p_now,
                name = nm, level = lv,
                visits = visits + CASE WHEN nloc = 'here' AND visits = 0 THEN 1 ELSE 0 END,
                hosp_visits = hosp_visits + CASE WHEN hosp AND NOT cur_visit_hosp THEN 1 ELSE 0 END,
                self_hosp_visits = self_hosp_visits + CASE WHEN selfh AND NOT cur_visit_self THEN 1 ELSE 0 END,
                cur_visit_hosp = cur_visit_hosp OR hosp, cur_visit_self = cur_visit_self OR selfh,
                last_hosp_details = CASE WHEN hosp THEN det ELSE last_hosp_details END,
                last_hosp_at = CASE WHEN hosp THEN p_now ELSE last_hosp_at END,
                cur_mugs = cur_mugs + CASE WHEN newmug THEN 1 ELSE 0 END,
                cur_mug_at = CASE WHEN newmug THEN p_now ELSE cur_mug_at END,
                cur_mug_by = CASE WHEN newmug THEN mby ELSE cur_mug_by END,
                la_status = COALESCE(las, la_status), la_ts = COALESCE(lat, la_ts)
            WHERE player_id = pid;
        END IF;
    END LOOP;
    RETURN cnt;
END $function$;