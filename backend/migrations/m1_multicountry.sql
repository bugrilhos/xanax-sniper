-- Japan Watch → Japan + UK + South Africa (cc codes match the script: jap / uni / sou)

-- ── schema + backfill (everything tracked so far was Japan) ──
ALTER TABLE public.jw_players ADD COLUMN IF NOT EXISTS cc text,
                              ADD COLUMN IF NOT EXISTS legs jsonb NOT NULL DEFAULT '{}';
UPDATE public.jw_players SET cc = 'jap' WHERE loc <> 'other' AND cc IS NULL;
UPDATE public.jw_players SET legs = jsonb_build_object('jap', jsonb_build_object('p', jp_plane, 's', to_jsonb(jp_legs)))
WHERE COALESCE(array_length(jp_legs, 1), 0) > 0 AND legs = '{}';

ALTER TABLE public.jw_transitions ADD COLUMN IF NOT EXISTS from_cc text, ADD COLUMN IF NOT EXISTS to_cc text;
UPDATE public.jw_transitions SET from_cc = CASE WHEN from_loc <> 'other' THEN 'jap' END,
                                 to_cc   = CASE WHEN to_loc   <> 'other' THEN 'jap' END
WHERE from_cc IS NULL AND to_cc IS NULL;

ALTER TABLE public.jw_stays ADD COLUMN IF NOT EXISTS cc text;
UPDATE public.jw_stays SET cc = 'jap' WHERE cc IS NULL;

ALTER TABLE public.jw_factions ADD COLUMN IF NOT EXISTS score_uni real NOT NULL DEFAULT 0,
                               ADD COLUMN IF NOT EXISTS score_sou real NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS jw_factions_hot_uni ON public.jw_factions (score_uni DESC);
CREATE INDEX IF NOT EXISTS jw_factions_hot_sou ON public.jw_factions (score_sou DESC);

CREATE TABLE IF NOT EXISTS public.jw_minutes_cc (
    at timestamptz NOT NULL, cc text NOT NULL,
    here int, inbound int, leaving int, departures int, arrivals int,
    PRIMARY KEY (cc, at));
ALTER TABLE public.jw_minutes_cc ENABLE ROW LEVEL SECURITY;
INSERT INTO public.jw_minutes_cc SELECT at, 'jap', here, inbound, leaving, departures, arrivals FROM public.jw_minutes
ON CONFLICT DO NOTHING;

INSERT INTO public.jw_meta VALUES ('hot_n_uni', '10'), ('hot_n_sou', '10') ON CONFLICT (k) DO NOTHING;

-- ── where is this player: (loc, cc) from Torn's status description ──
-- 'hosp?' = some foreign hospital whose wording we don't know: the ingest keeps the previous country if they were there
CREATE OR REPLACE FUNCTION public.jw_where(d text, OUT loc text, OUT cc text)
 LANGUAGE sql IMMUTABLE AS $$
    WITH x AS (SELECT COALESCE(d, '') d,
        CASE WHEN d ~* '(Japan|Japanese)' THEN 'jap'
             WHEN d ~* '(United Kingdom|British)' THEN 'uni'
             WHEN d ~* '(South Africa)' THEN 'sou' END c)
    SELECT CASE
        WHEN x.c IS NOT NULL AND x.d ~* '^In (Japan|United Kingdom|South Africa)\M' THEN 'here'
        WHEN x.c IS NOT NULL AND x.d ~* '^In an? .*hospital' THEN 'here'
        WHEN x.c IS NOT NULL AND x.d ~* '^(Traveling from (Japan|United Kingdom|South Africa) to|Returning to Torn from)' THEN 'returning'
        WHEN x.c IS NOT NULL AND x.d ~* '^Traveling (from Torn )?to ' THEN 'inbound'
        WHEN x.c IS NULL AND x.d ~* '^In an? \S.*hospital' THEN 'hosp?'
        ELSE 'other' END,
        CASE WHEN x.c IS NOT NULL AND x.d ~* '^(In |Traveling|Returning)' THEN x.c END
    FROM x
$$;

-- default flight times (s) per country/plane; Japan's are measured, the others scale by Torn's standard times
CREATE OR REPLACE FUNCTION public.jw_durs(p_cc text, p_plane text, p_biz boolean)
 RETURNS int[] LANGUAGE sql IMMUTABLE AS $$
    WITH f AS (SELECT CASE p_cc WHEN 'uni' THEN 159.0 / 225 WHEN 'sou' THEN 297.0 / 225 ELSE 1.0 END f)
    SELECT ARRAY(SELECT round(v * f)::int FROM f, unnest(CASE
        WHEN p_plane = 'private_jet' THEN ARRAY[6600]
        WHEN p_plane = 'airliner' AND p_biz THEN ARRAY[3900]
        WHEN p_plane = 'airliner' THEN ARRAY[3900, 12660]
        ELSE ARRAY[8940] END) v)
$$;

-- factions polled every minute: top Japan + top UK + top South Africa (Japan first)
CREATE OR REPLACE FUNCTION public.jw_hot_ids()
 RETURNS int[] LANGUAGE sql STABLE AS $$
    SELECT COALESCE(array_agg(faction_id ORDER BY pr, sc DESC), '{}') FROM (
        SELECT DISTINCT ON (faction_id) faction_id, pr, sc FROM (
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

-- ── ingest: state = (loc, cc); returns players seen per country [jap, uni, sou] ──
DROP FUNCTION IF EXISTS public.jw_scan_faction(integer, timestamptz);
DROP FUNCTION IF EXISTS public.jw_ingest(integer, jsonb, timestamptz);
CREATE FUNCTION public.jw_ingest(p_faction integer, p_members jsonb, p_now timestamptz)
 RETURNS int[]
 LANGUAGE plpgsql
AS $function$
DECLARE m jsonb; pid int; d text; det text; nloc text; ncc text; pl text; nm text; lv int; hosp boolean; selfh boolean;
        mugd boolean; newmug boolean; mby text; found_old boolean;
        old public.jw_players; cnt int[] := ARRAY[0, 0, 0];
BEGIN
    FOR m IN SELECT jsonb_array_elements(p_members) LOOP
        pid := (m ->> 'id')::int;
        d   := m -> 'status' ->> 'description';
        det := NULLIF(m -> 'status' ->> 'details', '');
        pl  := m -> 'status' ->> 'plane_image_type';
        nm  := m ->> 'name';
        lv  := (m ->> 'level')::int;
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
                    cur_mugs, cur_mug_at, cur_mug_by)
                VALUES (pid, p_faction, nloc, ncc, d, pl, p_now, p_now, nm, lv,
                    CASE WHEN nloc = 'here' THEN 1 ELSE 0 END, CASE WHEN hosp THEN 1 ELSE 0 END, CASE WHEN selfh THEN 1 ELSE 0 END,
                    hosp, selfh, CASE WHEN hosp THEN det END, CASE WHEN hosp THEN p_now END,
                    CASE WHEN mugd THEN 1 ELSE 0 END, CASE WHEN mugd THEN p_now END, mby);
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
                cur_mug_by = mby
            WHERE player_id = pid;
        ELSE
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
                cur_mug_by = CASE WHEN newmug THEN mby ELSE cur_mug_by END
            WHERE player_id = pid;
        END IF;
    END LOOP;
    RETURN cnt;
END $function$;

CREATE FUNCTION public.jw_scan_faction(p_faction integer, p_now timestamptz)
 RETURNS boolean
 LANGUAGE plpgsql
AS $function$
DECLARE j jsonb; c int[];
BEGIN
    j := public.jw_call('https://api.torn.com/v2/faction/' || p_faction || '/members?striptags=true');
    IF j IS NULL THEN RETURN false; END IF;
    c := public.jw_ingest(p_faction, COALESCE(j -> 'members', '[]'::jsonb), p_now);
    UPDATE public.jw_factions SET
        last_scanned = p_now,
        score = score * 0.8 + c[1], score_uni = score_uni * 0.8 + c[2], score_sou = score_sou * 0.8 + c[3],
        last_japan_at = CASE WHEN c[1] + c[2] + c[3] > 0 THEN p_now ELSE last_japan_at END
    WHERE faction_id = p_faction;
    RETURN true;
END $function$;

-- ── learned flight times, per country ──
DROP TRIGGER IF EXISTS jw_learn_leg ON public.jw_transitions;
DROP FUNCTION IF EXISTS public.jw_learn_leg(integer, timestamptz, timestamptz);
CREATE OR REPLACE FUNCTION public.jw_learn_leg(p_player integer, p_at timestamptz, p_prev timestamptz, p_cc text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE d record; secs int; f real; cur jsonb; arr jsonb;
BEGIN
  IF p_cc IS NULL OR p_at - p_prev > interval '2 minutes' THEN RETURN; END IF;
  SELECT at, prev_seen, plane INTO d FROM jw_transitions
   WHERE player_id = p_player AND to_loc = 'inbound' AND to_cc = p_cc AND at < p_at AND at > p_at - interval '7 hours'
   ORDER BY at DESC LIMIT 1;
  IF NOT FOUND OR d.at - d.prev_seen > interval '2 minutes' THEN RETURN; END IF;
  secs := extract(epoch FROM p_at - d.at)::int;
  f := CASE p_cc WHEN 'uni' THEN 159.0 / 225 WHEN 'sou' THEN 297.0 / 225 ELSE 1 END;
  IF secs NOT BETWEEN 3900 * f * 0.75 AND 12660 * f * 1.25 THEN RETURN; END IF;
  SELECT legs -> p_cc INTO cur FROM jw_players WHERE player_id = p_player;
  arr := CASE WHEN cur IS NULL OR cur ->> 'p' IS DISTINCT FROM d.plane THEN jsonb_build_array(secs)
              ELSE COALESCE(cur -> 's', '[]') || to_jsonb(secs) END;
  WHILE jsonb_array_length(arr) > 6 LOOP arr := arr - 0; END LOOP;
  UPDATE jw_players SET legs = legs || jsonb_build_object(p_cc, jsonb_build_object('p', d.plane, 's', arr)),
         jp_legs = CASE WHEN p_cc = 'jap' THEN ARRAY(SELECT jsonb_array_elements_text(arr)::int) ELSE jp_legs END,
         jp_plane = CASE WHEN p_cc = 'jap' THEN d.plane ELSE jp_plane END
  WHERE player_id = p_player;
END $function$;

CREATE OR REPLACE FUNCTION public.jw_learn_leg_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.from_loc = 'inbound' AND NEW.to_loc = 'here' AND NEW.from_cc = NEW.to_cc THEN
    PERFORM jw_learn_leg(NEW.player_id, NEW.at, NEW.prev_seen, NEW.to_cc);
  END IF;
  RETURN NULL;
END $function$;
CREATE TRIGGER jw_learn_leg AFTER INSERT ON public.jw_transitions FOR EACH ROW EXECUTE FUNCTION public.jw_learn_leg_trg();

-- ── tick: hot set covers all three countries; minute snapshot per country ──
CREATE OR REPLACE FUNCTION public.jw_tick()
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
    t0 timestamptz := clock_timestamp();
    nowt timestamptz := date_trunc('minute', now());
    f record; j jsonb; e jsonb; off int; pages int := 0;
    hot int := 0; disc int := 0; fails int := 0; calls0 bigint; hot_ids int[];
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

    -- 2. Hot set: factions where Japan / UK / South Africa runners keep turning up, every minute
    hot_ids := public.jw_hot_ids();
    FOR f IN SELECT unnest(hot_ids) AS fid LOOP
        EXIT WHEN clock_timestamp() - t0 > interval '40 seconds';
        IF public.jw_scan_faction(f.fid, nowt) THEN hot := hot + 1; fails := 0; ELSE fails := fails + 1; EXIT WHEN fails >= 3; END IF;
    END LOOP;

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

-- ── read RPCs take a country (default Japan, so the current script keeps working) ──
DROP FUNCTION IF EXISTS public.jw_bursts(timestamptz);
CREATE FUNCTION public.jw_bursts(p_since timestamptz DEFAULT (now() - interval '26 hours'), p_country text DEFAULT 'jap')
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH dep AS MATERIALIZED (
    SELECT at, count(*) n FROM jw_transitions
    WHERE from_loc = 'here' AND from_cc = COALESCE(p_country, 'jap') AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes'
      AND at > LEAST(COALESCE(p_since, now() - interval '26 hours'), now() - interval '24 hours') - interval '1 hour'
    GROUP BY at),
thr AS MATERIALIZED (
    SELECT GREATEST(3, ceil(COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY COALESCE(d.n, 0)), 0) * 1.5))::int t
    FROM jw_minutes m LEFT JOIN dep d ON d.at = m.at
    WHERE m.at > now() - interval '24 hours' AND m.hot_polled > 0),
b AS MATERIALIZED (SELECT at, n FROM dep WHERE n >= (SELECT t FROM thr))
-- one burst per restock: drop the tail of a burst (within 5 min) and its aftershocks (within 60 min, no bigger),
-- i.e. mugged / hospitalised buyers leaving once released.
SELECT COALESCE(jsonb_agg(jsonb_build_object('t', at, 'n', n) ORDER BY at), '[]')
FROM b WHERE at > GREATEST(COALESCE(p_since, now() - interval '26 hours'), now() - interval '7 days')
  AND NOT EXISTS (SELECT 1 FROM b b0 WHERE b0.at < b.at AND (b0.at >= b.at - interval '5 minutes'
                                                            OR (b0.at >= b.at - interval '60 minutes' AND b0.n >= b.n)));
$function$;

DROP FUNCTION IF EXISTS public.jw_panel(integer);
CREATE FUNCTION public.jw_panel(p_hours integer DEFAULT 3, p_country text DEFAULT 'jap')
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH
cc AS (SELECT CASE WHEN p_country IN ('jap', 'uni', 'sou') THEN p_country ELSE 'jap' END c),
hrs AS (SELECT LEAST(GREATEST(COALESCE(p_hours, 3), 1), 12) h),
lt AS MATERIALIZED (SELECT max(at) t FROM jw_minutes),
hot AS MATERIALIZED (SELECT unnest(jw_hot_ids()) faction_id),
dep AS MATERIALIZED (
    SELECT at, count(*) n FROM jw_transitions
    WHERE from_loc = 'here' AND from_cc = (SELECT c FROM cc) AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes'
      AND at > now() - interval '24 hours'
    GROUP BY at),
-- prom_update_time (epoch s, indexed) is within ~1 min of created_at: range-scan the unique index
prom AS MATERIALIZED (
    SELECT date_trunc('minute', created_at) m, max(quantity) q FROM prom_stock_history
    WHERE country_code = (SELECT c FROM cc) AND item_id = 206
      AND prom_update_time > extract(epoch FROM now() - interval '24 hours 5 minutes')
      AND created_at > now() - interval '24 hours'
    GROUP BY 1),
prom_rs AS MATERIALIZED (
    SELECT m FROM (SELECT m, q, lag(q) OVER (ORDER BY m) pq FROM prom) x WHERE pq <= 5 AND q > 5),
buys AS MATERIALIZED (
    SELECT date_trunc('minute', "timestamp") m, sum(quantity) q FROM items_bought_abroad
    WHERE item_id = 206 AND country_code = (SELECT c FROM cc) AND "timestamp" > now() - interval '24 hours' GROUP BY 1),
mcc AS MATERIALIZED (SELECT * FROM jw_minutes_cc WHERE cc = (SELECT c FROM cc) AND at > now() - interval '13 hours'),
base AS MATERIALIZED (
    SELECT COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(d.n, 0)), 0) med,
           COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY COALESCE(d.n, 0)), 0) p95
    FROM jw_minutes mm LEFT JOIN dep d ON d.at = mm.at
    WHERE mm.at > now() - interval '24 hours' AND mm.hot_polled > 0),
thr AS MATERIALIZED (SELECT GREATEST(3, ceil((SELECT p95 FROM base) * 1.5))::int t)
SELECT jsonb_build_object(
    'now', now(), 'country', (SELECT c FROM cc),
    'last_tick', (SELECT t FROM lt),
    'keys_active', (SELECT count(*) FROM jw_keys WHERE active),
    'keys_total', (SELECT count(*) FROM jw_keys WHERE owner <> 'Bugrilhos'),
    'factions_total', (SELECT count(*) FROM jw_factions),
    'factions_scanned', (SELECT count(*) FROM jw_factions WHERE last_scanned IS NOT NULL),
    'factions_japan', (SELECT count(*) FROM jw_factions WHERE CASE (SELECT c FROM cc) WHEN 'uni' THEN score_uni WHEN 'sou' THEN score_sou ELSE score END >= 0.5),
    'tracked_players', (SELECT count(*) FROM jw_players WHERE loc <> 'other' AND cc = (SELECT c FROM cc)),
    'here_hosp', (SELECT count(*) FROM jw_players p WHERE p.loc = 'here' AND p.cc = (SELECT c FROM cc) AND p.description ILIKE '%hospital%'
                  AND p.last_seen = (SELECT t FROM lt) AND p.faction_id IN (SELECT faction_id FROM hot)),
    'threshold', (SELECT t FROM thr),
    'background', (SELECT med FROM base),
    'current', (SELECT to_jsonb(m) || jsonb_build_object('hot_polled', mm.hot_polled, 'calls', mm.calls)
                FROM mcc m LEFT JOIN jw_minutes mm ON mm.at = m.at ORDER BY m.at DESC LIMIT 1),
    'ago10', (SELECT to_jsonb(m) FROM mcc m WHERE at <= now() - interval '10 minutes' ORDER BY at DESC LIMIT 1),
    'series', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            't', g.m, 'here', mm.here, 'inb', mm.inbound, 'lv', mm.leaving,
            'dep', COALESCE(d.n, 0), 'pq', p.q, 'buy', b.q) ORDER BY g.m), '[]')
        FROM generate_series(date_trunc('minute', now()) - make_interval(hours => (SELECT h FROM hrs)), date_trunc('minute', now()), interval '1 minute') g(m)
        LEFT JOIN mcc mm ON mm.at = g.m
        LEFT JOIN dep d ON d.at = g.m
        LEFT JOIN prom p ON p.m = g.m
        LEFT JOIN buys b ON b.m = g.m),
    'bursts', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            't', d.at, 'n', (SELECT sum(d3.n) FROM dep d3 WHERE d3.at BETWEEN d.at AND d.at + interval '3 minutes'),
            'prom_at', (SELECT max(r.m) FROM prom_rs r WHERE r.m BETWEEN d.at - interval '6 minutes' AND d.at + interval '1 minute'),
            'buy', (SELECT sum(b.q) FROM buys b WHERE b.m BETWEEN d.at - interval '6 minutes' AND d.at + interval '1 minute')
        ) ORDER BY d.at DESC), '[]')
        FROM dep d WHERE d.n >= (SELECT t FROM thr) AND NOT EXISTS (SELECT 1 FROM dep d0 WHERE d0.n >= (SELECT t FROM thr) AND d0.at < d.at
            AND (d0.at >= d.at - interval '5 minutes' OR (d0.at >= d.at - interval '60 minutes' AND d0.n >= d.n)))),
    'prom_restocks', (SELECT COALESCE(jsonb_agg(m ORDER BY m DESC), '[]') FROM prom_rs)
);
$function$;

DROP FUNCTION IF EXISTS public.jw_landing(integer);
CREATE FUNCTION public.jw_landing(p_minutes integer DEFAULT 15, p_country text DEFAULT 'jap')
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH
cc AS (SELECT CASE WHEN p_country IN ('jap', 'uni', 'sou') THEN p_country ELSE 'jap' END c),
win AS (SELECT LEAST(GREATEST(COALESCE(p_minutes, 15), 5), 60) m),
fly AS MATERIALIZED (
  SELECT p.player_id, p.name, p.level, p.faction_id, p.visits, p.hosp_visits, p.self_hosp_visits,
         p.legs -> (SELECT c FROM cc) ->> 'p' my_plane,
         ARRAY(SELECT jsonb_array_elements_text(p.legs -> (SELECT c FROM cc) -> 's')::int) my_legs,
         p.last_hosp_details, p.last_seen, d.at dep_at, d.prev_seen dep_prev, d.plane dep_plane,
         p.job_type, c.rating job_rating, c.name job_name,
         (p.job_type = 32 AND c.rating >= 10) biz, (p.job_type = 5 AND c.rating >= 7) mugprot
  FROM jw_players p
  LEFT JOIN jw_companies c ON c.company_id = p.job_cid AND p.job_type IN (5, 32)
  CROSS JOIN LATERAL (SELECT at, prev_seen, plane FROM jw_transitions t
                      WHERE t.player_id = p.player_id AND t.to_loc = 'inbound' AND t.to_cc = (SELECT c FROM cc) AND t.at > now() - interval '7 hours'
                      ORDER BY at DESC LIMIT 1) d
  WHERE p.loc = 'inbound' AND p.cc = (SELECT c FROM cc) AND p.last_seen > now() - interval '10 minutes'),
cand AS (
  SELECT f.*, c.dur_s, c.src, f.dep_at + make_interval(secs => c.dur_s) eta
  FROM fly f
  CROSS JOIN LATERAL (SELECT (SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY x) FROM unnest(f.my_legs) x) own) o
  CROSS JOIN LATERAL (
    SELECT o.own dur_s, 'own' src WHERE o.own IS NOT NULL AND f.my_plane IS NOT DISTINCT FROM f.dep_plane
    UNION ALL
    -- airliner = business or standard; a 10★ lingerie employee always gets business
    SELECT v, CASE WHEN f.biz AND f.dep_plane = 'airliner' THEN 'job' ELSE 'plane' END
    FROM unnest(jw_durs((SELECT c FROM cc), f.dep_plane, COALESCE(f.biz, false))) v
    WHERE NOT (o.own IS NOT NULL AND f.my_plane IS NOT DISTINCT FROM f.dep_plane)) c),
soon AS MATERIALIZED (
  SELECT DISTINCT ON (player_id) * FROM cand
  WHERE eta >= now() - interval '3 minutes' AND eta - (dep_at - dep_prev) <= now() + make_interval(mins => (SELECT m FROM win))
  ORDER BY player_id, eta),
dep7 AS MATERIALIZED (
  SELECT at, count(*) n FROM jw_transitions
  WHERE from_loc = 'here' AND from_cc = (SELECT c FROM cc) AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes' AND at > now() - interval '7 days'
  GROUP BY at),
drops AS MATERIALIZED (
  SELECT d.at FROM dep7 d WHERE d.n >= 3 AND NOT EXISTS (SELECT 1 FROM dep7 d0 WHERE d0.n >= 3 AND d0.at < d.at
      AND (d0.at >= d.at - interval '5 minutes' OR (d0.at >= d.at - interval '60 minutes' AND d0.n >= d.n))))
SELECT jsonb_build_object(
  'now', now(), 'window', (SELECT m FROM win), 'country', (SELECT c FROM cc),
  'flying', (SELECT count(*) FROM fly),
  -- landed in the last 90 min and still there: where they are now (in the open / in hospital and why) + mugs since landing
  'landed', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.player_id, 'name', p.name, 'level', p.level, 'fid', p.faction_id, 'faction', fa.name,
      'arr', a.at, 'arr_unc_s', extract(epoch FROM a.at - a.prev_seen)::int, 'status', p.description, 'last_seen', p.last_seen,
      'hosp_now', p.description ILIKE '%hospital%', 'self_now', COALESCE(p.cur_visit_self, false), 'hosp_reason_now', CASE WHEN p.cur_visit_hosp THEN p.last_hosp_details END,
      'mugs', p.cur_mugs, 'mug_at', p.cur_mug_at, 'mug_by', p.cur_mug_by,
      'visits', p.visits, 'hosp_visits', p.hosp_visits, 'self_hosp_visits', p.self_hosp_visits, 'hosp_reason', p.last_hosp_details,
      'job_type', p.job_type, 'job_rating', jc.rating, 'job_name', jc.name,
      'biz', COALESCE(p.job_type = 32 AND jc.rating >= 10, false), 'mugprot', COALESCE(p.job_type = 5 AND jc.rating >= 7, false)
    ) ORDER BY a.at DESC), '[]')
    FROM jw_players p
    CROSS JOIN LATERAL (SELECT at, prev_seen FROM jw_transitions t WHERE t.player_id = p.player_id AND t.from_loc = 'inbound'
                        AND t.to_loc = 'here' AND t.to_cc = (SELECT c FROM cc) AND t.at > now() - interval '90 minutes' ORDER BY at DESC LIMIT 1) a
    LEFT JOIN jw_factions fa ON fa.faction_id = p.faction_id
    LEFT JOIN jw_companies jc ON jc.company_id = p.job_cid AND p.job_type IN (5, 32)
    WHERE p.loc = 'here' AND p.cc = (SELECT c FROM cc) AND p.last_seen > now() - interval '10 minutes'),
  'players', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', s.player_id, 'name', s.name, 'level', s.level, 'fid', s.faction_id, 'faction', fa.name,
      'plane', s.dep_plane, 'dep', s.dep_at, 'dep_unc_s', extract(epoch FROM s.dep_at - s.dep_prev)::int,
      'dur_s', s.dur_s, 'src', s.src, 'legs', COALESCE(array_length(s.my_legs, 1), 0), 'eta', s.eta,
      'visits', s.visits, 'hosp_visits', s.hosp_visits, 'self_hosp_visits', s.self_hosp_visits, 'hosp_reason', s.last_hosp_details,
      'job_type', s.job_type, 'job_rating', s.job_rating, 'job_name', s.job_name, 'biz', COALESCE(s.biz, false), 'mugprot', COALESCE(s.mugprot, false),
      'buys', (SELECT count(*) FROM drops dr WHERE EXISTS (SELECT 1 FROM jw_transitions t WHERE t.player_id = s.player_id
                 AND t.from_loc = 'here' AND t.from_cc = (SELECT c FROM cc) AND t.to_loc = 'returning' AND t.at BETWEEN dr.at AND dr.at + interval '3 minutes'))
    ) ORDER BY s.eta), '[]')
    FROM soon s LEFT JOIN jw_factions fa ON fa.faction_id = s.faction_id)
);
$function$;

-- RANK stays Japan-only (the tab is retired; kept so the previous script version doesn't error)
CREATE OR REPLACE FUNCTION public.jw_rank(p_days integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH
since AS (SELECT now() - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 7), 1), 30)) t),
dep AS (
    SELECT at, count(*) n FROM jw_transitions
    WHERE from_loc = 'here' AND from_cc = 'jap' AND to_loc = 'returning' AND at - prev_seen <= interval '2 minutes' AND at > (SELECT t FROM since)
    GROUP BY at),
drops AS (
    SELECT d.at FROM dep d WHERE d.n >= 3
      AND NOT EXISTS (SELECT 1 FROM dep d0 WHERE d0.n >= 3 AND d0.at < d.at
            AND (d0.at >= d.at - interval '5 minutes' OR (d0.at >= d.at - interval '60 minutes' AND d0.n >= d.n)))),
buyers AS (
    SELECT DISTINCT ON (t.player_id, dr.at) t.player_id, t.faction_id, dr.at drop_at,
           (SELECT st.self_hosp FROM jw_stays st WHERE st.player_id = t.player_id AND st.left_at = t.at LIMIT 1) self_hosp
    FROM drops dr JOIN jw_transitions t
      ON t.at BETWEEN dr.at AND dr.at + interval '3 minutes'
     AND t.from_loc = 'here' AND t.from_cc = 'jap' AND t.to_loc = 'returning' AND t.at - t.prev_seen <= interval '2 minutes'),
nd AS (SELECT count(*) n FROM drops)
SELECT jsonb_build_object(
    'days', LEAST(GREATEST(COALESCE(p_days, 7), 1), 30),
    'drops', (SELECT n FROM nd),
    'since', (SELECT min(at) FROM drops),
    'buys', (SELECT count(*) FROM buyers), 'buys_self', (SELECT count(*) FROM buyers WHERE self_hosp), 'buys_open', (SELECT count(*) FROM buyers WHERE self_hosp = false),
    'factions', (SELECT COALESCE(jsonb_agg(x ORDER BY x.buys DESC, x.drops DESC), '[]') FROM (
        SELECT b.faction_id id, f.name, f.members, count(*) buys, count(DISTINCT b.drop_at) drops,
               count(DISTINCT b.player_id) players, count(*) FILTER (WHERE b.self_hosp) buys_self, count(*) FILTER (WHERE b.self_hosp = false) buys_open, round(count(*)::numeric / NULLIF((SELECT n FROM nd), 0), 1) per_drop
        FROM buyers b LEFT JOIN jw_factions f ON f.faction_id = b.faction_id
        GROUP BY b.faction_id, f.name, f.members ORDER BY count(*) DESC LIMIT 40) x),
    'players', (SELECT COALESCE(jsonb_agg(to_jsonb(y) - 'rn' - 'cc' ORDER BY y.buys DESC, y.last_buy DESC), '[]') FROM (SELECT * FROM (
        SELECT b.player_id id, p.name, p.level, p.faction_id fid, f.name faction, count(*) buys, count(*) FILTER (WHERE b.self_hosp) buys_self, count(*) FILTER (WHERE b.self_hosp = false) buys_open, max(b.drop_at) last_buy,
               p.visits, p.hosp_visits, p.self_hosp_visits, p.last_hosp_details hosp_reason,
               CASE WHEN p.cc = 'jap' THEN p.loc ELSE 'other' END loc, p.cc, p.description status, p.last_seen,
               (p.job_type = 32 AND jc.rating >= 10) biz, (p.job_type = 5 AND jc.rating >= 7) mugprot, jc.name job_name, jc.rating job_rating, p.job_type,
               row_number() OVER (ORDER BY count(*) DESC, max(b.drop_at) DESC) rn
        FROM buyers b JOIN jw_players p ON p.player_id = b.player_id LEFT JOIN jw_factions f ON f.faction_id = p.faction_id
             LEFT JOIN jw_companies jc ON jc.company_id = p.job_cid AND p.job_type IN (5, 32)
        GROUP BY b.player_id, p.name, p.level, p.faction_id, f.name, p.visits, p.hosp_visits, p.self_hosp_visits, p.last_hosp_details, p.loc, p.cc, p.description, p.last_seen, p.job_type, jc.rating, jc.name
        ) z0 WHERE z0.rn <= 100 OR (z0.loc IN ('here', 'inbound'))) y)
);
$function$;

GRANT EXECUTE ON FUNCTION public.jw_bursts(timestamptz, text), public.jw_panel(integer, text), public.jw_landing(integer, text) TO anon, authenticated;
