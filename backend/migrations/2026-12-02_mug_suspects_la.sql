-- 2026-12-02 (v2.62.0): jw_mug_suspects also returns la (latest known last action) and seen (last check) per suspect.
CREATE OR REPLACE FUNCTION public.jw_mug_suspects(p_at timestamptz, p_cc text DEFAULT NULL, p_me integer DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- Who could have mugged p_me at p_at? Abroad (p_cc = jap/uni/sou): tracked players in that country at that minute
-- (kind 'there'; 'maybe' = landed inside the check gap that spans p_at, or went 'other' there without flying home).
-- In Torn (p_cc = 'torn'): tracked players who landed home <= 45 min before and were still home ('landed'),
-- or took off from Torn <= 20 min after ('took_off').
-- la/seen = their latest known last action and when we last checked them (la < mug while seen > mug = idle through it).
-- p_cc NULL = guess the country from p_me's own travel (cc NULL if unknown).
DECLARE v_cc text := p_cc; v_guess text; v_rows jsonb;
BEGIN
    IF p_at IS NULL OR p_at < now() - interval '30 days' OR p_at > now() + interval '1 hour' THEN
        RETURN jsonb_build_object('cc', p_cc, 'guess', NULL, 'rows', '[]'::jsonb);
    END IF;
    IF p_me IS NOT NULL THEN
        SELECT CASE WHEN t.to_loc IN ('here', 'inbound') THEN t.to_cc
                    WHEN t.from_loc IN ('inbound', 'here') AND t.to_loc = 'other' THEN t.from_cc
                    WHEN t.to_loc = 'returning' OR t.from_loc = 'returning' THEN 'torn' END
          INTO v_guess
        FROM jw_transitions t
        WHERE t.player_id = p_me AND t.at <= p_at AND t.at > p_at - interval '24 hours'
        ORDER BY t.at DESC LIMIT 1;
    END IF;
    v_cc := COALESCE(p_cc, v_guess);
    IF v_cc IS NULL OR v_cc NOT IN ('jap', 'uni', 'sou', 'torn') THEN
        RETURN jsonb_build_object('cc', v_cc, 'guess', v_guess, 'rows', '[]'::jsonb);
    END IF;

    IF v_cc <> 'torn' THEN
        -- Leaving a country always goes through 'returning' (to_cc = that country), so the last event touching v_cc tells
        -- whether they were still there.
        WITH w AS (
            SELECT player_id, from_loc, to_loc, to_cc, at, prev_seen FROM jw_transitions
            WHERE at BETWEEN p_at - interval '12 hours' AND p_at + interval '2 hours'
              AND (to_cc = v_cc OR from_cc = v_cc) AND player_id IS DISTINCT FROM p_me),
        lb AS (SELECT DISTINCT ON (player_id) * FROM w WHERE at <= p_at ORDER BY player_id, at DESC),
        na AS (SELECT DISTINCT ON (player_id) * FROM w WHERE at > p_at ORDER BY player_id, at),
        c AS (
            SELECT lb.player_id pid, 'there' kind, lb.at t1, (lb.at - lb.prev_seen) <= interval '2 minutes' t1x,
                   CASE WHEN na.from_loc = 'here' THEN na.at END t2,
                   CASE WHEN na.from_loc = 'here' THEN (na.at - na.prev_seen) <= interval '2 minutes' END t2x
            FROM lb LEFT JOIN na ON na.player_id = lb.player_id
            WHERE lb.to_loc = 'here'
            UNION ALL
            -- 'here'/'inbound' -> 'other' without a flight home (e.g. hospital abroad): probably still there
            SELECT lb.player_id, 'maybe', lb.at, false, NULL, NULL
            FROM lb WHERE lb.to_loc = 'other' AND lb.from_loc IN ('here', 'inbound')
            UNION ALL
            SELECT na.player_id, 'maybe', na.at, false, NULL, NULL
            FROM na LEFT JOIN lb ON lb.player_id = na.player_id
            WHERE na.to_loc = 'here' AND na.prev_seen < p_at AND (lb.player_id IS NULL OR lb.to_loc NOT IN ('here', 'other')))
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'id', c.pid, 'name', p.name, 'lvl', p.level, 'fid', p.faction_id, 'fac', f.name, 'kind', c.kind,
                   't1', c.t1, 't1x', c.t1x, 't2', c.t2, 't2x', c.t2x, 'b', (p.stay_prof -> v_cc ->> 'b')::int,
                   'la', p.la_ts, 'seen', p.last_seen)
               ORDER BY c.kind DESC, c.t1 DESC), '[]'::jsonb)
          INTO v_rows
        FROM c JOIN jw_players p ON p.player_id = c.pid LEFT JOIN jw_factions f ON f.faction_id = p.faction_id;
    ELSE
        WITH w AS (
            SELECT player_id, from_loc, to_loc, at, prev_seen FROM jw_transitions
            WHERE at BETWEEN p_at - interval '45 minutes' AND p_at + interval '20 minutes'
              AND ((from_loc = 'returning' AND to_loc = 'other') OR (from_loc = 'other' AND to_loc = 'inbound'))
              AND player_id IS DISTINCT FROM p_me),
        ld AS (SELECT DISTINCT ON (player_id) * FROM w WHERE at <= p_at AND from_loc = 'returning' ORDER BY player_id, at DESC),
        tk AS (SELECT DISTINCT ON (player_id) * FROM w WHERE from_loc = 'other' AND at > p_at ORDER BY player_id, at),
        c AS (
            -- landed home before the mug and had not taken off again by then
            SELECT ld.player_id pid, 'landed' kind, ld.at t1, (ld.at - ld.prev_seen) <= interval '2 minutes' t1x,
                   tk.at t2, (tk.at - tk.prev_seen) <= interval '2 minutes' t2x
            FROM ld LEFT JOIN tk ON tk.player_id = ld.player_id
            WHERE NOT EXISTS (SELECT 1 FROM w x WHERE x.player_id = ld.player_id AND x.from_loc = 'other' AND x.at > ld.at AND x.at <= p_at)
            UNION ALL
            -- took off from Torn after the mug ('other' -> 'inbound': they were home or in hospital at the mug), not already listed
            SELECT tk.player_id, 'took_off', NULL, NULL, tk.at, (tk.at - tk.prev_seen) <= interval '2 minutes'
            FROM tk LEFT JOIN ld ON ld.player_id = tk.player_id
            WHERE ld.player_id IS NULL)
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'id', c.pid, 'name', p.name, 'lvl', p.level, 'fid', p.faction_id, 'fac', f.name, 'kind', c.kind,
                   't1', c.t1, 't1x', c.t1x, 't2', c.t2, 't2x', c.t2x, 'b', NULL,
                   'la', p.la_ts, 'seen', p.last_seen)
               ORDER BY c.kind, c.t2 NULLS LAST, c.t1 DESC), '[]'::jsonb)
          INTO v_rows
        FROM c JOIN jw_players p ON p.player_id = c.pid LEFT JOIN jw_factions f ON f.faction_id = p.faction_id;
    END IF;
    RETURN jsonb_build_object('cc', v_cc, 'guess', v_guess, 'rows', v_rows);
END $function$
;
