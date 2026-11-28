const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.30.1.user.js','utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(name, html, bodyClass, setup, pre){
  const dom=new JSDOM(`<html><body class="${bodyClass}"><div class="content-wrapper">${html}</div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window; w.document.cookie='rfc_v=TOKEN1';
  w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]};
  w.localStorage.setItem('uks_api','KEY'); w.localStorage.setItem('uks_target_country','jap');
  const reqs=[]; const st={inv:[],held:0,stock:500,reloads:0}; if(pre) pre(st);
  w.fetch=async(url,o={})=>{
    const u=String(url);
    if(u.includes('sid=travelData')){ const h=o.headers||{}; reqs.push((o.method||'GET')+' '+u.replace(/.*step=/,'step=')+(o.body?' '+o.body:'')+(h['content-type']?' ['+h['content-type']+']':''));
      const step=u.match(/step=([^&]+)/)[1]; let j;
      if(step==='inventory') j={slots:st.inv.map((id,i)=>({ID:732244486+i,item:{ID:id}})).concat([{ID:9,item:null}])};
      else if(step==='addSlotItem'){ const id=JSON.parse(o.body).itemID; st.inv.push(id); j={success:true,message:`Added.`}; }
      else if(step==='actionForm'){ const sid=JSON.parse(o.body).slotID; j={success:true,message:`Would you like to use the <strong>${st.inv[sid-732244486]===732?'Blood Bag : A+':'?'}</strong>?`}; }
      else if(step==='useItem'){ const sid=JSON.parse(o.body).slotID; st.inv.splice(sid-732244486,1); j={success:true,message:'You rig up an intravenous drip and administer a blood transfusion using the Blood Bag : A+.<br>Your life has increased to 1,044 / 3,475.<br>You now have a medical cooldown of <span class="counter-wrap" data-time="3596"></span>.<br><b>You are out of the hospital!</b>',itemRemoved:true}; }
      else if(step==='shop') j={shops:[{name:'Pharmacy',stock:[{ID:206,name:'Xanax',price:650000,stock:st.stock}]}]};
      else if(step==='buy'){ const a=+u.match(/amount=(\d+)/)[1]; st.held+=a; j={success:true,amount:a,message:`You bought <b>${a}x Xanax</b>`}; }
      else if(step==='travelHome') j={success:true,message:'You step on board the business class flight direct to <b>Torn</b>.'};
      return {ok:true,status:200,text:async()=>'\n'+JSON.stringify(j)}; }
    if(u.includes('/v2/user/travel')) return {ok:true,json:async()=>({travel:{arrival_at:1}})};
    if(u.includes('selections=log')) return {ok:true,json:async()=>({log:st.held?{a:{data:{item:206,quantity:st.held}}}:{}})};
    return {ok:true,status:200,json:async()=>[]};
  };
  w.MutationObserver=class{observe(){}}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message));
  w.eval(src.replace('location.reload()','(window.__reloads=(window.__reloads||0)+1)')); const d=w.document;
  const tap=async()=>{ const b=d.getElementById('qb-btn'); b.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:5,clientY:5})); b.dispatchEvent(new w.MouseEvent('pointerup',{clientX:5,clientY:5})); await wait(1500); };
  const label=()=>{ const b=d.getElementById('qb-btn'); return b? b.textContent.replace(/\s+/g,' ').trim() : '(no button)'; };
  w.HTMLElement.prototype.setPointerCapture=()=>{};
  await wait(2500); console.log(`\n== ${name} ==`);
  await setup({d,w,tap,label,reqs,st});
  console.log('  requests:',reqs.filter(r=>!/step=(inventory|shop)/.test(r))); console.log('  errors:',errs);
}
(async()=>{
 await run('Japan, in hospital (Torn page never redraws)', `<div id="travel-root"><a>Travel home</a></div>`, 'hospital', async({label,tap,w})=>{
   console.log('  1:',label()); await tap(); console.log('  2:',label()); await tap(); console.log('  3:',label()); await tap(); await wait(500); console.log('  reloads:',w.__reloads); }, st=>{st.inv=[1363,732];});
 await run('Hospital, no bag', `<div id="travel-root"><a>Travel home</a></div>`, 'hospital', async({label})=>{ console.log('  1:',label()); });
 await run('Partial stock: no flight until full', `<div id="travel-root"><a>Travel home</a></div>`, '', async({label,tap,w})=>{
   await tap(); console.log('  after buy:',label()); await tap(); console.log('  tap at 0 stock:',label(),'| reloads',w.__reloads||0); }, st=>{st.stock=12;});
 process.exit(0);
})();
