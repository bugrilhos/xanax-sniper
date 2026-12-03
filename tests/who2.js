// Who mugged me 2.62: money-mugged check (mocked Torn personalstats: odd ids cleared, McGothicc cleared, even ids mugged since)
const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync(process.argv[2],'utf8'); const ATT=JSON.parse(fs.readFileSync('/tmp/attacks.json','utf8'));
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','TESTKEY');
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
const STAT=2.5e8, MY=4*Math.sqrt(STAT), MG=2389738; let ps=0, maxConc=0, conc=0;
const rnd=(id)=>{ let x=Math.sin(id)*10000; return x-Math.floor(x); };
const ffOf=(id)=>{ const bss = id===MG ? 8/3*MY/1.08 : MY*(0.4+rnd(id)*4.6); return { player_id:id, bss_public:bss, bs_estimate_human:`${(bss/1000).toFixed(0)}k`, fair_fight: Math.min(3, 1+8/3*bss/MY) }; };
const J=(o)=>({ok:true,status:200,json:async()=>o});
w.fetch=async(url,o)=>{
  let m;
  if((m=url.match(/v2\/user\/(\d+)\/personalstats/))) { ps++; conc++; maxConc=Math.max(maxConc,conc); await new Promise(r=>setTimeout(r,30)); conc--;
    const id=+m[1], clear = id===MG || id%2===1;
    if(/cat=attacking/.test(url)) return J({personalstats:{attacking:{networth:{money_mugged: clear?1000:5000}}}});
    return J({personalstats:[{name:'moneymugged',value:1000,timestamp:1795046400}]}); }
  if(/api\.torn\.com\/v2\/user\/attacks/.test(url)) return J(ATT);
  if(/api\.torn\.com\/v2\/user\/battlestats/.test(url)) return J({battlestats:{strength:{value:STAT},defense:{value:STAT},speed:{value:STAT},dexterity:{value:STAT}}});
  if(/api\.torn\.com\/v2\/user\/profile/.test(url)) return J({profile:{id:2261423,faction_id:22492}});
  if(/ffscouter\.com\/api\/v1\/get-stats/.test(url)) { const ids=new URL(url).searchParams.get('targets').split(',').map(Number); return J(ids.map(ffOf)); }
  if(/api\.torn|weav3r|ffscouter/.test(url)) return J({});
  const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms)); const T=x=>x.textContent.replace(/\s+/g,' ').trim();
const until=async(f,ms=30000)=>{ const t=Date.now(); while(Date.now()-t<ms){ if(f()) return true; await wait(200);} return false; };
(async()=>{ await wait(2500);
  d.getElementById('uks-tab-mug').click(); await until(()=>d.getElementById('mug-who')); const box=()=>d.getElementById('mug-who');
  box().querySelector('#who-load').dispatchEvent(new w.Event('click')); await until(()=>box().querySelectorAll('.who-m').length);
  for (const i of [2,0]) { ps=0;
    box().querySelectorAll('.who-m')[i].dispatchEvent(new w.Event('click'));
    const sawChecking = await until(()=>/Checking who has mugged/.test(T(box())), 20000);
    await until(()=>/Checked \d+ players/.test(T(box())));
    const rows=[...box().querySelectorAll('a[href*="profiles.php"]')].map(a=>{ const r=a.closest('div').parentElement; return `${a.textContent}[${(T(r).match(/✗|💰|💤|failed/)||['-'])[0]}${r.style.opacity?' dim':''}]`; });
    console.log(`mug ${i}: sawChecking=${sawChecking} | ${(T(box()).match(/Checked \d+ players[^(]*\([^)]*\)/)||[''])[0]} | personalstats calls ${ps} (max parallel ${maxConc})`);
    console.log('  rows:', rows.join(' '));
    const idx=rows.findIndex(r=>/\[(✗|💤)/.test(r)), lastNot=rows.map(r=>!/\[(✗|💤)/.test(r)).lastIndexOf(true);
    console.log('  cleared all below the others:', idx===-1 || idx>lastNot, '| McGothicc:', rows.find(r=>r.startsWith('McGothicc'))||'not in top 15');
  }
  // tap two mugs quickly: last one wins
  box().querySelectorAll('.who-m')[1].dispatchEvent(new w.Event('click')); await wait(300);
  box().querySelectorAll('.who-m')[2].dispatchEvent(new w.Event('click'));
  await until(()=>/Checked \d+ players/.test(T(box()))); await wait(3000);
  console.log('quick re-tap → selected', box().querySelector('.who-m[style*="1a2230"]') ? T(box().querySelector('.who-m[style*="1a2230"]')).slice(0,20) : '?', '| country', box().querySelector('[data-seg="whocc"] .on').textContent);
  console.log('errors', errs); process.exit(0); })();
