// ==UserScript==
// @name         Torn Xanax Sniper (Standalone PDA + Graph + Zero-to-Drop + Ghost Cycle + Dynamic Ledger + Radar)
// @namespace    http://tampermonkey.net/
// @version      2.64.0
// @description  Xanax (UK/Japan/Canada/South Africa) + Shark Fin (Hawaii) + Meteorite Fragment (Argentina). Pure Zero-to-Drop logic with accurate Ghost-Drop detection (only after drop time passes) + Next-Cycle preview when takeoff is missed. v2.20.4: blip filter, restock-tail detection, median ghost roll + uncertainty window. v2.21.0: your own purchases count as witnessed drops. v2.22.0: WATCH tab (Japan Watch departure bursts). v2.23.0: incremental history cache (cuts Supabase egress ~99%). v2.24.0: Japan Watch departure bursts confirm restocks Prometheus missed. v2.25.0: review pass (late drops no longer shown as ghosts, full-length graph, fewer downloads). v2.26.0: RANK tab (factions and players who buy at the drop). v2.27.0: FFScouter + faction exclusions on RANK. v2.27.1: graphs and tabs load their data in parallel. v2.28.0: RANK splits drop buys into waited self-hospitalised vs out in the open. v2.29.0: quick button (load Ipecac/A+, med out, buy, fly home: one action per tap). v2.29.1: med out / fly home find Torn's buttons in phone pop-ups too.
// @author       Michel Takahashi
// @match        https://www.torn.com/travelagency.php*
// @match        https://www.torn.com/page.php?sid=travel*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        unsafeWindow
// @require      https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js
// @connect      ciypcijbvyybqastkadl.supabase.co
// @connect      supabase.co
// @connect      api.torn.com
// @connect      weav3r.dev
// @connect      ffscouter.com
// @connect      *
// ==/UserScript==

(function() {
'use strict';

const DB_URL = "https://ciypcijbvyybqastkadl.supabase.co";
const DB_HEADERS = {
    "apikey": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNpeXBjaWpidnl5YnFhc3RrYWRsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAwNzYyNzksImV4cCI6MjEwNTY1MjI3OX0.xlfeJ3k8gUQY8KZhk_Ta1zwCySc4mKZZA-6MFOgAG3E",
    "Authorization": "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNpeXBjaWpidnl5YnFhc3RrYWRsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAwNzYyNzksImV4cCI6MjEwNTY1MjI3OX0.xlfeJ3k8gUQY8KZhk_Ta1zwCySc4mKZZA-6MFOgAG3E",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache"
};

// ─── TRACKED COUNTRIES ────────────────────────────────────────────────────────
// Shark Fin (Hawaii). Confirmed via Torn wiki + prom_stock_history.
const HAW_ITEM_ID = 1485;
// Meteorite Fragment (Argentina). Confirmed via torn/?selections=items.
const ARG_ITEM_ID = 1488;

const TRACKED = {
    uni: { name: 'UK',        label: 'UK (Xanax)',                    flag: '🇬🇧', abbr: 'UK',        itemId: 206,         flight: '48', delay: '01:53', dropThreshold: 100, spread: 10 },
    jap: { name: 'Japan',     label: 'Japan (Xanax)',                 flag: '🇯🇵', abbr: 'JAPAN',     itemId: 206,         flight: '68', delay: '01:53', dropThreshold: 100, spread: 10 },
    can: { name: 'Canada',    label: 'Canada (Xanax)',                flag: '🇨🇦', abbr: 'CANADA',    itemId: 206,         flight: '26', delay: '01:53', dropThreshold: 100, spread: 10 },
    haw: { name: 'Hawaii',    label: 'Hawaii (Shark Fin)',            flag: '🌺', abbr: 'HAWAII',    itemId: HAW_ITEM_ID, flight: '40', delay: '01:00', dropThreshold: 25,  spread: 5  },
    arg: { name: 'Argentina', label: 'Argentina (Meteorite Fragment)', flag: '🇦🇷', abbr: 'ARGENTINA', itemId: ARG_ITEM_ID, flight: '47', delay: '12:00', dropThreshold: 100, spread: 30 },
    sou: { name: 'S. Africa', label: 'South Africa (Xanax)',          flag: '🇿🇦', abbr: 'S.AFRICA',  itemId: 206,         flight: '85', delay: '01:53', dropThreshold: 100, spread: 10 }
};
const CODES = Object.keys(TRACKED);

const getTargetItemId      = (cc) => (TRACKED[cc] || TRACKED.uni).itemId;
const getDefaultFlightMins = (cc) => (TRACKED[cc] || TRACKED.uni).flight;
const getDefaultDelay      = (cc) => (TRACKED[cc] || TRACKED.uni).delay;
// Must stay in sync with prom_country_radar.restock_threshold in Supabase
const getDropThreshold     = (cc) => (TRACKED[cc] || TRACKED.uni).dropThreshold;
// Typical ± spread (minutes) of the empty-to-restock delay per cycle (measured: Xanax IQR ≈ 114–130m)
const getSpreadMs          = (cc) => ((TRACKED[cc] || TRACKED.uni).spread || 10) * 60000;

let globalLastDropMs = null;
let globalLastEmptyMs = null;
let globalAnchorSrc = 'prom', globalPendingBurst = 0;   // what dated the last empty; a fly-out burst waiting on Prometheus
let globalCurrentQty = null;
let fetchInterval = null;
let cachedZ2DIntervals = [];
let activeChart = null;
let globalRollStepMs = 0;
// next expected drop for the SNIPE country, as SNIPE shows it (tip first, else the cycle prediction): { cc, ms, win, src }
let globalNextDrop = null;

// Grace period (ms) after a predicted DROP time before declaring Prometheus missed it (Ghost Drop)
const GHOST_ROLL_GRACE_MS = 5 * 60000;

// A ghost window wider than this means the countdown is a guess, not a prediction
const UNCERTAIN_WINDOW_MS = 25 * 60000;

// How late cycle k can still land after its median time (measured Japan: 109-133m on a ~120m median).
// The delay you set is deliberately early, so a drop is only "missed" once this has passed too.
const lateTolMs = (spreadMs, stepMs, k) => Math.max(spreadMs, stepMs * 0.15) * Math.sqrt(k);

/**
 * Zero-to-Drop + Ghost Cycle Calculator.
 * - Cycle 1 lands at emptyMs + targetDelayMs (your tuned, early-biased delay).
 * - A cycle only rolls to a Ghost Cycle once the LATEST plausible drop time has passed (median cycle +
 *   15% + 5m grace) with no restock recorded: your delay is early on purpose, so "target passed" alone
 *   just means the drop is due. Each missed cycle advances by rollStepMs (the MEASURED median
 *   empty-to-restock delay), because a missed restock sells out almost instantly and the next
 *   empty starts at the real restock time — rolling by the early-biased delay drifts early.
 * - Each unseen cycle adds independent jitter, so the window grows as spread * sqrt(missed cycles).
 *   Departure targets the EARLY edge of the window.
 */
const calcGhostCycle = (emptyMs, dropMs, currentQty, targetDelayMs, flightMs = 0, now = Date.now(), rollStepMs = 0, spreadMs = 0) => {
    if (!emptyMs || targetDelayMs <= 0) {
        return { isWaiting: true, reason: 'NO_EMPTY_DATA', cycle: 0, effectiveEmptyMs: 0, targetLandingMs: 0, departPassed: false, windowMs: 0 };
    }

    const hasStockNow = (currentQty !== undefined && currentQty !== null)
        ? (currentQty > 5)
        : (dropMs > emptyMs);

    if (hasStockNow && dropMs > emptyMs) {
        return { isWaiting: true, reason: 'IN_STOCK', cycle: 0, effectiveEmptyMs: emptyMs, targetLandingMs: 0, departPassed: false, windowMs: 0 };
    }

    const step = rollStepMs > 0 ? rollStepMs : targetDelayMs;
    let cycle = 1;
    let targetLandingMs = emptyMs + targetDelayMs;
    let windowMs = 0;

    const dueBy = (c) => emptyMs + Math.max(targetDelayMs, step) + (c - 1) * step + lateTolMs(spreadMs, step, c) + GHOST_ROLL_GRACE_MS;
    while (now > dueBy(cycle) && cycle < 100) {
        cycle++;
        targetLandingMs += step;
        windowMs = spreadMs * Math.sqrt(cycle - 1);
    }

    const effectiveEmptyMs = targetLandingMs - targetDelayMs;
    const departMs = targetLandingMs - windowMs - flightMs;
    const departPassed = flightMs > 0 && now > departMs;
    const nextWindowMs = spreadMs * Math.sqrt(cycle);
    const nextCycleLandingMs = targetLandingMs + step;

    return {
        isWaiting: false,
        reason: cycle > 1 ? 'GHOST_CYCLE' : 'CONFIRMED_EMPTY',
        cycle,               // 1 = from real observed empty; >1 = Prometheus missed (cycle - 1) drops
        effectiveEmptyMs,
        targetLandingMs,
        departMs,
        departPassed,
        windowMs,            // ± uncertainty on targetLandingMs (0 on cycle 1)
        uncertain: windowMs > UNCERTAIN_WINDOW_MS,
        nextCycleLandingMs,
        nextWindowMs,
        nextCycleDepartMs: nextCycleLandingMs - nextWindowMs - flightMs
    };
};

// Where the last empty came from, in trust order (the tip, above all of these, is shown on its own)
const srcTag = (src, pendingMs) => {
    const t = src === 'burst' ? '<span style="color:#ff7777;" title="Prometheus missed this drop; Japan Watch dated it from players flying out at once">✈ fly-out scan</span>'
        : src === 'buy' ? '<span style="color:#33dd77;" title="Your own purchase dated this drop">★ your buy</span>'
        : '<span style="color:#88ccff;" title="Prometheus stock readings">📡 Prometheus</span>';
    const p = pendingMs ? ` <span style="color:#777;" title="A fly-out burst was seen at ${formatHHMM(pendingMs)}, but Prometheus is still inside this cycle's window: Prometheus decides first. If it doesn't see the restock by the end of the window, the burst dates the drop.">· ✈ ${formatHHMM(pendingMs)} waiting</span>` : '';
    return ` <span style="font-size:10px;">${t}${p}</span>`;
};
const fmtWindow = (ms) => ms >= 60000 ? ` ±${Math.round(ms / 60000)}m` : '';

// ─── TIP: exact next-drop time from someone who knows (entered in Torn City Time = UTC) ───────────────
// While a tip is set for a country it replaces the model's next drop everywhere (Snipe, Radar, Watch, graph);
// 3 minutes after the tipped drop it clears itself and the model takes over again. Past tips stay on the graph.
const TIP_COLOR = '#cc77ff', TIP_KEEP_MS = 3 * 60000;
// the tip you typed (wins while it's set)
const tipManual = (cc) => {
    try {
        const o = JSON.parse(localStorage.getItem('uks_tip_' + cc) || 'null');
        if (!o || !o.t) return 0;
        if (Date.now() > o.t + TIP_KEEP_MS) { localStorage.removeItem('uks_tip_' + cc); return 0; }
        return o.t;
    } catch (e) { return 0; }
};

// ─── RESTOCK HELPER (paid restock times by Sperudisperu's Torn Restock Helper) ─────────────────────────
// With your own subscription for a country, its server gives the next restock time of every item there, from many
// players watching the shops: the same times the friend tips come from. It needs a PUBLIC key (checked before saving:
// the key is sent to that server, which only uses it to see who you are). Read every 3 min (every 30 s while it has
// no good answer), like their own script. We only read; we never send it anything else.
const RH_URL = 'https://torn-restock.7sg86m7jds.workers.dev/v1/restocks', RH_KEY = 'uks_rh_key', RH_DATA = 'uks_rh_data';
const RH_WHERE = { jap: ['Japan', 'Xanax'], uni: ['United Kingdom', 'Xanax'], sou: ['South Africa', 'Xanax'], can: ['Canada', 'Xanax'],
                   haw: ['Hawaii', 'Shark Fin'], arg: ['Argentina', 'Meteorite Fragment'] };
const rhKey = () => localStorage.getItem(RH_KEY) || '';
const rhData = () => { try { return JSON.parse(localStorage.getItem(RH_DATA) || '{}') || {}; } catch (e) { return {}; } };
let rhBusy = false;
const rhRead = async (force) => {
    const key = rhKey(); if (!key || rhBusy) return;
    const cur = rhData(), now = Date.now();
    const every = !cur.got || now - cur.got > 10 * 60000 ? 30000 : 3 * 60000;
    if (!force && cur.tried && now - cur.tried < every) return;
    rhBusy = true;
    localStorage.setItem(RH_DATA, JSON.stringify(Object.assign(cur, { tried: now })));
    try {
        const j = await fetchOnce(RH_URL, { 'X-Torn-Key': key });
        if (!j || !j.ok) throw new Error((j && j.error) || 'bad answer');
        const out = { tried: now, got: Date.now(), error: '', player: j.player ? { id: j.player.id, name: String(j.player.name || '').slice(0, 40) } : null, subs: {}, data: {} };
        (Array.isArray(j.subs) ? j.subs : []).forEach(x => { if (x && x.country && +x.until > now) out.subs[x.country] = +x.until; });
        Object.keys(j.data || {}).forEach(c => {
            const e = j.data[c]; if (!e || !Array.isArray(e.items)) return;
            const items = {};
            e.items.slice(0, 80).forEach(it => { if (it && it.name) items[String(it.name)] = { stock: Number.isInteger(it.stock) ? it.stock : null, restock: +it.restock > 0 ? +it.restock : null }; });
            out.data[c] = { at: +e.at || 0, items };
        });
        localStorage.setItem(RH_DATA, JSON.stringify(out));
        // keep their restock times on the history graph like typed tips
        Object.keys(RH_WHERE).forEach(cc => { const t = rhTip(cc); if (t) { const log = tipLog(cc); if (!log.includes(t)) localStorage.setItem('uks_tiplog_' + cc, JSON.stringify([...log, t].sort((a, b) => a - b))); } });
    } catch (e) {
        localStorage.setItem(RH_DATA, JSON.stringify(Object.assign(rhData(), { error: String(e && e.message ? e.message : e).replace(/^HTTP 401$/, 'key refused (401)').slice(0, 120) })));
    }
    rhBusy = false;
};
// the next restock for this country's item from the feed (also for 3 min after it, like a tip)
const rhTip = (cc) => {
    const w = RH_WHERE[cc]; if (!w || !rhKey()) return 0;
    const d = rhData(), now = Date.now();
    if (!(d.subs && d.subs[w[0]] > now)) return 0;
    const e = d.data && d.data[w[0]] && d.data[w[0]].items[w[1]];
    return e && e.restock && e.restock > now - TIP_KEEP_MS ? e.restock : 0;
};
const tipGet = (cc) => tipManual(cc) || rhTip(cc);
const tipSrc = (cc) => tipManual(cc) ? 'tip' : rhTip(cc) ? 'rh' : '';
const tipLog = (cc) => { try { return (JSON.parse(localStorage.getItem('uks_tiplog_' + cc) || '[]') || []).filter(t => t > Date.now() - 48 * 3600e3); } catch (e) { return []; } };
const tipSet = (cc, ms) => {
    try {
        if (!ms) { const t = tipManual(cc); localStorage.removeItem('uks_tip_' + cc); if (t) localStorage.setItem('uks_tiplog_' + cc, JSON.stringify(tipLog(cc).filter(x => x !== t))); return; }
        const old = tipManual(cc);
        localStorage.setItem('uks_tip_' + cc, JSON.stringify({ t: ms, set: Date.now() }));
        localStorage.setItem('uks_tiplog_' + cc, JSON.stringify([...tipLog(cc).filter(x => x !== old && x !== ms), ms].sort((a, b) => a - b)));
    } catch (e) {}
};
// The tip box reads in TCT or in your own time zone (two buttons next to it; tips come either way)
const tipZone = () => localStorage.getItem('uks_tip_tz') === 'local' ? 'local' : 'tct';
// "21:47", "2147", "435" or "21:47:30" / "214730" → the next such moment in TCT or your time (a time up to 10 min ago still counts as today)
const parseTip = (str, zone = tipZone()) => {
    const v = String(str || '').trim();
    const m = /^\d{3,6}$/.test(v) ? (v.length % 2 ? '0' + v : v).match(/^(\d{2})(\d{2})(\d{2})?$/)   // digits only: 0435, 435, 043530
        : v.match(/^(\d{1,2})[:h.](\d{2})(?::(\d{2}))?$/);
    if (!m || +m[1] > 23 || +m[2] > 59) return 0;
    const n = new Date();
    let t = zone === 'local' ? new Date(n.getFullYear(), n.getMonth(), n.getDate(), +m[1], +m[2], +(m[3] || 0)).getTime()
        : Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), +m[1], +m[2], +(m[3] || 0));
    if (t < Date.now() - 10 * 60000) t = zone === 'local' ? new Date(t).setDate(new Date(t).getDate() + 1) : t + 86400000;
    return t;
};
const parseTct = (str) => parseTip(str, 'tct');
const fmtTct = (ms) => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const fmtTipBox = (ms) => tipZone() === 'local' ? formatHHMM(ms) : fmtTct(ms);
const fmtIn = (ms) => { const m = Math.round(ms / 60000); return m <= 0 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
// the model's ghost result with the tip as the next drop (same fields, so every view keeps working)
const applyTip = (g, cc, flightMs, now = Date.now(), stepMs = 0) => {
    const t = tipGet(cc);
    if (!t) return g;
    const step = g && !g.isWaiting && g.nextCycleLandingMs ? g.nextCycleLandingMs - g.targetLandingMs : (stepMs || 7080000);
    const departMs = t - flightMs, nextLanding = t + step, nextWin = (g && g.nextWindowMs) || 0;
    return Object.assign({}, g, {
        isWaiting: false, reason: 'TIP', tip: true, cycle: 1, windowMs: 0, uncertain: false,
        targetLandingMs: t, effectiveEmptyMs: g && g.effectiveEmptyMs, departMs, departPassed: flightMs > 0 && now > departMs,
        nextCycleLandingMs: nextLanding, nextWindowMs: nextWin, nextCycleDepartMs: nextLanding - nextWin - flightMs
    });
};

// Slack for Prometheus' 1-minute sampling when matching a small jump to a predicted cycle
const TAIL_SLACK_MS = 3 * 60000;

/**
 * One pass over chronological stock rows (oldest first):
 * - Big jump (>= dropThreshold) = restock.
 * - Small jump off an empty shelf (e.g. 0 → 75) = the TAIL of a restock Prometheus only caught in
 *   its last minute — but only if it lands inside the spread window of a predicted cycle
 *   (anchor + k*step). Otherwise it's a blip (UK 0 → ~25 bumps) and is ignored: it must NOT move
 *   the empty anchor, or every prediction after it lands early.
 * Returns the clean last empty/drop, clean (no-miss) zero-to-drop intervals, and ghost drop times.
 */
const analyzeHistory = (chrono, cc, stepMs, nowMs = Date.now(), buys = [], bursts = []) => {
    // anchorTruncated: shelf was already empty when the window starts, so lastEmptyMs is just the window edge
    const out = { lastEmptyMs: null, lastDropMs: null, intervals: [], ghostTimes: [], tails: 0, blips: 0, anchorTruncated: false, witnessed: [], anchorSrc: 'prom' };
    if (!Array.isArray(chrono) || chrono.length === 0) return out;
    const th = getDropThreshold(cc);
    const spreadMs = getSpreadMs(cc);
    const ts = r => new Date(r.created_at).getTime();

    let empty = chrono[0].quantity <= 5;
    let anchor = empty ? ts(chrono[0]) : null;
    if (anchor) { out.lastEmptyMs = anchor; out.anchorTruncated = true; }

    const cyclesSince = (t) => (anchor !== null && stepMs > 0) ? Math.max(1, Math.round((t - anchor) / stepMs)) : 1;
    const closeCycle = (t) => {
        if (anchor !== null && stepMs > 0) {
            const k = cyclesSince(t);
            if (!out.anchorTruncated) for (let i = 1; i < k; i++) out.ghostTimes.push(anchor + i * stepMs);
            // skip sampling glitches (a lone 0 row mid-shelf gives a 1-minute 'interval')
            if (k === 1 && !out.anchorTruncated && (t - anchor) >= stepMs * 0.5) out.intervals.push((t - anchor) / 60000);
        }
        out.lastDropMs = t;
        empty = false;
        pending = null;   // the cycle is closed: a burst still waiting for it is moot
    };

    // Tolerance tracks the real delay spread (Japan p10–p90 ≈ 110–129m on a 118m median → ±15%).
    // UK/Canada blips and mini top-ups land 10–90m after an empty, far outside this.
    const onCycle = (t) => {
        if (anchor === null || stepMs <= 0) return false;
        const k = cyclesSince(t);
        const tol = lateTolMs(spreadMs, stepMs, k) + TAIL_SLACK_MS;
        return Math.abs(t - (anchor + k * stepMs)) <= tol;
    };

    // Witnesses, oldest first: your own buys (items_bought_abroad) and, for Japan / UK / South Africa, Japan Watch departure bursts
    // (several players leaving the country in the same minute = they just bought). One only says something when
    // Prometheus shows the shelf empty around it — then the restock happened in its blind minute.
    // Trust order: tip (applied later) > Prometheus (and your own buys: facts) > fly-out bursts.
    // A burst never overrules Prometheus: it waits until Prometheus has let that cycle's whole window pass with the
    // shelf empty (Prometheus itself says it missed the drop) and only then dates the missed drop. If Prometheus
    // sees the restock first, the burst is dropped. When Prometheus has gone quiet, bursts fill in.
    const buyQ = [
        ...(buys || []).map(b => ({ t: new Date(b.timestamp).getTime(), qty: b.quantity, src: 'buy' })),
        ...(bursts || []).map(b => ({ t: new Date(b.t).getTime(), qty: b.n, src: 'burst' }))
    ].filter(b => b.t > ts(chrono[0])).sort((a, b) => a.t - b.t);
    let bi = 0, lastWitnessT = -Infinity, pending = null;
    const applyWitness = (b) => {
        out.witnessed.push({ t: b.t, qty: b.qty, kind: 'restock', src: b.src });
        closeCycle(b.t);
        lastWitnessT = b.t;
        // it sold out within Prometheus' blind minute, so the shelf is empty again right after
        empty = true; anchor = b.t + 60000; out.lastEmptyMs = anchor; out.anchorTruncated = false; out.anchorSrc = b.src;
    };
    const dueBy = (t) => { const k = cyclesSince(t); return anchor + k * stepMs + lateTolMs(spreadMs, stepMs, k) + GHOST_ROLL_GRACE_MS; };
    const settle = (t) => { if (pending && empty && t >= pending.due) { const b = pending.b; pending = null; applyWitness(b); } };

    for (let i = 1; i < chrono.length; i++) {
        const prev = chrono[i - 1], curr = chrono[i], t = ts(curr);
        settle(t);

        while (bi < buyQ.length && buyQ[bi].t <= t) {
            const b = buyQ[bi++];
            const nextQ = i + 1 < chrono.length ? chrono[i + 1].quantity : 0;
            // empty before, at and just after: if Prometheus sees stock a minute later, it saw the restock itself
            const missedByProm = empty && prev.quantity <= 5 && curr.quantity <= 5 && nextQ <= 5 && (t - b.t) <= TAIL_SLACK_MS;
            if (!missedByProm) continue;              // normal buy / burst on a restock Prometheus recorded
            if (b.t - lastWitnessT <= TAIL_SLACK_MS) {
                // same restock already confirmed by another witness (e.g. your buy in the burst minute)
                out.witnessed.push({ t: b.t, qty: b.qty, kind: 'restock', src: b.src });
                continue;
            }
            if (pending && b.t - pending.b.t <= TAIL_SLACK_MS) {
                if (b.src === 'buy') { pending = null; applyWitness(b); }   // your buy confirms the burst's minute
                continue;
            }
            if (out.anchorTruncated || (b.src === 'buy' && onCycle(b.t))) {
                applyWitness(b);   // your own buy is a fact; with no known cycle yet, a witnessed drop is the first anchor
            } else if (onCycle(b.t)) {
                if (!pending) pending = { b, due: dueBy(b.t) };   // burst: wait for Prometheus to give up on this cycle
            } else {
                out.witnessed.push({ t: b.t, qty: b.qty, kind: 'mini', src: b.src }); // off-cycle: real, but not the clock
            }
        }

        if (!empty) {
            if (curr.quantity >= prev.quantity + th) out.lastDropMs = t;
            else if (curr.quantity <= 5 && prev.quantity > 5) { empty = true; anchor = t; out.lastEmptyMs = t; out.anchorTruncated = false; out.anchorSrc = 'prom'; }
            continue;
        }
        if (curr.quantity <= 5) continue;
        if (curr.quantity >= prev.quantity + th) { closeCycle(t); continue; }
        if (prev.quantity > 5) continue; // still inside the same small jump
        if (onCycle(t)) { out.tails++; closeCycle(t); continue; }
        out.blips++;
    }

    // Prometheus still live: it has watched the shelf until now. Gone quiet (5+ min without a reading): it can't confirm
    // or deny anything since its last reading, so the bursts it hasn't seen fill in.
    const lastRowMs = ts(chrono[chrono.length - 1]);
    if (nowMs - lastRowMs <= 5 * 60000) settle(nowMs);
    else {
        settle(lastRowMs);
        if (pending && empty) { const b = pending.b; pending = null; applyWitness(b); }
        for (; bi < buyQ.length; bi++) {
            const b = buyQ[bi];
            if (b.t <= lastRowMs || b.t - lastWitnessT <= TAIL_SLACK_MS || !empty) continue;
            if (out.anchorTruncated || onCycle(b.t)) applyWitness(b);
        }
    }
    out.pendingBurst = pending ? pending.b.t : 0;

    // Shelf still empty at the end: predicted drops that have already passed are ghosts
    if (empty && anchor !== null && stepMs > 0 && !out.anchorTruncated) {
        const lastDataMs = ts(chrono[chrono.length - 1]);
        const endCheckMs = Math.max(lastDataMs, nowMs);
        for (let i = 1; i < 100; i++) {
            const g = anchor + i * stepMs;
            if (g + lateTolMs(spreadMs, stepMs, i) + GHOST_ROLL_GRACE_MS >= endCheckMs || g > lastDataMs + stepMs) break;
            out.ghostTimes.push(g);
        }
    }
    return out;
};

// Own blip-filtered analysis wins; prom_country_radar (whose trigger IS reset by blips) is only a
// fallback when the fetched window holds no usable event — e.g. Argentina's 12h cycle.
const resolveEmptyDrop = (an, radarEmptyMs, radarDropMs) => ({
    emptyMs: (an.lastEmptyMs && !an.anchorTruncated) ? an.lastEmptyMs : (radarEmptyMs || an.lastEmptyMs || 0),
    dropMs: an.lastDropMs || radarDropMs || 0
});

const median = (arr) => {
    const a = [...arr].sort((x, y) => x - y), m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * Two passes: the first (stepping by your delay) collects clean intervals, whose median becomes the
 * real cycle step for the second pass. Falls back to a stored median, then to your delay.
 */
const analyzeHistoryAuto = (chrono, cc, delayMs, nowMs = Date.now(), buys = [], bursts = []) => {
    const stored = parseInt(localStorage.getItem(`uks_rollstep_${cc}`)) || 0;
    const first = analyzeHistory(chrono, cc, stored || delayMs, nowMs, buys, bursts);
    let stepMs = stored || delayMs;
    if (first.intervals.length >= 3) {
        stepMs = median(first.intervals) * 60000;
        try { localStorage.setItem(`uks_rollstep_${cc}`, String(Math.round(stepMs))); } catch (e) {}
    }
    const res = analyzeHistory(chrono, cc, stepMs, nowMs, buys, bursts);
    res.stepMs = stepMs;
    return res;
};

// Your purchases of an item in a country since sinceIso (country_code is filled by process_torn_purchases)
const fetchBuys = (itemId, cc, sinceIso) =>
    fetchWrapper(`${DB_URL}/rest/v1/items_bought_abroad?item_id=eq.${itemId}&country_code=eq.${cc}&timestamp=gte.${encodeURIComponent(sinceIso)}&select=timestamp,quantity&order=timestamp.asc&limit=500`, DB_HEADERS).catch(() => []);

// Window for buys/bursts fetched alongside the history (the cached history spans ~16h), so they needn't wait for it
const sinceWide = () => new Date(Date.now() - 26 * 3600e3).toISOString();

// Japan Watch follows the three Xanax countries; WATCH and STALKER show the one picked in the country dropdown
// (Japan when the dropdown is on a country it doesn't follow).
const JW = { jap: { name: 'Japan', short: 'Japan', flag: '🇯🇵' }, uni: { name: 'the UK', short: 'UK', flag: '🇬🇧' }, sou: { name: 'South Africa', short: 'S. Africa', flag: '🇿🇦' } };
const jwCC = () => { const c = localStorage.getItem('uks_target_country'); return JW[c] ? c : 'jap'; };
const jwNote = () => JW[localStorage.getItem('uks_target_country')] ? ''
    : '<div style="font-size:10px; color:#fa5; text-align:center;">Japan Watch follows Japan, the UK and South Africa — showing Japan. Pick one of those in the country list to switch.</div>';

// Departure bursts for a Japan Watch country. A few rows a day.
const fetchBursts = (cc, sinceIso) => !JW[cc] || !sinceIso ? Promise.resolve([])
    : fetchWrapper(`${DB_URL}/rest/v1/rpc/jw_bursts?p_since=${encodeURIComponent(sinceIso)}&p_country=${cc}`, DB_HEADERS).then(r => Array.isArray(r) ? r : []).catch(() => []);

// ─── STOCK HISTORY CACHE ─────────────────────────────────────────────────────
// Snipe, Radar and Watch all need the last ~1500 Prometheus rows per country. Re-downloading them every minute
// cost ~80 KB per country per refresh (Supabase free plan: 5 GB egress/month). Instead the rows live on the device
// (localStorage, compact) and each refresh asks only for rows newer than the newest one held: ~0.2 KB.
const HIST_MAX = 1000,   // Supabase returns at most 1000 rows per request anyway
      HIST_FRESH_MS = 20000, HIST_FULL_EVERY_MS = 12 * 3600e3;
const histMem = {};
const histKey = (itemId, cc) => `uks_hist_${itemId}_${cc}`;
const histLoad = (k) => {
    if (histMem[k]) return histMem[k];
    try {
        const o = JSON.parse(localStorage.getItem(k) || 'null');
        if (o && Array.isArray(o.r)) {
            histMem[k] = { full: o.f || 0, ts: 0, rows: o.r.map(([t, q, c]) => ({ created_at: t, quantity: q, cost: c })) };
            return histMem[k];
        }
    } catch (e) {}
    return null;
};
const histSave = (k, c) => {
    // created_at kept as the exact string: a ms-rounded copy would make 'newer than' return the newest row again
    try { localStorage.setItem(k, JSON.stringify({ f: c.full, r: c.rows.map(r => [r.created_at, r.quantity, r.cost]) })); } catch (e) {}
};
// Newest first, like the old queries returned
const getHistory = async (itemId, cc, limit = HIST_MAX) => {
    const k = histKey(itemId, cc), sel = 'created_at,quantity,cost';
    const base = `${DB_URL}/rest/v1/prom_stock_history?item_id=eq.${itemId}&country_code=eq.${cc}&select=${sel}&order=created_at.desc`;
    let c = histLoad(k);
    const now = Date.now();
    if (c && c.rows.length && now - c.full < HIST_FULL_EVERY_MS) {
        if (now - c.ts < HIST_FRESH_MS) return c.rows.slice(0, limit);
        const fresh = await fetchWrapper(`${base}&created_at=gt.${encodeURIComponent(c.rows[0].created_at)}&limit=${HIST_MAX}`, DB_HEADERS);
        if (Array.isArray(fresh) && fresh.length) {
            const seen = new Set(c.rows.slice(0, 50).map(r => r.created_at));   // belt and braces: never duplicate a row
            c.rows = [...fresh.filter(r => !seen.has(r.created_at)), ...c.rows].slice(0, HIST_MAX);
        }
        c.ts = now;
        if (Array.isArray(fresh) && fresh.length) histSave(k, c);
        return c.rows.slice(0, limit);
    }
    // First load on this device, or a full refresh every 12h to stay exact
    const rows = await fetchWrapper(`${base}&limit=${HIST_MAX}`, DB_HEADERS);
    c = { rows: Array.isArray(rows) ? rows : [], ts: now, full: now };
    histMem[k] = c; histSave(k, c);
    return c.rows.slice(0, limit);
};

// ─── CSS ─────────────────────────────────────────────────────────────────────
const injectStyles = () => {
    if (document.getElementById('uk-sniper-styles')) return;
    const style = document.createElement('style');
    style.id = 'uk-sniper-styles';
    style.innerHTML = `
        #uk-sniper-panel { background:#151515; border:1px solid #333; border-radius:6px; margin-bottom:12px; padding:10px; font-family:Arial,sans-serif; width:100%; box-sizing:border-box; display:flex; flex-direction:column; box-shadow: 0 2px 4px rgba(0,0,0,0.5); }
        .uks-tab-group { display:flex; border-bottom:1px solid #333; margin-bottom:10px; }
        .uks-tab { flex:1; text-align:center; padding:8px 1px; font-size:10.5px; white-space:nowrap; font-weight:bold; color:#666; cursor:pointer; transition: 0.2s; border-bottom:2px solid transparent;}
        .uks-tab:hover { color:#aaa; }
        .uks-tab.active { color:#88ccff; border-bottom-color:#88ccff; background: rgba(136, 204, 255, 0.05); }
        #uks-main-view { display:flex; flex-direction:column; gap:10px; }
        .uks-header { display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #222; padding-bottom:8px; flex-wrap:wrap; gap:8px; }
        .uks-badges { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
        .uks-qty { font-size:12px; color:#aaa; font-weight:bold; background:#1a3a5a; padding:5px 8px; border-radius:4px; border:1px solid #2a5a8a; }
        .uks-drop { font-size:12px; color:#aaa; font-weight:bold; background:#1e1e1e; padding:5px 8px; border-radius:4px; border:1px solid #333; transition: color 0.3s; }
        .uks-btn-icon { cursor:pointer; background:#1e1e1e; border:1px solid #333; border-radius:4px; padding:4px 6px; font-size:14px; transition:0.2s; user-select:none; }
        .uks-btn-icon:hover { background:#2a2a2a; border-color:#555; }
        .uks-btn-icon.active { border-color:#88ccff; color:#88ccff; }
        .uks-body { display:flex; justify-content:space-between; align-items:center; gap:6px; }
        .uks-col { display:flex; flex-direction:column; gap:4px; }
        .uks-label { font-size:10px; color:#888; font-weight:bold; text-transform:uppercase; text-align:center; letter-spacing:0.5px; }
        .uks-input { background:#0a0a0a; color:#88ccff; border:1px solid #333; border-radius:4px; padding:10px 4px; font-size:15px; font-weight:bold; text-align:center; outline:none; width:100%; box-sizing:border-box; -webkit-appearance: none; }
        .uks-res { background:#0a0a0a; color:#555; border:1px solid #333; border-radius:4px; padding:10px 4px; font-size:15px; font-weight:bold; text-align:center; width:100%; box-sizing:border-box; transition: all 0.2s; line-height:1.15; }
        .uks-pulse { animation: pulseText 1.5s infinite; color:#88ccff; }
        .uks-footer { border-top:1px dashed #333; padding-top:10px; display:flex; flex-direction:column; gap:8px; }
        .uks-info-row { font-size:12px; display:flex; justify-content:space-between; align-items:center; }
        .uks-clickable { cursor:pointer; transition:0.2s; border-bottom:1px dashed transparent; }
        .uks-clickable:hover { filter:brightness(1.3); border-bottom-color:#88ccff; }
        .uks-btn-history { background: #222; color: #8cf; border: 1px solid #333; border-radius: 4px; padding: 6px 8px; font-size: 11px; font-weight: bold; cursor: pointer; transition: background 0.2s; width: 100%; text-transform: uppercase;}
        .uks-btn-history:hover { background: #333; border-color: #444; }
        .uks-history-wrapper { display: none; padding: 10px; background: #111; border: 1px solid #2a2a2a; border-radius: 6px; overflow: hidden; }
        .uks-history-wrapper canvas { width: 100% !important; max-height: 150px !important; }
        .uks-graph-legend { display:flex; justify-content:center; gap:14px; font-size:10px; color:#888; margin-bottom:6px; flex-wrap:wrap; }
        .uks-graph-legend span { display:inline-flex; align-items:center; gap:4px; }
        .uks-ledger-box { background:#111; border:1px solid #222; padding:8px; text-align:center; border-radius: 6px; }
        .uks-ledger-box div:first-child { font-size:9px; color:#888; text-transform:uppercase; font-weight:bold; }
        .uks-ledger-box div:last-child { font-size:14px; font-weight:bold; margin-top:3px; }
        .uks-ledger-row { display:flex; justify-content:space-between; font-size:12px; padding:6px 0; border-bottom:1px solid #222; }
        .uks-ledger-row:last-child { border-bottom: none; }
        .uks-ledger-note { font-size:9px; color:#555; text-align:center; margin-top:8px; }
        .loading-text { text-align: center; color: #888; font-size: 11px; padding: 10px; }
        @keyframes pulseText { 0% { opacity: 0.6; } 50% { opacity: 1; } 100% { opacity: 0.6; } }
        @keyframes highlightBlink { 0% { border-color: #5f5; } 100% { border-color: #333; } }
        .uks-updated { animation: highlightBlink 1s ease-out; }
        .jw-strip { display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:10px; color:#777; background:#111; border:1px solid #222; border-radius:6px; padding:6px 8px; }
        .jw-dot { width:8px; height:8px; border-radius:50%; display:inline-block; }
        .jw-grid3 { display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; }
        .jw-stat { background:#111; border:1px solid #222; border-radius:6px; padding:8px 4px; text-align:center; }
        .jw-stat .k { font-size:9px; color:#888; text-transform:uppercase; font-weight:bold; letter-spacing:0.5px; }
        .jw-stat .v { font-size:20px; font-weight:bold; margin-top:2px; }
        .jw-stat .d { font-size:10px; margin-top:1px; }
        .jw-card { background:#111; border:1px solid #222; border-radius:6px; padding:10px; display:flex; flex-direction:column; gap:6px; }
        .jw-card h4 { margin:0; font-size:10px; color:#888; text-transform:uppercase; letter-spacing:0.5px; }
        .jw-row { display:flex; justify-content:space-between; align-items:center; font-size:12px; gap:8px; }
        .jw-row .l { color:#888; }
        .jw-badge { font-size:10px; font-weight:bold; padding:2px 6px; border-radius:10px; white-space:nowrap; }
        .jw-hours { display:flex; gap:4px; }
        .jw-hours span { font-size:10px; color:#666; border:1px solid #333; border-radius:4px; padding:2px 6px; cursor:pointer; }
        .jw-hours span.on { color:#88ccff; border-color:#88ccff; }
        .jw-table { width:100%; border-collapse:collapse; font-size:11px; }
        .jw-table th { color:#666; font-size:9px; text-transform:uppercase; text-align:left; padding:3px 2px; border-bottom:1px solid #333; }
        .jw-table td { padding:5px 2px; border-bottom:1px solid #1e1e1e; color:#ccc; }
        .jw-help { font-size:10px; color:#666; line-height:1.45; }
        .rk-seg { display:flex; gap:4px; }
        .rk-seg span { flex:1; text-align:center; font-size:11px; font-weight:bold; color:#666; border:1px solid #333; border-radius:4px; padding:6px 4px; cursor:pointer; }
        .rk-seg span.on { color:#88ccff; border-color:#88ccff; background:rgba(136,204,255,0.06); }
        .rk-row { display:flex; align-items:center; gap:8px; padding:8px 0; border-bottom:1px solid #1e1e1e; }
        .rk-row.mine { background:rgba(255,204,51,0.08); border-left:3px solid #ffcc33; padding-left:6px; margin-left:-9px; }
        .rk-row.mine-low { background:rgba(221,170,85,0.05); border-left:3px solid #8a6a33; padding-left:6px; margin-left:-9px; }
        .rk-row:last-child { border-bottom:none; }
        .rk-n { width:20px; text-align:right; color:#555; font-size:11px; font-weight:bold; flex:none; }
        .rk-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
        .rk-name { color:#ddd; font-size:12px; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-decoration:none; }
        .rk-sub { color:#777; font-size:10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .rk-ff { flex:none; min-width:38px; text-align:center; font-size:11px; font-weight:bold; border-radius:4px; padding:3px 4px; border:1px solid #333; }
        .rk-ff div { font-size:8px; font-weight:normal; opacity:0.8; }
        .rk-x { flex:none; cursor:pointer; font-size:11px; color:#888; border:1px solid #333; border-radius:4px; padding:4px 6px; background:#151515; }
        .rk-x.on { color:#f77; border-color:#a33; }
        .sk-x { cursor:pointer; color:#777; margin-left:4px; }
        .rk-chips { display:flex; flex-wrap:wrap; gap:4px; align-items:center; font-size:10px; color:#777; }
        .rk-chip { background:#2a1414; color:#f99; border:1px solid #5a2a2a; border-radius:10px; padding:2px 7px; cursor:pointer; }
        .rk-chip.me { background:#1a1a2a; color:#99f; border-color:#2a2a5a; cursor:default; }
        .rk-filt { display:flex; align-items:center; gap:6px; font-size:11px; color:#aaa; flex-wrap:wrap; }
        .rk-filt input[type=number] { width:44px; background:#0a0a0a; color:#88ccff; border:1px solid #333; border-radius:4px; padding:3px; font-weight:bold; text-align:center; }
        .rk-atk { flex:none; font-size:11px; font-weight:bold; color:#fff; background:#7a1d1d; border:1px solid #a33; border-radius:4px; padding:5px 7px; text-decoration:none; }
    `;
    document.head.appendChild(style);
};

// ─── FETCH WRAPPER ───────────────────────────────────────────────────────────
const fetchOnce = (url, headers = {}) => new Promise((resolve, reject) => {
    if (typeof GM_xmlhttpRequest === 'function' || (typeof GM !== 'undefined' && GM.xmlHttpRequest)) {
        const req = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : GM.xmlHttpRequest;
        req({ method:'GET', url, headers, onload: r => r.status === 200 ? resolve(JSON.parse(r.responseText)) : reject(`HTTP ${r.status}`), onerror: reject });
    } else fetch(url, { headers }).then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`)).then(resolve).catch(reject);
});
// Our backend answers 500 when a read hits its 3 s limit during a busy moment: try once more after a short pause
const fetchWrapper = (url, headers = {}) => fetchOnce(url, headers).catch(e =>
    url.includes('.supabase.co/') && /HTTP 5\d\d/.test(String(e))
        ? new Promise(r => setTimeout(r, 1500)).then(() => fetchOnce(url, headers)) : Promise.reject(e));

const formatMins = (mins) => {
    const m = Math.floor(mins);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
};

const parseDelayToMs = (str) => {
    if (!str) return 0;
    if (String(str).includes(':')) {
        const [hh, mm] = String(str).split(':').map(Number);
        return (((hh || 0) * 60) + (mm || 0)) * 60000;
    }
    return (Number(str) || 0) * 60000;
};

const formatMoney = (v) => {
    const abs = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (abs >= 1000000) return `${sign}$${(abs / 1000000).toFixed(2)}m`;
    if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(0)}k`;
    return `${sign}$${Math.round(abs).toLocaleString()}`;
};

const formatHHMM = (ms) => {
    const d = new Date(ms);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
};

// ─── SNIPE TAB PROFIT BAR ─────────────────────────────────────────────────────
const renderProfitBar = async (countryCode, currentQty, currentCost) => {
    const bar = document.getElementById('uks-profit-bar');
    if (!bar) return;

    if (!currentCost) {
        bar.innerHTML = '<span style="color:#555;">Profit: no cost data</span>';
        return;
    }

    const apiKey = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '';
    const capacity = parseInt(localStorage.getItem('uks_capacity')) || 30;
    const itemId = String(getTargetItemId(countryCode));

    let mkt;
    try { mkt = await fetchCheap5Avg(itemId, apiKey); } catch (e) { mkt = { avg: 0 }; }

    // Country may have changed while we were fetching
    const activeSel = document.getElementById('uks-country-select');
    if (!activeSel || activeSel.value !== countryCode) return;

    const marketAvg = mkt?.avg || 0;
    if (marketAvg <= 0) {
        bar.innerHTML = '<span style="color:#555;">Profit: no market price found</span>';
        return;
    }

    const perItem = marketAvg - currentCost;
    const perTrip = perItem * capacity;
    const carryable = Math.min(capacity, currentQty || 0);
    const realTrip = perItem * carryable;
    const margin = ((perItem / currentCost) * 100);
    const col = perItem < 0 ? '#f55' : '#5f5';

    bar.innerHTML = `
        <span style="color:#888;">
            Market: <span style="color:#88ccff; font-weight:bold;">${formatMoney(marketAvg)}</span>
            ${mkt.src === 'market' ? '<span style="color:#666;" title="Item market fallback">IM</span>' : ''}
            <span style="color:#444;"> | </span>
            Profit: <span style="color:${col}; font-weight:bold;">${formatMoney(perItem)}</span>/item
            <span style="color:#666;">(${margin >= 0 ? '+' : ''}${margin.toFixed(0)}%)</span>
        </span>
        <span style="color:#888;">
            ${capacity} items →
            <span style="color:${perTrip < 0 ? '#f55' : '#a855f7'}; font-weight:bold; font-size:13px;">${formatMoney(perTrip)}</span>
            ${carryable < capacity ? `<span style="color:#fa5;"> (only ${carryable} in stock → ${formatMoney(realTrip)})</span>` : ''}
        </span>
    `;
};

// ─── RADAR LOGIC (ZERO-TO-DROP + GHOST CYCLE + SQUEEZE CHAINING) ──────────────
const runRadarLogic = async () => {
    const resEl = document.getElementById('uks-radar-view');
    if (resEl.style.display === 'none') return;

    if (!resEl.dataset.loaded) resEl.innerHTML = '<div class="loading-text">Scanning global airspace and prices...</div>';

    try {
        const since = sinceWide();
        const apiKeyForPrices = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '';
        const uniqueItemIds = [...new Set(CODES.map(cc => String(getTargetItemId(cc))))];
        const [radarDataRaw, stockRows, buyRows, burstsAll, priceResults] = await Promise.all([
            fetchWrapper(`${DB_URL}/rest/v1/prom_country_radar?select=*`, DB_HEADERS),
            Promise.all(CODES.map(cc =>
                getHistory(getTargetItemId(cc), cc, HIST_MAX).catch(() => [])   // same window as Snipe/Watch, so every tab shows the same times
            )),
            Promise.all(CODES.map(cc => fetchBuys(getTargetItemId(cc), cc, since))),
            Promise.all(Object.keys(JW).map(c => fetchBursts(c, since))),
            // Live market prices for profit calc (bazaar avg of 5 cheapest, market fallback)
            Promise.all(uniqueItemIds.map(id => fetchCheap5Avg(id, apiKeyForPrices).catch(() => ({ avg: 0, src: null }))))
        ]);

        const liveData = {}, histData = {}, buysByCc = {}, burstsBy = {};
        Object.keys(JW).forEach((c, i) => { burstsBy[c] = burstsAll[i] || []; });
        CODES.forEach((cc, i) => { histData[cc] = stockRows[i] || []; liveData[cc] = histData[cc][0] || {}; buysByCc[cc] = buyRows[i] || []; });
        const marketPrices = {};
        uniqueItemIds.forEach((id, i) => { marketPrices[id] = priceResults[i]; });

        const capacity = parseInt(localStorage.getItem('uks_capacity')) || 30;

        // Only show countries this script tracks, even if the DB view still returns others
        const radarData = (radarDataRaw || []).filter(r => CODES.includes(r.country_code));

        if (radarData.length === 0) {
            resEl.innerHTML = '<div class="loading-text" style="color:#fa5;">No tracked countries in prom_country_radar. Update the view/table in Supabase.</div>';
            return;
        }

        const now = Date.now();
        let cardsData = [];

        radarData.forEach(row => {
            const cc = row.country_code;
            const lData = liveData[cc] || {};

            const localFlightMins = parseInt(localStorage.getItem(`uks_flight_mins_${cc}`)) || getDefaultFlightMins(cc);
            const flightMs = localFlightMins * 60000;

            const delayStr = localStorage.getItem(`uks_radardelay_${cc}`) || getDefaultDelay(cc);
            const targetDelayMs = parseDelayToMs(delayStr);

            const an = analyzeHistoryAuto([...(histData[cc] || [])].reverse(), cc, targetDelayMs, now, buysByCc[cc], burstsBy[cc] || []);
            const { emptyMs, dropMs } = resolveEmptyDrop(an,
                row.last_emptied_at ? new Date(row.last_emptied_at).getTime() : 0,
                row.last_dropped_at ? new Date(row.last_dropped_at).getTime() : 0);

            const ghost = applyTip(calcGhostCycle(emptyMs, dropMs, lData.quantity, targetDelayMs, flightMs, now, an.stepMs, getSpreadMs(cc)), cc, flightMs, now, an.stepMs);
            const isWaiting = ghost.isWaiting;
            let departMs = 0;
            let diffMins = 0;

            if (!isWaiting) {
                departMs = ghost.departMs;
                diffMins = Math.ceil((departMs - now) / 60000);
            }

            cardsData.push({
                row,
                localFlightMins,
                flightMs,
                emptyMs,
                dropMs,
                targetDelayMs,
                isWaiting,
                ghost,
                departMs,
                diffMins
            });
        });

        let futureFlights = cardsData.filter(c => !c.isWaiting && c.diffMins > 0).sort((a, b) => a.departMs - b.departMs);
        let cards = [];

        cardsData.forEach(c => {
            let statusText = '';
            let colorClass = '';
            let sortVal = 0;
            let squeezeText = '';

            if (c.isWaiting) {
                statusText = c.ghost.reason === 'IN_STOCK' ? 'WAITING FOR STOCK TO EMPTY' : 'NO EMPTY DATA YET';
                colorClass = 'color:#666; font-style:italic;';
                sortVal = 99999;
            } else {
                const timeStr = formatHHMM(c.departMs);
                const dropTimeStr = formatHHMM(c.ghost.targetLandingMs) + fmtWindow(c.ghost.windowMs);
                const uncertainTag = c.ghost.uncertain ? ' <span style="color:#f55;" title="Too many unseen cycles — treat as a guess">⚠ UNCERTAIN</span>' : '';
                const ghostBadge = c.ghost.tip
                    ? `<br><span style="color:${TIP_COLOR}; font-size:10px; font-weight:bold;" title="Drop time you entered from a tip (${fmtTct(c.ghost.targetLandingMs)} TCT)">🕵 TIP DROP ${dropTimeStr}</span>`
                    : c.ghost.cycle > 1
                    ? `<br><span style="color:#ffaa55; font-size:10px; font-weight:bold;" title="Prometheus missed ${c.ghost.cycle - 1} actual drop(s). Departure targets the early edge of the window.">👻 FROM GHOST DROP #${c.ghost.cycle - 1} (Drop ~${dropTimeStr})${uncertainTag}</span>`
                    : `<br><span style="color:#666; font-size:10px; font-weight:normal;">Drop ~${dropTimeStr}</span>`;

                if (c.diffMins <= 15 && c.diffMins >= -30) {
                    let nextOtherFlight = futureFlights.find(f => f.row.country_code !== c.row.country_code);

                    if (nextOtherFlight) {
                        const landingMs = now + c.flightMs;
                        const trueReturnMs = Math.max(landingMs, c.ghost.targetLandingMs) + 120000 + c.flightMs;

                        if (trueReturnMs < nextOtherFlight.departMs) {
                            const bufferMins = Math.floor((nextOtherFlight.departMs - trueReturnMs) / 60000);
                            const nextName = (TRACKED[nextOtherFlight.row.country_code] || {}).abbr || nextOtherFlight.row.country_code.toUpperCase();

                            squeezeText = `<br><span style="color:#a855f7; font-size:10px; display:inline-block; margin-top:2px;">⚡ SQUEEZE OK (+${bufferMins}m buffer before ${nextName})</span>`;
                        }
                    }
                }

                if (c.diffMins > 10) {
                    statusText = `DEPART AT ${timeStr}${ghostBadge}`;
                    colorClass = c.ghost.tip ? `color:${TIP_COLOR}; font-weight:bold;` : c.ghost.cycle > 1 ? 'color:#ffaa55; font-weight:bold;' : 'color:#5f5; font-weight:bold;';
                    sortVal = c.diffMins;
                } else if (c.diffMins >= 0 && c.diffMins <= 10) {
                    statusText = `DEPART AT ${timeStr} (NOW)${ghostBadge}${squeezeText}`;
                    colorClass = 'color:#fa5; font-weight:bold; animation: pulseText 1.5s infinite;';
                    sortVal = c.diffMins;
                } else if (c.diffMins >= -30 && c.diffMins < 0) {
                    statusText = `MISSED (WAS ${timeStr}) → NEXT ${formatHHMM(c.ghost.nextCycleDepartMs)}${ghostBadge}${squeezeText}`;
                    colorClass = 'color:#f55;';
                    sortVal = 10000 + Math.abs(c.diffMins);
                } else {
                    statusText = `IN FLIGHT / DROP AT ~${dropTimeStr} (NEXT ${formatHHMM(c.ghost.nextCycleDepartMs)})${ghostBadge}`;
                    colorClass = 'color:#88ccff;';
                    sortVal = 15000;
                }
            }

            const flag = (TRACKED[c.row.country_code] || {}).flag || '✈️';

            const lData = liveData[c.row.country_code] || {};
            const stockStr = lData.quantity !== undefined ? lData.quantity.toLocaleString() : '--';
            const priceStr = lData.cost ? '$' + lData.cost.toLocaleString() : '--';

            // Profit: market value per item minus abroad cost, times how many you can carry
            const itemId = String(getTargetItemId(c.row.country_code));
            const mkt = marketPrices[itemId] || {};
            const marketAvg = mkt.avg || 0;
            const cost = lData.cost || 0;
            const hasProfit = marketAvg > 0 && cost > 0;
            const perItem = hasProfit ? marketAvg - cost : 0;
            const perTrip = perItem * capacity;
            // Can't carry more than they have in stock
            const carryable = Math.min(capacity, lData.quantity || 0);
            const realTrip = perItem * carryable;

            cards.push({
                name: `${flag} ${c.row.country_name}`, flight: c.localFlightMins,
                statusText, colorClass, sortVal, stockStr, priceStr,
                hasProfit, perItem, perTrip, carryable, realTrip,
                marketSrc: mkt.src
            });
        });

        cards.sort((a,b) => a.sortVal - b.sortVal);

        const money = formatMoney;

        resEl.dataset.loaded = '1';
        resEl.innerHTML = `
            <div style="font-size:10px; color:#888; text-transform:uppercase; text-align:center; margin-bottom:8px; letter-spacing:0.5px;">
                Zero-to-Drop + Auto Ghost Roll <span style="color:#444;">|</span> Capacity: ${capacity}
            </div>
            <div style="display:flex; flex-direction:column; gap:6px;">
                ${cards.map(c => `
                    <div style="background:#111; border:1px solid #222; border-radius:6px; padding:10px; display:flex; justify-content:space-between; align-items:center;">
                        <div style="display:flex; flex-direction:column; gap:4px;">
                            <span style="font-weight:bold; color:#ccc; font-size:13px;">${c.name}</span>
                            <span style="font-size:10px; color:#666;">
                                Flight: ${c.flight}m <span style="color:#444;">|</span>
                                Stock: <span style="color:#88ccff;">${c.stockStr}</span> <span style="color:#444;">|</span>
                                Cost: <span style="color:#5f5;">${c.priceStr}</span>
                            </span>
                            <span style="font-size:10px; color:#666;">
                                ${c.hasProfit ? `
                                    Profit: <span style="color:${c.perItem < 0 ? '#f55' : '#5f5'}; font-weight:bold;">${money(c.perItem)}</span>/item
                                    <span style="color:#444;">|</span>
                                    <span style="color:${c.perTrip < 0 ? '#f55' : '#a855f7'}; font-weight:bold;">${money(c.perTrip)}</span>/trip
                                    ${c.carryable < capacity ? `<span style="color:#fa5;"> (only ${c.carryable} in stock → ${money(c.realTrip)})</span>` : ''}
                                    ${c.marketSrc === 'market' ? '<span style="color:#888;" title="Item market fallback"> IM</span>' : ''}
                                ` : '<span style="color:#555;">Profit: no price data</span>'}
                            </span>
                        </div>
                        <div style="text-align:right; font-size:12px; line-height:1.25; ${c.colorClass}">
                            ${c.statusText}
                        </div>
                    </div>
                `).join('')}
            </div>
            <div class="uks-ledger-note" style="margin-top:10px;">Adjust your Target Delays in the Settings panel (⚙️).</div>
        `;

    } catch (e) {
        resEl.innerHTML = '<div class="loading-text" style="color:#f55;">Failed to load airspace data.</div>';
    }
};

// ─── WATCH TAB (JAPAN WATCH) ─────────────────────────────────────────────────
// Japan Watch (Supabase, friends' keys) polls the factions where Japan runners sit and logs who is in Japan,
// flying in, and leaving. When Xanax drops, the people waiting buy and fly home in the same minute: a burst of
// departures marks the restock even when it sold out before Prometheus looked.
const fmtAgo = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'now' : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`; };
const jwDelta = (now, then) => {
    if (now == null || then == null) return '<span style="color:#555;">—</span>';
    const d = now - then;
    if (d === 0) return '<span style="color:#666;">= 10m ago</span>';
    return `<span style="color:${d > 0 ? '#5f5' : '#f88'};">${d > 0 ? '▲' : '▼'} ${Math.abs(d)} vs 10m</span>`;
};

// Fill gaps with the last known value (Prometheus and the tick don't land on every minute), and remember
// which minutes hold a real reading so the cursor can snap to them.
const prepWatchSeries = (series) => {
    let q = null, qt = null, h = null, ht = null;
    return series.map(s => {
        const t = new Date(s.t).getTime();
        if (s.pq != null) { q = s.pq; qt = t; }
        if (s.here != null) { h = s.here; ht = t; }
        return { ...s, ms: t, fq: q, fqAt: qt, fh: h, fhAt: ht, real: s.pq != null || s.here != null || s.dep > 0 || !!s.buy };
    });
};

const WC = { W: 340, H: 160, P: { t: 12, r: 32, b: 22, l: 26 } };

const drawWatchChart = (raw, threshold) => {
    const series = prepWatchSeries(raw);
    const { W, H, P } = WC, iW = W - P.l - P.r, iH = H - P.t - P.b, n = series.length;
    if (n < 2) return '<div class="loading-text">Not enough data yet.</div>';
    const x = i => P.l + (i / (n - 1)) * iW;
    const maxDep = Math.max(threshold + 1, ...series.map(s => s.dep || 0));
    const maxHere = Math.max(5, ...series.map(s => s.fh || 0));
    const maxQ = Math.max(100, ...series.map(s => s.fq || 0));
    const yDep = v => P.t + iH - (v / maxDep) * iH;
    const yHere = v => P.t + iH - (v / maxHere) * iH;
    const yQ = v => P.t + iH - (v / maxQ) * iH;
    const bw = Math.max(1.2, iW / n * 0.8);

    const bars = series.map((s, i) => s.dep > 0
        ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${yDep(s.dep).toFixed(1)}" width="${bw.toFixed(1)}" height="${(P.t + iH - yDep(s.dep)).toFixed(1)}" fill="${s.dep >= threshold ? '#ff5555' : '#ffaa55'}" opacity="${s.dep >= threshold ? 1 : 0.6}"/>` : '').join('');
    // Stock is a step line: the shelf holds its value until the next reading
    const stepPath = (key, y) => {
        let d = '', prev = null;
        series.forEach((s, i) => {
            const v = s[key]; if (v == null) return;
            d += prev == null ? `M${x(i).toFixed(1)},${y(v).toFixed(1)} ` : `H${x(i).toFixed(1)} V${y(v).toFixed(1)} `;
            prev = v;
        });
        return d;
    };
    const linePath = (key, y) => series.reduce((d, s, i) => s[key] == null ? d : d + `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(s[key]).toFixed(1)} `, '');
    const restockMarks = series.map((s, i) => (i > 0 && s.pq > 5 && (series[i - 1].fq ?? 0) <= 5)
        ? `<polygon points="${x(i).toFixed(1)},${P.t + iH + 1} ${(x(i) - 4).toFixed(1)},${P.t + iH + 8} ${(x(i) + 4).toFixed(1)},${P.t + iH + 8}" fill="#88ccff"/>` : '').join('');
    const buyMarks = series.map((s, i) => s.buy ? `<text x="${x(i).toFixed(1)}" y="${P.t + 2}" text-anchor="middle" font-size="10" fill="#33dd77">★</text>` : '').join('');
    const thrY = yDep(threshold).toFixed(1);
    const ticks = [0, Math.floor((n - 1) / 2), n - 1].map(i => `<text x="${x(i).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="#555" font-size="9">${formatHHMM(series[i].ms)}</text>`).join('');
    const fmtK = v => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v);

    return `
        <svg id="jw-chart" viewBox="0 0 ${W} ${H}" width="100%" style="display:block; touch-action:none; overflow:visible;">
            <line x1="${P.l}" y1="${P.t + iH}" x2="${P.l + iW}" y2="${P.t + iH}" stroke="#333"/>
            <line x1="${P.l}" y1="${P.t}" x2="${P.l + iW}" y2="${P.t}" stroke="#1e1e1e"/>
            <line x1="${P.l}" y1="${thrY}" x2="${P.l + iW}" y2="${thrY}" stroke="#ff5555" stroke-dasharray="3,3" opacity="0.5"/>
            <text x="${P.l - 3}" y="${thrY}" text-anchor="end" dominant-baseline="middle" fill="#ff7777" font-size="8">${threshold}</text>
            <text x="${P.l - 3}" y="${P.t + 3}" text-anchor="end" fill="#ffaa55" font-size="8">${maxDep}</text>
            <text x="${P.l + iW + 3}" y="${P.t + 3}" fill="#88ccff" font-size="8">${fmtK(maxQ)}</text>
            <text x="${P.l + iW + 3}" y="${P.t + 12}" fill="#33dd77" font-size="8">${maxHere}</text>
            ${bars}
            <path d="${stepPath('fq', yQ)}" fill="none" stroke="#88ccff" stroke-width="1.4" opacity="0.9"/>
            <path d="${linePath('fh', yHere)}" fill="none" stroke="#33dd77" stroke-width="1.2" opacity="0.85"/>
            ${restockMarks}${buyMarks}${ticks}
            <line id="jw-vline" x1="0" y1="${P.t}" x2="0" y2="${P.t + iH}" stroke="#fff" stroke-dasharray="2,3" opacity="0"/>
            <circle id="jw-dot-q" r="3.5" fill="#88ccff" stroke="#fff" stroke-width="1" opacity="0"/>
            <circle id="jw-dot-h" r="3.5" fill="#33dd77" stroke="#fff" stroke-width="1" opacity="0"/>
            <rect id="jw-overlay" x="${P.l}" y="${P.t}" width="${iW}" height="${iH}" fill="transparent" style="cursor:crosshair;"/>
        </svg>
        <div id="jw-chart-info" style="font-size:10px; color:#888; text-align:center; min-height:28px; line-height:1.4;">Tap or hover the chart — it snaps to the nearest reading</div>
        <div class="uks-graph-legend" style="margin:0;">
            <span><span style="color:#ffaa55;">▮</span> Left ${JW[jwCC()].short} /min</span>
            <span><span style="color:#ff5555;">▮</span> Burst (≥${threshold})</span>
            <span><span style="color:#33dd77;">━</span> In ${JW[jwCC()].short}</span>
            <span><span style="color:#88ccff;">━</span> Shop stock</span>
            <span><span style="color:#88ccff;">▲</span> Prom restock</span>
            <span><span style="color:#33dd77;">★</span> You bought</span>
        </div>`;
};

const wireWatchChart = (raw, threshold) => {
    const series = prepWatchSeries(raw);
    const svg = document.getElementById('jw-chart'), ov = document.getElementById('jw-overlay');
    const vl = document.getElementById('jw-vline'), info = document.getElementById('jw-chart-info');
    const dq = document.getElementById('jw-dot-q'), dh = document.getElementById('jw-dot-h');
    if (!svg || !ov || series.length < 2) return;
    const { W, H, P } = WC, iW = W - P.l - P.r, iH = H - P.t - P.b, n = series.length;
    const x = i => P.l + (i / (n - 1)) * iW;
    const maxHere = Math.max(5, ...series.map(s => s.fh || 0));
    const maxQ = Math.max(100, ...series.map(s => s.fq || 0));
    const realIdx = series.map((s, i) => s.real ? i : -1).filter(i => i >= 0);
    const show = (e) => {
        const r = svg.getBoundingClientRect();
        const cx = e.touches ? e.touches[0].clientX : e.clientX;
        const raw = ((((cx - r.left) / r.width) * W) - P.l) / iW * (n - 1);
        // snap to the nearest minute that holds a real reading
        let i = Math.max(0, Math.min(n - 1, Math.round(raw)));
        if (realIdx.length) i = realIdx.reduce((best, k) => Math.abs(k - raw) < Math.abs(best - raw) ? k : best, realIdx[0]);
        const s = series[i], sx = x(i);
        vl.setAttribute('x1', sx); vl.setAttribute('x2', sx); vl.setAttribute('opacity', '0.6');
        if (s.fq != null) { dq.setAttribute('cx', sx); dq.setAttribute('cy', P.t + iH - (s.fq / maxQ) * iH); dq.setAttribute('opacity', '1'); } else dq.setAttribute('opacity', '0');
        if (s.fh != null) { dh.setAttribute('cx', sx); dh.setAttribute('cy', P.t + iH - (s.fh / maxHere) * iH); dh.setAttribute('opacity', '1'); } else dh.setAttribute('opacity', '0');
        const stale = (at) => at && at < s.ms ? ` <span style="color:#555;">(read ${formatHHMM(at)})</span>` : '';
        info.innerHTML = `<b style="color:#ccc;">${formatHHMM(s.ms)}</b>
            · stock <b style="color:#88ccff;">${s.fq != null ? s.fq.toLocaleString() : '—'}</b>${stale(s.fqAt)}
            · in ${JW[jwCC()].short} <b style="color:#33dd77;">${s.fh ?? '—'}</b>${stale(s.fhAt)}<br>
            left this minute <b style="color:${s.dep >= threshold ? '#ff7777' : '#ffaa55'};">${s.dep}</b>${s.dep >= threshold ? ' <b style="color:#ff7777;">BURST</b>' : ''}
            · inbound ${s.inb ?? '—'}${s.buy ? ` · <span style="color:#33dd77;">★ you bought ${s.buy}</span>` : ''}`;
    };
    const hide = () => { vl.setAttribute('opacity', '0'); dq.setAttribute('opacity', '0'); dh.setAttribute('opacity', '0'); };
    ov.addEventListener('mousemove', show);
    ov.addEventListener('mouseleave', hide);
    ov.addEventListener('touchstart', e => { e.preventDefault(); show(e); }, { passive: false });
    ov.addEventListener('touchmove', e => { e.preventDefault(); show(e); }, { passive: false });
};

const runWatchLogic = async () => {
    const el = document.getElementById('uks-watch-view');
    if (!el || el.style.display === 'none') return;
    if (!el.dataset.loaded) el.innerHTML = '<div class="loading-text">Reading Japan Watch...</div>';
    const hours = parseInt(localStorage.getItem('uks_watch_hours')) || 3;
    const jc = jwCC(), JN = JW[jc];
    if (el.dataset.cc !== jc) { el.dataset.cc = jc; el.dataset.loaded = ''; el.innerHTML = `<div class="loading-text">Reading Japan Watch (${JN.short})...</div>`; }
    try {
        const since = sinceWide();
        const [p, jhist, buys, burstsW] = await Promise.all([
            fetchWrapper(`${DB_URL}/rest/v1/rpc/jw_panel?p_hours=${hours}&p_country=${jc}`, DB_HEADERS),
            getHistory(206, jc, 1500).catch(() => []),
            fetchBuys(206, jc, since),
            fetchBursts(jc, since)
        ]);
        if (el.style.display === 'none' || jwCC() !== jc) return;

        // Our own prediction for this country (same model as the Snipe tab)
        let modelHtml = '<span style="color:#555;">—</span>';
        if (Array.isArray(jhist) && jhist.length) {
            const delayMs = parseDelayToMs(localStorage.getItem(`uks_radardelay_${jc}`) || getDefaultDelay(jc));
            const flightMs = (parseInt(localStorage.getItem(`uks_flight_mins_${jc}`)) || parseInt(getDefaultFlightMins(jc))) * 60000;
            const an = analyzeHistoryAuto([...jhist].reverse(), jc, delayMs, Date.now(), buys, burstsW);
            const r = resolveEmptyDrop(an, 0, 0);
            const g = applyTip(calcGhostCycle(r.emptyMs, r.dropMs, jhist[0].quantity, delayMs, flightMs, Date.now(), an.stepMs, getSpreadMs(jc)), jc, flightMs, Date.now(), an.stepMs);
            if (g.tip) modelHtml = `<b style="color:${TIP_COLOR};">${formatHHMM(g.targetLandingMs)}</b> <span style="color:#666;">🕵 tip (${fmtTct(g.targetLandingMs)} TCT)</span>`;
            else if (g.isWaiting) modelHtml = g.reason === 'IN_STOCK' ? '<span style="color:#88ccff;">In stock now</span>' : '<span style="color:#555;">No empty seen yet</span>';
            else modelHtml = `<b style="color:${g.cycle > 1 ? '#ffaa55' : '#5f5'};">~${formatHHMM(g.targetLandingMs)}${fmtWindow(g.windowMs)}</b> <span style="color:#666;">${g.cycle > 1 ? `👻 ghost #${g.cycle - 1}` : 'confirmed cycle'}</span>`;
        }

        const cur = p.current || {}, ago = p.ago10 || {};
        const lastTick = p.last_tick ? new Date(p.last_tick).getTime() : 0;
        const live = lastTick && (Date.now() - lastTick) < 3 * 60000;
        const series = p.series || [];
        const recentDep = series.slice(-5).reduce((a, s) => a + (s.dep || 0), 0);
        const bursts = p.bursts || [];
        const lastBurst = bursts[0];
        const lastProm = (p.prom_restocks || [])[0];

        const promBadge = (b) => b.prom_at
            ? `<span class="jw-badge" style="background:#13304a; color:#88ccff;">Prom saw ${formatHHMM(new Date(b.prom_at).getTime())}</span>`
            : `<span class="jw-badge" style="background:#3a2610; color:#ffaa55;">👻 Prom missed</span>`;

        const signalHtml = lastBurst ? `
            <div class="jw-row"><span class="l">Last burst</span>
                <span><b style="color:#ff7777; font-size:14px;">${formatHHMM(new Date(lastBurst.t).getTime())}</b> <span style="color:#666;">(${fmtAgo(new Date(lastBurst.t).getTime())})</span></span></div>
            <div class="jw-row"><span class="l">Players left at once</span><span><b>${lastBurst.n}</b> <span style="color:#666;">vs ~${Math.round(p.background || 0)}/min normally</span></span></div>
            <div class="jw-row"><span class="l">Matches</span><span>${promBadge(lastBurst)}${lastBurst.buy ? ' <span class="jw-badge" style="background:#103a20; color:#33dd77;">★ you bought</span>' : ''}</span></div>`
            : `<div class="jw-row"><span class="l">Last burst</span><span style="color:#666;">None yet in 24h — needs ${p.threshold}+ leaving in one minute</span></div>`;

        const hoursBtns = [1, 3, 6, 12].map(h => `<span data-h="${h}" class="${h === hours ? 'on' : ''}">${h}h</span>`).join('');

        el.dataset.loaded = '1';
        el.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:8px;">
                ${jwNote()}
                <div class="jw-strip">
                    <span class="jw-dot" style="background:${live ? '#5f5' : '#f55'};"></span>
                    <b style="color:${live ? '#5f5' : '#f55'};">${live ? 'LIVE' : 'STALE'}</b>
                    <span>updated ${lastTick ? fmtAgo(lastTick) : 'never'}</span><span style="color:#333;">|</span>
                    <span>🔑 ${p.keys_active}/${p.keys_total} keys · ${cur.calls || 0} calls/min</span><span style="color:#333;">|</span>
                    <span>🏴 ${p.factions_scanned}/${p.factions_total} factions · ${p.factions_japan} with ${JN.short} runners</span><span style="color:#333;">|</span>
                    <span>👤 ${p.tracked_players} players tracked</span>
                </div>

                <div style="font-size:10px; color:#666; text-align:center;">Right now, in the ${cur.hot_polled || 0} most-watched factions</div>
                <div class="jw-grid3">
                    <div class="jw-stat"><div class="k">${JN.flag} In ${JN.short}</div><div class="v" style="color:#33dd77;">${cur.here ?? '—'}</div><div class="d">${jwDelta(cur.here, ago.here)}</div>${p.here_hosp ? `<div class="d" style="color:#f88;" title="Self-hospitalised or mugged: can't buy or fly until out">🏥 ${p.here_hosp} in hospital</div>` : ''}</div>
                    <div class="jw-stat"><div class="k">✈️ Flying in</div><div class="v" style="color:#88ccff;">${cur.inbound ?? '—'}</div><div class="d">${jwDelta(cur.inbound, ago.inbound)}</div></div>
                    <div class="jw-stat"><div class="k">🏠 Flying home</div><div class="v" style="color:#ffaa55;">${cur.leaving ?? '—'}</div><div class="d">${jwDelta(cur.leaving, ago.leaving)}</div></div>
                </div>

                <div class="jw-card">
                    <h4>🚨 Restock signal</h4>
                    ${signalHtml}
                    <div class="jw-row"><span class="l">Left ${JN.short}, last 5 min</span><span><b style="color:${recentDep >= p.threshold ? '#ff7777' : '#ccc'};">${recentDep}</b></span></div>
                    <div style="height:1px; background:#222;"></div>
                    <div class="jw-row"><span class="l">Prometheus last restock</span><span>${lastProm ? `<b style="color:#88ccff;">${formatHHMM(new Date(lastProm).getTime())}</b> <span style="color:#666;">(${fmtAgo(new Date(lastProm).getTime())})</span>` : '<span style="color:#555;">none in 24h</span>'}</span></div>
                    <div class="jw-row"><span class="l">Our model: next drop</span><span>${modelHtml}</span></div>
                </div>

                <div class="jw-card">
                    <div style="display:flex; justify-content:space-between; align-items:center;"><h4>📈 ${JN.short}, last ${hours}h</h4><div class="jw-hours" id="jw-hours">${hoursBtns}</div></div>
                    ${drawWatchChart(series, p.threshold)}
                </div>

                <div class="jw-card">
                    <h4>🗂 Bursts, last 24h</h4>
                    ${bursts.length ? `<table class="jw-table">
                        <tr><th>Time</th><th>Left</th><th>Prometheus</th><th>You</th></tr>
                        ${bursts.slice(0, 12).map(b => `<tr>
                            <td><b>${formatHHMM(new Date(b.t).getTime())}</b> <span style="color:#555; font-size:9px;">${fmtAgo(new Date(b.t).getTime())}</span></td>
                            <td style="color:#ff7777; font-weight:bold;">${b.n}</td>
                            <td>${promBadge(b)}</td>
                            <td>${b.buy ? `<span style="color:#33dd77;">★ ${b.buy}</span>` : '<span style="color:#444;">—</span>'}</td></tr>`).join('')}
                    </table>` : '<div style="font-size:11px; color:#555; text-align:center; padding:6px;">No bursts in the last 24h.</div>'}
                </div>

                <div class="jw-help">
                    <b style="color:#888;">How to read it:</b> when Xanax drops, the players waiting in ${JN.name} buy and fly home within a minute,
                    so a <span style="color:#ff7777;">red bar</span> marks a restock even when it sold out before Prometheus looked
                    (<span style="color:#ffaa55;">👻 Prom missed</span>). The counts cover the factions where ${JN.short} runners show up most, not all of Torn. Players in hospital there (self-hosp or mugged) count as in ${JN.name}; they can't buy or fly until they're out.
                    Switch country with the country list on SNIPE. UK and South Africa tracking started Nov 19, so their bursts and flight times fill in over the first days.
                    Trust order for the departure time: 🕵 tip you typed &gt; 📡 Restock Helper time (needs your own subscription + Public key, set under the tip box) &gt; 📡 Prometheus (and ★ your own buys) &gt; ✈ fly-out bursts. A burst never overrules Prometheus:
                    it only dates a drop once Prometheus has let that cycle's window pass with the shelf empty (it missed the drop), or when Prometheus has gone quiet.
                </div>
            </div>`;

        wireWatchChart(series, p.threshold);
        document.getElementById('jw-hours').addEventListener('click', (e) => {
            const h = e.target.closest('[data-h]');
            if (!h) return;
            localStorage.setItem('uks_watch_hours', h.dataset.h);
            runWatchLogic();
        });
    } catch (e) {
        el.innerHTML = `<div class="loading-text" style="color:#f55;">Failed to load Japan Watch (${String(e).replace(/</g, '&lt;')}).</div>`;
    }
};

// ─── SHARED: player helpers (STALKER) ─────────────────────────────────────────
const escH = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Hospital behaviour in Japan. Self-hosp (Ipecac, wrong blood bag, losing an attack on purpose) is how runners
// dodge muggers; being mugged / hospitalised BY someone there doesn't make them harder to hit.
// easy = 2+ stays seen and never self-hospitalised.
const hospInfo = (p) => {
    const v = p.visits || 0, sh = p.self_hosp_visits || 0, hit = Math.max(0, (p.hosp_visits || 0) - sh);
    const hitTxt = hit ? ` · <span style="color:#fa5;" title="${escH(p.hosp_reason || '')}">hit ${hit}x</span>` : '';
    if (sh > 0) {
        const r = sh / Math.max(v, 1);
        return { score: Math.max(0, 1 - r), html: `<span style="color:${r >= 0.5 ? '#f77' : '#fa5'};" title="${escH(p.hosp_reason || '')}">🛡 self-hosp ${sh}/${v} stays</span>${hitTxt}` };
    }
    if (v < 2) return { score: 0.5, html: `<span style="color:#666;">${v ? '1 stay seen' : 'no stays seen yet'}</span>${hitTxt}` };
    return { score: 1, html: `<span style="color:#5f5;">✓ never self-hosp (${v} stays)</span>${hitTxt}` };
};

// FFScouter: one request for the players on screen, kept 6 h. Reads RR Mug Watch / Mistype Hunter / RW Scanner copies too.
const FFC = { m: new Map(), err: '', TTL: 6 * 3600e3 };
for (const src of ['rwscan_ff', 'mth_ff', 'rrm_ff', 'uks_ff']) {
    try { for (const [id, v] of Object.entries(JSON.parse(localStorage.getItem(src) || '{}') || {})) if (v && Date.now() - v.at < FFC.TTL) FFC.m.set(+id, v); } catch (e) {}
}
const ffKey = () => {
    const own = (localStorage.getItem('uks_ffkey') || '').trim();
    if (own) return own;
    try { const rr = JSON.parse(localStorage.getItem('rrm_set') || '{}'); if ((rr.ffKey || '').trim()) return rr.ffKey.trim(); } catch (e) {}
    return (localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '').trim();
};
const ffFetch = async (ids) => {
    const want = ids.filter(id => !FFC.m.has(+id));
    if (!want.length || FFC.err || !ffKey()) return;
    for (let i = 0; i < want.length; i += 100) {
        let j;
        try { j = await fetchWrapper(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(ffKey())}&targets=${want.slice(i, i + 100).join(',')}`); }
        catch (e) { FFC.err = String(e); return; }
        if (!Array.isArray(j)) { FFC.err = String((j && (j.error || j.message)) || 'bad reply'); return; }
        for (const x of j) FFC.m.set(+x.player_id, { ff: x.fair_fight == null ? null : +x.fair_fight, bsh: x.bs_estimate_human || '', at: Date.now() });
        for (const id of want.slice(i, i + 100)) if (!FFC.m.has(+id)) FFC.m.set(+id, { ff: null, bsh: '', at: Date.now() });
    }
    const out = {}; for (const [k, v] of FFC.m) if (Date.now() - v.at < FFC.TTL) out[k] = v;
    try { localStorage.setItem('uks_ff', JSON.stringify(out)); } catch (e) {}
};
const ffBadge = (id) => {
    const f = FFC.m.get(+id);
    if (!f) return `<div class="rk-ff" style="color:#555;">FF ?</div>`;
    if (f.ff == null) return `<div class="rk-ff" style="color:#666;" title="FFScouter has no estimate">FF —</div>`;
    const c = f.ff <= 2 ? '#5f5' : f.ff <= 3 ? '#fa5' : '#f77';
    return `<div class="rk-ff" style="color:${c}; border-color:${c}55;">${f.ff.toFixed(2)}${f.bsh ? `<div>${escH(f.bsh)}</div>` : ''}</div>`;
};

// Factions never to attack: your own (from your profile) + the ones you exclude here
const getExcl = () => { try { return JSON.parse(localStorage.getItem('uks_rank_excl') || '[]') || []; } catch (e) { return []; } };
const setExcl = (list) => { try { localStorage.setItem('uks_rank_excl', JSON.stringify(list)); } catch (e) {} };
const getMe = async () => {
    try { const m = JSON.parse(localStorage.getItem('uks_me') || 'null'); if (m && Date.now() - m.at < 6 * 3600e3) return m; } catch (e) {}
    const key = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '';
    if (!key) return { fac: 0, facName: '' };
    try {
        const j = await fetchWrapper(`https://api.torn.com/v2/user/profile?key=${key}&comment=xsniper`);
        const pr = (j && j.profile) || {};
        const me = { id: +pr.id || 0, fac: +pr.faction_id || 0, facName: '', at: Date.now() };
        if (me.fac) { try { const f = await fetchWrapper(`https://api.torn.com/v2/faction/${me.fac}/basic?key=${key}&comment=xsniper`); me.facName = (f && f.basic && f.basic.name) || ''; } catch (e) {} }
        localStorage.setItem('uks_me', JSON.stringify(me));
        return me;
    } catch (e) { return { fac: 0, facName: '' }; }
};

// job tags (weekly job check by Japan Watch): only two company perks matter for a mug
//   Clothing Store 7★+: 75% incoming mug reduction · Lingerie Store 5★+: +50% speed & dex without armor, 10★: free business class
const jobTags = (p) => {
    const t = [];
    if (p.mugprot) t.push(`<span style="color:#ff7777; font-weight:bold;" title="${escH(p.job_name || 'Clothing Store')} (${p.job_rating}★): 75% incoming mug reduction">🧥 mug −75%</span>`);
    if (+p.job_type === 32 && p.job_rating >= 5) t.push(`<span style="color:#ffaa55;" title="${escH(p.job_name || 'Lingerie Store')} (${p.job_rating}★): +50% passive speed &amp; dexterity when not wearing armor">👙 +50% spd/dex</span>`);
    if (p.biz) t.push(`<span style="color:#88ccff;" title="10★ Lingerie Store: free business class upgrades">💼 business class</span>`);
    return t.join(' · ');
};
const hideMugProt = () => localStorage.getItem('uks_hide_mugprot') === '1';

// ─── STALKER: players about to land in Japan ──────────────────────────────────
// ETA = when Japan Watch saw them take off + their own flight time to that country (learned from their last flights,
// same plane) or the usual time for their plane. Precise for the factions polled every minute; factions checked
// rarely only give a rough window, listed apart.
let stalkCache = { ts: 0, win: 0, cc: '', data: null };
// Your mugs (from your own attack + travel logs, synced by the backend every 5 min): in Torn vs abroad
let mugStats = { ts: 0, data: null };
const MUG_TTL_MS = 5 * 60000;
const loadMugStats = async () => {
    if (mugStats.data && Date.now() - mugStats.ts < MUG_TTL_MS) return mugStats.data;
    try { mugStats = { ts: Date.now(), data: await fetchWrapper(`${DB_URL}/rest/v1/rpc/me_mug_stats`, DB_HEADERS) }; } catch (e) {}
    return mugStats.data;
};
// Bazaar: checked once per trip by the backend (it can't be opened or closed while flying / abroad)
const bzTag = (p) => p.bz === 'open' ? '<span style="color:#ffcc33;" title="Bazaar open this trip: sales money lands on hand">🏪 bazaar open</span>'
    : p.bz === 'closed' ? '<span style="color:#666;" title="Has a bazaar, closed this trip">🏪 closed</span>' : '';
// ─── MUGS TAB ────────────────────────────────────────────────────────────────
// Money you mugged, from your own attack log (money mugged) + travel log (Torn vs abroad), synced by the backend every 5 min
const MUG_C = { torn: '#33dd77', abroad: '#ffaa55' };
const mugSeries = {};   // unit → { ts, data }
const loadMugSeries = async (unit, force) => {
    const c = mugSeries[unit];
    if (!force && c && Date.now() - c.ts < MUG_TTL_MS) return c.data;
    const data = await fetchWrapper(`${DB_URL}/rest/v1/rpc/me_mug_series?p_unit=${unit}`, DB_HEADERS);
    mugSeries[unit] = { ts: Date.now(), data };
    return data;
};
// Your own history with this player (from your mug log): how much you've taken from them before
const agoShort = (ms) => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
// ⭐ My list: players always tracked every minute (their faction joins the every-minute list; no faction = checked one by one).
// Tap ⭐/☆ on any row to add or remove; the list itself sits at the bottom of STALKER.
let pinCache = { ts: 0, data: null };
const loadPins = async (force) => {
    if (!force && pinCache.data && Date.now() - pinCache.ts < 60000) return pinCache.data;
    try { pinCache = { ts: Date.now(), data: await fetchWrapper(`${DB_URL}/rest/v1/rpc/jw_pin_list`, DB_HEADERS) }; } catch (e) {}
    return pinCache.data || [];
};
const pinStar = (p) => `<span class="sk-pin" data-pin="${p.id}" data-on="${p.pin ? 1 : 0}" title="${p.pin ? 'On your list (tap to remove)' : 'Add to your list: always tracked every minute'}"
    style="cursor:pointer; margin-right:3px; color:${p.pin ? '#ffcc33' : '#555'};">${p.pin ? '⭐' : '☆'}</span>`;
const pinSet = async (ids, on) => {
    const r = await fetch(`${DB_URL}/rest/v1/rpc/jw_pin_set`, { method: 'POST', headers: { ...DB_HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_ids: ids, p_on: on }) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    pinCache.ts = 0; stalkCache.ts = 0;
};
const pinWhere = (x) => {
    const n = (JW[x.cc] || {}).short || '';
    return x.loc === 'here' ? `<b style="color:#33dd77;">${(JW[x.cc] || {}).flag || ''} in ${n}</b>`
        : x.loc === 'inbound' ? `<b style="color:#88ccff;">✈ flying to ${n}</b> <span style="color:#666;">since ${formatHHMM(new Date(x.since).getTime())}</span>`
        : x.loc === 'returning' ? `<span style="color:#aaa;">✈ flying home from ${n}</span>`
        : x.status ? `<span style="color:#666;">${escH(x.status)}</span>` : '<span style="color:#555;">looking them up…</span>';
};
// Last action, from the faction member lists (fresh within a minute for factions checked every minute; others are
// re-read every 5 min for the country you're looking at). Online / Idle / Offline as Torn said at that check, plus how long ago they acted.
const laState = (p) => {
    if (!p.la_ts) return '';
    const now = Date.now(), m = Math.max(0, Math.round((now - new Date(p.la_ts).getTime()) / 60000));
    const checked = p.last_seen ? Math.round((now - new Date(p.last_seen).getTime()) / 60000) : 0;
    return checked <= 3 && p.la ? p.la : (m < 5 ? 'Online' : m < 15 ? 'Idle' : 'Offline');
};
const laTag = (p) => {
    if (!p.la_ts) return '';
    const now = Date.now(), m = Math.max(0, Math.round((now - new Date(p.la_ts).getTime()) / 60000));
    const checked = p.last_seen ? Math.round((now - new Date(p.last_seen).getTime()) / 60000) : 0;
    const st = laState(p);
    const ago = m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${Math.floor(m / 1440)}d`;
    const [ic, col] = st === 'Online' ? ['🟢', '#33dd77'] : st === 'Idle' ? ['🟡', '#ddbb33'] : ['⚫', '#888'];
    return ` <span style="font-size:10px; color:${col}; font-weight:normal;" title="Last action ${new Date(p.la_ts).toLocaleTimeString()}${checked > 3 ? ` · checked ${checked}m ago` : ''}">${ic} ${st}${st === 'Online' && m < 1 ? '' : ` · ${ago}`}${checked > 3 ? ` <span style="color:#555;">(${checked}m old)</span>` : ''}</span>`;
};
// Carrier stars, from the last 14 days in this country (backend sp = {n: trips, m: usual stay in minutes, b: drop buys}).
// A drop buy = left within 3 min of a restock: they waited there with cash and bought Xanax. From your own Japan mugs:
//   ★★★ 3+ drop buys → ~3 in 4 had $1m+ (median $1.97m), also when only drop buys made BEFORE each mug are counted
// 1–2 drop buys did not hold up that test (median $113k, below unrated players), so there is no ★★ tier. They spend the cash at the drop, so hit them between landing and the restock.
// ★★★★ = a ★★★ buyer you have already taken $1m+ from in a single mug: proven carrier
const stars = (p) => { const s = p.sp; if (!s) return 0;
    return s.b >= 3 ? (p.mine && +p.mine.best >= 1e6 ? 4 : 3) : 0; };
const stayTxt = (m) => m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
const starTag = (p) => {
    const s = p.sp, k = stars(p);
    if (!s || (!s.n && !s.b)) return '<span style="color:#555;" title="No trips here in the last 14 days">new here</span>';
    const bits = [];
    if (s.b) bits.push(`${s.b} drop buy${s.b === 1 ? '' : 's'}`);
    bits.push(`${s.n} trip${s.n === 1 ? '' : 's'}`);
    if (s.m != null) bits.push(`usually stays ${stayTxt(s.m)}`);
    const t = `${bits.join(' · ')} <span style="color:#555;">(14d)</span>`;
    if (k === 4) return `<b style="color:#ffdd44; text-shadow:0 0 4px rgba(255,204,51,0.6);" title="★★★ repeat buyer and you already took $1m+ from them in one mug">★★★★ proven</b> <span style="color:#bbb;">· best mug ${formatMoney(+p.mine.best)} · ${t}</span>`;
    if (k === 3) return `<b style="color:#ffcc33;" title="Left right after 3+ restocks in 14 days: repeat Xanax buyer. About 3 in 4 of these had $1m+ when you mugged them">★★★ almost sure</b> <span style="color:#bbb;">· ${t}</span>`;
    if (s.n >= 5 && s.m > 90) return `<span style="color:#777;" title="Flies here often but usually stays for hours: rarely carries much">🐌 lingers · ${t}</span>`;
    return `<span style="color:#666;">${t}</span>`;
};
// rows of players you've mugged before stand out: gold = $1m+ taken from them in total, dim gold = less
const mineCls = (p) => !p.mine || !p.mine.n ? '' : (+p.mine.total >= 1e6 ? ' mine' : ' mine-low');
const mineTag = (p) => {
    const m = p.mine;
    if (!m || !m.n) return '';
    const tot = +m.total || 0, col = tot >= 1e6 ? '#ffcc33' : tot > 0 ? '#ddaa55' : '#777';
    return `<span style="color:${col};" title="Your mugs on this player: ${m.n}, total ${formatMoney(tot)}, best ${formatMoney(+m.best || 0)}, last ${new Date(m.last).toLocaleString()}">💰 you mugged ${m.n}× · <b>${formatMoney(tot)}</b>${m.n > 1 ? ` (best ${formatMoney(+m.best || 0)})` : ''} · ${agoShort(new Date(m.last).getTime())}</span>`;
};
const mugCell = (x, label, sub) => `<div class="jw-stat" style="flex:1 1 45%;"><div class="k">${label}${sub ? ` <span style="color:#555; font-weight:normal;">${sub}</span>` : ''}</div>
    <div class="v" style="color:#33dd77;">${formatMoney(x.money)}</div>
    <div style="font-size:9px; color:#888;">${x.n} mugs · <span style="color:${MUG_C.torn};">🏙 ${formatMoney(x.torn)}</span> · <span style="color:${MUG_C.abroad};">✈ ${formatMoney(x.abroad)}</span></div></div>`;
const mugLabel = (ms, unit) => {
    const d = new Date(ms), mo = d.toLocaleString('en', { month: 'short', timeZone: 'UTC' });
    return unit === 'month' || unit === 'life' ? `${mo} '${String(d.getUTCFullYear()).slice(2)}` : `${mo} ${d.getUTCDate()}`;
};
// bars stacked Torn + abroad per day / week / month; Lifetime = running total
const mugChart = (rows, unit) => {
    if (!rows.length) return '<div class="loading-text">No mugs yet.</div>';
    const W = 600, H = 170, L = 46, B = 18, T = 8, iw = W - L - 4, ih = H - B - T;
    let pts = rows.map(r => ({ t: new Date(r.t).getTime(), torn: +r.torn, abroad: +r.abroad, n: +r.n }));
    if (unit === 'life') { let a = 0, b = 0, n = 0; pts = pts.map(p => ({ t: p.t, torn: (a += p.torn), abroad: (b += p.abroad), n: (n += p.n) })); }
    const max = Math.max(1, ...pts.map(p => p.torn + p.abroad)), y = v => T + ih - (v / max) * ih, bw = iw / pts.length;
    const grid = [0, 0.5, 1].map(f => `<line x1="${L}" x2="${W - 4}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#2a2a2a"/>
        <text x="${L - 4}" y="${y(max * f) + 3}" fill="#666" font-size="9" text-anchor="end">${formatMoney(max * f)}</text>`).join('');
    const ticks = [0, Math.floor((pts.length - 1) / 2), pts.length - 1].filter((v, i, a) => a.indexOf(v) === i)
        .map(i => `<text x="${L + bw * (i + 0.5)}" y="${H - 4}" fill="#666" font-size="9" text-anchor="middle">${mugLabel(pts[i].t, unit)}</text>`).join('');
    let body;
    if (unit === 'life') {
        const line = (f, c) => `<polyline fill="none" stroke="${c}" stroke-width="2" points="${pts.map((p, i) => `${L + bw * (i + 0.5)},${y(f(p))}`).join(' ')}"/>`;
        body = line(p => p.torn + p.abroad, '#ddd') + line(p => p.abroad, MUG_C.abroad) + line(p => p.torn, MUG_C.torn);
    } else {
        body = pts.map((p, i) => { const x = L + bw * i + bw * 0.15, w = Math.max(1, bw * 0.7);
            return `<rect x="${x}" y="${y(p.torn)}" width="${w}" height="${T + ih - y(p.torn)}" fill="${MUG_C.torn}"/>`
                 + `<rect x="${x}" y="${y(p.torn + p.abroad)}" width="${w}" height="${y(p.torn) - y(p.torn + p.abroad)}" fill="${MUG_C.abroad}"/>`; }).join('');
    }
    // full-height tap targets: tap/hover a period to read it
    const hit = pts.map((p, i) => `<rect class="mug-hit" data-i="${i}" x="${L + bw * i}" y="${T}" width="${bw}" height="${ih}" fill="transparent" style="cursor:pointer;">
        <title>${mugLabel(p.t, unit)}: ${formatMoney(p.torn + p.abroad)} · ${p.n} mugs</title></rect>`).join('');
    return { svg: `<svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">${grid}${body}${ticks}${hit}</svg>`, pts };
};
const runMugLogic = async (force) => {
    const el = document.getElementById('uks-mug-view');
    if (!el) return;
    const unit = localStorage.getItem('uks_mug_unit') || 'day';
    if (!el.dataset.loaded) el.innerHTML = '<div class="loading-text">Reading your mugs...</div>';
    try {
        if (force) mugStats.ts = 0;
        const [m, rows] = await Promise.all([loadMugStats(), loadMugSeries(unit === 'life' ? 'month' : unit, force)]);
        if (el.style.display === 'none' || !m || !m.life) return;
        el.dataset.loaded = '1';
        const ch = mugChart(rows || [], unit);
        const periodName = { day: 'day', week: 'week', month: 'month', life: 'month' }[unit];
        const ok = m.torn_stat == null || Math.abs(m.torn_stat - m.life.money) < 1000;
        const recent = (m.recent || []).map(r => { const t = new Date(r.t);
            return `<div style="display:flex; gap:6px; align-items:center; font-size:11px; padding:3px 0; border-bottom:1px solid #222;">
                <span style="color:#666; width:74px; flex:none;">${t.toLocaleDateString('en', { month: 'short', day: 'numeric' })} ${formatHHMM(t.getTime())}</span>
                <span style="flex:none;">${r.abroad ? '✈' : '🏙'}</span>
                <b style="color:${+r.money ? '#33dd77' : '#666'}; flex:1;">${formatMoney(+r.money)}</b>
                <a href="https://www.torn.com/profiles.php?XID=${r.defender}" target="_blank" style="color:#88ccff; text-decoration:none;" title="#${r.defender}">${r.name ? escH(r.name) : `#${r.defender}`}</a>
                ${r.anon ? '<span title="Stealthed">🕶</span>' : ''}</div>`; }).join('');
        el.innerHTML = `<div style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${mugCell(m.today, '💸 Today', 'since 00:00 TCT')}${mugCell(m.d7, '💸 7 days')}
                ${mugCell(m.d30, '💸 30 days')}${mugCell(m.life, '💸 Lifetime')}
            </div>
            <div class="rk-seg" data-seg="mugunit">${Object.entries({ day: 'Daily', week: 'Weekly', month: 'Monthly', life: 'Lifetime' })
                .map(([v, l]) => `<span data-v="${v}" class="${v === unit ? 'on' : ''}">${l}</span>`).join('')}</div>
            <div class="jw-card" style="padding:6px;">
                <div style="display:flex; justify-content:space-between; font-size:10px; color:#888; margin-bottom:4px;">
                    <span>${{ day: 'Per day, last 30 days', week: 'Per week, last 26 weeks', month: 'Per month', life: 'Running total' }[unit]} (TCT)</span>
                    <span><span style="color:${MUG_C.torn};">■</span> Torn <span style="color:${MUG_C.abroad};">■</span> abroad${unit === 'life' ? ' <span style="color:#ddd;">━</span> total' : ''}</span>
                </div>
                ${ch.svg || ch}
                <div id="mug-pick" style="font-size:11px; color:#aaa; text-align:center; min-height:15px; margin-top:3px;">Tap a ${periodName} to see it</div>
            </div>
            <div class="jw-card" style="padding:6px 8px; gap:0;">
                <div style="font-size:10px; color:#888; margin-bottom:2px;">Last mugs</div>${recent || '<div class="loading-text">None yet.</div>'}
            </div>
            <div id="mug-who" class="jw-card" style="padding:6px 8px; gap:2px;"></div>
            <div style="font-size:9px; color:#555; line-height:1.4;">
                From your own attack log (money mugged) and travel log (🏙 in Torn / ✈ abroad = where your last trip took you). Synced every 5 min.
                Lifetime ${ok ? 'matches' : 'differs from'} Torn's money-mugged stat${m.torn_stat != null ? ` (${formatMoney(m.torn_stat)})` : ''}. Biggest mug: ${formatMoney(m.life.best)}. Gross money taken, before your costs.
            </div>
        </div>`;
        el.querySelectorAll('[data-seg="mugunit"] [data-v]').forEach(x => x.addEventListener('click', () => { localStorage.setItem('uks_mug_unit', x.dataset.v); runMugLogic(); }));
        whoRender();
        const pick = el.querySelector('#mug-pick');
        el.querySelectorAll('.mug-hit').forEach(x => x.addEventListener('click', () => {
            const p = ch.pts[+x.dataset.i];
            pick.innerHTML = `<b>${unit === 'week' ? 'Week of ' : ''}${mugLabel(p.t, unit)}</b>${unit === 'life' ? ' (total so far)' : ''}: <b style="color:#33dd77;">${formatMoney(p.torn + p.abroad)}</b> · ${p.n} mugs ·
                <span style="color:${MUG_C.torn};">🏙 ${formatMoney(p.torn)}</span> · <span style="color:${MUG_C.abroad};">✈ ${formatMoney(p.abroad)}</span>`;
        }));
    } catch (e) {
        el.innerHTML = `<div class="loading-text" style="color:#f77;">Failed to load mugs (${e}).</div>`;
    }
};
// ─── WHO MUGGED ME (stealthed mugs) ─────────────────────────────────────────
// Torn hides a stealthed attacker's name but your attack log still shows the fair fight. FF = 1 + 8/3 × (your BSS ÷ theirs),
// so it gives the attacker's battle stat score. Suspects = players Japan Watch saw in that country at that minute (or, for a
// mug in Torn, who landed home ≤ 45 min before / took off ≤ 20 min after), ranked by how well FFScouter's estimate fits.
const WHO = { att: null, err: '', sel: null, cc: null, sus: null, susErr: '', busy: false, my: null };
const WHO_CC = { jap: '🇯🇵 Japan', uni: '🇬🇧 UK', sou: '🇿🇦 S. Africa', torn: '🏙 Torn' };
const whoKey = () => (localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '').trim();
const whoLoadAttacks = async () => {
    const key = whoKey();
    if (!key) { WHO.err = 'Add your API key first (⚙).'; return; }
    try {
        const j = await fetchWrapper(`https://api.torn.com/v2/user/attacks?filters=incoming&limit=100&sort=desc&key=${key}&comment=xsniper`);
        if (j && j.error) { WHO.err = `Torn: ${j.error.error || j.error.code}`; return; }
        WHO.att = ((j && j.attacks) || []).filter(a => a.is_stealthed && a.result === 'Mugged').slice(0, 12).map(a => ({
            id: a.id, code: a.code, t: a.started * 1000, ff: +((a.modifiers || {}).fair_fight) || 0,
            abroad: +((a.modifiers || {}).overseas) > 1,
            plunder: ((a.finishing_hit_effects || []).find(e => e.name === 'plunder') || {}).value || 0 }));
        WHO.err = '';
    } catch (e) { WHO.err = `Couldn't read your attack log (${e}).`; }
};
// Your battle stat score (√str + √def + √spd + √dex) from Torn; FFScouter's own numbers recalibrate it when they can
const whoMyBss = async () => {
    if (WHO.my) return WHO.my;
    try {
        const j = await fetchWrapper(`https://api.torn.com/v2/user/battlestats?key=${whoKey()}&comment=xsniper`);
        const b = (j && j.battlestats) || {};
        const v = ['strength', 'defense', 'speed', 'dexterity'].map(k => +((b[k] || {}).value) || 0);
        if (v.every(x => x > 0)) WHO.my = v.reduce((s, x) => s + Math.sqrt(x), 0);
    } catch (e) {}
    return WHO.my;
};
// FFScouter stats incl. bss_public (the battle stat score estimate); entries cached by other scripts lack it → re-read
const whoFF = async (ids) => {
    const want = ids.filter(id => { const f = FFC.m.get(+id); return !f || !('bss' in f); });
    if (!ffKey()) return 'no FFScouter key';
    for (let i = 0; i < want.length; i += 100) {
        let j;
        try { j = await fetchWrapper(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(ffKey())}&targets=${want.slice(i, i + 100).join(',')}`); }
        catch (e) { return String(e); }
        if (!Array.isArray(j)) return String((j && (j.error || j.message)) || 'bad reply');
        for (const x of j) FFC.m.set(+x.player_id, { ff: x.fair_fight == null ? null : +x.fair_fight, bsh: x.bs_estimate_human || '',
            bss: x.bss_public == null ? null : +x.bss_public, at: Date.now() });
        for (const id of want.slice(i, i + 100)) if (!FFC.m.has(+id)) FFC.m.set(+id, { ff: null, bsh: '', bss: null, at: Date.now() });
    }
    const out = {}; for (const [k, v] of FFC.m) if (Date.now() - v.at < FFC.TTL) out[k] = v;
    try { localStorage.setItem('uks_ff', JSON.stringify(out)); } catch (e) {}
    return '';
};
// How far a player's BSS is from what the mug's FF says (0 = perfect; log scale, 0.2 ≈ 20% off)
const whoNeed = (ff, my) => ff >= 2.995 ? { hi: 8 / 3 * my / 2 } : ff <= 1.005 ? { lo: 8 / 3 * my / 0.005 } : { v: 8 / 3 * my / (ff - 1) };
const whoErr = (bss, need) => !bss ? null : need.v ? Math.abs(Math.log(bss / need.v))
    : need.hi ? Math.max(0, Math.log(bss / need.hi)) : Math.max(0, Math.log(need.lo / bss));
// Did they mug anyone after your mug? Torn's money-mugged total is public: live (cat=attacking) vs its last snapshot at or
// before the mug (stat=moneymugged&timestamp, day-level). Same number = no mug since → cleared. Your own key, 2 calls each.
const PSC = { live: new Map(), snap: new Map() };
const whoPs = async (id, tSec) => {
    const key = whoKey();
    let live = PSC.live.get(id);
    if (!live || Date.now() - live.at > 5 * 60000) {
        const j = await fetchWrapper(`https://api.torn.com/v2/user/${id}/personalstats?cat=attacking&key=${key}&comment=xsniper`);
        if (j && j.error) throw new Error(j.error.error || j.error.code);
        const v = (((j || {}).personalstats || {}).attacking || {}).networth || {};
        if (v.money_mugged == null) throw new Error('no money_mugged');
        live = { v: +v.money_mugged, at: Date.now() }; PSC.live.set(id, live);
    }
    const sk = `${id}|${tSec}`;
    let snap = PSC.snap.get(sk);
    if (!snap) {
        const j = await fetchWrapper(`https://api.torn.com/v2/user/${id}/personalstats?stat=moneymugged&timestamp=${tSec}&key=${key}&comment=xsniper`);
        if (j && j.error) throw new Error(j.error.error || j.error.code);
        const x = (((j || {}).personalstats) || []).find(e => e.name === 'moneymugged');
        if (!x) throw new Error('no snapshot');
        snap = { v: +x.value, ts: +x.timestamp * 1000 }; PSC.snap.set(sk, snap);
    }
    return { live: live.v, snap: snap.v, snapTs: snap.ts };
};
const WHO_CHECK = 30;   // players checked per mug (2 Torn calls each)
const whoMugCheck = async (m, rows) => {
    // idle through the mug (Japan Watch saw their last action before it, checked after it): free, no API call
    for (const s of rows) if (s.la && s.seen && new Date(s.seen) > m.t + 60000 && new Date(s.la) < m.t - 60000) s.mm = { st: 'idle' };
    const out = (s) => s.mm && (s.mm.st === 'clear' || s.mm.st === 'idle'), tSec = Math.floor(m.t / 1000);
    const resort = () => { for (const s of rows) if (out(s) && !s.out) { s.out = true; s.score += 100; } rows.sort((a, b) => a.score - b.score); };
    resort();
    let n = 0;
    // in rounds until the 15 shown are all checked (cleared ones drop below), at most WHO_CHECK players
    while (n < WHO_CHECK) {
        const todo = rows.filter(s => !out(s)).slice(0, 15).filter(s => !s.mm).slice(0, WHO_CHECK - n);
        if (!todo.length) break;
        let i = 0;
        const worker = async () => { while (i < todo.length) { const s = todo[i++];
            try { const r = await whoPs(+s.id, tSec); s.mm = r.live === r.snap ? { st: 'clear', ts: r.snapTs } : { st: 'since', d: r.live - r.snap, ts: r.snapTs }; }
            catch (e) { s.mm = { st: 'err', e: String(e && e.message || e) }; } } };
        await Promise.all([worker(), worker(), worker(), worker()]);
        n += todo.length; resort();
    }
    return n;
};
const whoPick = async (idx, cc) => {
    const m = WHO.att && WHO.att[idx]; if (!m) return;
    WHO.sel = idx; WHO.cc = cc || null; WHO.sus = null; WHO.susErr = ''; WHO.busy = true; whoRender();
    try {
        const me = await getMe();
        const q = `p_at=${encodeURIComponent(new Date(m.t).toISOString())}${cc ? `&p_cc=${cc}` : ''}${me.id ? `&p_me=${me.id}` : ''}`;
        const r = await fetchWrapper(`${DB_URL}/rest/v1/rpc/jw_mug_suspects?${q}`, DB_HEADERS);
        // your FF says abroad/Torn even when your own travel isn't tracked well
        let use = (r && r.cc) || null;
        if (!cc && (!use || (use === 'torn') === m.abroad)) use = m.abroad ? (JW[jwCC()] ? jwCC() : 'jap') : 'torn';
        const res = use === (r && r.cc) ? r : await fetchWrapper(`${DB_URL}/rest/v1/rpc/jw_mug_suspects?p_at=${encodeURIComponent(new Date(m.t).toISOString())}&p_cc=${use}${me.id ? `&p_me=${me.id}` : ''}`, DB_HEADERS);
        WHO.cc = use;
        const excl = new Set([me.fac, ...getExcl().map(x => +x.id || +x)].filter(Boolean));
        // closest in time first, exact before rough; at most 300 go to FFScouter (3 requests)
        // minutes between the mug and their nearest landing/takeoff (a rough time counts 20 min further away)
        const dt = (s) => Math.min(s.t1 ? Math.abs(new Date(s.t1) - m.t) / 60000 + (s.t1x ? 0 : 20) : 999,
                                   s.t2 ? Math.abs(new Date(s.t2) - m.t) / 60000 + (s.t2x ? 0 : 20) : 999);
        const rows = ((res && res.rows) || []).filter(s => !excl.has(+s.fid))
            .sort((a, b) => ((a.kind === 'maybe') - (b.kind === 'maybe')) || (dt(a) - dt(b))).slice(0, 300);
        const [my, ffErr] = await Promise.all([whoMyBss(), whoFF(rows.map(s => s.id))]);
        // FFScouter's FF for YOU hitting them = 1 + 8/3 × (their bss ÷ yours) → your bss on FFScouter's scale
        const cal = rows.map(s => FFC.m.get(+s.id)).filter(f => f && f.bss && f.ff > 1.05 && f.ff < 2.95)
            .map(f => 8 / 3 * f.bss / (f.ff - 1)).sort((a, b) => a - b);
        const myB = cal.length >= 3 ? cal[Math.floor(cal.length / 2)] : my;
        const need = myB ? whoNeed(m.ff, myB) : null;
        WHO.sus = { total: ((res && res.rows) || []).length, myB, cal: cal.length >= 3, need, ffErr,
            // score: stat fit (15% off = 1) + time (30 min from their landing/takeoff = 1) + 1 if only maybe there; lowest first
            rows: rows.map(s => { const f = FFC.m.get(+s.id) || {}; const err = need ? whoErr(f.bss, need) : null;
                    return { ...s, bss: f.bss || null, bsh: f.bsh || '', err,
                        score: (err == null ? 2 : Math.min(err, 1) / 0.15) + Math.min(dt(s), 180) / 30 + (s.kind === 'maybe' ? 1 : 0) }; })
                .sort((a, b) => a.score - b.score) };
        // show the stat ranking now, then clear the ones who haven't mugged since
        const S = WHO.sus; WHO.busy = false; S.checking = true; whoRender();
        if (whoKey()) S.checked = await whoMugCheck(m, S.rows);
        S.checking = false;
        if (WHO.sus !== S) return;   // another mug was tapped meanwhile
    } catch (e) { WHO.susErr = String(e); }
    WHO.busy = false; whoRender();
};
const whoRender = () => {
    const box = document.getElementById('mug-who'); if (!box) return;
    const hm = (t) => formatHHMM(new Date(t).getTime());
    const day = (t) => new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric' });
    let h = `<div style="display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:10px; color:#888;">🕶 Who mugged me (stealthed)</span>
        <span id="who-load" style="font-size:11px; color:#88ccff; cursor:pointer;">${WHO.att ? '↻' : 'Check my log'}</span></div>`;
    if (WHO.err) h += `<div style="font-size:11px; color:#f77;">${escH(WHO.err)}</div>`;
    if (WHO.att && !WHO.att.length) h += `<div class="loading-text">No stealthed mugs in your last 100 incoming attacks.</div>`;
    (WHO.att || []).forEach((m, i) => {
        const r = m.ff > 1.005 && m.ff < 2.995 ? `≈ ${(8 / 3 / (m.ff - 1)).toFixed(1)}× your stats` : m.ff >= 2.995 ? 'weaker than you (FF capped)' : 'far stronger than you';
        h += `<div class="who-m" data-i="${i}" style="display:flex; gap:6px; align-items:center; font-size:11px; padding:3px 0; border-bottom:1px solid #222; cursor:pointer; ${WHO.sel === i ? 'background:#1a2230;' : ''}">
            <span style="color:#666; width:74px; flex:none;">${day(m.t)} ${hm(m.t)}</span><span style="flex:none;">${m.abroad ? '✈' : '🏙'}</span>
            <b style="color:#ffcc33; flex:none;">FF ${m.ff.toFixed(2)}</b><span style="color:#aaa; flex:1;">${r}${m.plunder ? ` · <b style="color:#f9a;">Plunder ${m.plunder}%</b>` : ''}</span>
            <span style="color:#88ccff;">🔍</span></div>`;
    });
    const m = WHO.att && WHO.sel != null ? WHO.att[WHO.sel] : null;
    if (m) {
        h += `<div class="rk-seg" data-seg="whocc" style="margin-top:6px;">${Object.entries(WHO_CC).map(([v, l]) => `<span data-v="${v}" class="${v === WHO.cc ? 'on' : ''}">${l}</span>`).join('')}</div>`;
        if (WHO.busy) h += `<div class="loading-text">Finding who was there…</div>`;
        else if (WHO.susErr) h += `<div style="font-size:11px; color:#f77;">Failed (${escH(WHO.susErr)}).</div>`;
        else if (WHO.sus) {
            const S = WHO.sus, n = S.need;
            const needTxt = !n ? 'your battle stats unknown, so no ranking' : n.v ? `attacker BSS ≈ ${Math.round(n.v).toLocaleString()}`
                : n.hi ? `attacker BSS ≤ ${Math.round(n.hi).toLocaleString()}` : `attacker BSS ≥ ${Math.round(n.lo).toLocaleString()}`;
            h += `<div style="font-size:10px; color:#888; margin:4px 0;">${S.total} tracked players ${WHO.cc === 'torn' ? 'landed home ≤ 45 min before or took off ≤ 20 min after' : 'were there'}
                · you ${S.myB ? Math.round(S.myB).toLocaleString() : '?'}${S.cal ? ' (FFScouter scale)' : ''} → ${needTxt}${S.ffErr ? ` · <span style="color:#f77;">FFScouter: ${escH(S.ffErr)}</span>` : ''}</div>`;
            const nClr = S.rows.filter(s => s.mm && (s.mm.st === 'clear' || s.mm.st === 'idle')).length;
            h += S.checking ? `<div class="loading-text">Checking who has mugged anyone since…</div>`
                : S.checked != null ? `<div style="font-size:10px; color:#888; margin-bottom:2px;">Checked ${S.checked} players${S.rows.some(s => s.mm && s.mm.st === 'idle') ? ' + idle ones' : ''}: <b style="color:#5f5;">${nClr} cleared</b> (no mug since, or idle through it)</div>` : '';
            S.rows.slice(0, 15).forEach(s => {
                const fit = s.err == null ? '<span style="color:#666;">no estimate</span>'
                    : `<b style="color:${s.err <= 0.15 ? '#5f5' : s.err <= 0.35 ? '#fa5' : '#777'};">${s.err <= 0.15 ? 'fits' : s.err <= 0.35 ? 'close' : 'off'}</b> <span style="color:#888;">${s.bsh ? escH(s.bsh) : ''}${S.myB && s.bss ? ` · ${(s.bss / S.myB).toFixed(1)}×` : ''}</span>`;
                const mins = (t) => { const d = Math.round((new Date(t) - m.t) / 60000); return d >= 0 ? `${d} min after` : `${-d} min before`; };
                const when = s.kind === 'there' ? `landed ${hm(s.t1)}${s.t1x ? '' : '~'}${s.t2 ? ` · left ${hm(s.t2)}${s.t2x ? '' : '~'} (${mins(s.t2)})` : ''}`
                    : s.kind === 'maybe' ? `maybe there (seen ${hm(s.t1)})`
                    : s.kind === 'landed' ? `landed home ${hm(s.t1)}${s.t1x ? '' : '~'} (${mins(s.t1)})${s.t2 ? ` · took off ${hm(s.t2)} (${mins(s.t2)})` : ''}`
                    : `took off ${hm(s.t2)}${s.t2x ? '' : '~'} (${mins(s.t2)})`;
                const dd = (t) => new Date(t).toLocaleDateString('en', { month: 'short', day: 'numeric' });
                const mmTag = !s.mm ? '' : s.mm.st === 'clear' ? `<span style="color:#f77;">✗ no mugs since ${dd(s.mm.ts)}</span>`
                    : s.mm.st === 'idle' ? `<span style="color:#f77;">💤 idle since ${hm(s.la)}, before the mug</span>`
                    : s.mm.st === 'since' ? `<span style="color:#5f5;">💰 mugged ${formatMoney(s.mm.d)} since ${dd(s.mm.ts)}</span>`
                    : `<span style="color:#666;">mug check failed</span>`;
                const out = s.mm && (s.mm.st === 'clear' || s.mm.st === 'idle');
                h += `<div style="font-size:11px; padding:3px 0; border-bottom:1px solid #222;${out ? ' opacity:0.45;' : ''}">
                    <div style="display:flex; gap:6px; align-items:baseline;"><a href="https://www.torn.com/profiles.php?XID=${s.id}" target="_blank" style="color:#88ccff; text-decoration:none; font-weight:bold;">${escH(s.name || '#' + s.id)}</a>
                    <span style="color:#666;">L${s.lvl || '?'}${s.fac ? ` · ${escH(s.fac)}` : ''}${s.b >= 3 ? ' · ★★★' : ''}</span><span style="margin-left:auto;">${fit}</span></div>
                    <div style="color:#777; font-size:10px;">${when}${mmTag ? ` · ${mmTag}` : ''}</div></div>`;
            });
            if (!S.rows.length) h += `<div class="loading-text">Nobody tracked fits that window.</div>`;
            h += `<div style="font-size:9px; color:#555; line-height:1.4; margin-top:4px;">Only players Japan Watch tracks (~ = rough time). "Fits" = FFScouter estimate within ~15% of what the FF says; estimates can be stale or wrong, so treat it as a lead, not proof. A Plunder % is the attacker's weapon bonus. ✗ = their public money-mugged total hasn't moved since a snapshot taken before your mug (Torn keeps day-level snapshots), so it can't have been them; 💰 = they've mugged since (not proof). 💤 = Japan Watch saw them idle through it.</div>`;
        }
    } else if (WHO.att && WHO.att.length) h += `<div style="font-size:9px; color:#555; margin-top:4px;">Tap a mug to list who could have done it.</div>`;
    box.innerHTML = h;
    box.querySelector('#who-load').addEventListener('click', async () => { WHO.att = null; WHO.sel = null; WHO.sus = null; box.querySelector('#who-load').textContent = '…'; await whoLoadAttacks(); whoRender(); });
    box.querySelectorAll('.who-m').forEach(x => x.addEventListener('click', () => whoPick(+x.dataset.i)));
    box.querySelectorAll('[data-seg="whocc"] [data-v]').forEach(x => x.addEventListener('click', () => whoPick(WHO.sel, x.dataset.v)));
};
const STALK_TTL_MS = 60000;
const planeLbl = (p) => p.plane === 'light_aircraft' ? '🛩 airstrip' : p.plane === 'private_jet' ? '🛫 private jet'
    : p.plane === 'airliner' ? (p.src === 'own' || p.src === 'job' ? (p.dur_s < 6000 ? '✈ business' : '✈ standard') : (p.dur_s < 6000 ? '✈ business?' : '✈ standard?')) : '✈';
const runStalkLogic = async (force = false) => {
    const el = document.getElementById('uks-stalk-view');
    if (!el || el.style.display === 'none') return;
    const win = parseInt(localStorage.getItem('uks_stalk_win')) || 15;
    const maxFF = parseFloat(localStorage.getItem('uks_rank_maxff')) || 3;
    const onlyHit = localStorage.getItem('uks_rank_onlyhit') === '1';
    const showRough = localStorage.getItem('uks_stalk_rough') === '1';
    const jc = jwCC(), JN = JW[jc];
    if (localStorage.getItem('uks_focus_sent') !== `${jc}|${Math.floor(Date.now() / 600000)}`) {
        localStorage.setItem('uks_focus_sent', `${jc}|${Math.floor(Date.now() / 600000)}`);
        fetch(`${DB_URL}/rest/v1/rpc/jw_set_focus`, { method: 'POST', headers: { ...DB_HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_country: jc }) }).catch(() => {});
    }
    try {
        if (force || stalkCache.win !== win || stalkCache.cc !== jc || Date.now() - stalkCache.ts > STALK_TTL_MS) {
            if (!stalkCache.data || stalkCache.win !== win || stalkCache.cc !== jc) el.innerHTML = `<div class="loading-text">Looking for players about to land in ${JN.name}...</div>`;
            const [data] = await Promise.all([fetchWrapper(`${DB_URL}/rest/v1/rpc/jw_landing?p_minutes=${win}&p_country=${jc}`, DB_HEADERS), loadPins(force)]);
            if (jwCC() !== jc) return;
            stalkCache = { ts: Date.now(), win, cc: jc, data };
        }
        if (el.style.display === 'none') return;
        const r = stalkCache.data || {}, now = Date.now();
        const me = await getMe(), excl = getExcl(), exclIds = new Set(excl.map(x => +x.id));
        if (me.fac) exclIds.add(me.fac);
        let ps = (r.players || []).filter(p => !exclIds.has(+p.fid));
        const hidden = (r.players || []).length - ps.length;
        await ffFetch(ps.map(p => p.id));
        if (el.style.display === 'none') return;
        if (onlyHit) ps = ps.filter(p => { const f = FFC.m.get(+p.id); return f && f.ff != null && f.ff <= maxFF; });
        if (hideMugProt()) ps = ps.filter(p => !p.mugprot);
        const onlyMine = localStorage.getItem('uks_stalk_onlymine') === '1', isMine = (p) => p.mine && p.mine.n > 0;
        if (onlyMine) ps = ps.filter(isMine);
        const onlyPins = localStorage.getItem('uks_stalk_onlypins') === '1';
        if (onlyPins) ps = ps.filter(p => p.pin);
        const onlyStar = localStorage.getItem('uks_stalk_onlystar') === '1';
        if (onlyStar) ps = ps.filter(p => stars(p) >= 3);
        const eta = (p) => new Date(p.eta).getTime();
        const precise = ps.filter(p => p.dep_unc_s <= 300 && eta(p) <= now + win * 60000).sort((a, b) => (stars(b) - stars(a)) || (eta(a) - eta(b)));
        const rough = ps.filter(p => p.dep_unc_s > 300).sort((a, b) => eta(a) - eta(b));
        // once seen in Japan a player moves from "landing" to "landed"
        const landedIds = new Set((r.landed || []).map(p => +p.id));
        for (const arr of [precise, rough]) for (let i = arr.length - 1; i >= 0; i--) if (landedIds.has(+arr[i].id)) arr.splice(i, 1);
        // landed in the last 90 min and still in Japan: same filters as above
        let landed = (r.landed || []).filter(p => !exclIds.has(+p.fid));
        await ffFetch(landed.map(p => p.id));
        if (onlyHit) landed = landed.filter(p => { const f = FFC.m.get(+p.id); return f && f.ff != null && f.ff <= maxFF; });
        if (hideMugProt()) landed = landed.filter(p => !p.mugprot);
        const hideMugged = localStorage.getItem('uks_stalk_hidemugged') === '1';
        const muggedN = landed.filter(p => p.mugs > 0).length;
        if (hideMugged) landed = landed.filter(p => !(p.mugs > 0));
        if (onlyMine) landed = landed.filter(isMine);
        if (onlyPins) landed = landed.filter(p => p.pin);
        if (onlyStar) landed = landed.filter(p => stars(p) >= 3);
        const mineN = precise.filter(isMine).length + landed.filter(isMine).length;
        const starN = precise.filter(p => stars(p) >= 3).length + landed.filter(p => stars(p) >= 3).length;
        // exact landings ("landed Xm ago") first, newest first; then the ones only known to a range
        const exactLand = (p) => p.arr_unc_s <= 300;
        // for an hour after the drop: ★★★ players still here and offline go first (they didn't fly home with Xanax,
        // so the cash is likely still on them, and they can't react)
        const dropMs = localStorage.getItem('uks_target_country') === jc ? globalLastDropMs : null;
        const afterDrop = !!dropMs && now - dropMs >= 0 && now - dropMs < 3600000;
        const sleeper = (p) => afterDrop && stars(p) >= 3 && laState(p) === 'Offline' && !p.hosp_now ? 1 : 0;
        // ★★★ buyers mostly sit in hospital (self) until the drop: they can't be hit, so anyone in hospital goes below the
        // players who are out, soonest-out first — except in the last few minutes before the drop, when waiters med out to buy
        const nd = globalNextDrop && globalNextDrop.cc === jc ? globalNextDrop : null;
        const toDrop = nd ? nd.ms - now : null;
        const preDrop = toDrop != null && toDrop <= Math.max(5 * 60000, nd.win / 2 || 0) && toDrop > -5 * 60000;
        const hospLeft = (p) => { const t = String(p.status || ''); const h = +(t.match(/(\d+)\s*hrs?/i) || [])[1] || 0, m = +(t.match(/(\d+)\s*mins?/i) || [])[1] || 0; return h * 60 + m; };
        const blocked = (p) => p.hosp_now && !(preDrop && p.self_now) ? 1 : 0;
        // Xanax in the shop right now: anyone who landed since the drop buys within seconds of landing, and the ones who
        // waited for it have just spent too -> they lose their priority until the stock runs out
        const inStock = localStorage.getItem('uks_target_country') === jc && globalCurrentQty > 0 && !!globalLastDropMs && now - globalLastDropMs < 3 * 3600000;
        // hasn't done anything in Torn since landing (we checked them after they landed and their last action is older
        // than the landing): they can't have bought, so the cash they flew with is still on them
        const afk = (p) => { if (!p.la_ts || !p.last_seen || p.hosp_now) return 0; const a = new Date(p.arr).getTime();
            return new Date(p.last_seen).getTime() > a + 30000 && new Date(p.la_ts).getTime() < a - 60000 ? 1 : 0; };
        const spent = (p) => inStock && !blocked(p) && !afk(p) && new Date(p.arr).getTime() >= globalLastDropMs - 60000 ? 1 : 0;
        landed.sort((x, y) => (blocked(x) - blocked(y)) || (spent(x) - spent(y)) || (blocked(x) && (hospLeft(x) - hospLeft(y))) || (sleeper(y) - sleeper(x)) || (afk(y) - afk(x)) || (stars(y) - stars(x)) || (exactLand(y) - exactLand(x)) || (new Date(y.arr) - new Date(x.arr)));
        // usually puts themselves in hospital soon after landing: the window to hit them is right now
        const selfHabit = (p) => p.visits >= 3 && p.self_hosp_visits / p.visits >= 0.5;
        const hitNow = (p) => !p.hosp_now && exactLand(p) && (now - new Date(p.arr).getTime()) <= 5 * 60000 && selfHabit(p);
        const sleepN = landed.filter(sleeper).length;
        // mugged since landing (seen in hospital "Mugged by …" during this stay)
        const mugInfo = (p) => {
            if (!(p.mugs > 0)) return '<span style="color:#666;">💵 not seen mugged since landing</span>';
            const t = new Date(p.mug_at).getTime(), m = Math.round((now - t) / 60000);
            const by = p.mug_by && p.mug_by.toLowerCase() !== 'someone' ? `by ${escH(p.mug_by)}` : 'by someone (stealthed)';
            return `<b style="color:#ffaa55;">💸 mugged${p.mugs > 1 ? ` ×${p.mugs}` : ''}</b> <span style="color:#888;">${m <= 0 ? 'just now' : `${m}m ago`} ${by}</span>`;
        };
        const nowState = (p) => p.hosp_now
            ? `<b style="color:#ff7777;">🏥 ${escH(String(p.status || 'in hospital').replace(/^In an? [A-Za-z ]*?hospital/i, 'hospital').trim())}</b>`
              + (p.hosp_reason_now ? ` <span style="color:#888;">· ${escH(p.hosp_reason_now)}${p.self_now ? ' (self)' : ''}</span>` : '')
            : `<b style="color:#33dd77;">${JN.flag} in ${JN.name} · out of hospital</b>`;
        const facX = (p) => escH(p.faction || 'no faction') + (p.fid && +p.fid !== me.fac ? `<span class="sk-x" data-excl="${p.fid}" data-name="${escH(p.faction || '')}" title="Never attack this faction (hides its players)">🚫</span>` : '');
        const landedRow = (p, i) => {
            const a = new Date(p.arr).getTime(), m = Math.round((now - a) / 60000);
            const when = exactLand(p) ? `landed ${m <= 0 ? 'just now' : `${m}m ago`} <span style="color:#666;">(${formatHHMM(a)})</span>`
                : `<span style="color:#888;">in ${JN.name} since ${formatHHMM(a - p.arr_unc_s * 1000)}–${formatHHMM(a)}</span>`;
            return `
            <div class="rk-row${mineCls(p)}">
                <div class="rk-n">${i + 1}</div>
                <div class="rk-main">
                    ${pinStar(p)}<a class="rk-name" href="https://www.torn.com/profiles.php?XID=${p.id}" target="_blank">${escH(p.name || `#${p.id}`)}${p.level ? ` <span style="color:#777; font-weight:normal;">Lv ${p.level}</span>` : ''}</a>${laTag(p)}
                    ${afk(p) ? `<div class="rk-sub"><b style="color:#ffcc33;">💤 nothing done since landing (last action ${formatHHMM(new Date(p.la_ts).getTime())}): can't have bought yet</b></div>` : ''}
                    ${spent(p) ? `<div class="rk-sub"><span style="color:#888;">🛒 landed with Xanax in the shop: probably bought on arrival</span></div>` : ''}
                    ${hitNow(p) && !spent(p) ? `<div class="rk-sub"><b style="color:#ff5555;" title="Puts themselves in hospital on ${p.self_hosp_visits} of ${p.visits} visits: once they do, you can't hit them until the drop">⚡ hit now · usually self-hosps within minutes</b></div>` : ''}
                    ${preDrop && p.hosp_now && p.self_now ? `<div class="rk-sub"><b style="color:#ffcc33;">⏰ drop ${toDrop > 0 ? `in ~${Math.max(1, Math.round(toDrop / 60000))}m` : 'now'} · waiting in hospital, about to med out</b></div>` : ''}
                    ${sleeper(p) ? `<div class="rk-sub"><b style="color:#ffcc33;" title="★★★ buyer still here ${Math.round((now - dropMs) / 60000)} min after the drop and offline: didn't fly home with Xanax, so the cash is likely still on them">😴 offline after the drop · still here</b></div>` : ''}
                    <div class="rk-sub">${nowState(p)}</div>
                    <div class="rk-sub">${mugInfo(p)}</div>
                    <div class="rk-sub">${when} · ${facX(p)}</div>
                    ${mineTag(p) ? `<div class="rk-sub">${mineTag(p)}</div>` : ''}
                    <div class="rk-sub">${starTag(p)}</div>
                    ${jobTags(p) || bzTag(p) ? `<div class="rk-sub">${[bzTag(p), jobTags(p)].filter(Boolean).join(' ')}</div>` : ''}
                    <div class="rk-sub">${hospInfo(p).html}</div>
                </div>
                ${ffBadge(p.id)}
                <a class="rk-atk" href="https://www.torn.com/page.php?sid=attack&user2ID=${p.id}" target="_blank" title="Attack page">⚔</a>
            </div>`;
        };
        if (el.style.display === 'none') return;
        const when = (p) => {
            const t = eta(p), m = Math.round((t - now) / 60000);
            if (p.dep_unc_s > 300) return `<span style="color:#888;">lands between ${formatHHMM(t - p.dep_unc_s * 1000)} and ${formatHHMM(t)}</span>`;
            const c = m <= 2 ? '#ff7777' : m <= 6 ? '#ffaa55' : '#88ccff';
            return `<b style="color:${c};">${m <= 0 ? (m < -1 ? `landed ${-m}m ago` : 'landing now') : `lands in ${m}m`}</b> <span style="color:#888;">· ${formatHHMM(t)} (${fmtTct(t)} TCT)</span>`;
        };
        const row = (p, i) => `
            <div class="rk-row${mineCls(p)}">
                <div class="rk-n">${i + 1}</div>
                <div class="rk-main">
                    ${pinStar(p)}<a class="rk-name" href="https://www.torn.com/profiles.php?XID=${p.id}" target="_blank">${escH(p.name || `#${p.id}`)}${p.level ? ` <span style="color:#777; font-weight:normal;">Lv ${p.level}</span>` : ''}</a>${laTag(p)}
                    <div class="rk-sub">${when(p)}</div>
                    <div class="rk-sub">${facX(p)} · ${planeLbl(p)} ${Math.round(p.dur_s / 60)}m <span style="color:#555;">${p.src === 'own' ? `(their last ${p.legs} flight${p.legs === 1 ? '' : 's'})` : p.src === 'job' ? '(10★ lingerie: always business)' : '(usual for that plane)'}</span></div>
                    ${mineTag(p) ? `<div class="rk-sub">${mineTag(p)}</div>` : ''}
                    <div class="rk-sub">${starTag(p)}</div>
                    ${jobTags(p) || bzTag(p) ? `<div class="rk-sub">${[bzTag(p), jobTags(p)].filter(Boolean).join(' ')}</div>` : ''}
                    <div class="rk-sub">${hospInfo(p).html}</div>
                </div>
                ${ffBadge(p.id)}
                <a class="rk-atk" href="https://www.torn.com/page.php?sid=attack&user2ID=${p.id}" target="_blank" title="Attack page">⚔</a>
            </div>`;
        const seg = `<div class="rk-seg" data-seg="win">${[[10, '10 min'], [15, '15 min'], [30, '30 min']].map(([v, l]) => `<span data-v="${v}" class="${v === win ? 'on' : ''}">${l}</span>`).join('')}</div>`;
        el.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:8px;">
                ${jwNote()}
                <div class="jw-strip" style="justify-content:center;">
                    <span><b style="color:#ff7777;">${precise.length}</b> landing in ${JN.name} within ${win} min</span><span style="color:#333;">|</span>
                    <span><b style="color:#88ccff;">${r.flying || 0}</b> flying in now</span><span style="color:#333;">|</span>
                    <span><b style="color:#33dd77;">${landed.length}</b> landed (90m)${muggedN ? ` · <b style="color:#ffaa55;">${muggedN}</b> mugged` : ''}</span>
                    ${starN ? `<span style="color:#333;">|</span><span style="color:#ffcc33;"><b>${starN}</b> ★★★+${sleepN ? ` · <b>${sleepN}</b> 😴 offline after the drop` : ''}</span>` : ''}
                    ${mineN ? `<span style="color:#333;">|</span><span style="color:#ffcc33;">💰 <b>${mineN}</b> you mugged before</span>` : ''}
                    <span style="color:#333;">|</span><span>updated ${fmtAgo(stalkCache.ts)}</span>
                </div>
                ${inStock && !preDrop ? `<div style="text-align:center; padding:6px; border:1px solid #2a5a3a; background:#10241a; border-radius:4px; color:#88ddaa;">🟢 Xanax in stock (${globalCurrentQty}) since ${formatHHMM(globalLastDropMs)}: new landers spend within seconds. Best mugs are in the ~10 min before the next drop.</div>` : ''}
                ${preDrop ? `<div style="text-align:center; padding:6px; border:1px solid #6a5a1a; background:#2a2410; border-radius:4px; color:#ffcc33; font-weight:bold;">⏰ Drop ${toDrop > 0 ? `in ~${Math.max(1, Math.round(toDrop / 60000))} min` : 'now'}${nd.src === 'tip' ? ' (tip)' : nd.src === 'rh' ? ' (Restock Helper)' : ''}: waiters are medding out to buy — players waiting in hospital are listed with the rest</div>` : ''}
                ${seg}
                <div class="rk-filt">
                    <label style="color:#ffcc33;"><input type="checkbox" id="sk-onlymine" ${onlyMine ? 'checked' : ''}> 💰 Only ones I mugged</label>
                    <label style="color:#ffcc33;"><input type="checkbox" id="sk-onlypins" ${onlyPins ? 'checked' : ''}> ⭐ Only my list</label>
                    <label style="color:#ffcc33;" title="★★★ 3+ drop buys in 14 days; ★★★★ = ★★★ you took $1m+ from"><input type="checkbox" id="sk-onlystar" ${onlyStar ? 'checked' : ''}> Only ★★★ and up</label>
                    <label><input type="checkbox" id="sk-onlyhit" ${onlyHit ? 'checked' : ''}> Only FF ≤</label>
                    <input type="number" id="sk-maxff" min="1" max="10" step="0.25" value="${maxFF}">
                    <label title="Clothing Store 7★+ employees: you'd get a quarter of the mug"><input type="checkbox" class="hide-mp" ${hideMugProt() ? 'checked' : ''}> Hide 🧥</label>
                    <span style="color:#666;">${FFC.err ? `<span style="color:#f77;">FFScouter: ${escH(FFC.err)}</span>` : ffKey() ? '' : '<span style="color:#fa5;">set an FFScouter key in ⚙️</span>'}</span>
                    ${hidden ? `<span style="color:#666;">· ${hidden} hidden (never-attack list)</span>` : ''}
                </div>
                <div class="rk-chips">Never attack:
                    ${me.fac ? `<span class="rk-chip me" title="Your faction, always hidden">${escH(me.facName || `#${me.fac}`)} (yours)</span>` : '<span style="color:#555;">your faction (add API key in ⚙️)</span>'}
                    ${excl.filter(x => +x.id !== me.fac).map(x => `<span class="rk-chip" data-unexcl="${x.id}" title="Tap to remove">${escH(x.name || `#${x.id}`)} ✕</span>`).join('')}
                    ${excl.length ? '' : '<span style="color:#555;">· tap 🚫 next to a faction to add it</span>'}
                </div>
                <div class="jw-card" style="gap:0; padding:4px 10px;">${precise.length ? precise.map(row).join('') : `<div class="loading-text">Nobody tracked lands in ${JN.name} in the next ${win} min.</div>`}</div>
                <div class="rk-filt" style="color:#33dd77; font-weight:bold; margin-top:2px;">${JN.flag} Landed, still in ${JN.name} <span style="color:#666; font-weight:normal;">(last 90 min · out of hospital = attackable)</span>
                    <label style="font-weight:normal; color:#aaa; margin-left:8px;"><input type="checkbox" id="sk-hidemugged" ${hideMugged ? 'checked' : ''}> Hide mugged</label></div>
                <div class="jw-card" style="gap:0; padding:4px 10px;">${landed.length ? landed.map(landedRow).join('') : `<div class="loading-text">Nobody tracked landed in ${JN.name} in the last 90 min.</div>`}</div>
                ${rough.length ? `<div class="rk-filt" id="sk-rough-t" style="cursor:pointer; color:#888;">${showRough ? '▾' : '▸'} ${rough.length} more with rough times (their faction is checked rarely)</div>
                ${showRough ? `<div class="jw-card" style="gap:0; padding:4px 10px; opacity:0.8;">${rough.map(row).join('')}</div>` : ''}` : ''}
                ${(() => { const pins = pinCache.data || [], open = localStorage.getItem('uks_stalk_pinsopen') === '1';
                    const out = pins.filter(x => x.loc === 'here' || x.loc === 'inbound').length;
                    return `<div class="rk-filt" id="sk-pins-t" style="cursor:pointer; color:#ffcc33; font-weight:bold;">${open ? '▾' : '▸'} ⭐ My list (${pins.length})${out ? ` <span style="font-weight:normal; color:#88ccff;">· ${out} abroad or flying out now</span>` : ''}</div>
                    ${open ? `<div class="jw-card" style="gap:0; padding:4px 10px;">
                        <div style="display:flex; gap:6px; padding:6px 0; border-bottom:1px solid #222;">
                            <input type="text" id="sk-pin-add" placeholder="Player IDs to add, e.g. 2423671, 3512302" style="flex:1; background:#111; color:#ddd; border:1px solid #333; border-radius:4px; padding:4px 6px; font-size:11px;">
                            <span id="sk-pin-go" class="rk-x" style="cursor:pointer; padding:4px 8px;">Add</span>
                        </div>
                        ${pins.map(x => `<div style="display:flex; gap:6px; align-items:center; font-size:11px; padding:4px 0; border-bottom:1px solid #1e1e1e;">
                            <a href="https://www.torn.com/profiles.php?XID=${x.id}" target="_blank" style="color:#ddd; text-decoration:none; font-weight:bold; min-width:90px;">${escH(x.name || `#${x.id}`)}</a>
                            <span style="flex:1;">${pinWhere(x)}${x.mine && x.mine.n ? ` <span style="color:#ddaa55;">· 💰 ${formatMoney(+x.mine.total || 0)}</span>` : ''}</span>
                            <span class="sk-x" data-unpin="${x.id}" title="Remove from your list">✕</span></div>`).join('') || '<div class="loading-text">Empty: tap ☆ next to a name, or add IDs above.</div>'}
                    </div>` : ''}`; })()}
                <div class="jw-help">
                    <b style="color:#888;">How it works:</b> Japan Watch sees the minute a player takes off for ${JN.name}. Their landing = takeoff + their own flight time
                    there from their last flights (same plane), or the usual time for the plane (Japan: airstrip ~149m, private jet ~110m, airliner business ~65m or standard ~211m; the UK is ~0.7× that, South Africa ~1.3×). 10★ lingerie = always business.
                    Follows the country picked on SNIPE (Japan, the UK or South Africa).
                    💸 = seen in hospital "Mugged by …" since landing (their cash was already taken; a mug + quick med-out between two checks can be missed, and rarely-checked factions miss more). 💵 = not seen mugged since landing.
                    🧥 = Clothing Store 7★+ (75% less from a mug), 👙 = Lingerie 5★+ (+50% speed/dex without armor), 💼 = Lingerie 10★; jobs are checked weekly.
                    🟢 Online / 🟡 Idle / ⚫ Offline · how long since their last action (players whose faction is checked rarely are re-read every 5 min in the country you're on; "(Xm old)" = when we last looked).
                    ★★★★ proven = a ★★★ buyer you already took $1m+ from in one mug. ★★★ almost sure = left right after 3+ restocks here in 14 days (repeat Xanax buyer; ~3 in 4 had $1m+ in your mugs). Players in hospital are listed below everyone you can hit, soonest out first (★★★ buyers mostly wait in hospital until the drop); in the last ~5 min before the drop, waiters in hospital rejoin the list with ⏰. ⚡ hit now = landed in the last 5 min and usually self-hosps soon after landing. 🛒 = landed while Xanax was in the shop (after the drop): they buy on arrival, so they go below the others until it sells out. 💤 = their last action is older than their landing (checked after they landed): they haven't bought anything, so the cash is still on them; listed right after 😴, before the stars, and never marked 🛒. Among the rest, starred players are listed first. For an hour after the drop, 😴 ★★★ players still here and offline go to the very top (they didn't fly home with Xanax). They spend the cash at the drop, so hit them between landing and the restock. 🐌 lingers = flies often but usually stays hours.
                    ⭐ = on your list: always checked every minute (tap ☆/⭐ on a name to add/remove).
                    Good to about ±1 min for the factions polled every minute. 🚫 next to a faction hides its players (tap the chip to undo); your own faction is always hidden.
                </div>
            </div>`;
        el.querySelectorAll('[data-seg="win"] [data-v]').forEach(x => x.addEventListener('click', () => { localStorage.setItem('uks_stalk_win', x.dataset.v); runStalkLogic(true); }));
        const oh = el.querySelector('#sk-onlyhit');
        if (oh) oh.addEventListener('change', () => { localStorage.setItem('uks_rank_onlyhit', oh.checked ? '1' : '0'); runStalkLogic(); });
        el.querySelectorAll('.hide-mp').forEach(x => x.addEventListener('change', () => { localStorage.setItem('uks_hide_mugprot', x.checked ? '1' : '0'); runStalkLogic(); }));
        const mf = el.querySelector('#sk-maxff');
        if (mf) mf.addEventListener('change', () => { const v = parseFloat(mf.value); if (v > 0) localStorage.setItem('uks_rank_maxff', String(v)); runStalkLogic(); });
        el.querySelectorAll('[data-excl]').forEach(x => x.addEventListener('click', () => {
            const id = +x.dataset.excl, list = getExcl();
            if (!list.some(f => +f.id === id)) setExcl([...list, { id, name: x.dataset.name }]);
            runStalkLogic();
        }));
        el.querySelectorAll('[data-unexcl]').forEach(x => x.addEventListener('click', () => { setExcl(getExcl().filter(f => +f.id !== +x.dataset.unexcl)); runStalkLogic(); }));
        const op = el.querySelector('#sk-onlypins');
        if (op) op.addEventListener('change', () => { localStorage.setItem('uks_stalk_onlypins', op.checked ? '1' : '0'); runStalkLogic(); });
        const os = el.querySelector('#sk-onlystar');
        if (os) os.addEventListener('change', () => { localStorage.setItem('uks_stalk_onlystar', os.checked ? '1' : '0'); runStalkLogic(); });
        const pt = el.querySelector('#sk-pins-t');
        if (pt) pt.addEventListener('click', () => { localStorage.setItem('uks_stalk_pinsopen', localStorage.getItem('uks_stalk_pinsopen') === '1' ? '0' : '1'); runStalkLogic(); });
        const pinDo = async (ids, on, btn) => {
            if (btn) btn.style.opacity = '0.4';
            try { await pinSet(ids, on); } catch (e) { alert(`Couldn't update your list (${e.message})`); }
            runStalkLogic(true);
        };
        el.querySelectorAll('.sk-pin').forEach(x => x.addEventListener('click', (ev) => { ev.preventDefault(); pinDo([+x.dataset.pin], x.dataset.on !== '1', x); }));
        el.querySelectorAll('[data-unpin]').forEach(x => x.addEventListener('click', () => pinDo([+x.dataset.unpin], false, x)));
        const pg = el.querySelector('#sk-pin-go'), pa = el.querySelector('#sk-pin-add');
        if (pg && pa) {
            const go = () => { const ids = (pa.value.match(/\d{1,8}/g) || []).map(Number).filter(n => n > 0); if (ids.length) pinDo(ids, true, pg); };
            pg.addEventListener('click', go);
            pa.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
        }
        const om = el.querySelector('#sk-onlymine');
        if (om) om.addEventListener('change', () => { localStorage.setItem('uks_stalk_onlymine', om.checked ? '1' : '0'); runStalkLogic(); });
        const hm = el.querySelector('#sk-hidemugged');
        if (hm) hm.addEventListener('change', () => { localStorage.setItem('uks_stalk_hidemugged', hm.checked ? '1' : '0'); runStalkLogic(); });
        const rt = el.querySelector('#sk-rough-t');
        if (rt) rt.addEventListener('click', () => { localStorage.setItem('uks_stalk_rough', showRough ? '0' : '1'); runStalkLogic(); });
    } catch (e) {
        el.innerHTML = `<div class="loading-text" style="color:#f55;">Failed to load landings (${escH(String(e))}).</div>`;
    }
};

// ─── LEDGER PRICING & LOGIC ───────────────────────────────────────────────────
const priceCache = {};
const PRICE_CACHE_TTL = 120000;
const avgOfCheap5 = (listings) => {
    const cheap = [...listings].sort((a, b) => a.price - b.price).slice(0, 5);
    return cheap.reduce((s, l) => s + l.price, 0) / cheap.length;
};

const fetchCheap5Avg = async (itemId, apiKey) => {
    const cached = priceCache[itemId];
    if (cached && (Date.now() - cached.ts) < PRICE_CACHE_TTL) return cached;
    try {
        const res = await fetchWrapper(`https://weav3r.dev/api/marketplace/${itemId}`);
        if (Array.isArray(res?.listings) && res.listings.length > 0) {
            const out = { avg: avgOfCheap5(res.listings), name: res.item_name || null, src: 'bazaar', ts: Date.now() };
            priceCache[itemId] = out; return out;
        }
    } catch (e) {}
    try {
        const res = await fetchWrapper(`https://api.torn.com/v2/market/${itemId}/itemmarket?key=${apiKey}`);
        const listings = res?.itemmarket?.listings, name = res?.itemmarket?.item?.name || null;
        if (!res.error && Array.isArray(listings) && listings.length > 0) {
            const out = { avg: avgOfCheap5(listings), name, src: 'market', ts: Date.now() };
            priceCache[itemId] = out; return out;
        }
        return { avg: 0, name, src: null, ts: Date.now() };
    } catch (e) { return { avg: 0, name: null, src: null, ts: Date.now() }; }
};

const getMugReceiveLogId = async (apiKey) => {
    const cached = localStorage.getItem('uks_mug_log_id');
    if (cached) return cached;
    try {
        const res = await fetchWrapper(`https://api.torn.com/torn/?selections=logtypes&key=${apiKey}`);
        if (res.error || !res.logtypes) return null;
        for (const [id, title] of Object.entries(res.logtypes)) {
            const t = String(title).toLowerCase();
            if (t.includes('mug') && t.includes('receive')) {
                localStorage.setItem('uks_mug_log_id', id); return id;
            }
        }
    } catch (e) {} return null;
};

const fetchMugLosses = async (apiKey, fromTs) => {
    const out = { total: 0, day: 0, week: 0, count: 0, ok: false };
    try {
        const logId = await getMugReceiveLogId(apiKey);
        if (!logId) return out;
        const nowSec = Math.floor(Date.now() / 1000); let to = nowSec;
        for (let page = 0; page < 5; page++) {
            const res = await fetchWrapper(`https://api.torn.com/user/?selections=log&log=${logId}&from=${fromTs}&to=${to}&key=${apiKey}`);
            if (res.error || !res.log) break;
            const entries = Object.values(res.log); if (entries.length === 0) break;
            entries.forEach(e => {
                const amt = parseInt(e.data?.money_mugged) || 0; if (amt <= 0) return;
                out.total += amt; out.count++;
                if (nowSec - e.timestamp <= 86400) out.day += amt;
                if (nowSec - e.timestamp <= 604800) out.week += amt;
            });
            out.ok = true; if (entries.length < 100) break;
            to = Math.min(...entries.map(e => e.timestamp)) - 1;
        }
        out.ok = true;
    } catch (e) {} return out;
};

const fetchAllPurchases = async () => {
    const all = []; const PAGE = 1000;
    for (let page = 0; page < 20; page++) {
        const batch = await fetchWrapper(`${DB_URL}/rest/v1/items_bought_abroad?select=*&order=timestamp.asc&limit=${PAGE}&offset=${page * PAGE}`, DB_HEADERS);
        if (!Array.isArray(batch) || batch.length === 0) break; all.push(...batch);
        if (batch.length < PAGE) break;
    } return all;
};

const runLedgerLogic = async () => {
    const res = document.getElementById('uks-ledger-results');
    if (document.getElementById('uks-ledger-view').style.display === 'none') return;
    const apiKey = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api');
    if (!apiKey) { res.innerHTML = '<div style="color:#f55; text-align:center; padding: 10px;">Please enter your Torn API Key in Settings (⚙️) to fetch live market prices.</div>'; return; }
    res.innerHTML = '<div class="loading-text">Fetching trade history, live listings & mug logs...</div>';
    try {
        const logs = await fetchAllPurchases();
        if (!Array.isArray(logs) || logs.length === 0) { res.innerHTML = '<div class="loading-text">No purchases logged yet.</div>'; return; }

        const nowSec = Math.floor(Date.now() / 1000);
        const oldestTs = Math.min(...logs.map(r => {
            let t = parseInt(r.timestamp) || nowSec;
            if (t < 1000000000) t = Math.floor(new Date(r.timestamp).getTime() / 1000) || nowSec;
            return t;
        }));

        const uniqueIds = [...new Set(logs.map(r => String(r.item_id)))];

        // 1. Fetch recent tracked stock history and select the CHEAPEST price available
        const liveAbroadCosts = {};
        await Promise.all(uniqueIds.map(async id => {
            try {
                const dbRes = await fetchWrapper(`${DB_URL}/rest/v1/prom_stock_history?item_id=eq.${id}&select=cost&order=created_at.desc&limit=30`, DB_HEADERS);
                if (Array.isArray(dbRes) && dbRes.length > 0) {
                    const validCosts = dbRes.map(r => parseInt(r.cost)).filter(c => !isNaN(c) && c > 0);
                    if (validCosts.length > 0) {
                        liveAbroadCosts[id] = Math.min(...validCosts);
                    }
                }
            } catch(e) {}
        }));

        const [priceResults, mug] = await Promise.all([ Promise.all(uniqueIds.map(id => fetchCheap5Avg(id, apiKey))), fetchMugLosses(apiKey, oldestTs) ]);
        const prices = {}; uniqueIds.forEach((id, i) => { prices[id] = priceResults[i]; });

        // 2. Master dictionary for fixed-cost plushies, flowers, and Crimes 2.0 items
        const BASE_ABROAD_COSTS = {
            261: 30, 266: 200, 268: 1000, 269: 400, 273: 400, 274: 400, 281: 400, 258: 10000, 384: 14000, 618: 400,
            260: 300, 271: 500, 277: 500, 275: 600, 272: 900, 279: 2000, 282: 400, 617: 4000, 267: 5000, 276: 5000, 385: 6000,
            256: 15000, 226: 20000, 206: 716343, 1485: 21028, 1488: 381772,
            1333: 15000,  // Whale Meat
            1490: 10000,  // Safrole Oil
            1491: 10000,  // Ergotamine Ampoule
            1492: 25000,  // Counterfeit Manga
            1493: 180000  // Bonded Latex
        };

        let stats = { spent: 0, gross: 0, day: 0, week: 0 };
        const itemsAgg = {};

        logs.forEach(row => {
            const id = String(row.item_id), qty = parseInt(row.quantity) || 0;

            // Uses logged receipt cost -> Cheapest dynamic stock cost -> Static fallback dictionary
            const unitAbroadPrice = (row.cost_total && parseInt(row.cost_total) > 0)
                ? (parseInt(row.cost_total) / qty)
                : (liveAbroadCosts[id] || BASE_ABROAD_COSTS[id] || 0);

            const cost = qty * unitAbroadPrice;

            let ts = parseInt(row.timestamp) || 0;
            if (ts < 1000000000) ts = Math.floor(new Date(row.timestamp).getTime() / 1000) || 0;

            stats.spent += cost;
            if (!itemsAgg[id]) itemsAgg[id] = {
                name: row.item_name_cached || prices[id]?.name || `Item ${id}`,
                qty: 0,
                spent: 0,
                profit: 0,
                priced: (prices[id]?.avg || 0) > 0,
                unitAbroadPrice: unitAbroadPrice,
                marketAvg: prices[id]?.avg || 0
            };

            itemsAgg[id].qty += qty;
            itemsAgg[id].spent += cost;

            const avgPrice = prices[id]?.avg || 0;
            if (avgPrice > 0) {
                const profit = (qty * avgPrice) - cost;
                itemsAgg[id].profit += profit;
                stats.gross += profit;
                if (nowSec - ts <= 86400) stats.day += profit;
                if (nowSec - ts <= 604800) stats.week += profit;
            }
        });

        const netAll = stats.gross - mug.total, netDay = stats.day - mug.day, netWeek = stats.week - mug.week;
        const fmt = (v) => (v >= 0 ? `+${formatMoney(v)}` : formatMoney(v));
        const col = (v) => v < 0 ? '#f55' : '#5f5';

        res.innerHTML = `
            <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:12px;">
                <div class="uks-ledger-box"><div>Total Spent</div><div style="color:#f55;">-${formatMoney(stats.spent)}</div></div>
                <div class="uks-ledger-box"><div>Gross Profit</div><div style="color:${col(stats.gross)};">${fmt(stats.gross)}</div></div>
                <div class="uks-ledger-box"><div>Mugged (${mug.count}x)</div><div style="color:#f55;">-${formatMoney(mug.total)}</div></div>
                <div class="uks-ledger-box" style="border-color:#2a5a8a;"><div>Net Profit</div><div style="color:${col(netAll)};">${fmt(netAll)}</div></div>
                <div class="uks-ledger-box"><div>Past 24h (Net)</div><div style="color:${col(netDay)};">${fmt(netDay)}</div></div>
                <div class="uks-ledger-box"><div>Past 7d (Net)</div><div style="color:${col(netWeek)};">${fmt(netWeek)}</div></div>
            </div>
            <div style="background:#111; border:1px solid #222; border-radius:6px; padding:8px;">
                <div style="display:flex; justify-content:space-between; color:#888; text-transform:uppercase; font-weight:bold; font-size:10px; border-bottom:1px solid #333; padding-bottom:4px; margin-bottom: 2px;">
                    <span style="width:40%;">Item</span><span style="width:15%; text-align:right;">Qty</span><span style="width:20%; text-align:right;">Cost</span><span style="width:25%; text-align:right;">Profit</span>
                </div>
                ${Object.values(itemsAgg).sort((a,b) => b.profit - a.profit).map(i => `
                    <div style="display:flex; flex-direction:column; padding:6px 0; border-bottom:1px solid #222;">
                        <div style="display:flex; justify-content:space-between; font-size:12px;">
                            <span style="width:40%; color:#fff; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${i.name}${i.priced ? '' : ' ⚠'}</span>
                            <span style="width:15%; text-align:right; color:#aaa;">${i.qty.toLocaleString()}</span>
                            <span style="width:20%; text-align:right; color:#f55;">${formatMoney(i.spent)}</span>
                            <span style="width:25%; text-align:right; color:${col(i.profit)}; font-weight:bold;">${fmt(i.profit)}</span>
                        </div>
                        <div style="font-size:9px; color:#555; margin-top:3px;">
                            Abroad Price: <span style="color:#aaa;">$${Math.round(i.unitAbroadPrice).toLocaleString()}</span> | Market Avg: <span style="color:#88ccff;">$${Math.round(i.marketAvg).toLocaleString()}</span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    } catch(e) { res.innerHTML = '<div style="color:#f55; text-align:center; padding: 10px;">Error loading ledger.</div>'; }
};

// ─── SNIPE LOGIC (GRAPH & ZERO-TO-DROP + GHOST MARKERS) ───────────────────────
const getLegendHtml = (ghostCount, predCount, witRestock = 0, witMini = 0, burstCount = 0, tipCount = 0) => `
    <div class="uks-graph-legend">
        <span><span style="color:#88ccff;">●</span> Stock</span>
        <span><span style="color:#ffaa55;">◆</span> Ghost Drop / Missed (${ghostCount})</span>
        ${witRestock > 0 ? `<span><span style="color:#33dd77;">★</span> You Saw Drop (${witRestock})</span>` : ''}
        ${witMini > 0 ? `<span><span style="color:#33dd77;">●</span> Mini Top-up (${witMini})</span>` : ''}
        ${burstCount > 0 ? `<span><span style="color:#ff4466;">✈</span> Burst Drop (${burstCount})</span>` : ''}
        ${predCount > 0 ? `<span><span style="color:#ff5555;">▲</span> DB Prediction (${predCount})</span>` : ''}
        ${tipCount > 0 ? `<span><span style="color:${TIP_COLOR};">⚑</span> Tip Drop (${tipCount})</span>` : ''}
    </div>
`;

const snapTimestampsToIndices = (times, targetTimestamps) => {
    const indices = new Set();
    if (!Array.isArray(targetTimestamps) || times.length === 0) return indices;
    targetTimestamps.forEach(pt => {
        if (!pt || isNaN(pt)) return;
        let bestIdx = -1;
        let minDiff = Infinity;
        for (let i = 0; i < times.length; i++) {
            const diff = Math.abs(times[i] - pt);
            if (diff < minDiff) {
                minDiff = diff;
                bestIdx = i;
            }
        }
        // Only snap if within 45 minutes of a recorded point in the graph window
        if (bestIdx !== -1 && minDiff <= 45 * 60000) {
            indices.add(bestIdx);
        }
    });
    return indices;
};

const renderChartJS = (container, qtyData, predDataRaw, ghostDropTimes, uid, witnessed = [], tipTimes = []) => {
    if (activeChart) { try { activeChart.destroy(); } catch (e) {} activeChart = null; }

    const sortedData = [...qtyData].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const times = sortedData.map(d => new Date(d.created_at).getTime());

    const rawPredMs = Array.isArray(predDataRaw)
        ? predDataRaw.map(p => p.predicted_time ? new Date(p.predicted_time).getTime() : 0).filter(Boolean)
        : [];

    const predIndices = snapTimestampsToIndices(times, rawPredMs);
    const ghostIndices = snapTimestampsToIndices(times, ghostDropTimes);
    const buyWit = witnessed.filter(w => w.src !== 'burst');
    const witRestockIdx = snapTimestampsToIndices(times, buyWit.filter(w => w.kind === 'restock').map(w => w.t));
    const witMiniIdx = snapTimestampsToIndices(times, buyWit.filter(w => w.kind === 'mini').map(w => w.t));
    const burstIdx = snapTimestampsToIndices(times, witnessed.filter(w => w.src === 'burst' && w.kind === 'restock').map(w => w.t));
    const tipIdx = snapTimestampsToIndices(times, tipTimes);
    const maxQty = Math.max(1, ...sortedData.map(d => d.quantity || 0));

    const canvasId = `history-canvas-${uid}`;
    container.innerHTML = `
        ${getLegendHtml(ghostIndices.size, predIndices.size, witRestockIdx.size, witMiniIdx.size, burstIdx.size, tipIdx.size)}
        <canvas id="${canvasId}"></canvas>
    `;
    const ctx = document.getElementById(canvasId).getContext('2d');

    const labels = [];
    const quantities = [];
    const predictions = [];
    const ghostPoints = [];
    const witRestockPts = [];
    const witMiniPts = [];
    // Witnessed markers sit at the height of what you bought, so they stand out from the zero line
    const burstPts = [], tipPts = [];
    const witQty = (kind) => { const m = {}; witnessed.filter(w => w.kind === kind && w.src !== 'burst').forEach(w => {
        let best = -1, bd = Infinity; times.forEach((t, i) => { const d = Math.abs(t - w.t); if (d < bd) { bd = d; best = i; } });
        if (best >= 0) m[best] = (m[best] || 0) + w.qty; }); return m; };
    const witRestockQty = witQty('restock'), witMiniQty = witQty('mini');

    sortedData.forEach((d, idx) => {
        const date = new Date(d.created_at);
        labels.push(`${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`);
        quantities.push(d.quantity);
        predictions.push(predIndices.has(idx) ? 0 : null);
        ghostPoints.push(ghostIndices.has(idx) ? 0 : null);
        witRestockPts.push(witRestockIdx.has(idx) ? (witRestockQty[idx] || 0) : null);
        witMiniPts.push(witMiniIdx.has(idx) ? (witMiniQty[idx] || 0) : null);
        burstPts.push(burstIdx.has(idx) ? 0 : null);
        tipPts.push(tipIdx.has(idx) ? maxQty : null);
    });

    const ChartObj = window.Chart || (typeof unsafeWindow !== 'undefined' ? unsafeWindow.Chart : null);
    activeChart = new ChartObj(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Stock',
                    data: quantities,
                    borderColor: '#88ccff',
                    backgroundColor: 'rgba(136, 204, 255, 0.1)',
                    borderWidth: 2,
                    pointRadius: 1,
                    pointHoverRadius: 5,
                    fill: true,
                    tension: 0.1,
                    spanGaps: true
                },
                {
                    type: 'scatter',
                    label: '👻 Ghost Drop (Missed by Prometheus)',
                    data: ghostPoints,
                    backgroundColor: '#ffaa55',
                    borderColor: '#ffffff',
                    borderWidth: 1,
                    pointStyle: 'rectRot',
                    pointRadius: 7,
                    pointHoverRadius: 9
                },
                {
                    type: 'scatter',
                    label: '★ You saw a drop Prometheus missed',
                    data: witRestockPts,
                    backgroundColor: '#33dd77',
                    borderColor: '#ffffff',
                    borderWidth: 1,
                    pointStyle: 'star',
                    pointRadius: 9,
                    pointHoverRadius: 11
                },
                {
                    type: 'scatter',
                    label: '✈ Japan Watch: players left at once (drop Prometheus missed)',
                    data: burstPts,
                    backgroundColor: '#ff4466',
                    borderColor: '#ffffff',
                    borderWidth: 1,
                    pointStyle: 'triangle',
                    rotation: 180,
                    pointRadius: 8,
                    pointHoverRadius: 10
                },
                {
                    type: 'scatter',
                    label: '● Mini top-up you bought (off-cycle)',
                    data: witMiniPts,
                    backgroundColor: '#33dd77',
                    borderColor: '#33dd77',
                    pointStyle: 'circle',
                    pointRadius: 4,
                    pointHoverRadius: 6
                },
                {
                    type: 'scatter',
                    label: '⚑ Tip drop (time you entered)',
                    data: tipPts,
                    backgroundColor: TIP_COLOR,
                    borderColor: '#ffffff',
                    borderWidth: 1,
                    pointStyle: 'rectRot',
                    pointRadius: 8,
                    pointHoverRadius: 10
                },
                {
                    type: 'scatter',
                    label: 'Logged Prediction',
                    data: predictions,
                    backgroundColor: '#ff5555',
                    borderColor: '#ff5555',
                    pointStyle: 'triangle',
                    pointRadius: 6,
                    pointHoverRadius: 8
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { mode: 'index', intersect: false }
            },
            scales: {
                x: { grid: { display: false, color: '#333' }, ticks: { color: '#888', maxTicksLimit: 8 } },
                y: { grid: { color: '#333' }, ticks: { color: '#888' }, beginAtZero: true }
            }
        }
    });
};

const drawSVGChart = (container, data, predDataRaw, ghostDropTimes, witnessed = [], tipTimes = []) => {
    const W = 340, H = 135, PAD = { top: 8, right: 8, bottom: 26, left: 38 };
    const iW = W - PAD.left - PAD.right;
    const iH = H - PAD.top - PAD.bottom;

    const quantities = data.filter(d => d.quantity != null).map(d => d.quantity);   // future minutes (before a tip) have none
    const minQ = Math.min(...quantities);
    const maxQ = Math.max(...quantities);
    const rangeQ = maxQ - minQ || 1;

    const toX = i => PAD.left + (i / Math.max(data.length - 1, 1)) * iW;
    const toY = v => PAD.top + iH - ((v - minQ) / rangeQ) * iH;

    const pts = data.map((d, i) => d.quantity == null ? null : `${toX(i).toFixed(1)},${toY(d.quantity).toFixed(1)}`).filter(Boolean).join(' ');
    const baseY = Number((PAD.top + iH).toFixed(1));

    const times = data.map(d => new Date(d.created_at).getTime());
    const rawPredMs = Array.isArray(predDataRaw)
        ? predDataRaw.map(p => p.predicted_time ? new Date(p.predicted_time).getTime() : 0).filter(Boolean)
        : [];

    const predIndices = snapTimestampsToIndices(times, rawPredMs);
    const ghostIndices = snapTimestampsToIndices(times, ghostDropTimes);
    const buyWit = witnessed.filter(w => w.src !== 'burst');
    const witRestockIdx = snapTimestampsToIndices(times, buyWit.filter(w => w.kind === 'restock').map(w => w.t));
    const witMiniIdx = snapTimestampsToIndices(times, buyWit.filter(w => w.kind === 'mini').map(w => w.t));
    const burstIdx = snapTimestampsToIndices(times, witnessed.filter(w => w.src === 'burst' && w.kind === 'restock').map(w => w.t));

    let witnessMarkers = '';
    snapTimestampsToIndices(times, tipTimes).forEach(i => {
        const cx = Number(toX(i).toFixed(1)), cy = PAD.top + 6;
        witnessMarkers += `<line x1="${cx}" y1="${PAD.top}" x2="${cx}" y2="${baseY}" stroke="${TIP_COLOR}" stroke-width="1.2" stroke-dasharray="4,2" opacity="0.8" /><polygon points="${cx},${cy - 6} ${cx + 6},${cy} ${cx},${cy + 6} ${cx - 6},${cy}" fill="${TIP_COLOR}" stroke="#fff" stroke-width="0.8" /><text x="${cx}" y="${baseY + 16}" text-anchor="middle" fill="${TIP_COLOR}" font-size="8" font-family="Arial,sans-serif" font-weight="bold">TIP</text>`;
    });
    const nowIdx = data.findIndex(d => d.future);
    if (nowIdx > 0) { const cx = Number(toX(nowIdx - 1).toFixed(1)); witnessMarkers += `<line x1="${cx}" y1="${PAD.top}" x2="${cx}" y2="${baseY}" stroke="#555" stroke-width="1" /><text x="${cx + 2}" y="${PAD.top + 8}" fill="#666" font-size="8" font-family="Arial,sans-serif">now</text>`; }
    burstIdx.forEach(i => {
        const cx = Number(toX(i).toFixed(1)), cy = baseY - 24;
        witnessMarkers += `<line x1="${cx}" y1="${PAD.top}" x2="${cx}" y2="${baseY}" stroke="#ff4466" stroke-width="1" stroke-dasharray="2,3" opacity="0.5" /><polygon points="${cx - 5},${cy - 4} ${cx + 5},${cy - 4} ${cx},${cy + 5}" fill="#ff4466" stroke="#fff" stroke-width="0.8" />`;
    });
    witRestockIdx.forEach(i => {
        const cx = Number(toX(i).toFixed(1)), cy = baseY - 12;
        const pts = Array.from({ length: 10 }, (_, k) => {
            const r = k % 2 ? 2.6 : 6.5, a = -Math.PI / 2 + k * Math.PI / 5;
            return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
        }).join(' ');
        witnessMarkers += `<line x1="${cx}" y1="${PAD.top}" x2="${cx}" y2="${baseY}" stroke="#33dd77" stroke-width="1" stroke-dasharray="2,3" opacity="0.5" /><polygon points="${pts}" fill="#33dd77" stroke="#fff" stroke-width="0.8" />`;
    });
    witMiniIdx.forEach(i => {
        const cx = Number(toX(i).toFixed(1));
        witnessMarkers += `<circle cx="${cx}" cy="${baseY - 12}" r="3" fill="#33dd77" />`;
    });

    let predictionMarkers = '';
    predIndices.forEach(bestIdx => {
        const cx = Number(toX(bestIdx).toFixed(1));
        predictionMarkers += `<polygon points="${cx},${baseY - 1} ${cx - 4},${baseY + 7} ${cx + 4},${baseY + 7}" fill="#ff5555" />`;
    });

    let ghostMarkers = '';
    ghostIndices.forEach(bestIdx => {
        const cx = Number(toX(bestIdx).toFixed(1));
        const cy = baseY - 2;
        ghostMarkers += `
            <line x1="${cx}" y1="${PAD.top}" x2="${cx}" y2="${baseY}" stroke="#ffaa55" stroke-width="1" stroke-dasharray="2,3" opacity="0.45" />
            <polygon points="${cx},${cy - 5} ${cx + 5},${cy} ${cx},${cy + 5} ${cx - 5},${cy}" fill="#ffaa55" stroke="#fff" stroke-width="0.8" />
        `;
    });

    const yTicks = [minQ, Math.round((minQ + maxQ) / 2), maxQ];
    const yTicksHtml = yTicks.map(v => {
        const y = toY(v).toFixed(1);
        const label = v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v);
        return `<text x="${PAD.left - 4}" y="${y}" text-anchor="end" dominant-baseline="middle" fill="#666" font-size="9" font-family="Arial,sans-serif">${label}</text><line x1="${PAD.left}" y1="${y}" x2="${PAD.left + iW}" y2="${y}" stroke="#2a2a2a" stroke-width="1"/>`;
    }).join('');

    const xTickCount = Math.min(5, data.length);
    const xTicksHtml = Array.from({ length: xTickCount }, (_, i) => {
        const idx = Math.round(i * (data.length - 1) / Math.max(xTickCount - 1, 1));
        const x = toX(idx).toFixed(1);
        const date = new Date(data[idx].created_at);
        const lbl = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
        return `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="#555" font-size="9" font-family="Arial,sans-serif">${lbl}</text>`;
    }).join('');

    const cid = `ch-${Math.random().toString(36).slice(2, 7)}`;

    container.innerHTML = `
        ${getLegendHtml(ghostIndices.size, predIndices.size, witRestockIdx.size, witMiniIdx.size, burstIdx.size, snapTimestampsToIndices(times, tipTimes).size)}
        <svg id="${cid}-svg" viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible;touch-action:none;">
            ${xTicksHtml}
            ${yTicksHtml}
            <polyline points="${pts}" fill="none" stroke="#88ccff" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
            ${predictionMarkers}
            ${ghostMarkers}
            ${witnessMarkers}
            <line id="${cid}-vline" x1="0" y1="${PAD.top}" x2="0" y2="${PAD.top + iH}" stroke="#fff" stroke-width="1" stroke-dasharray="3,3" opacity="0" pointer-events="none"/>
            <circle id="${cid}-dot" cx="0" cy="0" r="4" fill="#88ccff" stroke="#fff" stroke-width="1.5" opacity="0" pointer-events="none"/>
            <g id="${cid}-tip" opacity="0" pointer-events="none">
                <rect id="${cid}-tip-bg" x="0" y="0" width="120" height="44" rx="4" fill="#1a2a3a" stroke="#88ccff" stroke-width="1"/>
                <text id="${cid}-tip-time" x="0" y="0" fill="#88ccff" font-size="10" font-family="Arial,sans-serif" font-weight="bold"></text>
                <text id="${cid}-tip-qty" x="0" y="0" fill="#fff" font-size="10" font-family="Arial,sans-serif"></text>
                <text id="${cid}-tip-ghost" x="0" y="0" fill="#ffaa55" font-size="9" font-family="Arial,sans-serif" font-weight="bold"></text>
            </g>
            <rect id="${cid}-overlay" x="${PAD.left}" y="${PAD.top}" width="${iW}" height="${iH}" fill="transparent" style="cursor:crosshair;"/>
        </svg>
    `;

    const svg = document.getElementById(`${cid}-svg`);
    const overlay = document.getElementById(`${cid}-overlay`);
    const vline = document.getElementById(`${cid}-vline`);
    const dot = document.getElementById(`${cid}-dot`);
    const tip = document.getElementById(`${cid}-tip`);
    const tipBg = document.getElementById(`${cid}-tip-bg`);
    const tipTime = document.getElementById(`${cid}-tip-time`);
    const tipQty = document.getElementById(`${cid}-tip-qty`);
    const tipGhost = document.getElementById(`${cid}-tip-ghost`);

    const getIndexFromEvent = (e) => {
        const rect = svg.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const svgX = ((clientX - rect.left) / rect.width) * W;
        const clamped = Math.max(PAD.left, Math.min(PAD.left + iW, svgX));
        const frac = (clamped - PAD.left) / iW;
        return Math.round(frac * (data.length - 1));
    };

    const showCrosshair = (idx) => {
        idx = Math.max(0, Math.min(data.length - 1, idx));
        const d = data[idx];
        const cx = toX(idx);
        const cy = d.quantity == null ? baseY : toY(d.quantity);
        const date = new Date(d.created_at);
        const timeStr = `${date.getHours().toString().padStart(2,'0')}:${date.getMinutes().toString().padStart(2,'0')}`;
        const qtyStr = d.quantity == null ? 'Future' : `Qty: ${d.quantity.toLocaleString()}`;
        const isTip = tipTimes.some(t => Math.abs(t - times[idx]) < 30000);
        const isGhost = ghostIndices.has(idx);
        const isPred = predIndices.has(idx);
        const isWit = witRestockIdx.has(idx), isMini = witMiniIdx.has(idx), isBurst = burstIdx.has(idx);

        vline.setAttribute('x1', cx);
        vline.setAttribute('x2', cx);
        vline.setAttribute('opacity', '0.7');

        dot.setAttribute('cx', cx);
        dot.setAttribute('cy', cy);
        dot.setAttribute('fill', isGhost ? '#ffaa55' : '#88ccff');
        dot.setAttribute('opacity', '1');

        const hasExtraLine = isGhost || isPred || isWit || isMini || isBurst || isTip;
        const TW = hasExtraLine ? 124 : 90;
        const TH = hasExtraLine ? 44 : 32;
        const margin = 6;
        let tx = cx + margin;
        if (tx + TW > W - PAD.right) tx = cx - TW - margin;
        const ty = Math.max(PAD.top, Math.min(cy - TH / 2, PAD.top + iH - TH));

        tipBg.setAttribute('x', tx);
        tipBg.setAttribute('y', ty);
        tipBg.setAttribute('width', TW);
        tipBg.setAttribute('height', TH);
        tipBg.setAttribute('stroke', isGhost ? '#ffaa55' : '#88ccff');

        tipTime.setAttribute('x', tx + 6);
        tipTime.setAttribute('y', ty + 12);
        tipTime.textContent = timeStr;

        tipQty.setAttribute('x', tx + 6);
        tipQty.setAttribute('y', ty + 25);
        tipQty.textContent = qtyStr;

        tipGhost.setAttribute('x', tx + 6);
        tipGhost.setAttribute('y', ty + 38);
        tipGhost.setAttribute('fill', isTip ? TIP_COLOR : isBurst ? '#ff4466' : (isWit || isMini) ? '#33dd77' : (isGhost ? '#ffaa55' : '#ff5555'));
        tipGhost.textContent = isTip ? `⚑ Tip drop (${fmtTct(times[idx])} TCT)` : isBurst ? '✈ Burst: drop Prom missed' : isWit ? '★ You saw this drop' : isMini ? '● Mini top-up (bought)' : isGhost ? '👻 Ghost Drop (Missed)' : (isPred ? '▲ Logged Prediction' : '');

        tip.setAttribute('opacity', '1');
    };

    const hideCrosshair = () => {
        vline.setAttribute('opacity', '0');
        dot.setAttribute('opacity', '0');
        tip.setAttribute('opacity', '0');
    };

    overlay.addEventListener('mousemove', e => showCrosshair(getIndexFromEvent(e)));
    overlay.addEventListener('mouseleave', () => hideCrosshair());
    overlay.addEventListener('touchstart', e => { e.preventDefault(); showCrosshair(getIndexFromEvent(e)); }, { passive: false });
    overlay.addEventListener('touchmove', e => { e.preventDefault(); showCrosshair(getIndexFromEvent(e)); }, { passive: false });
    overlay.addEventListener('touchend', () => setTimeout(hideCrosshair, 1200));
};

// Graph rows, oldest first. The newest 1000 come from the device cache; only what lies further back is
// downloaded (kept 10 min: old rows never change), so a 24h graph is really 24h and typing a delay costs nothing.
let olderMemo = { key: '', ts: 0, rows: [] };
const getGraphRows = async (itemId, cc, hours) => {
    const sinceMs = Date.now() - hours * 3600000, ms = r => new Date(r.created_at).getTime();
    const recent = await getHistory(itemId, cc, HIST_MAX);
    let rows = recent.filter(r => ms(r) >= sinceMs);
    if (recent.length >= HIST_MAX && rows.length === recent.length) {
        const oldestMs = ms(recent[recent.length - 1]), key = `${itemId}_${cc}_${hours}`;
        if (olderMemo.key !== key || Date.now() - olderMemo.ts > 600000) {
            const older = [];
            const url = `${DB_URL}/rest/v1/prom_stock_history?item_id=eq.${itemId}&country_code=eq.${cc}&created_at=gte.${new Date(sinceMs).toISOString()}&created_at=lt.${new Date(oldestMs + 15 * 60000).toISOString()}&select=created_at,quantity&order=created_at.desc&limit=1000`;
            for (let off = 0; off < 10000; off += 1000) {
                const batch = await fetchWrapper(`${url}&offset=${off}`, DB_HEADERS);
                if (!Array.isArray(batch) || batch.length === 0) break;
                older.push(...batch);
                if (batch.length < 1000) break;
            }
            olderMemo = { key, ts: Date.now(), rows: older };
        }
        rows = [...rows, ...olderMemo.rows.filter(r => ms(r) < oldestMs && ms(r) >= sinceMs)];
    }
    return rows.reverse();
};
let graphExtras = { key: '', ts: 0, data: null };

const fetchAndRenderHistory = async (forceRefresh = false) => {
    const wrapper = document.getElementById('uks-history-wrap'), btn = document.getElementById('uks-btn-history'), country = document.getElementById('uks-country-select').value;
    const targetItemId = getTargetItemId(country);

    if (!forceRefresh) {
        if (wrapper.style.display === 'block') { wrapper.style.display = 'none'; btn.innerHTML = '📊 Show Graph'; return; }
        wrapper.style.display = 'block'; btn.innerHTML = '📉 Hide Graph';
    }
    const hoursToFetch = parseInt(localStorage.getItem('uks_hist')) || 24;
    wrapper.innerHTML = `<div class="loading-text">Fetching ${hoursToFetch}h history & logs...</div>`;
    try {
        const timeAgo = new Date(Date.now() - hoursToFetch * 3600000).toISOString();
        const predUrl = `${DB_URL}/rest/v1/prom_prediction_logs?item_id=eq.${targetItemId}&country_code=eq.${country}&created_at=gte.${timeAgo}&select=predicted_time&order=predicted_time.desc&limit=500`;

        // predictions / buys / bursts: reused for a minute, so typing in the delay box only redraws
        const xKey = `${country}_${hoursToFetch}`;
        const fresh = graphExtras.key === xKey && Date.now() - graphExtras.ts <= 60000;
        let [extras, qtyData] = await Promise.all([
            fresh ? graphExtras.data : Promise.all([ fetchWrapper(predUrl, DB_HEADERS).catch(() => []), fetchBuys(targetItemId, country, timeAgo), fetchBursts(country, timeAgo) ]),
            getGraphRows(targetItemId, country, hoursToFetch)
        ]);
        if (!fresh) graphExtras = { key: xKey, ts: Date.now(), data: extras };
        const [predDataRaw, buys, bursts] = extras;
        if (document.getElementById('uks-country-select').value !== country) return;
        if (!Array.isArray(qtyData) || qtyData.length === 0) { wrapper.innerHTML = `<div class="loading-text" style="color:#f55;">No history found.</div>`; return; }

        const delayStr = document.getElementById('uks-target-offset')?.value || localStorage.getItem(`uks_radardelay_${country}`) || getDefaultDelay(country);
        const targetDelayMs = parseDelayToMs(delayStr);
        const graphAn = analyzeHistoryAuto(qtyData, country, targetDelayMs, Date.now(), buys, bursts);
        const ghostDropTimes = graphAn.ghostTimes;
        const witnessed = graphAn.witnessed;
        // tips: past ones where they were, the active one ahead of "now" (empty future minutes added up to it)
        const firstMs = new Date(qtyData[0].created_at).getTime(), lastMs = new Date(qtyData[qtyData.length - 1].created_at).getTime();
        const tipTimes = tipLog(country).filter(t => t >= firstMs - 600000);
        const ahead = Math.max(0, ...tipTimes) + 5 * 60000;
        if (ahead > lastMs + 60000 && ahead - lastMs < 6 * 3600e3) {
            const pad = [];
            for (let t = lastMs + 60000; t <= ahead; t += 60000) pad.push({ created_at: new Date(t).toISOString(), quantity: null, future: true });
            qtyData = [...qtyData, ...pad];
        }

        const uid = Math.random().toString(36).substring(2, 8);
        const useChartJS = typeof window.Chart !== 'undefined' || (typeof unsafeWindow !== 'undefined' && unsafeWindow.Chart);
        if (useChartJS) {
            renderChartJS(wrapper, qtyData, predDataRaw, ghostDropTimes, uid, witnessed, tipTimes);
        } else {
            wrapper.innerHTML = '';
            drawSVGChart(wrapper, qtyData, predDataRaw, ghostDropTimes, witnessed, tipTimes);
        }
    } catch (e) { wrapper.innerHTML = '<div class="loading-text" style="color:#f55;">Failed to load graph data.</div>'; }
};

// the tip row under the inputs: converted time, countdown, auto-clear once the tip has passed
const tipUi = (cc, flightMs) => {
    const inp = document.getElementById('uks-tip'), info = document.getElementById('uks-tip-info'), x = document.getElementById('uks-tip-clear');
    if (!inp || !info) return;
    const t = tipGet(cc);
    if (!t) {
        if (document.activeElement !== inp) inp.value = '';
        const v = inp.value.trim(), bad = v && !parseTip(v) && !/^(\d{0,2}|\d{0,2}[:h.]\d?|\d{5})$/.test(v);   // no warning mid-typing
        info.innerHTML = bad ? `<span style="color:#f77;">use HH:MM (${tipZone() === 'local' ? 'your time' : 'TCT'})</span>` : `<span style="color:#555;">friend's exact drop time · clears itself after${rhKey() ? ' · 📡 no Restock Helper time for this country' : ''}</span>`;
        if (x) x.style.display = 'none';
        return;
    }
    if (document.activeElement !== inp) inp.value = fmtTipBox(t);
    const now = Date.now(), rh = tipSrc(cc) === 'rh';
    if (rh) { const d = rhData(), w = RH_WHERE[cc], at = d.data && d.data[w[0]] ? d.data[w[0]].at : 0;
        info.innerHTML = `<b style="color:${TIP_COLOR};">📡 Restock Helper</b>${at ? ` <span style="color:#666;">(report ${fmtIn(now - at) === 'now' ? 'just now' : fmtIn(now - at) + ' ago'})</span>` : ''} · `; }
    else info.innerHTML = '';
    info.innerHTML += (tipZone() === 'local' ? `= <b style="color:${TIP_COLOR};">${fmtTct(t)}</b> TCT` : `= <b style="color:${TIP_COLOR};">${formatHHMM(t)}</b> your time`)
        + ` · ${t > now ? `in ${fmtIn(t - now)}` : 'dropping now'}`
        + (flightMs > 0 ? ` · depart <b style="color:${TIP_COLOR};">${formatHHMM(t - flightMs)}</b>` : '');
    if (x) x.style.display = rh ? 'none' : '';
};

const updateHeaderAndDeparture = () => {
    const country = document.getElementById('uks-country-select').value;
    const offsetVal = document.getElementById('uks-target-offset').value;
    const flightMinsVal = parseInt(document.getElementById('uks-flight-mins').value) || 0;
    const resEl = document.getElementById('uks-result');
    const dropEl = document.getElementById('uks-last-drop');
    const resLabelEl = document.getElementById('uks-depart-label');

    if (flightMinsVal > 0) localStorage.setItem('uks_flight_mins_' + country, flightMinsVal);

    const targetDelayMs = parseDelayToMs(offsetVal);
    const flightMs = flightMinsVal * 60000;
    tipUi(country, flightMs);

    const tipMs = tipGet(country);
    globalNextDrop = tipMs ? { cc: country, ms: tipMs, win: 0, src: tipSrc(country) || 'tip' } : null;
    if (tipMs && flightMs > 0) {
        const departMs = tipMs - flightMs, now = Date.now(), dropStr = formatHHMM(tipMs);
        dropEl.innerHTML = `${globalLastEmptyMs ? `Last Empty: <span style="color:#888;">${formatHHMM(globalLastEmptyMs)}</span> · ` : ''}<span style="color:${TIP_COLOR};">${tipSrc(country) === 'rh' ? '📡 RH' : '🕵 tip'} drop ${dropStr}</span>`;
        resEl.style.background = '#26143a'; resEl.style.borderColor = TIP_COLOR; resEl.style.color = TIP_COLOR;
        if (now <= departMs) {
            resEl.innerText = formatHHMM(departMs); resEl.style.padding = '10px 4px';
            resEl.title = `Tip: drop at ${fmtTct(tipMs)} TCT (${dropStr} your time) − ${flightMinsVal} min flight`;
            if (resLabelEl) { resLabelEl.innerText = `${tipSrc(country) === 'rh' ? '📡' : '🕵'} Depart (${tipSrc(country) === 'rh' ? 'Restock Helper' : 'Tip'} drop ${dropStr})`; resLabelEl.style.color = TIP_COLOR; }
        } else {
            resEl.innerHTML = `${tipSrc(country) === 'rh' ? '📡' : '🕵'} ${formatHHMM(departMs)}<div style="font-size:9px; font-weight:normal; margin-top:2px;">PASSED · DROP ${dropStr} IN ${fmtIn(tipMs - now)}</div>`; resEl.style.padding = '6px 4px';
            if (resLabelEl) { resLabelEl.innerText = `${tipSrc(country) === 'rh' ? '📡 Restock Helper' : '🕵 Tip'} drop ${dropStr}`; resLabelEl.style.color = TIP_COLOR; }
        }
        return;
    }

    if (!globalLastEmptyMs) {
        dropEl.innerText = 'Last Empty: >25h ago';
        resEl.innerText = '--:--';
        resEl.style.background = '#0a0a0a';
        resEl.style.borderColor = '#333';
        resEl.style.color = '#555';
        if (resLabelEl) {
            resLabelEl.innerText = 'Depart At';
            resLabelEl.style.color = '#888';
        }
        return;
    }

    const ghost = calcGhostCycle(globalLastEmptyMs, globalLastDropMs, globalCurrentQty, targetDelayMs, flightMs, Date.now(), globalRollStepMs, getSpreadMs(country));
    if (!(ghost.isWaiting && ghost.reason === 'IN_STOCK') && ghost.targetLandingMs) {
        const late = ghost.targetLandingMs < Date.now() - 10 * 60000 && ghost.nextCycleLandingMs;
        globalNextDrop = { cc: country, ms: late ? ghost.nextCycleLandingMs : ghost.targetLandingMs, win: (late ? ghost.nextWindowMs : ghost.windowMs) || 0, src: 'pred' };
    }
    const knownEmptyStr = formatHHMM(globalLastEmptyMs);

    if (ghost.isWaiting && ghost.reason === 'IN_STOCK') {
        dropEl.innerHTML = `Last Empty: <span style="color:#888;">${knownEmptyStr}</span> <span style="color:#5f5; font-size:10px;">(IN STOCK)</span>`;
        resEl.innerText = 'IN STOCK';
        resEl.style.background = '#0a0a0a';
        resEl.style.borderColor = '#2a5a8a';
        resEl.style.color = '#88ccff';
        if (resLabelEl) {
            resLabelEl.innerText = 'Wait for 0';
            resLabelEl.style.color = '#888';
        }
        return;
    }

    if (!offsetVal || targetDelayMs <= 0 || flightMinsVal <= 0) {
        dropEl.innerHTML = `Last Empty: <span style="color:#ffaa55;">${knownEmptyStr}</span>`;
        resEl.innerText = '--:--';
        resEl.style.background = '#0a0a0a';
        resEl.style.borderColor = '#333';
        resEl.style.color = '#555';
        if (resLabelEl) {
            resLabelEl.innerText = 'Depart At';
            resLabelEl.style.color = '#888';
        }
        return;
    }

    const departStr = formatHHMM(ghost.departMs);
    const dropStr = formatHHMM(ghost.targetLandingMs) + fmtWindow(ghost.windowMs);
    const nextDepartStr = formatHHMM(ghost.nextCycleDepartMs);
    const nextDropStr = formatHHMM(ghost.nextCycleLandingMs) + fmtWindow(ghost.nextWindowMs);
    const uncertainTag = ghost.uncertain ? ' ⚠ UNCERTAIN' : '';

    if (ghost.cycle > 1) {
        // TRUE Ghost Cycle: at least 1 predicted drop time (in the past) has already passed with zero stock recorded
        const effEmptyStr = formatHHMM(ghost.effectiveEmptyMs);
        dropEl.innerHTML = `Empty: <span style="color:#888;">${knownEmptyStr}</span> → <span style="color:#ffaa55;" title="Prometheus missed ${ghost.cycle - 1} actual drop(s) and no fly-out burst dated them. Last missed drop was at ~${effEmptyStr}.">👻 Missed #${ghost.cycle - 1} (${effEmptyStr})</span>${srcTag(globalAnchorSrc, globalPendingBurst)}`;

        if (ghost.departPassed) {
            resEl.innerHTML = `👻 ${nextDepartStr}<div style="font-size:9px; font-weight:normal; color:#ffcc88; margin-top:2px;">${departStr} PASSED (DROP ~${dropStr})${uncertainTag}</div>`;
            if (resLabelEl) {
                resLabelEl.innerText = `👻 Next Depart (Drop ~${nextDropStr})`;
                resLabelEl.style.color = '#ffaa55';
            }
        } else {
            resEl.innerHTML = `👻 ${departStr}<div style="font-size:9px; font-weight:normal; color:#ffcc88; margin-top:2px;">FROM GHOST DROP (~${effEmptyStr})${uncertainTag}</div>`;
            if (resLabelEl) {
                resLabelEl.innerText = `👻 Ghost #${ghost.cycle - 1} (Drop ~${dropStr})`;
                resLabelEl.style.color = '#ffaa55';
            }
        }
        resEl.style.background = '#3a2610';
        resEl.style.borderColor = '#ffaa55';
        resEl.style.color = '#ffaa55';
        resEl.style.padding = '6px 4px';
    } else {
        // Cycle 1: Real observed Empty at knownEmptyStr, and the predicted Drop (dropStr) is STILL in the future!
        dropEl.innerHTML = `Last Empty: <span style="color:#ffaa55;">${knownEmptyStr}</span>${srcTag(globalAnchorSrc, globalPendingBurst)}`;

        if (ghost.departPassed) {
            // Takeoff window (e.g. 16:30) passed, but the real drop (e.g. 17:34) hasn't happened yet.
            // Show the next cycle's departure (18:25) while clearly noting 16:30 passed and 17:34 is still pending!
            resEl.innerHTML = `${nextDepartStr}<div style="font-size:9px; font-weight:normal; color:#88ccff; margin-top:2px;">${departStr} PASSED (DROP ~${dropStr})</div>`;
            resEl.title = `Takeoff at ${departStr} for the ~${dropStr} drop has passed. Showing next cycle departure (${nextDepartStr} for ~${nextDropStr} drop).`;
            resEl.style.background = '#132a3a';
            resEl.style.borderColor = '#2a5a8a';
            resEl.style.color = '#88ccff';
            resEl.style.padding = '6px 4px';
            if (resLabelEl) {
                resLabelEl.innerText = `Next Depart (Drop ~${nextDropStr})`;
                resLabelEl.style.color = '#88ccff';
            }
        } else {
            resEl.innerText = departStr;
            resEl.title = `Confirmed Empty at ${knownEmptyStr} → Predicted Drop at ${dropStr}`;
            resEl.style.background = '#1b4d1b';
            resEl.style.borderColor = '#2a7a2a';
            resEl.style.color = '#5f5';
            resEl.style.padding = '10px 4px';
            if (resLabelEl) {
                resLabelEl.innerText = `Depart (Drop ~${dropStr})`;
                resLabelEl.style.color = '#888';
            }
        }
    }
};

const renderIntervals = () => {
    const arr = cachedZ2DIntervals || [], el = document.getElementById('uks-recent-intervals');
    if (arr.length === 0) { el.innerHTML = '<span style="color:#555;">No recent data</span>'; return; }
    el.innerHTML = arr.slice(-5).map((m, idx, a) => `<span class="uks-clickable" data-mins="${m}" style="color:rgb(255,${Math.round(150 + (idx/(a.length-1||1))*105)},85); font-weight:bold; font-size:11px;">${formatMins(m)}</span>`).join(' <span style="color:#555;">|</span> ');
};

// ─── QUICK BUTTON (one tap = one game action) ─────────────────────────────────
// Floating button on the travel page. Each tap does the ONE next step for where you are:
//   In Torn:   🧪 load Ipecac into the travel inventory → 🩸 load the A+ blood bag → 💊 load Morphine (none? a 2nd A+ bag) → ✓ ready (you fly yourself)
//   Abroad:    💉 med out (only while in hospital) → 🛒 buy Xanax up to your capacity → ✈ fly home (only once you hold the full amount)
// Every step sends the same request Torn's own page sends (recorded with the Shop Probe on desktop and TornPDA):
//   addSlotItem {itemID} · useItem {slotID} · trashItem {slotID} · buy&itemID&amount · travelHome. Nothing runs without your tap.
const QB = {
    ITEMS: { ipecac: { id: 1363, name: 'Ipecac Syrup', icon: '🧪' }, bag: { id: 732, name: 'Blood Bag : A+', icon: '🩸' }, morph: { id: 66, name: 'Morphine', icon: '💊' } },
    MEDS: [66, 732],              // what gets you out of hospital abroad, in the order used: Morphine first (the A+ bag is the one you fly home with), A+ bag if there's no Morphine
    XANAX: 206,
    dataAt: 0,                    // when shop + slots were last read (only ever on your tap, or from Torn's own page loads)
    busy: false, lastTap: 0, msg: '', msgT: 0,
    inv: null, invAt: 0,          // travel inventory: item IDs
    slots: [],                    // travel inventory = carrying capacity: [{slotID, itemID (0 = free), action}]
    medAt: 0,                     // when the button got you out of hospital (Torn's page doesn't redraw for it)
    hospSeen: 0,                  // when Torn's own page answered an item use with "sent to the hospital" (Ipecac used on the page)
    hospTorn: 0,                  // when Torn refused a buy because you're in hospital (wins over a cached API "Okay")
    hospApi: null, hospApiAt: 0,  // your status from the Torn API, read on each tap in Japan
    shop: null, shopAt: 0,        // Xanax stock/price abroad
    held: null, heldAt: 0,        // Xanax bought since landing (purchase log)
    boughtNow: 0,                 // bought with this button since landing (instant, before the log catches up)
    addFail: {}                   // item id → when Torn refused to load it (e.g. none in your inventory): skipped for 10 min
};
const qbCap = () => parseInt(localStorage.getItem('uks_capacity')) || 30;
const qbRfc = () => { const m = document.cookie.match(/(?:^|;\s*)rfc_v=([^;]+)/); return m ? m[1] : ''; };
const qbFetch = (typeof unsafeWindow !== 'undefined' && unsafeWindow.fetch) ? unsafeWindow.fetch.bind(unsafeWindow) : fetch.bind(window);
const qbTorn = async (step, opts = {}) => {
    const r = await qbFetch(`https://www.torn.com/page.php?sid=travelData&step=${step}&rfcv=${qbRfc()}`,
        Object.assign({ credentials: 'same-origin', headers: { 'x-requested-with': 'XMLHttpRequest' } }, opts));
    const t = await r.text();
    try { return JSON.parse(t.trim()); } catch (e) { return { success: false, message: `HTTP ${r.status}` }; }
};
const qbClean = (html) => String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const qbText = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
const qbVis = (el) => !!(el.getClientRects && el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden' && !el.disabled;
// Torn's phone layout opens Use / Yes / Confirm in pop-ups outside #travel-root, so search the whole page
const qbFind = (sel, re) => [...document.querySelectorAll(sel)].find(el => !el.closest('#qb-btn,#uk-sniper-panel') && re.test(qbText(el)) && qbVis(el)) || null;

// where am I (from the page itself)
const qbWhere = () => {
    if (!document.getElementById('travel-root')) return 'none';
    if (qbFind('a,button', /^Travel home$/i)) return 'abroad';
    if (document.querySelector('#travel-root [class*="departPanel"], #travel-root [class*="flightSelector"]')) return 'torn';
    return 'flying';
};
// hospital: the page doesn't redraw when you use Ipecac on it (no reload), so the body class / tab title can still say
// "fine". On every tap in Japan the button asks the Torn API (your key) and that answer wins; between taps it also
// remembers Torn's own "sent to the hospital" reply to an item use.
const qbHosp = () => {
    // Torn itself refused a buy because you're in hospital, after your last med-out: that beats a cached API answer
    if (QB.hospTorn > QB.medAt && Date.now() - QB.hospTorn < 10 * 60000) return true;
    if (Date.now() - QB.medAt < 120000) return false;                                   // just medded out with the button
    if (QB.hospApi !== null && Date.now() - QB.hospApiAt < 60000) return QB.hospApi;    // fresh API answer
    return document.body.classList.contains('hospital') || /Hospital \d/.test(document.title)
        || (QB.hospSeen > QB.medAt && Date.now() - QB.hospSeen < 2 * 3600000);
};
const qbLoadStatus = async () => {
    const key = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '';
    if (!key) return;
    try {
        const j = await fetchWrapper(`https://api.torn.com/user/?selections=basic&key=${key}&comment=xsniper`);
        if (j && j.status && j.status.state) { QB.hospApi = j.status.state === 'Hospital'; QB.hospApiAt = Date.now(); }
    } catch (e) {}
};
const qbHasMed = () => qbDomItems().some(n => n === QB.ITEMS.bag.name || n === QB.ITEMS.morph.name) || QB.slots.some(s => QB.MEDS.includes(s.itemID));

const qbLoadInv = async (force) => {
    if (!force && QB.inv) return QB.inv;   // only read on a tap (force) or from Torn's own page load
    const j = await qbTorn('inventory');
    // every slot is one item of carrying capacity (Standard / Business Class / Suitcase); anything sitting in one
    // (Ipecac, a blood bag, a weapon you took along, Xanax you bought) uses up a spot
    if (Array.isArray(j.slots)) QB.slots = j.slots.map(s => ({ slotID: +s.ID, itemID: s.item ? +s.item.ID : 0, action: s.action || '', trash: !!(s.item && s.item.isTrashable), name: s.item ? String(s.item.name || '') : '' }));
    QB.inv = Array.isArray(j.slots) ? QB.slots.filter(s => s.itemID).map(s => s.itemID) : (QB.inv || []);
    QB.invAt = Date.now();
    return QB.inv;
};
const qbLoadShop = async (force) => {
    if (!force && QB.shopAt) return QB.shop;   // only read on a tap (force)
    const j = await qbTorn('shop');
    let x = null;
    for (const s of (j.shops || [])) for (const it of (s.stock || [])) if (+it.ID === QB.XANAX) x = { stock: +it.stock, price: +it.price };
    QB.shop = x; QB.shopAt = Date.now();
    return x;
};
// Xanax bought since you landed, from your purchase log (catches buys made with Torn's own buttons too)
const qbLoadHeld = async (force) => {
    if (!force && QB.held !== null && Date.now() - QB.heldAt < 30000) return QB.held;
    const key = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '';
    if (!key) return QB.held;
    try {
        const tr = await fetchWrapper(`https://api.torn.com/v2/user/travel?key=${key}&comment=xsniper`);
        const since = (tr && tr.travel && tr.travel.arrival_at) || Math.floor(Date.now() / 1000) - 3 * 3600;
        const lg = await fetchWrapper(`https://api.torn.com/user/?selections=log&log=4201&from=${since}&key=${key}&comment=xsniper`);
        let n = 0;
        for (const e of Object.values((lg && lg.log) || {})) if (+(e.data && e.data.item) === QB.XANAX) n += +(e.data.quantity) || 0;
        QB.held = n; QB.heldAt = Date.now();
        if (n >= QB.boughtNow) QB.boughtNow = 0;   // the log has caught up
    } catch (e) {}
    return QB.held;
};
const qbBought = () => Math.max(QB.held || 0, QB.boughtNow);
// read the purchase log without making anyone wait; redraw the label only if it changed what you hold
let qbHeldBusy = false;
const qbHeldBg = () => {
    if (qbHeldBusy || (QB.held !== null && Date.now() - QB.heldAt < 30000)) return;
    qbHeldBusy = true;
    const before = QB.held;
    qbLoadHeld().catch(() => {}).then(() => { qbHeldBusy = false; if (QB.held !== before && !QB.busy) qbRefresh(); });
};
// cash on hand from Torn's own page text; our buys are taken off until the page shows a new amount
const qbCash = () => {
    const m = ((document.querySelector('#travel-root') || document.body).textContent || '').match(/and have\s*\$\s*([\d,]+)/i);
    if (!m) return null;
    const dom = +m[1].replace(/,/g, '');
    if (dom !== QB.cashSeen) { QB.cashSeen = dom; QB.cashSpent = 0; }
    return Math.max(0, dom - (QB.cashSpent || 0));
};
// how many the cash pays for (null = cash or price unknown: no limit from it)
const qbAfford = (shop) => { const c = qbCash(); return c == null || !shop || !(shop.price > 0) ? null : Math.floor(c / shop.price); };
const qbFree = () => QB.slots.filter(s => !s.itemID).length;          // spots left to carry anything
const qbXanSlots = () => QB.slots.filter(s => s.itemID === QB.XANAX).length;
// ── what the button keeps ──
// You fly home with the DBK + Xanax + ONE A+ blood bag (if you still have one); if the A+ bag was used to med out,
// every free slot gets Xanax. Only the A+ bag (and Morphine) get YOU out of hospital: Ipecac and any other blood bag
// put you in, so they're junk. While you're in hospital the A+ bag and Morphine stay (that's how you get out).
const qbIsAplus = (x) => !!(x && x.itemID === QB.ITEMS.bag.id);
const qbIsMed = (x) => !!(x && (x.itemID === QB.ITEMS.bag.id || x.itemID === QB.ITEMS.morph.id));   // what gets you out
// your weapon (DBK / Swiss Army Knife) and any gear (Torn offers Equip / Unequip for it)
const qbGear = (x) => !!(x && (/equip/i.test(x.action || '') || /Diamond Bladed Knife|Swiss Army Knife/i.test(x.name || '')));
// the one A+ bag you fly home with
const qbKeepMed = () => QB.slots.find(qbIsAplus) || null;
// trashable by the button: Torn says trashable, not Xanax, not gear, not the kept A+ bag, and no med while in hospital
const qbCanTrash = (x) => !!(x && x.itemID && x.trash && x.itemID !== QB.XANAX && !qbGear(x)
    && x !== qbKeepMed() && !(qbIsMed(x) && qbHosp()));

// the next step for where you are
// ── in Torn: load the travel slots for the trip ──
// Ipecac → A+ bag → 2nd A+ bag; Morphine only when there's no A+ bag left to add. Counts come from the slots the button
// read (Torn doesn't redraw the icons after an add), the page icons only until the first read.
const qbTornHave = () => {
    const names = QB.invAt ? QB.slots.filter(x => x.itemID).map(x => x.name || '') : qbDomItems();
    const ids = QB.invAt ? QB.slots.filter(x => x.itemID).map(x => x.itemID) : [];
    const n = (it) => QB.invAt ? ids.filter(id => id === it.id).length : names.filter(x => x === it.name).length;
    return { ipecac: n(QB.ITEMS.ipecac), bags: n(QB.ITEMS.bag), morph: n(QB.ITEMS.morph), free: QB.invAt ? qbFree() : null };
};
const qbTornPlan = () => {
    const h = qbTornHave(), I = QB.ITEMS;
    const failed = (it) => Date.now() - (QB.addFail[it.id] || 0) < 600000;   // Torn said no (none left) in the last 10 min
    if (h.free === 0) return { k: 'idle', label: '✓ Travel slots full', sub: `Ipecac ${h.ipecac} · A+ ${h.bags} · Morphine ${h.morph}` };
    if (!h.ipecac && !failed(I.ipecac)) return { k: 'add', item: I.ipecac, label: '🧪 Add Ipecac', sub: 'to travel inventory' };
    if (h.bags < 2 && !failed(I.bag)) return { k: 'add', item: I.bag, label: h.bags ? '🩸 Add 2nd A+ bag' : '🩸 Add A+ bag', sub: h.bags ? 'spare med-out for the way home' : 'to travel inventory' };
    // no A+ bag left to add: Morphine takes the missing bag's place
    if (h.bags + h.morph < 2 && !failed(I.morph)) return { k: 'add', item: I.morph, label: '💊 Add Morphine', sub: 'no A+ bag left to add' };
    const parts = [h.ipecac ? 'Ipecac' : 'no Ipecac', `${h.bags} A+`].concat(h.morph ? [`${h.morph} Morphine`] : []);
    return { k: 'idle', label: '✓ Ready', sub: parts.join(' + ') + (h.bags + h.morph < 2 ? ' · nothing more to add' : '') };
};
const qbStep = async () => {
    const where = qbWhere();
    if (where === 'torn') return qbTornPlan();
    if (where === 'abroad') {
        qbHeldBg();   // purchase log (API) in the background: the slots read on each tap already count your Xanax
        if (qbHosp()) {
            // shelf empty at the last check: say what a tap really does now (trash junk, or just re-check)
            const held = Math.max(qbBought(), qbXanSlots());
            if (QB.shopAt && QB.shop && QB.shop.stock <= 0 && held < qbCap()) return qbPlan();
            return qbHasMed() ? { k: 'med', label: '💉 Med out', sub: 'Morphine, else A+ bag · only if Xanax is in stock' }
                : { k: 'idle', label: '🏥 In hospital', sub: 'no A+ bag or Morphine in travel inventory' };
        }
        return qbPlan();
    }
    return { k: 'hide' };
};

const qbSay = (t) => { QB.msg = t; QB.msgT = Date.now(); qbRender(); };

// ── the actions ──
const qbAdd = async (item) => {
    const j = await qbTorn('addSlotItem', { method: 'POST', body: JSON.stringify({ itemID: item.id }) });
    if (!j.success) QB.addFail[item.id] = Date.now();
    else delete QB.addFail[item.id];
    qbSay(qbClean(j.message) || (j.success ? `Added ${item.name}` : 'Failed'));
    if (j.success) { const free = QB.slots.find(x => !x.itemID); if (free) Object.assign(free, { itemID: item.id, name: item.name, trash: true, action: 'Use' }); }
    try { await qbLoadInv(true); } catch (e) {}
};
const qbBuy = async (fresh) => {
    // stock read at the moment of the tap: a few seconds is enough for it to change at a drop
    const [shop] = fresh ? [QB.shop] : await Promise.all([qbLoadShop(true), qbLoadInv(true)]);
    const held = Math.max(qbBought(), qbXanSlots());
    const afford = qbAfford(shop);
    const amount = Math.min(qbCap() - held, QB.slots.length ? qbFree() : 99, shop ? shop.stock : 0, afford == null ? 99 : afford);
    if (amount <= 0) return qbSay(!shop ? 'No Xanax in this shop' : shop.stock <= 0 ? 'Xanax sold out'
        : afford === 0 ? `Not enough cash: ${formatMoney(qbCash())} on hand, ${formatMoney(shop.price)} each` : 'Nothing to buy');
    const j = await qbTorn(`buy&itemID=${QB.XANAX}&amount=${amount}`);
    if (j.success) {
        const got = +j.amount || amount;
        QB.cashSpent = (QB.cashSpent || 0) + (+j.total || got * ((shop && shop.price) || 0));
        QB.boughtNow = Math.max(QB.boughtNow, (QB.held || 0)) + got;
        if (QB.shop) QB.shop.stock = Math.max(0, QB.shop.stock - got);          // keep the label true without re-reading
        let left = got;
        for (const x of QB.slots) { if (left <= 0) break; if (!x.itemID) { Object.assign(x, { itemID: QB.XANAX, name: 'Xanax', trash: false, action: '' }); left--; } }
    }
    // Torn says you're in hospital (e.g. mugged a moment ago, before the API caught up): the next tap meds out
    if (!j.success && /hospital/i.test(qbClean(j.message))) QB.hospTorn = Date.now();
    qbSay((qbClean(j.message) || (j.success ? 'Bought' : 'Buy failed')) + (j.success && afford != null && amount === afford && amount < qbCap() - held ? ' · all your cash allowed' : ''));
    QB.heldAt = 0;
};
// ── no background requests to Torn's pages: the button only reads the shop / slots when you tap it.
// Between taps it shows what it learned at the last tap, from Torn's own page loads (read-only), and from the page itself.
const qbDomItems = () => [...document.querySelectorAll('#travel-root button[aria-label]')]
    .map(b => (b.getAttribute('aria-label') || '').match(/^(.*) slot \d+$/)).filter(Boolean).map(m => m[1]);
// read-only: when Torn's travel page loads its own shop / slots, keep a copy (no extra request)
(() => {
    try {
        const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window, orig = W.fetch;
        if (!orig || orig.__qbWrapped) return;
        const wrapped = function (...args) {
            const p = orig.apply(this, args);
            try {
                const u = String(args[0] && args[0].url || args[0] || '');
                if (/sid=travelData&step=useItem\b/.test(u)) p.then(r => r.clone().text()).then(t => {
                    const m = String(t);
                    if (/out of the hospital/i.test(m)) QB.medAt = Date.now();
                    else if (/hospital/i.test(m)) QB.hospSeen = Date.now();
                }).catch(() => {});
                if (/sid=travelData&step=(shop|inventory)\b/.test(u)) p.then(r => r.clone().text()).then(t => {
                    const j = JSON.parse(t.trim());
                    if (/step=shop/.test(u) && j.shops) {
                        let x = null; for (const sh of j.shops) for (const it of (sh.stock || [])) if (+it.ID === QB.XANAX) x = { stock: +it.stock, price: +it.price };
                        QB.shop = x; QB.shopAt = Date.now();
                    } else if (Array.isArray(j.slots)) {
                        QB.slots = j.slots.map(s => ({ slotID: +s.ID, itemID: s.item ? +s.item.ID : 0, action: s.action || '', trash: !!(s.item && s.item.isTrashable), name: s.item ? String(s.item.name || '') : '' }));
                        QB.inv = QB.slots.filter(s => s.itemID).map(s => s.itemID); QB.invAt = Date.now();
                    }
                }).catch(() => {});
            } catch (e) {}
            return p;
        };
        wrapped.__qbWrapped = true; W.fetch = wrapped;
    } catch (e) {}
})();
// what to do next in Japan, from the data in hand (no requests)
const qbPlan = () => {
    const shop = QB.shop, held = Math.max(qbBought(), qbXanSlots()), want = qbCap() - held;
    if (want <= 0) return { k: 'home', label: '✈ Fly home', sub: `${held}/${qbCap()} Xanax held` };
    // (the DBK and one A+ bag always stay: whatever else happens, the button never trashes them)
    if (!QB.shopAt) return { k: 'go', label: '🛒 Check & buy Xanax', sub: 'tap: reads the shop, then trashes / buys / flies' };
    if (!shop) return { k: 'go', label: '🛒 No Xanax here', sub: 'tap to check again' };
    if (shop.stock <= 0) {
        if (held > 0) return { k: 'home', label: '✈ Fly home', sub: `${held} Xanax · shelf empty` };
        // waiting in hospital for the drop: clear junk now, so at the drop it's only med out → buy → fly
        // (all meds stay while you're in hospital; Ipecac is done once you're in)
        const pre = qbHosp() && QB.slots.find(x => qbCanTrash(x) && !qbIsMed(x));
        if (pre) return { k: 'trash', pre: true, slot: pre, label: `🗑 Trash ${pre.name || 'item'}`, sub: 'before the drop, while you wait in hospital' };
        if (qbHosp()) return { k: 'go', label: '⏳ Waiting for the drop', sub: `0 at ${new Date(QB.shopAt).toLocaleTimeString()} · tap: re-check, med out if it's in` };
        return { k: 'go', label: '🛒 Check stock', sub: `0 at ${new Date(QB.shopAt).toLocaleTimeString()} · need ${want}` };
    }
    const fit = Math.min(want, shop.stock);
    // Xanax to buy: clear every slot first: you fly home with the DBK + one A+ bag + 28 Xanax (DBK + 29 if the A+ bag
    // was used to med out). Never the DBK or the kept A+ bag; nothing med-like while you're in hospital.
    const keep = qbKeepMed();
    // out of hospital: everything but the DBK and one A+ bag goes (Morphine, Ipecac, other blood bags, a 2nd A+ bag…)
    const junk = QB.slots.find(x => qbCanTrash(x) && !qbIsMed(x)) || QB.slots.find(x => qbCanTrash(x));
    if (junk) return { k: 'trash', slot: junk, label: `🗑 Trash ${junk.name || 'item'}`, sub: `clearing slots for Xanax · stock ${shop.stock.toLocaleString()}` };
    const afford = qbAfford(shop);
    const n = Math.min(fit, qbFree(), afford == null ? 99 : afford);
    if (n > 0) return { k: 'buy', amount: n, label: `🛒 Buy ${n} Xanax`, sub: `stock ${shop.stock.toLocaleString()} at last check${afford != null && n === afford && afford < Math.min(fit, qbFree()) ? ' · all your cash allows' : ''}` };
    if (afford === 0 && qbFree() > 0) return { k: 'home', label: '✈ Fly home', sub: `not enough cash for Xanax (${formatMoney(qbCash())})` };
    return { k: 'home', label: '✈ Fly home', sub: `${held} Xanax · travel slots full${keep ? ' · kept A+ bag' : ''}` };
};
// every tap in Japan decides from what is true at that moment, whatever the label said.
// Your trip: Ipecac in the air just before landing → land in hospital → at the drop: med out (Morphine, else the A+
// bag) → trash everything but the DBK and one A+ bag → buy all that fits and your cash pays for → fly home.
// Before the drop, while you wait in hospital, a tap already trashes junk (never the A+ bag or Morphine).
const qbGo = async () => {
    await Promise.all([qbLoadShop(true), qbLoadInv(true), qbLoadStatus()]);
    qbHeldBg();
    const held = Math.max(qbBought(), qbXanSlots());
    if (held < qbCap() && !(QB.shop && QB.shop.stock > 0)) {
        if (held > 0) return qbHome(true, true);   // bought what there was and the shelf is empty: go
        const pre = qbPlan();
        if (pre.k === 'trash' && pre.pre) return qbTrash(pre.slot, true);   // waiting in hospital: clear junk before the drop
        return qbSay(!QB.shop ? 'No Xanax in this shop' : 'Xanax: 0 · nothing done');
    }
    if (qbHosp() && held < qbCap()) return qbMedOut(true);
    const p = qbPlan();
    if (p.k === 'trash') return qbTrash(p.slot, true);
    if (p.k === 'buy') return qbBuy(true);
    if (p.k === 'home') return qbHome(true, QB.shop && QB.shop.stock <= 0);
    qbSay(!QB.shop ? 'No Xanax in this shop' : `Xanax: ${QB.shop.stock}`);
};
// one useItem on the slot read in this same tap (Restock Helper does the same: Torn needs no actionForm before it).
// Checked first on that fresh read: the slot holds Morphine or the A+ bag and Torn offers Use for it.
const qbMedOut = async (fresh) => {
    if (!fresh) await qbLoadInv(true);
    // Morphine first (keeps the A+ bag for the flight home); the A+ bag if there's no Morphine or it didn't get you out (next tap)
    const slot = QB.MEDS.map(id => QB.slots.find(s => s.itemID === id)).find(Boolean);
    if (!slot) return qbSay('No A+ bag or Morphine in the travel inventory');
    const medName = slot.itemID === QB.ITEMS.morph.id ? 'Morphine' : 'A+ bag';
    if (slot.action && !/^use$/i.test(slot.action)) return qbSay(`Torn offers "${slot.action}" for the ${medName}, not Use: nothing sent`);
    if (slot.name && !(slot.itemID === QB.ITEMS.morph.id ? /morphine/i : /blood bag/i).test(slot.name)) return qbSay(`Slot holds ${slot.name}, not the ${medName}: nothing sent`);
    const j = await qbTorn('useItem', { method: 'POST', body: JSON.stringify({ slotID: slot.slotID }),
        headers: { 'x-requested-with': 'XMLHttpRequest', 'content-type': 'text/plain;charset=UTF-8' } });
    // Torn's reply says whether it was used (and itemRemoved whether the slot emptied); re-read the slots only if it doesn't
    const msg = qbClean(j.message), used = !!j.success || /\byou used\b|out of the hospital|life has increased/i.test(msg);
    if (used && /out of the hospital/i.test(msg)) QB.medAt = Date.now();
    if (used && j.itemRemoved !== false) Object.assign(slot, { itemID: 0, name: '', trash: false, action: '' });
    if ((used && j.itemRemoved === false) || (!used && !msg)) { try { await qbLoadInv(true); } catch (e) {} }
    const life = (msg.match(/life has increased to ([\d,]+ \/ [\d,]+)/i) || [])[1];
    const out = used && Date.now() - QB.medAt < 5000;
    qbSay(out ? `Out of hospital (${medName})${life ? ' · life ' + life : ''}`
        : used ? `${medName} used, still in hospital: tap again${QB.slots.some(s => QB.MEDS.includes(s.itemID)) ? ' to use the next one' : ''}`
        : (msg || `${medName} failed`));
};
// Torn's slot → Trash → Yes sends one trashItem request (recorded with the Shop Probe in TornPDA)
const qbTrash = async (slot, fresh) => {
    if (!fresh) await qbLoadInv(true);
    const cur = QB.slots.find(x => x.slotID === slot.slotID);
    // re-checked at the tap: same item, still allowed (never Xanax, gear, or your last / kept / in-hospital med)
    if (!cur || cur.itemID !== slot.itemID) return qbSay('That slot changed: nothing trashed');
    if (!qbCanTrash(cur)) return qbSay(qbIsMed(cur) ? `Keeping ${cur.name}${qbHosp() ? ': you need it to get out of hospital' : ': you fly home with it'}` : `${cur.name || 'That item'} is never trashed`);
    const j = await qbTorn('trashItem', { method: 'POST', body: JSON.stringify({ slotID: cur.slotID }),
        headers: { 'x-requested-with': 'XMLHttpRequest', 'content-type': 'text/plain;charset=UTF-8' } });
    const tm = qbClean(j.message), done = !!j.success || /\btrashed\b/i.test(tm);
    qbSay(tm || (done ? 'Trashed' : 'Trash failed'));
    if (done) Object.assign(cur, { itemID: 0, name: '', trash: false, action: '' });
};
const qbHome = async (fresh, shelfEmpty) => {
    if (!fresh) await qbLoadInv(true);
    const held = Math.max(qbBought(), qbXanSlots());
    if (!shelfEmpty && held < qbCap() && (!QB.slots.length || qbFree() > 0) && qbAfford(QB.shop) !== 0) return qbSay(`Only ${held}/${qbCap()} Xanax and ${qbFree()} free slot${qbFree() === 1 ? '' : 's'}: not flying`);
    const j = await qbTorn('travelHome', { method: 'POST' });
    qbSay(qbClean(j.message) || (j.success ? 'Flying home' : 'Torn refused the flight'));
    if (j.success) setTimeout(() => location.reload(), 1200);   // what Torn's own Continue does: load the flight page
};

// ── the button ──
let qbEl = null, qbCur = null, qbDrawing = false;
const qbMount = () => {
    if (document.getElementById('qb-btn')) return;
    const st = document.createElement('style');
    st.textContent = `#qb-btn{position:fixed;z-index:999990;min-width:150px;padding:9px 12px;border-radius:10px;border:2px solid #2a7a2a;background:#123a12;color:#dfd;font:bold 14px Arial,sans-serif;box-shadow:0 3px 10px #000a;touch-action:none;user-select:none;text-align:center}
        #qb-btn .s{display:block;font:normal 10px Arial,sans-serif;color:#9b9;margin-top:2px}
        #qb-btn .m{display:block;font:normal 10px Arial,sans-serif;color:#fd9;margin-top:3px;max-width:220px}
        #qb-btn.idle{background:#1b1b1b;border-color:#444;color:#999}
        #qb-btn.busy{opacity:.6}
        #qb-btn.med{background:#3a1212;border-color:#a33;color:#fdd}
        #qb-btn.home{background:#12263a;border-color:#2a5a8a;color:#cdf}`;
    document.head.appendChild(st);
    qbEl = document.createElement('div'); qbEl.id = 'qb-btn';
    let pos = null; try { pos = JSON.parse(localStorage.getItem('uks_qb_pos') || 'null'); } catch (e) {}
    const place = (x, y) => { x = Math.max(4, Math.min(innerWidth - 160, x)); y = Math.max(4, Math.min(innerHeight - 60, y)); qbEl.style.left = x + 'px'; qbEl.style.top = y + 'px'; return { x, y }; };
    pos = place(pos ? pos.x : innerWidth - 175, pos ? pos.y : innerHeight - 160);
    document.body.appendChild(qbEl);
    // drag to move, tap to act
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, down = false;
    qbEl.addEventListener('pointerdown', e => { down = true; moved = false; sx = e.clientX; sy = e.clientY; ox = pos.x; oy = pos.y; qbEl.setPointerCapture(e.pointerId); });
    qbEl.addEventListener('pointermove', e => { if (!down) return; if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 8) moved = true; if (moved) pos = place(ox + e.clientX - sx, oy + e.clientY - sy); });
    qbEl.addEventListener('pointerup', () => { if (!down) return; down = false; if (moved) { try { localStorage.setItem('uks_qb_pos', JSON.stringify(pos)); } catch (e) {} } else qbTap(); });
};
const qbTap = async () => {
    if (QB.busy || Date.now() - QB.lastTap < 700) return;     // one step per tap, no double fires
    QB.lastTap = Date.now();
    const s = qbCur;
    if (!s || s.k === 'idle' || s.k === 'hide') return;
    QB.busy = true; qbRender();
    try {
        if (qbWhere() === 'torn') {
            await qbLoadInv(true);
            const p = qbTornPlan();
            if (p.k === 'add') await qbAdd(p.item); else qbSay(p.label.replace(/^\S+ /, ''));
        }
        else if (qbWhere() === 'abroad') await qbGo();   // decides fresh: med out / trash / buy / fly
    } catch (e) { qbSay('Error: ' + (e && e.message || e)); }
    QB.busy = false;
    await qbRefresh();
};
const qbRender = () => {
    if (!qbEl || !qbCur) return;
    qbEl.style.display = qbCur.k === 'hide' ? 'none' : 'block';
    qbEl.className = [qbCur.k === 'idle' ? 'idle' : qbCur.k === 'med' ? 'med' : qbCur.k === 'home' ? 'home' : qbCur.k === 'trash' ? 'med' : '', QB.busy ? 'busy' : ''].join(' ');
    const msg = QB.msg && Date.now() - QB.msgT < 8000 ? `<span class="m">${QB.msg.slice(0, 120)}</span>` : '';
    qbEl.innerHTML = `${QB.busy ? '…' : qbCur.label}${qbCur.sub ? `<span class="s">${qbCur.sub}</span>` : ''}${msg}`;
};
const qbRefresh = async () => {
    if (qbDrawing) return; qbDrawing = true;
    try { qbCur = await qbStep(); } catch (e) { qbCur = { k: 'idle', label: '⚠ Quick button', sub: String(e && e.message || e).slice(0, 60) }; }
    qbDrawing = false;
    if (qbCur.k !== 'hide') qbMount();
    qbRender();
};
const qbStart = () => {
    if (localStorage.getItem('uks_qb_off') === '1' || window.__qbStarted) return;
    window.__qbStarted = true;
    qbRefresh();
    setInterval(() => { if (!QB.busy) qbRefresh(); }, 2000);
};

// ─── UI BUILDER ──────────────────────────────────────────────────────────────
const buildPanel = () => {
    if (document.getElementById('uk-sniper-panel')) return;
    const wrapper = document.querySelector('.content-wrapper');
    if (!wrapper) return;
    injectStyles();

    let savedCountry = localStorage.getItem('uks_target_country') || 'uni';
    if (!CODES.includes(savedCountry)) savedCountry = 'uni'; // migrate off mex/cay
    localStorage.setItem('uks_target_country', savedCountry);

    const savedHist = localStorage.getItem('uks_hist') || '24';
    const savedCapacity = localStorage.getItem('uks_capacity') || '30';
    const savedApi = localStorage.getItem('uks_api') || localStorage.getItem('tfsa_api') || '';
    const savedFlightMins = localStorage.getItem('uks_flight_mins_' + savedCountry) || getDefaultFlightMins(savedCountry);

    const delays = {};
    CODES.forEach(cc => { delays[cc] = localStorage.getItem(`uks_radardelay_${cc}`) || getDefaultDelay(cc); });
    const savedOffset = delays[savedCountry];

    const panel = document.createElement('div'); panel.id = 'uk-sniper-panel';
    // phones (TornPDA): a tap opens the title tooltip as a grey box that can't be closed, so drop every tooltip
    // in the panel there. Desktop keeps them (they close on mouse-out); the help text under each tab says the same.
    if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
        const noTips = (root) => { if (root.nodeType !== 1) return; if (root.hasAttribute('title')) root.removeAttribute('title');
            root.querySelectorAll('[title]').forEach(e => e.removeAttribute('title')); };
        new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes') noTips(m.target); else m.addedNodes.forEach(noTips); } })
            .observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
    }
    panel.innerHTML = `
        <div class="uks-tab-group">
            <div id="uks-tab-snipe" class="uks-tab active">🎯 SNIPE</div>
            <div id="uks-tab-radar" class="uks-tab">📡 RADAR</div>
            <div id="uks-tab-ledger" class="uks-tab">📒 LEDGER</div>
            <div id="uks-tab-watch" class="uks-tab">🛰 WATCH</div>
            <div id="uks-tab-stalk" class="uks-tab">🕶 STALKER</div>
            <div id="uks-tab-mug" class="uks-tab">💸 MUGS</div>
        </div>

        <div id="uks-main-view">
            <div class="uks-header">
                <select id="uks-country-select" style="background:#1e1e1e; color:#ffaa55; border:1px solid #333; border-radius:4px; padding:6px 8px; font-size:14px; font-weight:bold; outline:none; cursor:pointer;">
                    ${CODES.map(cc => `<option value="${cc}" ${savedCountry === cc ? 'selected' : ''}>${TRACKED[cc].flag}${TRACKED[cc].label}</option>`).join('')}
                </select>
                <div class="uks-badges">
                    <div id="uks-current-qty" class="uks-qty">Stock: -- | Price: --</div>
                    <div id="uks-last-drop" class="uks-drop uks-pulse">Syncing...</div>
                    <div id="uks-btn-settings" class="uks-btn-icon" title="Settings">⚙️</div>
                </div>
            </div>

            <div id="uks-profit-bar" style="background:#111; border:1px solid #222; border-radius:6px; padding:8px 10px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; font-size:11px;">
                <span style="color:#555;">Calculating profit...</span>
            </div>

            <div id="uks-settings-panel" style="display:none; background:#111; border:1px solid #222; border-radius:4px; padding:10px; flex-direction:column; gap:10px; align-items:flex-start;">
                <div style="display:flex; width:100%; gap:10px; align-items:center;">
                    <span class="uks-label" style="text-align:left; color:#ccc; width:65px;">API Key</span>
                    <input type="password" id="uks-opt-api" class="uks-input" value="${savedApi}" style="padding:6px; font-size:13px; flex:1;" placeholder="Full Access Key">
                </div>
                <div style="display:flex; width:100%; gap:10px; align-items:center;">
                    <span class="uks-label" style="text-align:left; color:#ccc; width:65px;">FFScouter</span>
                    <input type="password" id="uks-opt-ffkey" class="uks-input" value="${(localStorage.getItem('uks_ffkey') || '').replace(/"/g, '')}" style="padding:6px; font-size:13px; flex:1;" placeholder="empty = RR Mug Watch's / API key">
                </div>
                <div style="display:flex; width:100%; gap:10px; align-items:center;">
                    <span class="uks-label" style="text-align:left; color:#ccc; width:65px;">Quick btn</span>
                    <label style="flex:1; font-size:12px; color:#aaa;"><input type="checkbox" id="uks-opt-qb" ${localStorage.getItem('uks_qb_off') === '1' ? '' : 'checked'}> Show the ⚡ quick button (drag to move)</label>
                </div>
                <div style="display:flex; width:100%; gap:10px; align-items:center;">
                    <span class="uks-label" style="text-align:left; color:#ccc; width:65px;">History (h)</span>
                    <input type="number" id="uks-opt-hist" class="uks-input" value="${savedHist}" min="1" max="168" style="padding:6px; font-size:13px; flex:1;">
                </div>
                <div style="display:flex; width:100%; gap:10px; align-items:center;">
                    <span class="uks-label" style="text-align:left; color:#ccc; width:65px;">Capacity</span>
                    <input type="number" id="uks-opt-capacity" class="uks-input" value="${savedCapacity}" min="1" max="100" style="padding:6px; font-size:13px; flex:1;">
                </div>

                <div style="width:100%; height:1px; background:#333; margin:2px 0;"></div>
                <div style="font-size:10px; color:#888; font-weight:bold; text-transform:uppercase;">Zero-to-Drop Target Delays (HH:MM or Mins)</div>

                ${CODES.map(cc => `
                <div style="display:flex; width:100%; gap:10px; align-items:center;">
                    <span class="uks-label" style="text-align:left; color:#ccc; width:65px;">${TRACKED[cc].flag}${TRACKED[cc].name}</span>
                    <input type="text" id="uks-radardelay-${cc}" class="uks-input" value="${delays[cc]}" placeholder="${TRACKED[cc].delay}" style="padding:6px; font-size:13px; flex:1;">
                </div>`).join('')}
            </div>

            <div class="uks-body">
                <div class="uks-col" style="flex:1.2;">
                    <span class="uks-label">Delay (HH:MM or Mins)</span>
                    <input type="text" id="uks-target-offset" class="uks-input" value="${savedOffset}" placeholder="01:53">
                </div>
                <div class="uks-col" style="flex:0.8;">
                    <span class="uks-label">Flight (Min)</span>
                    <input type="number" id="uks-flight-mins" class="uks-input" value="${savedFlightMins}" min="1" max="500">
                </div>
                <div class="uks-col" style="flex:0.1; text-align:center; color:#444; font-size:18px; font-weight:bold; padding-top:12px;">→</div>
                <div class="uks-col" style="flex:1.1;">
                    <span id="uks-depart-label" class="uks-label">Depart At</span>
                    <div id="uks-result" class="uks-res">--:--</div>
                </div>
            </div>

            <div style="display:flex; align-items:center; gap:6px; padding:0 12px 10px; flex-wrap:wrap;">
                <span class="uks-label" style="color:${TIP_COLOR}; margin:0;" title="Exact time of the next drop, in TCT or your own time (pick with the buttons)">🕵 Tip drop</span>
                <span id="uks-tip-tz" style="display:inline-flex; border:1px solid ${TIP_COLOR}55; border-radius:4px; overflow:hidden; font-size:10px; flex:none;" title="Which clock the time in the box is in. Switching re-reads the box in that clock.">
                    <span data-tz="tct" style="padding:3px 6px; cursor:pointer;">TCT</span><span data-tz="local" style="padding:3px 6px; cursor:pointer;">Mine</span>
                </span>
                <input type="text" id="uks-tip" class="uks-input" placeholder="HH:MM" inputmode="numeric" style="width:64px; flex:none; padding:5px; font-size:13px; border-color:${TIP_COLOR}55; color:${TIP_COLOR};">
                <span id="uks-tip-clear" title="Clear the tip" style="display:none; cursor:pointer; color:#888; border:1px solid #333; border-radius:4px; padding:2px 6px; font-size:11px;">✕</span>
                <span id="uks-tip-info" style="font-size:10px; color:#888; flex:1; min-width:150px;"></span>
                <span id="uks-rh-toggle" title="Restock Helper: paid exact restock times (your own subscription)" style="cursor:pointer; color:#888; border:1px solid #333; border-radius:4px; padding:2px 6px; font-size:11px; flex:none;">📡 RH</span>
            </div>
            <div id="uks-rh-box" style="display:none; padding:0 12px 10px; font-size:11px; color:#aaa;">
                <div style="color:#888; margin-bottom:5px;">Paid exact restock times from Torn Restock Helper (Sperudisperu). Needs your own subscription for the country (bought from a provider) and a <b>Public</b> key, which is sent to the Restock Helper server; it's refused here if it isn't Public. When it has a time, it fills the tip box by itself (a time you type still wins).</div>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    <input type="password" id="uks-rh-key" class="uks-input" placeholder="16-character Public key" autocomplete="off" style="width:170px; flex:none; padding:5px; font-size:12px;">
                    <span id="uks-rh-save" style="cursor:pointer; color:#cc77ff; border:1px solid #cc77ff55; border-radius:4px; padding:3px 8px;">Save</span>
                    <span id="uks-rh-del" style="cursor:pointer; color:#888; border:1px solid #333; border-radius:4px; padding:3px 8px;">Remove</span>
                </div>
                <div id="uks-rh-status" style="margin-top:5px;"></div>
            </div>

            <div class="uks-footer">
                <div class="uks-info-row">
                    <span style="color:#888; font-weight:bold; text-transform:uppercase; font-size:10px; letter-spacing:0.5px;">Zero to Drop</span>
                    <span id="uks-recent-intervals">--</span>
                </div>
                <button id="uks-btn-history" class="uks-btn-history">📊 Show Graph</button>
                <div id="uks-history-wrap" class="uks-history-wrapper"></div>
            </div>
        </div>

        <div id="uks-radar-view" style="display:none; padding-bottom: 5px;"></div>
        <div id="uks-ledger-view" style="display:none; padding-bottom: 5px;">
            <div id="uks-ledger-results" class="uks-col"></div>
        </div>
        <div id="uks-watch-view" style="display:none; padding-bottom: 5px;"></div>
        <div id="uks-stalk-view" style="display:none; padding-bottom: 5px;"></div>
        <div id="uks-mug-view" style="display:none; padding-bottom: 5px;"></div>
    `;
    wrapper.insertAdjacentElement('afterbegin', panel);

    // Tab Event Listeners
    const VIEWS = { snipe: ['uks-main-view', 'flex'], radar: ['uks-radar-view', 'block'], ledger: ['uks-ledger-view', 'block'], watch: ['uks-watch-view', 'block'], stalk: ['uks-stalk-view', 'block'], mug: ['uks-mug-view', 'block'] };
    const showTab = (name) => {
        Object.entries(VIEWS).forEach(([n, [id, disp]]) => { document.getElementById(id).style.display = n === name ? disp : 'none'; });
        document.querySelectorAll('.uks-tab').forEach(t => t.classList.toggle('active', t.id === `uks-tab-${name}`));
        if (name === 'radar') runRadarLogic();
        if (name === 'ledger') runLedgerLogic();
        if (name === 'watch') runWatchLogic();
        if (name === 'stalk') runStalkLogic(true);
        if (name === 'mug') runMugLogic(true);
    };
    setInterval(() => { if (document.getElementById('uks-mug-view').style.display === 'block') runMugLogic(); }, 60000);
    setInterval(() => { if (document.getElementById('uks-stalk-view').style.display === 'block') runStalkLogic(); }, 15000);
    Object.keys(VIEWS).forEach(n => document.getElementById(`uks-tab-${n}`).addEventListener('click', () => showTab(n)));

    // Sub-UI Listeners
    document.getElementById('uks-recent-intervals').addEventListener('click', (e) => {
        const t = e.target.closest('.uks-clickable');
        if (t && t.dataset.mins) {
            const m = parseInt(t.dataset.mins);
            const o = document.getElementById('uks-target-offset');
            o.value = `${Math.floor(m/60).toString().padStart(2,'0')}:${(m%60).toString().padStart(2,'0')}`;
            o.dispatchEvent(new Event('input'));
        }
    });

    document.getElementById('uks-btn-settings').addEventListener('click', (e) => { const p = document.getElementById('uks-settings-panel'), h = p.style.display === 'none'; p.style.display = h ? 'flex' : 'none'; e.target.classList.toggle('active', h); });

    // Sync Snipe Tab Delay -> Settings Panel, Storage & Open Graph
    document.getElementById('uks-target-offset').addEventListener('input', (e) => {
        const country = document.getElementById('uks-country-select').value;
        const val = e.target.value;
        localStorage.setItem(`uks_radardelay_${country}`, val);

        const settingsInput = document.getElementById(`uks-radardelay-${country}`);
        if (settingsInput) settingsInput.value = val;

        updateHeaderAndDeparture();
        if (document.getElementById('uks-history-wrap').style.display === 'block') fetchAndRenderHistory(true);
        if (document.getElementById('uks-radar-view').style.display === 'block') runRadarLogic();
    });

    // Sync Settings Panel Delay -> Snipe Tab (If that country is currently selected)
    CODES.forEach(countryCode => {
        document.getElementById(`uks-radardelay-${countryCode}`).addEventListener('input', (e) => {
            const val = e.target.value;
            localStorage.setItem(`uks_radardelay_${countryCode}`, val);

            if (document.getElementById('uks-country-select').value === countryCode) {
                document.getElementById('uks-target-offset').value = val;
                updateHeaderAndDeparture();
                if (document.getElementById('uks-history-wrap').style.display === 'block') fetchAndRenderHistory(true);
            }
            if (document.getElementById('uks-radar-view').style.display === 'block') runRadarLogic();
        });
    });

    document.getElementById('uks-opt-api').addEventListener('input', (e) => { localStorage.setItem('uks_api', e.target.value); localStorage.removeItem('uks_mug_log_id'); });
    document.getElementById('uks-opt-qb').addEventListener('change', (e) => {
        localStorage.setItem('uks_qb_off', e.target.checked ? '0' : '1');
        const b = document.getElementById('qb-btn'); if (b) b.style.visibility = e.target.checked ? 'visible' : 'hidden';
        if (e.target.checked) qbStart();
    });
    document.getElementById('uks-opt-ffkey').addEventListener('input', (e) => { localStorage.setItem('uks_ffkey', e.target.value.trim()); FFC.err = ''; });
    document.getElementById('uks-opt-hist').addEventListener('input', (e) => { localStorage.setItem('uks_hist', e.target.value); if (document.getElementById('uks-history-wrap').style.display === 'block') fetchAndRenderHistory(true); });
    document.getElementById('uks-opt-capacity').addEventListener('input', (e) => {
        localStorage.setItem('uks_capacity', e.target.value);
        if (document.getElementById('uks-radar-view').style.display === 'block') runRadarLogic();
        const q = document.getElementById('uks-current-qty').innerText.match(/Stock:\s*([\d,]+)/);
        const p = document.getElementById('uks-current-qty').innerText.match(/Price:\s*\$([\d,]+)/);
        if (q && p) renderProfitBar(document.getElementById('uks-country-select').value,
                                    parseInt(q[1].replace(/,/g, '')), parseInt(p[1].replace(/,/g, '')));
    });
    document.getElementById('uks-btn-history').addEventListener('click', () => fetchAndRenderHistory(false));
    document.getElementById('uks-flight-mins').addEventListener('input', updateHeaderAndDeparture);
    const tipChanged = () => {
        const cc = document.getElementById('uks-country-select').value, v = document.getElementById('uks-tip').value.trim();
        if (!v) tipSet(cc, 0); else { const t = parseTip(v); if (t) tipSet(cc, t); }
        updateHeaderAndDeparture();
        if (document.getElementById('uks-radar-view').style.display === 'block') runRadarLogic();
        if (document.getElementById('uks-watch-view').style.display === 'block') runWatchLogic();
        if (document.getElementById('uks-history-wrap').style.display === 'block') fetchAndRenderHistory(true);
    };
    document.getElementById('uks-tip').addEventListener('change', tipChanged);
    const tzPaint = () => document.querySelectorAll('#uks-tip-tz [data-tz]').forEach(b => {
        const on = b.dataset.tz === tipZone();
        b.style.background = on ? TIP_COLOR : 'transparent'; b.style.color = on ? '#000' : TIP_COLOR; b.style.fontWeight = on ? 'bold' : 'normal';
    });
    tzPaint();
    document.querySelectorAll('#uks-tip-tz [data-tz]').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.tz === tipZone()) return;
        localStorage.setItem('uks_tip_tz', b.dataset.tz);
        tzPaint();
        if (document.getElementById('uks-tip').value.trim()) tipChanged();   // the time in the box now means this clock
        else updateHeaderAndDeparture();
    }));
    document.getElementById('uks-tip').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    document.getElementById('uks-tip').addEventListener('input', (e) => {
        const v = e.target.value;   // 0435 → 04:35 as you type (043530 → 04:35:30)
        if (/^\d{4}$/.test(v)) e.target.value = `${v.slice(0, 2)}:${v.slice(2)}`;
        else if (/^\d{2}:\d{4}$/.test(v)) e.target.value = `${v.slice(0, 5)}:${v.slice(5)}`;
        updateHeaderAndDeparture();
    });
    document.getElementById('uks-tip-clear').addEventListener('click', () => { document.getElementById('uks-tip').value = ''; tipChanged(); });
    // Restock Helper key: only a Public key is accepted (checked with Torn's key/info before it's ever sent to their server)
    const rhStatus = (msg) => {
        const el = document.getElementById('uks-rh-status'); if (!el) return;
        if (msg) { el.innerHTML = msg; return; }
        const d = rhData(), now = Date.now();
        if (!rhKey()) { el.innerHTML = '<span style="color:#666;">No key saved.</span>'; return; }
        const subs = Object.keys(d.subs || {}).filter(c => d.subs[c] > now);
        el.innerHTML = (d.player ? `Key: <b>${escH(d.player.name)}</b> [${d.player.id}] · ` : '')
            + (d.got ? (subs.length ? `subscribed: ${subs.map(c => `<b>${escH(c)}</b> (until ${new Date(d.subs[c]).toLocaleDateString([], { day: '2-digit', month: 'short' })})`).join(', ')}` : '<span style="color:#f77;">no active subscription on this key</span>') : 'checking…')
            + (d.got ? ` · checked ${fmtIn(now - d.got) === 'now' ? 'just now' : fmtIn(now - d.got) + ' ago'}` : '')
            + (d.error ? ` · <span style="color:#f77;">⚠ ${escH(d.error)}</span>` : '');
    };
    document.getElementById('uks-rh-toggle').addEventListener('click', () => {
        const b = document.getElementById('uks-rh-box'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; rhStatus();
    });
    document.getElementById('uks-rh-save').addEventListener('click', async () => {
        const k = document.getElementById('uks-rh-key').value.trim();
        if (!/^[A-Za-z0-9]{16}$/.test(k)) { rhStatus('<span style="color:#f77;">That isn\'t a 16-character Torn key.</span>'); return; }
        rhStatus('Checking the key with Torn…');
        try {
            const j = await fetchOnce('https://api.torn.com/v2/key/info?key=' + k);
            const acc = j && j.info && j.info.access;
            if (!acc) throw new Error(j && j.error ? j.error.error : 'no answer');
            if (acc.level !== 1) { rhStatus(`<span style="color:#f77;">This is a ${escH(acc.type || 'non-Public')} key. Only a <b>Public</b> key may go to the Restock Helper server: create one in Torn → Preferences → API (type Public).</span>`); return; }
        } catch (e) { rhStatus(`<span style="color:#f77;">Couldn't check the key: ${escH(String(e && e.message || e))}</span>`); return; }
        localStorage.setItem(RH_KEY, k); localStorage.removeItem(RH_DATA);
        document.getElementById('uks-rh-key').value = '';
        rhStatus('Saved. Asking Restock Helper…');
        await rhRead(true); rhStatus(); updateHeaderAndDeparture();
    });
    document.getElementById('uks-rh-del').addEventListener('click', () => { localStorage.removeItem(RH_KEY); localStorage.removeItem(RH_DATA); rhStatus(); updateHeaderAndDeparture(); });
    rhRead(false).then(() => updateHeaderAndDeparture());
    setInterval(() => {   // countdown + auto-clear even between data refreshes
        const cc = document.getElementById('uks-country-select')?.value; if (!cc) return;
        rhRead(false).then(() => { if (document.getElementById('uks-rh-box')?.style.display === 'block') rhStatus(); });
        const had = document.getElementById('uks-tip-clear')?.style.display === '';
        updateHeaderAndDeparture();
        if (had && !tipGet(cc) && document.getElementById('uks-history-wrap').style.display === 'block') fetchAndRenderHistory(true);
    }, 20000);

    let fetchSeq = 0;
    const fetchData = async () => {
        const seq = ++fetchSeq, country = document.getElementById('uks-country-select').value, dropEl = document.getElementById('uks-last-drop'), qtyEl = document.getElementById('uks-current-qty');
        const targetItemId = getTargetItemId(country);

        try {
            const since = sinceWide();
            const [historyData, radarRows, buys, bursts] = await Promise.all([
                getHistory(targetItemId, country, 1500),
                fetchWrapper(`${DB_URL}/rest/v1/prom_country_radar?country_code=eq.${country}&select=last_emptied_at,last_dropped_at`, DB_HEADERS).catch(() => []),
                fetchBuys(targetItemId, country, since),
                fetchBursts(country, since)
            ]);
            if (seq !== fetchSeq) return;
            dropEl.classList.remove('uks-pulse'); dropEl.classList.remove('uks-updated'); void dropEl.offsetWidth; dropEl.classList.add('uks-updated');

            if (historyData && historyData.length > 0) {
                const currentQty = historyData[0].quantity;
                const currentCost = historyData[0].cost;
                globalCurrentQty = currentQty;
                qtyEl.innerHTML = `Stock: <span style="color:#88ccff;">${currentQty.toLocaleString()}</span> <span style="color:#555; margin: 0 4px;">|</span> Price: <span style="color:#5f5;">${currentCost ? '$'+currentCost.toLocaleString() : '--'}</span>`;
                renderProfitBar(country, currentQty, currentCost);
            } else {
                globalCurrentQty = null;
            }

            // Fallback to prom_country_radar timestamps if the cached window (~16h) has no usable event
            const radarRow = (radarRows || [])[0] || {};
            const radarEmptyMs = radarRow.last_emptied_at ? new Date(radarRow.last_emptied_at).getTime() : null;
            const radarDropMs = radarRow.last_dropped_at ? new Date(radarRow.last_dropped_at).getTime() : null;

            const delayMs = parseDelayToMs(document.getElementById('uks-target-offset').value || getDefaultDelay(country));
            const an = analyzeHistoryAuto([...historyData].reverse(), country, delayMs, Date.now(), buys, bursts);
            const resolved = resolveEmptyDrop(an, radarEmptyMs, radarDropMs);

            globalLastDropMs = resolved.dropMs || null;
            globalLastEmptyMs = resolved.emptyMs || null;
            globalRollStepMs = an.stepMs;
            globalAnchorSrc = an.lastEmptyMs && !an.anchorTruncated ? an.anchorSrc : 'prom';
            globalPendingBurst = an.pendingBurst || 0;
            cachedZ2DIntervals = an.intervals;
            renderIntervals();
            updateHeaderAndDeparture();

            if(document.getElementById('uks-radar-view').style.display === 'block') runRadarLogic();
            if(document.getElementById('uks-watch-view').style.display === 'block') runWatchLogic();
            if(document.getElementById('uks-stalk-view').style.display === 'block') runStalkLogic(true);

        } catch(e) {
            if (seq !== fetchSeq) return;
            const why = (e && (e.message || e.error || e.statusText)) || String(e) || 'unknown';
            console.error('[Xanax Sniper] Supabase fetch failed:', e);
            dropEl.classList.remove('uks-pulse');
            dropEl.innerHTML = `<span style="color:#f55;" title="${String(why).replace(/"/g,'')}">Error</span>`;
            qtyEl.innerHTML = `<span style="color:#f55;" title="${String(why).replace(/"/g,'')}">Error</span>`;
        }
    };

    const startFetching = () => { if (fetchInterval) clearInterval(fetchInterval); fetchData(); fetchInterval = setInterval(fetchData, 60000); };

    document.getElementById('uks-country-select').addEventListener('change', (e) => {
        const newCountry = e.target.value;
        localStorage.setItem('uks_target_country', newCountry);

        document.getElementById('uks-target-offset').value = localStorage.getItem(`uks_radardelay_${newCountry}`) || getDefaultDelay(newCountry);
        document.getElementById('uks-flight-mins').value = localStorage.getItem('uks_flight_mins_' + newCountry) || getDefaultFlightMins(newCountry);
        document.getElementById('uks-current-qty').innerHTML = 'Stock: -- | Price: --'; document.getElementById('uks-recent-intervals').innerHTML = '--';
        document.getElementById('uks-profit-bar').innerHTML = '<span style="color:#555;">Calculating profit...</span>';
        const dropEl = document.getElementById('uks-last-drop'); dropEl.innerHTML = 'Syncing...'; dropEl.classList.add('uks-pulse');
        if (document.getElementById('uks-history-wrap').style.display === 'block') fetchAndRenderHistory(true);

        globalLastDropMs = null; globalLastEmptyMs = null; globalCurrentQty = null; globalRollStepMs = 0;
        updateHeaderAndDeparture(); startFetching();
    });

    startFetching();
    qbStart();
};

const init = () => { if (window.location.href.includes('travel') && !document.getElementById('uk-sniper-panel')) buildPanel(); };
const observer = new MutationObserver(() => init()); observer.observe(document.body, { childList: true, subtree: true }); init();

})();
