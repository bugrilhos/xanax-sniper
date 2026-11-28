const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.48.1.user.js','utf8');
const CC=process.argv[2]||'jap';
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.localStorage.setItem('uks_target_country',CC); w.localStorage.setItem('uks_api','K'); w.localStorage.setItem('uks_stalk_win','30');
w.localStorage.setItem('uks_rank_excl', JSON.stringify([{id:1,name:'TestFac'}]));
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
const urls=[];
w.fetch=async(url,o)=>{ urls.push(url);
  if(url.includes('ffscouter')){ const ids=new URL(url).searchParams.get('targets').split(','); return {ok:true,json:async()=>ids.map(id=>({player_id:+id,fair_fight:1+(id%30)/10,bs_estimate_human:'12m'}))}; }
  if(url.includes('/user/profile')) return {ok:true,json:async()=>({profile:{faction_id:22492}})};
  if(url.includes('/basic')) return {ok:true,json:async()=>({basic:{name:'Dystopia'}})};
  if(/api\.torn|weav3r/.test(url)) return {ok:true,json:async()=>({})};
  const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms)); const T=x=>x.textContent.replace(/\s+/g,' ').trim();
(async()=>{ await wait(2500);
  console.log('HEADER:', T(d.getElementById('uks-last-drop')), '|', T(d.getElementById('uks-result')), '|', (d.getElementById('uks-depart-label')||{}).textContent);
  console.log('tabs:', [...d.querySelectorAll('.uks-tab')].map(t=>t.textContent).join(' | '));
  d.getElementById('uks-tab-watch').click(); await wait(5000);
  const wv=d.getElementById('uks-watch-view');
  console.log('WATCH:', T(wv).slice(0,420));
  d.getElementById('uks-tab-stalk').click(); await wait(5000);
  const v=d.getElementById('uks-stalk-view');
  console.log('LANDED:', [...v.querySelectorAll('.rk-row')].map(T).filter(t=>/landed \d|just now|since/.test(t)).map(t=>(t.match(/landed (\d+m ago|just now)|since [\d:]+–[\d:]+/)||[''])[0]).join(' | '));
  console.log('HIGHLIGHT:', v.querySelectorAll('.rk-row.mine').length, v.querySelectorAll('.rk-row.mine-low').length, '| strip:', T(v.querySelector('.jw-strip')));
  v.querySelector('#sk-onlymine').checked=true; v.querySelector('#sk-onlymine').dispatchEvent(new w.Event('change')); await wait(3000);
  console.log('ONLY MINE rows:', v.querySelectorAll('.rk-row').length, [...v.querySelectorAll('.rk-row')].map(r=>T(r).split(' Lv')[0]).join(', '));
  w.localStorage.setItem('uks_stalk_onlymine','0');
  console.log('MINE rows:', [...v.querySelectorAll('.rk-row')].map(T).filter(t=>/you mugged/.test(t)).map(t=>t.slice(0,160)));
  console.log('BZ rows:', [...v.querySelectorAll('.rk-row')].filter(r=>/🏪/.test(r.textContent)).length, [...v.querySelectorAll('.rk-row')].map(T).filter(t=>/🏪/.test(t)).slice(0,2));
  console.log('MUG:', T(v).slice(0,330));
  console.log('STALK strip:', T(v.querySelector('.jw-strip')));
  console.log('chips:', T(v.querySelector('.rk-chips')));
  console.log('rows:', [...v.querySelectorAll('.rk-row')].slice(0,2).map(T));
  console.log('rpc urls:', urls.filter(u=>/rpc\/jw_/.test(u)).map(u=>u.replace(/.*rpc\//,'').replace(/p_since=[^&]*/,'p_since=..')).filter((x,i,a)=>a.indexOf(x)===i));
  // exclusion click
  const x=v.querySelector('[data-excl]'); if(x){ const id=x.dataset.excl; x.click(); await wait(1500); console.log('after excl:', JSON.parse(w.localStorage.getItem('uks_rank_excl')).map(e=>e.id).includes(+id)); }
  console.log('errors',errs); process.exit(0); })();
