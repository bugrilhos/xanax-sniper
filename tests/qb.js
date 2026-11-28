const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.29.0.user.js','utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(name, html, bodyClass, setup, pre){
  const dom=new JSDOM(`<html><body class="${bodyClass}"><div class="content-wrapper">${html}</div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window; w.document.cookie='rfc_v=TOKEN1';
  Object.defineProperty(w.HTMLElement.prototype,'offsetParent',{get(){return this.isConnected?this.parentNode:null;}});
  w.localStorage.setItem('uks_api','KEY'); w.localStorage.setItem('uks_target_country','jap');
  const reqs=[]; const st={inv:[],held:0,stock:500}; if(pre) pre(st);
  w.fetch=async(url,o={})=>{
    const u=String(url);
    if(u.includes('sid=travelData')){ reqs.push((o.method||'GET')+' '+u.replace(/.*step=/,'step=')+(o.body?' '+o.body:''));
      const step=u.match(/step=([^&]+)/)[1]; let j;
      if(step==='inventory') j={slots:st.inv.map(id=>({ID:1,item:{ID:id}})).concat([{ID:9,item:null}])};
      else if(step==='addSlotItem'){ const id=JSON.parse(o.body).itemID; st.inv.push(id); j={success:true,message:`Added <b>${id===1363?'Ipecac Syrup':'Blood Bag : A+'}</b>.`}; }
      else if(step==='shop') j={shops:[{name:'Pharmacy',stock:[{ID:206,name:'Xanax',price:650000,stock:st.stock}]}]};
      else if(step==='buy'){ const a=+u.match(/amount=(\d+)/)[1]; st.held+=a; j={success:true,amount:a,message:`You bought <b>${a}x Xanax</b>`}; }
      return {ok:true,status:200,text:async()=>JSON.stringify(j)}; }
    if(u.includes('/v2/user/travel')) return {ok:true,json:async()=>({travel:{arrival_at:1}})};
    if(u.includes('selections=log')) return {ok:true,json:async()=>({log:st.held?{a:{data:{item:206,quantity:st.held}}}:{}})};
    if(/supabase/.test(u)) return {ok:true,status:200,json:async()=>[]};
    return {ok:true,status:200,json:async()=>({listings:[{price:800000}]})};
  };
  w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message));
  w.eval(src); const d=w.document;
  const tap=async()=>{ const b=d.getElementById('qb-btn'); b.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:5,clientY:5})); b.dispatchEvent(new w.MouseEvent('pointerup',{clientX:5,clientY:5})); await wait(1500); };
  const label=()=>{ const b=d.getElementById('qb-btn'); return b? b.textContent.replace(/\s+/g,' ').trim() : '(no button)'; };
  w.HTMLElement.prototype.setPointerCapture=()=>{};
  await wait(2500);
  console.log(`\n== ${name} ==`);
  await setup({d,w,tap,label,reqs,st});
  console.log('  requests:',reqs.filter(r=>!/step=(inventory|shop)/.test(r))); console.log('  errors:',errs);
}
(async()=>{
 // 1. In Torn
 await run('In Torn', `<div id="travel-root"><div class="departPanel___x"><button>TRAVEL</button></div></div>`, '', async({label,tap})=>{
   console.log('  1:',label()); await tap(); console.log('  2:',label()); await tap(); console.log('  3:',label()); await tap(); console.log('  4 (tap on Ready does nothing):',label()); });
 // 2. Abroad, in hospital: med out via Torn's own buttons
 await run('Japan, in hospital', `<div id="travel-root"><a>Travel home</a><ul><li><button aria-label="Ipecac Syrup slot 1"></button></li><li><button id="bag" aria-label="Blood Bag : A+ slot 2"></button></li></ul></div>`, 'hospital', async({d,w,label,tap})=>{
   const clicks=[];
   d.getElementById('bag').addEventListener('click',()=>{ clicks.push('slot'); const u=d.createElement('button'); u.textContent='Use'; u.onclick=()=>{ clicks.push('Use'); const f=d.createElement('form'); const y=d.createElement('button'); y.textContent='Yes'; y.onclick=(e)=>{e.preventDefault(); clicks.push('Yes'); setTimeout(()=>d.body.classList.remove('hospital'),300);}; f.appendChild(y); d.getElementById('travel-root').appendChild(f); }; d.getElementById('travel-root').appendChild(u); });
   console.log('  1:',label()); await tap(); await wait(800); console.log('  clicked:',clicks.join(' → '),'| now:',label());
   await tap(); console.log('  after buy tap:',label()); });
 // 3. Abroad, stock only 12: partial buy, no fly home until full
 await run('Japan, only 12 in stock', `<div id="travel-root"><a id="home">Travel home</a></div>`, '', async({d,w,label,tap,st})=>{
   let homeClicked=0; d.getElementById('home').onclick=()=>{ homeClicked++; const p=d.createElement('div'); p.id='travel-home-panel'; p.innerHTML='<button>Confirm Travel Back</button>'; p.querySelector('button').onclick=()=>homeClicked+=10; d.body.appendChild(p); };
   console.log('  1:',label()); await tap(); console.log('  2:',label()); await tap(); console.log('  3 (tap while 0 stock):',label(),'| home clicks',homeClicked);
   st.stock=300; await wait(16000); console.log('  restocked:',label()); await tap(); console.log('  full:',label()); await tap(); console.log('  home clicks (1 link + 10 confirm):',homeClicked); }, st=>{st.stock=12;});
 process.exit(0);
})();
