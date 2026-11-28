const fs=require('fs');
const M=60000, FLIGHT=64*M, DELAY=(+process.env.D||110)*M;
const load=(f)=>{ const src=fs.readFileSync(f,'utf8'); const store={}; const ls={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}};
  const L=new Function('localStorage',src.slice(src.indexOf('const HAW_ITEM_ID'),src.indexOf('// ─── STOCK HISTORY CACHE'))+'\nreturn {analyzeHistoryAuto,calcGhostCycle,resolveEmptyDrop};')(ls); return L; };
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.25.0.user.js','utf8');
const KEY=src.match(/"apikey": "([^"]+)"/)[1], B='https://ciypcijbvyybqastkadl.supabase.co/rest/v1', H={apikey:KEY,Authorization:'Bearer '+KEY};
const get=async u=>(await fetch(B+u,{headers:H})).json();
(async()=>{
  let rows=[];
  if (fs.existsSync('jrows.json')) rows=JSON.parse(fs.readFileSync('jrows.json'));
  else { let off=0; while(true){ const r=await get(`/prom_stock_history?item_id=eq.206&country_code=eq.jap&created_at=gte.2026-11-14T08:00:00Z&select=created_at,quantity&order=created_at.asc&limit=1000&offset=${off}`); rows.push(...r); if(r.length<1000)break; off+=1000; } fs.writeFileSync('jrows.json',JSON.stringify(rows)); }
  const bursts=await get(`/rpc/jw_bursts?p_since=${encodeURIComponent('2026-11-15T00:00:00+00:00')}`);
  const buys=await get(`/items_bought_abroad?item_id=eq.206&country_code=eq.jap&timestamp=gte.2026-11-14T08:00:00Z&select=timestamp,quantity`);
  const T=r=>Date.parse(r.created_at); const fmt=ms=>new Date(ms).toISOString().slice(8,16).replace('T',' ');
  // truth: prom restocks + prom-missed bursts (first minute of a cluster)
  const truth=[];
  for(let i=1;i<rows.length;i++) if(rows[i-1].quantity<=5&&rows[i].quantity>5){ let j=i; while(j<rows.length&&rows[j].quantity>5)j++; truth.push({t:T(rows[i]),sold:j<rows.length?T(rows[j]):Infinity,src:'prom',q:rows[i].quantity}); }
  for(const b of bursts){ const t=Date.parse(b.t); if(!truth.some(x=>Math.abs(x.t-t)<=6*M) ) truth.push({t,sold:t+M,src:'burst',q:b.n}); }
  truth.sort((a,b)=>a.t-b.t);
  const start=Date.parse('2026-11-15T03:00:00Z'), end=T(rows[rows.length-1]);
  console.log('drops since start:',truth.filter(x=>x.t>start).map(x=>fmt(x.t).slice(3)+(x.src==='burst'?'*':'')).join(' '));
  for (const [name,file,useB] of [['2.23 (no bursts)','/home/claude/xs/torn-xanax-sniper-2.25.0.user.js',false],['2.24.0','/home/claude/xs/torn-xanax-sniper-2.24.0.user.js',true],['2.25.0','/home/claude/xs/torn-xanax-sniper-2.25.0.user.js',true]]) {
    const L=load(file); let lo=0, falseGhost=0, ghostMin=0, mins=0; const sig={}; let prevG=null;
    const trips=[];
    for(let now=start; now<=end; now+=M){
      while(lo<rows.length && T(rows[lo])<now-1000*M) lo++;
      let hi=lo; const hist=[]; for(let i=lo;i<rows.length&&T(rows[i])<=now;i++) hist.push(rows[i]);
      const bs=useB?bursts.filter(b=>Date.parse(b.t)+M<=now):[]; const by=buys.filter(b=>Date.parse(b.timestamp)+6*M<=now);
      const an=L.analyzeHistoryAuto(hist,'jap',DELAY,now,by,bs); const r=L.resolveEmptyDrop(an,0,0);
      const g=L.calcGhostCycle(r.emptyMs,r.dropMs,hist[hist.length-1].quantity,DELAY,FLIGHT,now,an.stepMs,10*M);
      mins++;
      const lastTrue=[...truth].reverse().find(x=>x.t<=now);
      if(!g.isWaiting && g.cycle>1){ ghostMin++; if(lastTrue && r.dropMs>=lastTrue.t-3*M) falseGhost++; }
      // departure signal: first minute the shown depart time arrives for a target still ahead
      if(!g.isWaiting && now>=g.departMs && now<g.departMs+M) { const next=truth.find(x=>x.sold>now+FLIGHT-30*M && x.t>now-10*M); if(next && !sig[next.t]) sig[next.t]={dep:now,cycle:g.cycle,target:g.targetLandingMs,win:g.windowMs}; }
    }
    let caught=0,n=0,waits=[]; const lines=[];
    for(const d of truth.filter(x=>x.t>start+90*M)){ n++; const s=sig[d.t]; if(!s){ lines.push(`${fmt(d.t)}${d.src==='burst'?'*':' '} no signal`); continue; }
      const land=s.dep+FLIGHT; const ok=land<=d.sold-0; if(ok){caught++; waits.push((d.t-land)/M);} lines.push(`${fmt(d.t)}${d.src==='burst'?'*':' '} depart ${fmt(s.dep).slice(3)} cyc${s.cycle}${s.win?' ±'+Math.round(s.win/M):''} land ${ok?'OK wait '+Math.max(0,Math.round((d.t-land)/M))+'m':'LATE by '+Math.round((land-d.t)/M)+'m'}`); }
    console.log(`\n== ${name} ==  caught ${caught}/${n}, avg wait ${(waits.reduce((a,b)=>a+Math.max(0,b),0)/waits.length).toFixed(1)}m, max wait ${Math.max(...waits).toFixed(0)}m | ghost shown ${ghostMin} min of ${mins}, of which false (nothing was missed) ${falseGhost}`);
    if(process.env.V) console.log(lines.join('\n'));
  }
})();
