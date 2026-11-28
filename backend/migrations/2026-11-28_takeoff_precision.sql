-- Fix: takeoff times were only "exact" for ~4% of departures.
-- jw_ingest skips writing unchanged 'other' rows (in Torn) seen in the last 30 min (added to stop 500s),
-- so jw_players.last_seen could be up to 30 min old, and the departure's prev_seen (= old.last_seen)
-- made almost every takeoff look uncertain -> landing-soon players fell into "rough times".
-- The player's faction was scanned on its previous pass anyway: use that scan time when the player was
-- in the same faction (jw_scan_faction updates last_scanned only after ingest, so it is the previous pass).
DO $do$
DECLARE d text := pg_get_functiondef('jw_ingest(integer,jsonb,timestamp with time zone)'::regprocedure); d2 text;
BEGIN
    d2 := replace(d, 'old public.jw_players; cnt int[] := ARRAY[0, 0, 0];',
                     'old public.jw_players; cnt int[] := ARRAY[0, 0, 0]; prev_scan timestamptz;');
    d2 := replace(d2, E'BEGIN\n    FOR m IN SELECT jsonb_array_elements(p_members) LOOP',
                      E'BEGIN\n    SELECT last_scanned INTO prev_scan FROM public.jw_factions WHERE faction_id = p_faction AND last_scanned < p_now;\n    FOR m IN SELECT jsonb_array_elements(p_members) LOOP');
    d2 := replace(d2, 'VALUES (p_now, old.last_seen, pid, p_faction, old.loc, nloc, pl, old.cc, ncc);',
                      'VALUES (p_now, CASE WHEN old.faction_id IS NOT DISTINCT FROM p_faction THEN GREATEST(old.last_seen, prev_scan) ELSE old.last_seen END, pid, p_faction, old.loc, nloc, pl, old.cc, ncc);');
    IF length(d2) - length(d) <> 246 THEN RAISE EXCEPTION 'jw_ingest patch: % chars added', length(d2) - length(d); END IF;
    EXECUTE d2;
END $do$;
