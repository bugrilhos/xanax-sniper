const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.55.0.user.js','utf8').replace("const dropMs = localStorage.getItem('uks_target_country') === jc ? globalLastDropMs : null;","const dropMs = Date.now() - 12*60000;");
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','K'); w.localStorage.setItem('uks_stalk_win','30'); w.localStorage.setItem('uks_stalk_rough','1');
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
w.fetch=async(url,o)=>{
  if(url.includes('ffscouter')){ const ids=new URL(url).searchParams.get('targets').split(','); return {ok:true,json:async()=>ids.map(id=>({player_id:+id,fair_fight:1+(id%30)/10,bs_estimate_human:'12m'}))}; }
  if(url.includes('/user/profile')) return {ok:true,json:async()=>({profile:{faction_id:22492}})};
  if(url.includes('/basic')) return {ok:true,json:async()=>({basic:{name:'Dystopia'}})};
  if(/api\.torn|weav3r/.test(url)) return {ok:true,json:async()=>({})};
  const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms)); const T=x=>x.textContent.replace(/\s+/g,' ').trim();
(async()=>{ await wait(2500);
  d.getElementById('uks-tab-stalk').click(); await wait(6000);
  const v=d.getElementById('uks-stalk-view'); const rows=[...v.querySelectorAll('.rk-row')];
  console.log('4STAR:', rows.map(T).filter(t=>/★★★★/.test(t)).map(t=>t.slice(0,170)));
  const tags=rows.map(r=>{const n=r.querySelector('.rk-name').textContent.split(' Lv')[0]; const s=[...r.querySelectorAll('.rk-sub')].map(T).find(t=>/★|lingers|trips? ·|new here/.test(t)); return n+' → '+s;});
  console.log(rows.length,'rows; 3star', tags.filter(t=>/★★★/.test(t)).length, '2star', tags.filter(t=>/★★ good/.test(t)).length, 'new', tags.filter(t=>/new here/.test(t)).length);
  tags.slice(0,10).forEach(t=>console.log('  ',t));
  const ls=[...v.querySelectorAll('.rk-row')].filter(r=>/landed|since/.test(T(r))&&!/lands in|landing now|lands between/.test(T(r)));
  console.log('LANDED ORDER:'); ls.slice(0,6).forEach(r=>console.log('   ',T(r).slice(0,150)));
  console.log('STRIP:', T(v.querySelector('.jw-strip')));
  v.querySelector('#sk-onlystar').click(); await wait(2500);
  const v2=d.getElementById('uks-stalk-view'); const r2=[...v2.querySelectorAll('.rk-row')];
  console.log('ONLY CARRIERS:', r2.length, 'rows, all carriers:', r2.every(r=>/★★/.test(T(r))), '| checkbox kept:', v2.querySelector('#sk-onlystar').checked);
  console.log('errors:', errs.slice(0,5)); process.exit(0);
})();
