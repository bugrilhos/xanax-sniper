const fs=require('fs'); const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.21.0.user.js','utf8');
const store={uks_rollstep_jap:String(118*60000)}; global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}};
const L=new Function(src.slice(src.indexOf('const HAW_ITEM_ID'),src.indexOf('// ─── CSS'))+'\nreturn {analyzeHistoryAuto,calcGhostCycle,resolveEmptyDrop};')();
const M=60000, D=Date.UTC(2026,10,14), t=s=>{const[h,m]=s.split(':').map(Number);return D+(h*60+m)*M;};
const pts=new Map("06:49=0,06:50=429,06:51=377,06:52=327,06:53=247,06:54=190,06:55=24,06:56=21,06:57=0,08:46=0,08:47=1267,08:48=774,08:49=662,08:50=470,08:51=286,08:52=163,08:53=135,08:54=5,12:55=0,12:56=544,12:57=330,12:58=77,12:59=0".split(',').map(x=>{const[a,b]=x.split('=');return[t(a),+b];}));
const now=Date.UTC(2026,10,14,20,6); const rows=[]; let cur=0;
for(let ms=t('06:00');ms<=now;ms+=M){ if(pts.has(ms)) cur=pts.get(ms); rows.push({created_at:new Date(ms).toISOString(),quantity:cur}); }
const buy=[{timestamp:'2026-11-14T19:22:14+00:00',quantity:30}];
const fmt=ms=>new Date(ms).toISOString().slice(11,16)+' TCT';
for (const [label,b] of [['WITHOUT your buy',[]],['WITH your buy',buy]]) {
  const an=L.analyzeHistoryAuto(rows,'jap',110*M,now,b); const r=L.resolveEmptyDrop(an,0,0);
  const g=L.calcGhostCycle(r.emptyMs,r.dropMs,0,110*M,64*M,now,an.stepMs,10*M);
  console.log(`${label}: witnessed=${JSON.stringify(an.witnessed.map(w=>w.kind+'@'+fmt(w.t)))} ghosts=${an.ghostTimes.map(fmt).join(',')||'-'}`);
  console.log(`   next drop ~${fmt(g.targetLandingMs)}${g.windowMs?' ±'+Math.round(g.windowMs/M)+'m':''}  cycle ${g.cycle}  depart ${fmt(g.departMs)}${g.uncertain?' UNCERTAIN':''}`);
}
