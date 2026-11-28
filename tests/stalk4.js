const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.41.0.user.js','utf8');
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','K'); w.localStorage.setItem('uks_stalk_win','30');
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
w.fetch=async(url,o)=>{
  if(url.includes('ffscouter')){ const ids=new URL(url).searchParams.get('targets').split(','); return {ok:true,json:async()=>ids.map(id=>({player_id:+id,fair_fight:1+(id%30)/10,bs_estimate_human:'12m'}))}; }
  if(url.includes('/user/profile')) return {ok:true,json:async()=>({profile:{faction_id:22492}})};
  if(url.includes('/basic')) return {ok:true,json:async()=>({basic:{name:'Dystopia'}})};
  if(/api\.torn|weav3r/.test(url)) return {ok:true,json:async()=>({})};
  const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{ await wait(2500); d.getElementById('uks-tab-stalk').click(); await wait(4000);
  const v=d.getElementById('uks-stalk-view');
  console.log('strip:', v.querySelector('.jw-strip').textContent.replace(/\s+/g,' ').trim());
  console.log([...v.querySelectorAll('.rk-row')].slice(0,4).map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('landed rows:', [...v.querySelectorAll('.jw-card')][1].querySelectorAll('.rk-row').length, [...[...v.querySelectorAll('.jw-card')][1].querySelectorAll('.rk-row')].filter(r=>r.textContent.includes('💸')).slice(0,4).map(r=>r.textContent.replace(/\s+/g,' ').trim().slice(0,170))); console.log('rough toggle:', v.querySelector('#sk-rough-t')?.textContent.trim());
  console.log('tabs:', [...d.querySelectorAll('.uks-tab')].map(t=>t.textContent).join(' | '));
  fs.writeFileSync('stalk.html','<html><body style="background:#000;width:420px">'+d.querySelector('style#uk-sniper-styles').outerHTML+d.getElementById('uk-sniper-panel').outerHTML+'</body></html>');
  console.log('errors',errs); process.exit(0); })();
