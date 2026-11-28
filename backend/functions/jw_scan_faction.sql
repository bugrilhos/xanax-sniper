CREATE OR REPLACE FUNCTION public.jw_scan_faction(p_faction integer, p_now timestamp with time zone)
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
