const fs=require('fs'); const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.24.0.user.js','utf8');
const KEY=src.match(/"apikey": "([^"]+)"/)[1], B='https://ciypcijbvyybqastkadl.supabase.co/rest/v1', H={apikey:KEY,Authorization:'Bearer '+KEY};
const store={uks_rollstep_jap:String(118*60000)}; global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}};
const L0=new Function(src.slice(src.indexOf('const HAW_ITEM_ID'),src.indexOf('// ─── CSS'))+'\nreturn {analyzeHistoryAuto,calcGhostCycle,resolveEmptyDrop};')(); const L={...L0, parseDelayToMs:s=>{const[h,m]=s.split(':').map(Number);return (h*60+m)*60000;}};
const get=async u=>(await fetch(B+u,{headers:H})).json();
(async()=>{
  // full Japan history since 00:00 UTC (paged, 1000/req)
  let rows=[], off=0; while(true){ const r=await get(`/prom_stock_history?item_id=eq.206&country_code=eq.jap&created_at=gte.2026-11-15T00:00:00Z&select=created_at,quantity,cost&order=created_at.asc&limit=1000&offset=${off}`); rows.push(...r); if(r.length<1000)break; off+=1000; }
  const bursts=await get(`/rpc/jw_bursts?p_since=${encodeURIComponent('2026-11-15T00:00:00+00:00')}`);
  const buys=await get(`/items_bought_abroad?item_id=eq.206&country_code=eq.jap&timestamp=gte.2026-11-15T00:00:00Z&select=timestamp,quantity`);
  const now=Date.now(), fmt=ms=>new Date(ms).toISOString().slice(11,16);
  const D=L.parseDelayToMs('01:50'), F=64*60000;
  for (const [label,b] of [['WITHOUT bursts',[]],['WITH bursts',bursts]]) {
    const an=L.analyzeHistoryAuto(rows,'jap',D,now,buys,b); const r=L.resolveEmptyDrop(an,0,0);
    const g=L.calcGhostCycle(r.emptyMs,r.dropMs,rows[rows.length-1].quantity,D,F,now,an.stepMs,10*60000);
    console.log(`${label}: rows=${rows.length} step=${(an.stepMs/60000).toFixed(0)}m witnessed=${JSON.stringify(an.witnessed.map(w=>w.src+':'+w.kind+'@'+fmt(w.t)))} ghosts=[${an.ghostTimes.map(fmt)}]`);
    console.log(`   lastEmpty ${fmt(r.emptyMs)}  lastDrop ${fmt(r.dropMs)}  -> next drop ~${fmt(g.targetLandingMs)}${g.windowMs?' ±'+Math.round(g.windowMs/60000)+'m':''} cycle ${g.cycle}${g.isWaiting?' WAITING '+g.reason:''}  depart ${fmt(g.departMs)} TCT`);
  }
})();
