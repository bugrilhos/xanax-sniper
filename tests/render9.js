const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.34.0.user.js','utf8');
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel'});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','K'); w.localStorage.setItem('uks_rank_view','players'); w.localStorage.setItem('uks_rank_sort','buys');
w.fetch=async(url,o)=>{
  if(url.includes('ffscouter')){ const ids=new URL(url).searchParams.get('targets').split(','); return {ok:true,json:async()=>ids.map(id=>({player_id:+id,fair_fight:2,bs_estimate_human:'1m'}))}; }
  if(url.includes('/user/profile')) return {ok:true,json:async()=>({profile:{faction_id:22492}})};
  if(url.includes('/basic')) return {ok:true,json:async()=>({basic:{name:'Dystopia'}})};
  if(/weav3r|api\.torn/.test(url)) return {ok:true,json:async()=>({listings:[{price:800000}]})};
  const r=await fetch(url,o); let j=await r.json();
  if(url.includes('jw_rank')){ j.buys_self=40; j.buys_open=25; j.players.forEach((p,i)=>{ p.buys_self=i%3===0?p.buys:0; p.buys_open=i%3===0?0:Math.max(0,p.buys-1); }); j.factions.forEach(f=>{f.buys_self=1;f.buys_open=f.buys-1;}); j.players[0].mugprot=true; j.players[0].job_type=5; j.players[0].job_rating=8; j.players[0].job_name='Threads'; j.players[1].job_type=32; j.players[1].job_rating=10; j.players[1].biz=true; }
  return {ok:true,status:200,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
w.eval(src); const d=w.document;
setTimeout(()=>{ d.getElementById('uks-tab-rank').click();
 setTimeout(async()=>{ const t=d.getElementById('uks-rank-view').textContent.replace(/\s+/g,' ');
  console.log('strip:',t.slice(0,170)); console.log([...d.querySelectorAll('#uks-rank-view .rk-row')].slice(0,3).map(r=>r.textContent.replace(/\s+/g,' ').trim()));
  console.log('row1 tags:', d.querySelectorAll('#uks-rank-view .rk-row')[0].textContent.match(/🧥[^·]*/)?.[0], '| any 💼:', /👙 \+50% spd\/dex · 💼 business class/.test(d.getElementById('uks-rank-view').textContent));
  const n0=d.querySelectorAll('#uks-rank-view .rk-row').length; const hm=d.querySelector('#uks-rank-view .hide-mp'); hm.checked=true; hm.dispatchEvent(new w.Event('change')); await new Promise(r=>setTimeout(r,400));
  console.log('hide 🧥 rows', n0, '->', d.querySelectorAll('#uks-rank-view .rk-row').length);
  const seg=d.querySelector('[data-seg="st"]'); console.log('chips:',[...seg.children].map(x=>x.textContent.replace(/\s+/g,' ').trim()).join(' | '));
  for (const v of ['jp','home','ok']) { d.querySelector(`[data-seg="st"] [data-v="${v}"]`).click(); await new Promise(r=>setTimeout(r,400));
    const rows=[...d.querySelectorAll('#uks-rank-view .rk-row')]; console.log(v, rows.length, rows.slice(0,2).map(r=>r.querySelectorAll('.rk-sub')[2]?.textContent.trim())); }
  console.log('errors',errs); process.exit(0); },5000); },3000);
