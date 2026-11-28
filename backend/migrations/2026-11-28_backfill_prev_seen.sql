-- One-off backfill (applied 2026-11-28 ~04:40 UTC) so players already in the air got exact takeoff times
-- without waiting for new flights: departures from factions that are hot (scanned every minute) between
-- 02:00 and 04:27 UTC, with a stale prev_seen, get prev_seen = at - 1 min. 238 rows (105 to Japan).
-- Old values saved in jw_meta 'backfill_prev_seen_20261128' ({transition id: old prev_seen}).
with h as (select unnest(jw_hot_ids()) f),
c as (select t.id, t.prev_seen from jw_transitions t join jw_players p using(player_id)
  where t.to_loc='inbound' and t.from_loc='other' and t.at >= '2026-11-28 02:00:00+00' and t.at < '2026-11-28 04:27:00+00'
    and t.at - t.prev_seen > interval '5 min' and t.faction_id in (select f from h) and p.faction_id = t.faction_id),
b as (insert into jw_meta(k, v) select 'backfill_prev_seen_20261128', jsonb_object_agg(id, prev_seen)::text from c
      on conflict (k) do nothing returning 1)
update jw_transitions t set prev_seen = t.at - interval '1 minute' from c where t.id = c.id;
