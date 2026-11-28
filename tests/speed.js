// Same live data, every request delayed 600 ms (phone-like). Time: open graph, open Watch, with/without the probe.
const fs=require('fs'); const {JSDOM}=require('jsdom');
const [ver, probeVer]=[process.argv[2], process.argv[3]];
const src=fs.readFileSync(`/home/claude/xs/torn-xanax-sniper-${ver}.user.js`,'utf8');
const probe=probeVer?fs.readFileSync(probeVer,'utf8'):null;
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel'});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap');
const cache=new Map(); let n=0;
const real=async(url,o)=>{ if(/weav3r|api\.torn|ffscouter/.test(url)) return {status:200,ok:true,text:async()=>'{"listings":[{"price":800000}]}',json:async()=>({listings:[{price:800000}]})};
  if(!cache.has(url)) { const r=await fetch(url,o); cache.set(url,{status:r.status,body:await r.text()}); } const c=cache.get(url); return {ok:true,status:c.status,text:async()=>c.body,json:async()=>JSON.parse(c.body),clone(){return this;}}; };
w.fetch=async(url,o)=>{ n++; await new Promise(r=>setTimeout(r,600)); return real(url,o); };
w.MutationObserver=class{constructor(){} observe(){}};
if(probe){ w.eval(probe); for(let i=0;i<300;i++) w.localStorage; }
// pre-fill the probe log as after a few minutes of use (~1 MB)
if(probe){ const big=Array.from({length:120},(_,i)=>({k:'fetch',url:'/x'+i,reply:'y'.repeat(8000)})); w.localStorage.setItem('shop_probe_log',JSON.stringify(big)); }
w.eval(src);
const d=w.document, until=(f,ms=30000)=>new Promise((res,rej)=>{const t0=Date.now();(function c(){ if(f()) return res(Date.now()-t0); if(Date.now()-t0>ms) return rej('timeout'); setTimeout(c,20);})();});
(async()=>{
  await until(()=>/Stock: <span/.test(d.getElementById('uks-current-qty').innerHTML));
  await new Promise(r=>setTimeout(r,1500));                 // warm: history cached
  n=0; d.getElementById('uks-btn-history').click();
  const g=await until(()=>d.querySelector('#uks-history-wrap svg, #uks-history-wrap canvas')); const gn=n;
  n=0; d.getElementById('uks-tab-watch').click();
  const wt=await until(()=>d.getElementById('jw-chart')); 
  console.log(`${ver}${probe?' + '+probeVer.split('/').pop():''}: graph ${g} ms (${gn} requests) | watch ${wt} ms (${n} requests)`);
  process.exit(0);
})().catch(e=>{console.log(ver,'ERR',e);process.exit(1);});
