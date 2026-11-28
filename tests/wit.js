const fs=require('fs'); const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.21.0.user.js','utf8');
const store={}; global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}};
const L=new Function(src.slice(src.indexOf('const HAW_ITEM_ID'),src.indexOf('// ─── CSS'))+'\nreturn {analyzeHistoryAuto,calcGhostCycle,resolveEmptyDrop};')();
const T0=Date.UTC(2026,10,10,12,0), M=60000, iso=m=>new Date(T0+m*M).toISOString();
const mk=(f,end)=>{const r=[];for(let m=0;m<=end;m++)r.push({created_at:iso(m),quantity:f(m)});return r;};
store.uks_rollstep_jap=String(118*M); store.uks_rollstep_uni=String(126*M);
// JAPAN: empty from 0, real restock at 118 sold out inside Prom's blind minute (never seen); you bought at 118.5
let rows=mk(m=>0,300);
let a=L.analyzeHistoryAuto(rows,'jap',113*M,T0+300*M,[{timestamp:iso(118.5),quantity:30}]);
console.log('JAP witnessed:',a.witnessed.map(w=>w.kind+'@'+((w.t-T0)/M)), 'lastDrop',(a.lastDropMs-T0)/M,'lastEmpty',(a.lastEmptyMs-T0)/M, 'ghosts',a.ghostTimes.map(t=>(t-T0)/M));
let g=L.calcGhostCycle(...Object.values(L.resolveEmptyDrop(a,0,0)),0,113*M,64*M,T0+200*M,a.stepMs,10*M);
console.log('  -> next drop predicted +'+(g.targetLandingMs-T0)/M+' cycle',g.cycle,'(without buy it would be cycle 2 from 0)');
let b=L.analyzeHistoryAuto(rows,'jap',113*M,T0+200*M,[]); g=L.calcGhostCycle(...Object.values(L.resolveEmptyDrop(b,0,0)),0,113*M,64*M,T0+200*M,b.stepMs,10*M);
console.log('  no-buy version: +'+(g.targetLandingMs-T0)/M+' cycle',g.cycle,'±'+g.windowMs/M);
// UK: shelf empties at 10, you buy a mini top-up at 45 (Prom shows 0), main restock seen at 136
rows=mk(m=>m<10?500:(m>=136?2400:0),200);
a=L.analyzeHistoryAuto(rows,'uni',113*M,T0+200*M,[{timestamp:iso(45.3),quantity:30}]);
console.log('UK witnessed:',a.witnessed.map(w=>w.kind+'@'+((w.t-T0)/M)),'lastEmpty',(a.lastEmptyMs-T0)/M,'interval',a.intervals);
// Normal buy on stocked shelf
a=L.analyzeHistoryAuto(rows,'uni',113*M,T0+200*M,[{timestamp:iso(150),quantity:30}]);
console.log('UK normal buy witnessed:',a.witnessed.length);
