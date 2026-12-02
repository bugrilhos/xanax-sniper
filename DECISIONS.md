# Decisions log

Why things are the way they are, including ideas that were tried or proposed and dropped. Newest first.

## 2026-12-02

- **HTTP 500s = anon 3 s timeouts while the DB was busy.** `jw-stay-prof` (:07/:22/:37/:52) ran a 4–7 s range join and bulk-updated `jw_players` while `jw_tick` was writing the same rows → tick deadlocks at :22/:37 and the panel's `jw_landing`/`jw_panel`/`jw_bursts` timing out. Rule: background jobs that bulk-write `jw_players` lock with `FOR UPDATE SKIP LOCKED` (never wait on the tick) and must stay a few seconds. Transition times are whole minutes, so time-window joins can be equi-joins on exact minutes.
- **His actual trip (2.60.3, supersedes the order in 2.60.1/2.60.2):** Ipecac is used in the air just before landing → he lands in hospital → at the drop: **med out with Morphine first** (the A+ bag only if there's no Morphine, so the A+ bag is kept for the flight home) → **trash everything but the DBK and one A+ bag** (leftover Morphine, Ipecac, non-A+ bags, empty bags, a 2nd A+ bag) → **buy** → **fly**. Ends with DBK + A+ bag + 28 Xanax, or DBK + 29 if the A+ bag had to be used. Dropped from 2.60.2: "Morphine only after a buy went through" (his order is trash then buy). Still kept: never the DBK/gear or the kept A+ bag; no A+/Morphine trashed while in hospital; Torn's "in hospital" buy refusal beats a cached API "Okay". Tested: tests/qb20.js (6 trip scenarios).

- **Hard rule, corrected by him (2.60.2): fly home with the DBK + Xanax + ONE A+ blood bag if one is left; if the A+ bag was used to med out, every free slot gets Xanax (DBK + 29).** Only the A+ bag (and Morphine) get him out of hospital: Ipecac and ANY other blood bag put him IN, so they are junk (2.60.1 wrongly treated every blood bag as a med and kept Morphine — superseded). `qbCanTrash()` (checked when planning and again at the tap): never Xanax, never gear (Equip/Unequip or the name Diamond Bladed Knife, even if Torn marks it trashable), never the kept A+ bag, never the A+ bag or Morphine while in hospital. Order with stock: junk (Ipecac, other bags, empty bags) → buy into free slots → then Morphine (only after a buy went through, which proves he's out of hospital — covers "just mugged, API not caught up") → then a 2nd A+ bag → buy the rest → fly. Torn's "can't buy while in hospital" reply wins over a cached API "Okay" for 10 min. Tested: tests/qb19.js (7 cases; flags any trash of the DBK, Xanax, the last A+ bag, or A+/Morphine while in hospital).

- **Quick button vs Restock Helper's buttons** — taken (his pick, items 2 and 4 of the comparison): (2) junk is trashed while he waits in hospital before the drop (all meds kept while in hospital; Ipecac is done once he's in), so the drop is med out → buy → fly with the fewest seconds out of hospital; nothing is trashed before the drop when he's NOT in hospital (Ipecac must stay for self-hosp). (4) the buy is capped by cash on hand (Torn's travel page text "and have $X", minus our own buys until the page updates); when cash can't buy more, the button flies home instead of refusing. Not taken (offered): one-tap self-hosp, skipping the per-tap re-reads, phone alarm, blood-type setting, First Aid Kits as fallback.

- **Torn Restock Helper** (Sperudisperu [4047071], Greasy Fork 605684, v3.3.14) analysed: one-tap Self-Hospitalize (incompatible blood bag / Ipecac) → phone alarm before the paid exact restock time → Discharge → Buy max. That routine is why most ★★★ buyers sit in hospital; their windows are the minutes before they self-hosp and the seconds between discharge and buy. The friend tips come from its paid feed.
- **Restock Helper feed in the script** (his request): `GET https://torn-restock.7sg86m7jds.workers.dev/v1/restocks` with header `X-Torn-Key` (CORS allows torn.com). Uses only HIS OWN subscription and key; only a Public key is accepted (`/v2/key/info` → `access.level === 1`, checked before the key is ever sent there). Read every 3 min (30 s while failing), like their own client; nothing is sent back (no "seen" reports). Trust order: typed tip > Restock Helper > Prometheus > bursts — `tipGet()` = `tipManual() || rhTip()`, so every view that used the tip uses the feed too. Not tested against the live server (no subscription key available); tested with a mocked answer in the same shape as their client parses.

## 2026-12-01

- **Pins 76 → 99** from new Discord member-list screenshots (IDs in brackets; cut-off IDs matched by exact name when the visible digits agree; names without IDs not added). Hot list 158 → 168 factions; runs 35–37 s but discovery dropped to ~0–30 factions/min, so the every-minute list is near its budget.
- **Pin-only factions every 3 minutes.** 47 of the 83 pinned factions were on the every-minute list only because of a pin (~47 calls/min). They're now scanned every 3rd minute, a third of them each minute (`faction_id % 3`), via `jw_pin_only_ids()` in `jw_tick`. Takeoffs/landings stay within ±3 min (still "exact"); discovery went from ~13–19 to ~30–47 factions/min (pool 3,072 → full cycle ~3 h → ~1.3 h). His idea of tracking pins only while he flies was rejected: their takeoff happens 1–2.5 h before they land, usually before he leaves, so it would be missed.

## 2026-11-28

- **💤 AFK since landing** (his idea): a player whose last action is older than their landing, checked after they landed, can't have bought anything — even after a drop with stock in the shop — so they keep the cash. They're never marked 🛒 and sort right after 😴, before the stars. On the first live check ~20 of ~30 hittable landers in Japan matched (many fly and come back later).
- **Mug reveal:** no in-game way found to see who mugged you while stealthed (shows "Someone"); a web search didn't turn up one either. Not built.

- **★★ removed.** Honest re-test counting only drop buys made *before* each mug (what the script knows live): 3+ prior drop buys → 13 mugs, median $1.97m, 77% $1m+ (holds); 1–2 prior drop buys → 35 mugs, median $113k, 29% (below unrated players' $138k median). The first analysis counted drop buys after the mug too, which flattered ★★. Don't re-add a 1–2 drop-buy tier without a new out-of-sample test.
- **In-stock handling.** First evening with stars: 8 of 13 mugs came 1–18 min *after* the 23:39 drop, while Xanax was in stock (everyone who lands buys within seconds; waiters already spent); before stars, mugs 0–10 min before a drop averaged $803k (35% $1m+). Now, while the SNIPE country has stock after a drop (≤ 3 h), a green banner says so and players who landed since the drop get 🛒 and sort below the others (above players in hospital).

- **Hospital-aware STALKER order.** 83% of ★★★ buyers self-hospitalize on most visits (land → hide in hospital → med out at the drop → buy → fly), so starring pushed untouchable players to the top. Now: anyone in hospital goes below the hittable players (soonest out first); in the last ~5 min before the expected drop (tip, else SNIPE prediction) self-hosp waiters rejoin the list with ⏰. ⚡ "hit now" marks exact landings ≤ 5 min ago who self-hosp on ≥ 50% of visits (★★★ mugs within 0–3 min of landing were 80% $1m+). Past "random wins" all came in the minutes right before a drop, when everyone has medded out.
- **Bug fix: takeoff precision.** The 500s fix (skip writing unchanged 'other' rows seen < 30 min) left `last_seen` up to 30 min stale, so departures got `prev_seen` = stale value → only ~4% exact takeoffs → "landing soon" showed 1–3 players and the rest sat in "rough times". `jw_ingest` now uses the faction's previous scan time when the player was in the same faction. Every-minute factions went from 24% to 100% exact; discovery factions stay rough by nature.

## 2026-11-27

- **★★★★ proven** = a ★★★ buyer he already took $1m+ from in one mug (his own mug log; other people's mug amounts are unknown). Uses best single mug, not total.
- **Tooltips removed on phones.** TornPDA opens `title` tooltips as grey boxes that can't be closed; desktop keeps them.
- **Quick button keeps one med-out item** (A+ bag, else Morphine) so he can med out if mugged on the way home → DBK + med + 28 Xanax. Ipecac and extra meds are trashed. Prep in Torn loads Morphine as a spare; no Morphine → a 2nd A+ bag.
- **Landed list stays at 90 min for everyone.** Tried keeping ★★★ for 4 h (to catch players waiting for the drop) — rejected: after 4 h they've probably been mugged or have nothing on them.
- **After the drop, offline ★★★ go first** (1 h window, out of hospital only; offline in hospital can't be hit). They didn't fly home with Xanax, so likely still holding cash, and can't react.
- **Rejected: "arrival mode"** (pause the normal scan while he is abroad and poll ★★★ players' profiles every 5 s with the key pool). Feasible (profile cache is per key, ~30 s; 6 keys ≈ 5 s per player, ~15–17 players), but pausing the scan loses departures elsewhere, the fly-out burst detector and leaves holes in the history that feed stars/landings. Cons judged too big.
- **Rejected for now: promote ★★★ factions to the every-minute list** — 67 more factions, tick already at 37–38 of 40 s. Alternative offered (show rough-time ★★★ in the main list) not taken yet.
- **Stars** replace the 🧳 "likely carrier" tag. Only ★★ and ★★★ (a weak ★ tier was offered and declined: 18–20% $1m+, barely above unrated 14%). Thresholds come from his own mug data (see PROJECT.md table).
- **One icon per meaning:** 💰 = money he mugged from that player only; 💵 = not seen mugged since landing; 💸 = mugged since landing; ★ = stars; ⭐/☆ = always-track list.
- **Carrier profile analysis**: big mugs come from regulars who buy and leave (5+ trips, usual stay ≤ 90 min); landing freshness, level, time of day, Xanax stock and time-to-restock did not separate big from small mugs (he always hits fresh landers right before restocks).
- **Pins expanded** to 76 players from Discord member lists (IDs shown in brackets; names without IDs not added — Discord names differ from Torn names). Hot list grew ~150 → 170 factions, ticks stayed ~37–38 s.
- **Last online in STALKER** from faction member lists (free) + profile re-reads for non-hot players in the focus country (every 5 min each, 12/min cap).

## Earlier (Nov 2026, same project)

- **Departure trust order**: friend tip > Prometheus (and own buys) > fly-out scanner; a burst waits for Prometheus's window before it counts.
- **Friend keys at 40 calls/min**, auto-throttle to 30 after 3 rate-limit (code 5) hits in an hour, restored after 24 h clean.
- **Prometheus history pruned** (keep only rows where quantity changes; cost changes on almost every reading so cost was excluded from the rule) — old data had no value.
- **Multi-country Japan Watch** (jap/uni/sou) following the SNIPE dropdown; RANK tab dropped in favour of STALKER (`jw_rank` kept for old clients).
- **Bazaar open/closed** checked once per trip (can't change while flying/abroad).
- **Exact landings first** in the landed list (arrival known within 5 min).
- **Mugs moved to their own MUGS tab** with names instead of IDs; removed from STALKER except per-player "you mugged" line.
- **Removed: automatic shop polling / blink on drop** — out of bounds for Torn's scripting rules. Quick button acts only on taps.
- **500s fixed** with covering indexes, rewritten drops/buys queries, skipping unchanged writes, and one client retry on Supabase 5xx.
