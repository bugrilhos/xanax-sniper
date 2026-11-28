CREATE OR REPLACE FUNCTION public.jw_learn_leg(p_player integer, p_at timestamp with time zone, p_prev timestamp with time zone, p_cc text)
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
