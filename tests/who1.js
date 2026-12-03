// Who mugged me: real Supabase (jw_mug_suspects), mocked Torn attacks/battlestats/profile and FFScouter.
const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync(process.argv[2]||'/home/claude/xanax-sniper/script/xanax-sniper.user.js','utf8');
const ATT=JSON.parse(fs.readFileSync('/tmp/attacks.json','utf8'));
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','TESTKEY');
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
const STAT=2.5e8, MY=4*Math.sqrt(STAT), MG=2389738; let ffCalls=0, ffIds=0;
const rnd=(id)=>{ let x=Math.sin(id)*10000; return x-Math.floor(x); };
const ffOf=(id)=>{ const bss = id===MG ? 8/3*MY/1.08 : MY*(0.4+rnd(id)*4.6); return { player_id:id, bss_public:bss, bs_estimate_human:`${(bss/1000).toFixed(0)}k`, fair_fight: Math.min(3, 1+8/3*bss/MY) }; };
const J=(o)=>({ok:true,status:200,json:async()=>o});
w.fetch=async(url,o)=>{
  if(/api\.torn\.com\/v2\/user\/attacks/.test(url)) return J(ATT);
  if(/api\.torn\.com\/v2\/user\/battlestats/.test(url)) return J({battlestats:{strength:{value:STAT},defense:{value:STAT},speed:{value:STAT},dexterity:{value:STAT}}});
  if(/api\.torn\.com\/v2\/user\/profile/.test(url)) return J({profile:{id:2261423,faction_id:22492}});
  if(/ffscouter\.com\/api\/v1\/get-stats/.test(url)) { ffCalls++; const ids=new URL(url).searchParams.get('targets').split(',').map(Number); ffIds+=ids.length; return J(ids.map(ffOf)); }
  if(/api\.torn|weav3r|ffscouter/.test(url)) return J({});
  const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms)); const T=x=>x.textContent.replace(/\s+/g,' ').trim();
const until=async(f,ms=15000)=>{ const t=Date.now(); while(Date.now()-t<ms){ if(f()) return true; await wait(200);} return false; };
(async()=>{ await wait(2500);
  d.getElementById('uks-tab-mug').click(); await until(()=>d.getElementById('mug-who'));
  const box=()=>d.getElementById('mug-who');
  console.log('card:', T(box()));
  box().querySelector('#who-load').dispatchEvent(new w.Event('click')); await until(()=>box().querySelectorAll('.who-m').length);
  const rows=[...box().querySelectorAll('.who-m')]; console.log('mugs listed:', rows.length); rows.forEach(r=>console.log('  ', T(r)));
  for (const i of [0,1,2]) {
    box().querySelectorAll('.who-m')[i].dispatchEvent(new w.Event('click'));
    await until(()=>!/Finding who/.test(T(box())) && /tracked players|Failed|Nobody/.test(T(box())), 30000);
    const t=T(box()); const seg=box().querySelector('[data-seg="whocc"] .on');
    const sus=[...box().querySelectorAll('a[href*="profiles.php"]')].map(a=>a.textContent);
    console.log(`\nmug ${i}: country=${seg&&seg.textContent} | ${t.match(/\d+ tracked players[^·]*· you [^→]*→ [^·]*?(?= [A-Z]|$)/)?.[0]||t.slice(0,200)}`);
    console.log('  top:', sus.slice(0,6).join(', '), '| McGothicc rank:', sus.indexOf('McGothicc')+1 || 'not in top 15');
    const first=box().querySelector('a[href*="profiles.php"]'); if(first) console.log('  first row:', T(first.closest('div').parentElement));
  }
  // switch country on the last mug
  box().querySelector('[data-seg="whocc"] [data-v="uni"]').dispatchEvent(new w.Event('click'));
  await until(()=>!/Finding who/.test(T(box())), 30000); console.log('\nswitch to UK:', box().querySelector('[data-seg="whocc"] .on').textContent, '|', (T(box()).match(/\d+ tracked players/)||['?'])[0]);
  // re-render of the MUGS tab keeps the state
  w.document.querySelector('[data-seg="mugunit"] [data-v="week"]').dispatchEvent(new w.Event('click')); await wait(3000);
  console.log('after unit switch, still selected:', !!box() && box().querySelectorAll('.who-m').length, /tracked players/.test(T(box())));
  console.log('ffscouter calls', ffCalls, 'ids', ffIds, '| errors', errs); process.exit(0); })();
