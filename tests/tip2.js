// live Supabase data, fake clock-free: set a tip 90 min ahead, check Snipe, Radar, Watch, graph; then expire it
const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.32.1.user.js','utf8');
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap'); w.localStorage.setItem('uks_api','K');
w.fetch=async(url,o)=>{ if(/api\.torn|weav3r|ffscouter/.test(url)) return {ok:true,json:async()=>({})}; const r=await fetch(url,o); const j=await r.json(); return {ok:r.ok,status:r.status,json:async()=>j}; };
w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.console.error=(...a)=>errs.push(a.join(' '));
Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v},configurable:true});
w.eval(src); const d=w.document, wait=ms=>new Promise(r=>setTimeout(r,ms));
const tct=new Date(Date.now()+90*60000); const hhmm=`${String(tct.getUTCHours()).padStart(2,'0')}:${String(tct.getUTCMinutes()).padStart(2,'0')}`;
(async()=>{
  await wait(4000);
  console.log('before :', d.getElementById('uks-depart-label').textContent,'|',d.getElementById('uks-result').textContent);
  const inp=d.getElementById('uks-tip'); inp.focus(); for (const ch of hhmm.replace(':','')) { inp.value+=ch; inp.dispatchEvent(new w.Event('input')); } console.log('typed digits ->', inp.value); inp.blur(); inp.dispatchEvent(new w.Event('change'));
  await wait(300);
  console.log('tip TCT', hhmm);
  console.log('snipe  :', d.getElementById('uks-depart-label').textContent,'|',d.getElementById('uks-result').textContent,'|',d.getElementById('uks-last-drop').textContent);
  console.log('info   :', d.getElementById('uks-tip-info').textContent);
  d.getElementById('uks-btn-history').click(); await wait(4000);
  const svg=d.querySelector('#uks-history-wrap svg'); console.log('graph  : TIP marker', /TIP/.test(svg?.innerHTML||''), '| now line', /now<\/text>/.test(svg?.innerHTML||''), '| legend', d.querySelector('.uks-graph-legend')?.textContent.replace(/\s+/g,' ').trim());
  d.getElementById('uks-tab-radar').click(); await wait(4000);
  const jp=[...d.querySelectorAll('#uks-radar-view *')].find(e=>/TIP DROP/.test(e.textContent) && e.children.length<3); console.log('radar  :', jp?jp.textContent.replace(/\s+/g,' ').trim().slice(0,90):'(no tip badge)');
  d.getElementById('uks-tab-watch').click(); await wait(4000);
  console.log('watch  :', /🕵 tip/.test(d.getElementById('uks-watch-view').textContent));
  // expire: pretend the tip was 4 min ago
  w.localStorage.setItem('uks_tip_jap', JSON.stringify({t:Date.now()-4*60000,set:Date.now()-3600e3}));
  d.getElementById('uks-tab-snipe')?.click(); await wait(300);
  d.getElementById('uks-flight-mins').dispatchEvent(new w.Event('input')); await wait(200);
  console.log('after  :', d.getElementById('uks-depart-label').textContent,'|',d.getElementById('uks-result').textContent,'| input:',JSON.stringify(d.getElementById('uks-tip').value),'|',d.getElementById('uks-tip-info').textContent);
  
  console.log('expired: tip kept?', !!w.localStorage.getItem('uks_tip_jap'), '| log kept', w.localStorage.getItem('uks_tiplog_jap'));
  console.log('errors', errs); process.exit(0);
})();
