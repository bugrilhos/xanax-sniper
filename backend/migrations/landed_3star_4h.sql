-- Landed list: keep ★★★ players (3+ drop buys here in 14 days) up to 4 h after landing instead of 90 min,
-- so ones still sitting in the country after the drop (often offline) stay visible.
DO $do$
DECLARE d text := pg_get_functiondef('jw_landing'::regproc); d2 text;
BEGIN
    d2 := replace(d,
        'AND t.to_loc = ''here'' AND t.to_cc = (SELECT c FROM cc) AND t.at > now() - interval ''90 minutes'' ORDER BY at DESC LIMIT 1) a',
        'AND t.to_loc = ''here'' AND t.to_cc = (SELECT c FROM cc) AND t.at > now() - CASE WHEN COALESCE((p.stay_prof -> (SELECT c FROM cc) ->> ''b'')::int, 0) >= 3 THEN interval ''4 hours'' ELSE interval ''90 minutes'' END ORDER BY at DESC LIMIT 1) a');
    IF d2 = d THEN RAISE EXCEPTION 'jw_landing patch did not apply'; END IF;
    EXECUTE d2;
END $do$;
