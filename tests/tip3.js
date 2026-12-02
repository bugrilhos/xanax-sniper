const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xanax-sniper/script/xanax-sniper.user.js','utf8');
async function run(touch){
  const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','K');
  w.matchMedia=(q)=>({matches: touch && q.includes('hover: none')});
  Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
  w.fetch=async(url,o)=>{
    if(url.includes('ffscouter')){ const ids=new URL(url).searchParams.get('targets').split(','); return {ok:true,json:async()=>ids.map(id=>({player_id:+id,fair_fight:2,bs_estimate_human:'1m'}))}; }
    if(/api\.torn|weav3r/.test(url)) return {ok:true,json:async()=>({})};
    const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
  const errs=[]; w.console.error=(...a)=>errs.push(a.join(' '));
  w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms));
  await wait(2500); d.getElementById('uks-tab-stalk').click(); await wait(6000);
  const p=d.getElementById('uk-sniper-panel');
  console.log(touch?'PHONE':'DESKTOP', 'rows', p.querySelectorAll('.rk-row').length, 'tooltips left:', p.querySelectorAll('[title]').length, 'errors', errs.length);
}
(async()=>{ await run(true); await run(false); process.exit(0); })();
