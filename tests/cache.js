const fs=require('fs');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.23.0.user.js','utf8');
const store={}; global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)}};
let bytes=0, calls=0;
global.fetchWrapper=async(url,h)=>{ const r=await fetch(url,{headers:h}); const t=await r.text(); bytes+=t.length; calls++; return JSON.parse(t); };
const pre=src.slice(src.indexOf('const DB_URL'),src.indexOf('// ─── TRACKED'));
const cache=src.slice(src.indexOf('// ─── STOCK HISTORY CACHE'),src.indexOf('// ─── CSS ─'));
const L=new Function('fetchWrapper',pre+cache+'\nreturn {getHistory, histMem};')(global.fetchWrapper);
(async()=>{
  for (const [label,wait] of [['first load',0],['refresh after 25s',25000],['refresh after 65s',40000]]) {
    if (wait) await new Promise(r=>setTimeout(r,wait));
    bytes=0; calls=0; const rows=await L.getHistory(206,'jap',1500);
    console.log(`${label}: ${rows.length} rows, newest ${rows[0].created_at.slice(11,19)}, downloaded ${bytes} bytes in ${calls} call(s)`);
  }
  // simulate page reload: drop memory, keep localStorage
  for (const k in L.histMem) delete L.histMem[k];
  bytes=0; calls=0; const r2=await L.getHistory(206,'jap',400);
  console.log(`after page reload: ${r2.length} rows, downloaded ${bytes} bytes (localStorage ${Math.round((store['uks_hist_206_jap']||'').length/1024)} KB)`);
  // correctness: compare with a direct full query
  const direct=await (await fetch(`https://ciypcijbvyybqastkadl.supabase.co/rest/v1/prom_stock_history?item_id=eq.206&country_code=eq.jap&select=created_at,quantity,cost&order=created_at.desc&limit=400`,{headers:{apikey:L_KEY(),Authorization:'Bearer '+L_KEY()}})).json();
  const same = direct.every((d,i)=>new Date(d.created_at).getTime()===new Date(r2[i].created_at).getTime() && d.quantity===r2[i].quantity && d.cost===r2[i].cost);
  console.log('matches a direct query (400 newest rows):', same);
})();
function L_KEY(){ return src.match(/"apikey": "([^"]+)"/)[1]; }
