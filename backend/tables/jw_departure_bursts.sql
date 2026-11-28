-- view: public.jw_departure_bursts
CREATE OR REPLACE VIEW public.jw_departure_bursts AS
 SELECT at,
    count(*) AS departures,
    min(prev_seen) AS earliest_prev_scan
   FROM jw_transitions
  WHERE ((from_loc = 'here'::text) AND (to_loc = 'returning'::text))
  GROUP BY at;
