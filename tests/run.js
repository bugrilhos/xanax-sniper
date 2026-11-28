const fs = require('fs');
const src = fs.readFileSync('/home/claude/xs/sniper.user.js', 'utf8');
const a = src.indexOf('const HAW_ITEM_ID'), b = src.indexOf('// ─── CSS');
const store = {};
global.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
const parseDelayToMs = s => { const [h,m]=s.split(':').map(Number); return (h*60+m)*60000; };
const lib0 = new Function(src.slice(a, b) + '\nreturn {analyzeHistoryAuto, calcGhostCycle, resolveEmptyDrop};')(); const lib = {...lib0, parseDelayToMs};
const T0 = 1794595320 * 1000;
const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
const hh = ms => new Date(ms).toISOString().slice(11, 16) + 'Z';
const min = ms => ms ? Math.round((ms - T0) / 60000) : null;
for (const [cc, d] of Object.entries(data)) {
  const rows = d.split(',').map(x => { const [m, q] = x.split(':').map(Number); return { created_at: new Date(T0 + m * 60000).toISOString(), quantity: q }; });
  const now = T0 + 1500 * 60000;
  // OLD logic (2.20.3 fetchData)
  const desc = [...rows].reverse(); let od = null, oe = null;
  for (let i = 0; i < desc.length - 1; i++) if (!od && desc[i].quantity > desc[i+1].quantity + 100) od = desc[i].created_at;
  for (let i = 0; i < desc.length - 1; i++) if (!oe && desc[i].quantity <= 5 && desc[i+1].quantity > 5) oe = desc[i].created_at;
  const delay = lib.parseDelayToMs('01:53');
  const an = lib.analyzeHistoryAuto(rows, cc, delay, now);
  console.log(`\n== ${cc} ==`);
  console.log(`OLD  lastEmpty=min ${min(Date.parse(oe))}  lastDrop=min ${min(Date.parse(od))}`);
  console.log(`NEW  lastEmpty=min ${min(an.lastEmptyMs)}  lastDrop=min ${min(an.lastDropMs)}  step=${(an.stepMs/60000).toFixed(1)}m  intervals=[${an.intervals.map(x=>x.toFixed(0))}]  tails=${an.tails} blips=${an.blips} ghosts=${an.ghostTimes.length}`);
}
// Synthetic: Canada empties at t=0, real restocks at 120 and 240 sold out in <1 min (unseen), now = 300
console.log('\n== synthetic ghost roll (empty@0, now=+300m, true cycle 120) ==');
const g = lib.calcGhostCycle(T0, T0 - 60000, 0, lib.parseDelayToMs('01:53'), 26*60000, T0 + 300*60000, 120*60000, 10*60000);
console.log(`cycle=${g.cycle} drop=+${min(g.targetLandingMs)}m ±${Math.round(g.windowMs/60000)}m depart=+${min(g.departMs)}m uncertain=${g.uncertain}`);
const g0 = lib.calcGhostCycle(T0, T0 - 60000, 0, lib.parseDelayToMs('01:53'), 26*60000, T0 + 300*60000);
console.log(`old-style (step=delay, no window): cycle=${g0.cycle} drop=+${min(g0.targetLandingMs)}m depart=+${min(g0.departMs)}m`);
// Synthetic tail: empty@0, restock unseen at 120, tail of 75 seen at 241, sells out 242
const syn = [[0,0],[60,0],[119,0],[120,0],[121,0],[200,0],[240,0],[241,75],[242,0],[300,0]].map(([m,q])=>({created_at:new Date(T0+m*60000).toISOString(),quantity:q}));
localStorage.setItem('uks_rollstep_can','7200000');
const st = lib.analyzeHistoryAuto(syn,'can',lib.parseDelayToMs('01:53'),T0+300*60000);
console.log(`\n== synthetic tail == tails=${st.tails} lastDrop=+${min(st.lastDropMs)} lastEmpty=+${min(st.lastEmptyMs)} ghosts=${st.ghostTimes.map(min)}`);
