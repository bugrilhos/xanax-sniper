-- Factions that are on the every-minute list only because of a pinned player (not in any country's top list)
-- are scanned every 3 minutes instead of every minute. Takeoffs/landings stay within ±3 min (still "exact", <= 5 min)
-- and ~30 calls/min go back to discovery. jw_hot_ids() is unchanged (la_step / panel still treat them as hot).
CREATE OR REPLACE FUNCTION public.jw_pin_only_ids()
 RETURNS integer[]
 LANGUAGE sql
 STABLE
AS $function$
    SELECT COALESCE(array_agg(DISTINCT p.faction_id), '{}') FROM public.jw_pins pn JOIN public.jw_players p USING (player_id)
    WHERE p.faction_id > 0
      AND p.faction_id NOT IN (
        (SELECT faction_id FROM public.jw_factions WHERE score >= 0.5 ORDER BY score DESC
            LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n'), 25))
        UNION ALL
        (SELECT faction_id FROM public.jw_factions WHERE score_uni >= 0.5 ORDER BY score_uni DESC
            LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n_uni'), 10))
        UNION ALL
        (SELECT faction_id FROM public.jw_factions WHERE score_sou >= 0.5 ORDER BY score_sou DESC
            LIMIT COALESCE((SELECT v::int FROM public.jw_meta WHERE k = 'hot_n_sou'), 10)))
$function$;

DO $do$
DECLARE d text := pg_get_functiondef('jw_tick'::regproc); d2 text;
BEGIN
    d2 := replace(d,
        E'    hot_ids := public.jw_hot_ids();\n    FOR f IN SELECT unnest(hot_ids) AS fid LOOP\n        EXIT WHEN clock_timestamp() - t0 > interval ''40 seconds'';\n',
        E'    hot_ids := public.jw_hot_ids();\n    pin_only := public.jw_pin_only_ids();\n    FOR f IN SELECT unnest(hot_ids) AS fid LOOP\n        EXIT WHEN clock_timestamp() - t0 > interval ''40 seconds'';\n        -- pin-only factions: every 3rd minute\n        CONTINUE WHEN f.fid = ANY (pin_only) AND EXISTS (SELECT 1 FROM public.jw_factions WHERE faction_id = f.fid AND last_scanned > nowt - interval ''170 seconds'');\n');
    d2 := replace(d2, 'calls0 bigint; hot_ids int[];', 'calls0 bigint; hot_ids int[]; pin_only int[];');
    IF position('pin_only int[]' in d2) = 0 OR position('pin_only := public.jw_pin_only_ids()' in d2) = 0 THEN RAISE EXCEPTION 'jw_tick patch did not apply'; END IF;
    EXECUTE d2;
END $do$;

-- Follow-up (same day): all 47 landed on the same minute; stagger them, a third per minute by faction id.
DO $do$
DECLARE d text := pg_get_functiondef('jw_tick'::regproc); d2 text;
BEGIN
    d2 := replace(d,
        E'        -- pin-only factions: every 3rd minute\n        CONTINUE WHEN f.fid = ANY (pin_only) AND EXISTS (SELECT 1 FROM public.jw_factions WHERE faction_id = f.fid AND last_scanned > nowt - interval ''170 seconds'');\n',
        E'        -- pin-only factions: every 3rd minute, a third of them each minute (by faction id)\n        CONTINUE WHEN f.fid = ANY (pin_only) AND f.fid % 3 <> extract(minute FROM nowt)::int % 3;\n');
    IF d2 = d THEN RAISE EXCEPTION 'stagger patch did not apply'; END IF;
    EXECUTE d2;
END $do$;
