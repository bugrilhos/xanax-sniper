# Xanax Sniper — project notes

Torn City userscript (Tampermonkey on desktop, TornPDA on Android) for Bugrilhos (player 2261423, faction Dystopia 22492).
It times Xanax runs abroad (mainly Japan, also the UK and South Africa) and finds mug targets among the players who fly there.
Backend: Supabase project `ciypcijbvyybqastkadl` (shared with Mistype Hunter / RW Scanner; other projects' objects are not ours).

**Read this file first in any new session.** Then `DECISIONS.md` (rules and why), then `CHANGELOG.md`.

---

## Standing rules (never break)

1. **No automated requests to Torn's non-API pages.** The page.php travel requests (shop, inventory, buy, trash, use, travelHome) only ever run on a tap of the quick button. Automatic shop polling / drop flash was removed as "out of bounds" (Torn scripting rules).
2. **Never expose Full/Limited API keys to third-party scripts or sites.** Friends' keys are Public keys, kept server-side (`jw_keys`, synced from the `TORN_KEYS` Edge Function secret).
3. **Don't break production.** Change backend functions with `CREATE OR REPLACE` / guarded patches; test reads against the live data before publishing. Anon (PostgREST) statement timeout is 3 s: every RPC the script calls must stay well under it.
4. **Deliver through the install page artifact** (same link every time): "Copy the whole script" + the script split into 2 and 3 parts that join back exactly; show version and size. `tools/build_page.py` does this and asserts the joins.
5. Include full SQL and code when asked; no secrets in this repo (cron commands are stored with keys redacted).
6. Never target his own faction or factions on his never-attack list.
7. Supabase free plan limits apply to any new table / schedule.

## Delivery / release routine

1. Copy the current script to a new version, edit, `node -e "new (require('vm').Script)(src)"` for syntax.
2. Test with jsdom against live Supabase data (`tests/mc*.js` for STALKER/WATCH, `tests/qb*.js` for the quick button with a mocked travel page).
3. `python3 tools/build_page.py <ver> <script> "<note>"` → rewrites `page/index.html` (data JSON, version/size, "New in" entry) and verifies the 2/3-part joins.
4. Publish `page/index.html` to the install page artifact `ed4aced8-aa60-4dfd-a31c-ed3b98aa0d11` (base_version = current live version).
5. Commit here: script → `script/xanax-sniper.user.js`, backend changes → `backend/functions|tables` (+ the migration SQL in `backend/migrations/`), add the changelog line, update this file / DECISIONS.md if behaviour or rules changed.

## Script layout (`script/xanax-sniper.user.js`)

Panel on Torn's travel page, tabs:

| Tab | What it does |
|---|---|
| 🎯 SNIPE | Drop timing for the country/item picked in the dropdown (Xanax UK/Japan/Canada/South Africa, Shark Fin Hawaii, Meteorite Argentina). "Zero-to-Drop" logic from Prometheus stock history, ghost-drop detection, departure time. Friend tip field with TCT / my-timezone buttons; 📡 RH button under it stores a Public key for the paid Torn Restock Helper feed, whose restock time fills the tip box by itself. **Trust order: typed tip > Restock Helper feed > Prometheus (and own buys) > Japan Watch fly-out bursts.** A burst stays "pending" until Prometheus's window passes (dueBy = anchor + k·step + lateTol + grace) or Prometheus has been stale > 5 min. |
| 📡 RADAR | All countries at a glance. |
| 📒 LEDGER | His purchases (from the purchase log via Supabase). |
| 🛰 WATCH | Japan Watch panel: departures/arrivals per minute, bursts (`jw_panel`, `jw_bursts`). Follows the dropdown country (jap/uni/sou). |
| 🕵 STALKER | Mug targets for the selected country (`jw_landing`): **landing soon** (takeoff seen + learned flight time) and **landed, still there (last 90 min)**. Per row: last action, star rating, mugged-since-landing, hospital state, faction (🚫 to exclude), job tags (🧥 clothing 7★+ = mug protection, 👙/💼 lingerie), 🏪 bazaar open, FFScouter badge, ⚔ attack link (`page.php?sid=attack&user2ID=`), ⭐ always-track list. Filters: only ones I mugged, only my list, only ★★★ and up, FF ≤ x, hide 🧥, hide mugged. |
| 💸 MUGS | Money mugged (today / 7d / 30d / lifetime, Torn vs abroad), Daily/Weekly/Monthly/Lifetime chart, last 15 mugs with names (`me_mug_stats`, `me_mug_series`). | **🕶 Who mugged me** card: stealthed mugs from your incoming attack log (FF, Plunder %), tap → suspects from `jw_mug_suspects` ranked by FFScouter stat fit + time, then cleared by their public money-mugged total (✗ unchanged since before the mug) or idle through it (💤) (see DECISIONS 2026-12-02).

**Quick button** (floating, travel page only; one tap = one game action):
- In Torn: 🧪 add Ipecac → 🩸 add A+ bag → 💊 add Morphine (none? a 2nd A+ bag) → ✓ ready.
- Abroad, each tap decides from fresh shop + inventory + API status. Before the drop, while in hospital: trash junk (never meds). Otherwise nothing unless Xanax is in stock → in hospital: med out (Morphine first, A+ bag only if no Morphine; confirms only if Torn's question names that item) → trash everything but the DBK and **one A+ blood bag** (Ipecac — used in the air before landing — and non-A+ bags put him in hospital = junk; `qbCanTrash`) → buy what fits and the cash on hand pays for (DBK + A+ bag + 28 Xanax, or DBK + 29 if the A+ bag was used) → fly home (also when the cash can't buy more).
- Hospital state: Torn API (`user basic`) on each tap wins; also watches Torn's own `useItem` replies.

**Phones:** all `title` tooltips inside the panel are stripped when `(hover: none)` (TornPDA shows them as boxes that can't be closed).

### Star rating (STALKER), per country, last 14 days

Backend `jw_players.stay_prof = {cc: {n: trips, m: usual stay minutes, b: drop buys}}`, refreshed every 15 min.
A **drop buy** = left the country within 3 min of a detected restock (burst of ≥3 departures that is larger than any in the previous hour).

| Stars | Rule | Evidence (his Japan mugs, Nov 16–27) |
|---|---|---|
| ★★★★ proven | ★★★ and he took $1m+ from them in one mug | — |
| ★★★ almost sure | 3+ drop buys | counting only buys before each mug: 77% $1m+, median $1.97m |
| none | everyone else (🐌 lingers = 5+ trips but usually stays > 90 min) | 1–2 prior buys: median $113k; none: $138k |

(★★ = 1–2 drop buys + regular who leaves quickly existed in v2.52–2.56 and was removed: it failed the before-the-mug test.)

Order in the landed list: players in hospital go below everyone who can be hit (soonest out first), except in the last ~5 min before the expected drop (`globalNextDrop`: tip, else SNIPE prediction) when self-hosp waiters rejoin with ⏰ and a banner shows; ⚡ "hit now" = exact landing ≤ 5 min ago + self-hosps on ≥ 50% of visits. While Xanax is in stock after a drop, players who landed since the drop get 🛒 (bought on arrival) and sort below the hittable others, with a green banner. 💤 = last action older than the landing (checked after landing): can't have bought; sorted after 😴 and before the stars, never 🛒. Among the hittable, starred players sort first. For one hour after the drop (SNIPE's drop time for the same country), ★★★+ players that are offline, out of hospital and still in the landed list go to the very top with "😴 offline after the drop".
Level, time of day and Xanax stock did **not** separate big from small mugs.

## Backend (Supabase `ciypcijbvyybqastkadl`)

### Japan Watch (tables `jw_*`)

- `jw_players` — one row per tracked player: location model `loc` ∈ here / inbound / returning / other + `cc` ∈ jap / uni / sou, plane, last seen, name, level, faction, visits and hospital counters, current-visit mug info (`cur_mugs`, `cur_mug_at`, `cur_mug_by`), learned flight legs per country (`legs` jsonb), bazaar (`bz`, once per trip), last action (`la_status`, `la_ts`), job (`job_cid`, `job_type`, weekly), `stay_prof`.
- `jw_transitions` — every location change (from/to loc + cc, `prev_seen` = last check before it, so `at - prev_seen` is the uncertainty). Triggers learn flight legs and reset the bazaar flag.
- `jw_stays` — one row per finished visit (arrived/left, hospital/self-hosp).
- `jw_factions` — faction scores per country (how much they fly there) → which factions are "hot".
- `jw_pins` — always-track list (99 players; their factions join the every-minute list, factionless ones get a profile call).
- `jw_keys` — key pool: per-minute caps (friend keys 40/min; 3 code-5 rate-limit hits in an hour → 30/min, restored after 24 h clean). `jw_take_key` / `jw_call(url)`.
- `jw_meta` — settings: `hot_n`=100 (Japan), `hot_n_uni`=20, `hot_n_sou`=20, focus country, sync token…
- `jw_minutes`, `jw_minutes_cc` — per-minute snapshots for WATCH.
- `jw_companies` — company ratings for job tags.

`jw_tick()` runs every minute (budget ~45 s, hot loop stops at 40 s; ~37–41 s typical, ~170 hot factions + 50–75 discovery, 215–240 calls/min):
1 HoF crawl → 1b pins → 2 hot factions (`jw_hot_ids`: pins first, then top N per country; factions there only because of a pin — `jw_pin_only_ids` — are scanned every 3rd minute, a third per minute) → 2a bazaar checks (25/tick) → 2c last action for the STALKER focus country (12/min) → 2b jobs → 3 discovery → 4 minute snapshots.
`jw_ingest(faction, members, now)` writes statuses (skips unchanged 'other' rows seen < 30 min ago, so a departure's `prev_seen` uses the faction's previous scan time instead of the stale `last_seen`).

Client RPCs (anon): `jw_landing(p_minutes, p_country)`, `jw_panel`, `jw_bursts`, `jw_pin_list`, `jw_pin_set`, `jw_set_focus`, `jw_rank` (old clients only).

### Mugs (tables `me_*`)

`me_mug_sync_all()` every 5 min reads his own attack log (8155 mug with money_mugged) and travel log (6000 depart / 6003 arrive) with `me_key()` (his key, read from the `fetch-torn-purchases` cron command) → `me_mugs`, `me_travel`, names in `me_names`. View `me_mugs_loc` adds `abroad`.

### Prometheus (tables `prom_*`)

`fetch_prom_directly()` every minute pulls api.prombot.co.uk travel stock into `prom_stock_history` (Xanax 206, Shark Fin 1485, Meteorite 1488). `prom_history_prune` daily (keeps rows where quantity changes; removed −96% of old rows). Purchases: `fetch-torn-purchases` + `process_torn_purchases`.

### Schedules

See `backend/cron/jobs.sql` (keys redacted). Main ones: `jw_tick` (every min), `jw-stay-prof` (7-59/15), `me-mug-sync` (3-59/5), `fetch-prom-stock-job` (every min), `jw_cleanup` (daily: transitions 30 d / 3 d for non-departures, stays 30 d, idle players 14 d), `prom-history-prune` (04:00), `jw_sync_keys` (daily, Edge Function `jw-sync-keys`).

## Torn API facts learned (tested)

- v2 `faction/{id}/members` is cached ~30–40 s **for every key** (same copy across 6 keys for 38 s).
- v1/v2 user profile is cached ~30 s **per key**; a different key gets a fresh copy.
- Travel status `until` is 0 while flying; v1 `bazaar_exists` / `bazaar_is_open` are reliable, bazaar items always empty.
- Logs: 8155 mug (money_mugged), 6000 depart / 6003 arrive (destination 1 = Torn), 4201 purchases. v1 personalstats `moneymugged` matches lifetime.

## Repo layout

```
script/xanax-sniper.user.js   current script
page/index.html               install page (template + embedded script JSON)
tools/build_page.py           rebuilds page/index.html for a new version
backend/tables/*.sql          table + view DDL (live snapshot)
backend/functions/*.sql       every jw_/me_/prom_ function (live snapshot)
backend/cron/jobs.sql         pg_cron jobs (secrets redacted)
backend/migrations/*.sql      SQL applied during the Nov 2026 sessions, in the order written
tests/                        jsdom harnesses (paths point at /home/claude/...; adjust when reused)
```
