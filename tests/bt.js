const fs = require('fs');
const src = fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.20.4.user.js', 'utf8');
const store = {}; global.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => delete store[k] };
const L = new Function(src.slice(src.indexOf('const HAW_ITEM_ID'), src.indexOf('// ─── CSS')) + '\nreturn {analyzeHistoryAuto, calcGhostCycle, resolveEmptyDrop};')();
const T0 = 1794087360e3, M = 60000;
const pts = fs.readFileSync('jap.txt','utf8').trim().split(',').map(x => x.split(':').map(Number));
const map = new Map(pts); const last = pts[pts.length-1][0];
const rows = []; let cur = 0; for (let m = 0; m <= last; m++) { if (map.has(m)) cur = map.get(m); rows.push({ created_at: new Date(T0 + m*M).toISOString(), quantity: cur, m }); }
const DELAY = (+process.env.D||113)*M, FLIGHT = 64*M;
// actual restocks = first minute of each nonzero run after zero
const restocks0 = []; for (let i = 1; i < rows.length; i++) if (rows[i-1].quantity <= 5 && rows[i].quantity > 5) restocks0.push({ m: rows[i].m, q: rows[i].quantity });
const restocks = restocks0;
const oldPredict = (hist, now) => {
  const d = [...hist].reverse(); let od=null, oe=null;
  for (let i=0;i<d.length-1;i++) if(!od && d[i].quantity > d[i+1].quantity+100) od=Date.parse(d[i].created_at);
  for (let i=0;i<d.length-1;i++) if(!oe && d[i].quantity<=5 && d[i+1].quantity>5) oe=Date.parse(d[i].created_at);
  return L.calcGhostCycle(oe, od, hist[hist.length-1].quantity, DELAY, FLIGHT, now);
};
const newPredict = (hist, now) => {
  store['uks_rollstep_jap'] = String(118*60000);
  const an = L.analyzeHistoryAuto(hist, 'jap', DELAY, now);
  const r = L.resolveEmptyDrop(an, 0, 0);
  return { g: L.calcGhostCycle(r.emptyMs, r.dropMs, hist[hist.length-1].quantity, DELAY, FLIGHT, now, an.stepMs, getSpreadMsJ()), an };
};
function getSpreadMsJ(){ return 10*M; }
let waitO=[], waitN=[]; let out = [], sumO=0,sumN=0,n=0, caughtO=0, caughtN=0;
for (const r of restocks) {
  if (r.m < 400) continue;
  const now = T0 + (r.m - 75) * M;            // decision moment: ~75 min before the drop (before takeoff)
  const hist = rows.filter(x => x.m <= r.m - 75 && x.m >= r.m - 75 - 1500);
  const o = oldPredict(hist, now), { g: nw, an } = newPredict(hist, now);
  if (o.isWaiting || nw.isWaiting) continue;
  const actual = T0 + r.m*M;
  const eo = (actual - o.targetLandingMs)/M, en = (actual - nw.targetLandingMs)/M;
  // sold out minute
  let so = r.m; while (map.get(so+1) > 5 || (map.get(so+1) === undefined && false)) so++;
  const lastStockMin = (() => { let k=r.m; while (k+1 < rows.length && rows[k+1].quantity > 5) k++; return k; })();
  // "caught" = you'd be on the ground between restock and sellout (land at predicted landing, wait up to 15m)
  const landO = o.departMs + FLIGHT, landN = nw.departMs + FLIGHT;
  const okO = landO <= T0 + lastStockMin*M; const okN = landN <= T0 + lastStockMin*M;
  if (okO) waitO.push((actual-landO)/M); if (okN) waitN.push((actual-landN)/M);
  caughtO += okO; caughtN += okN; n++;
  out.push(`${String(r.m).padStart(5)} q=${String(r.q).padStart(4)} lasts=${lastStockMin-r.m+1}m | old cyc${o.cycle} err ${eo>=0?'+':''}${eo.toFixed(0)}m ${okO?'✔':'✘'} | new cyc${nw.cycle} err ${en>=0?'+':''}${en.toFixed(0)}m ±${(nw.windowMs/M).toFixed(0)} ${okN?'✔':'✘'}`);
}
console.log(out.join('\n'));
const avg=a=>a.length?(a.reduce((x,y)=>x+Math.max(0,y),0)/a.length).toFixed(1):'-';
console.log(`\nCAUGHT (on the ground before sellout): old ${caughtO}/${n}  new ${caughtN}/${n}   avg wait: old ${avg(waitO)}m  new ${avg(waitN)}m`);
const gh=out.filter(l=>/(old|new) cyc[2-9]/.test(l)); console.log(`ghost-cycle cases: old ${gh.filter(l=>/old cyc\d+ err \S+ ✔/.test(l)).length}/${gh.length}  new ${gh.filter(l=>/new cyc\d+ err \S+ ±\d+ ✔/.test(l)).length}/${gh.length}`);
for (const k in store) delete store[k];
const full = L.analyzeHistoryAuto(rows, 'jap', DELAY, T0+last*M);
const iv = full.intervals.slice().sort((a,b)=>a-b);
console.log(`intervals n=${iv.length} p10=${iv[Math.floor(iv.length*.1)].toFixed(0)} p25=${iv[Math.floor(iv.length*.25)].toFixed(0)} med=${(full.stepMs/M).toFixed(0)} p75=${iv[Math.floor(iv.length*.75)].toFixed(0)} p90=${iv[Math.floor(iv.length*.9)].toFixed(0)}  tails=${full.tails} blips=${full.blips} ghosts=${full.ghostTimes.length}`);
