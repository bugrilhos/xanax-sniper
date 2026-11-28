const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.37.0.user.js','utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(name, st, steps){
  const dom=new JSDOM(`<html><body class="hospital"><div class="content-wrapper"><div id="travel-root"><a>Travel home</a></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window; w.document.cookie='rfc_v=T'; w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]};
  w.localStorage.setItem('uks_api','KEY'); w.localStorage.setItem('uks_target_country','jap');
  const reqs=[]; const SL=30; st.stock=st.stock??500; // slots: st.items = [{id, action}] occupying first slots, rest free
  const slots=()=>Array.from({length:SL},(_,i)=>{const it=st.items[i]; return {ID:1000+i,item:it?{ID:it.id,isTrashable:it.id!==614,name:{614:'Diamond Bladed Knife',732:'Blood Bag : A+',1363:'Ipecac Syrup',206:'Xanax'}[it.id]}:null,action:it?it.action:null};});
  w.fetch=async(url,o={})=>{ const u=String(url);
    if(u.includes('sid=travelData')){ reqs.push((o.method||'GET')+' '+u.replace(/.*step=/,'').replace(/&rfcv.*/,'')+(o.body?' '+o.body:'')); const step=u.match(/step=([^&]+)/)[1]; let j;
      if(step==='inventory') j={slots:slots()};
      else if(step==='actionForm'){ const i=JSON.parse(o.body).slotID-1000; j={success:true,message:st.ask||`Would you like to use the <strong>Blood Bag : A+</strong>?`}; }
      else if(step==='useItem'){ const i=JSON.parse(o.body).slotID-1000; st.items.splice(i,1); j={success:true,message:'You rig up... <b>You are out of the hospital!</b>'}; w.document.body.classList.remove('hospital'); }
      else if(step==='trashItem'){ const i=JSON.parse(o.body).slotID-1000; const it=st.items[i]; st.items.splice(i,1); j={success:true,message:`You trashed <b>x1 ${it.id===732?'Blood Bag : A+':'?'}</b>.`}; }
      else if(step==='shop') j={shops:[{stock:[{ID:206,stock:st.stock,price:700000}]}]};
      else if(step==='buy'){ const a=+u.match(/amount=(\d+)/)[1]; const free=SL-st.items.length; const n=Math.min(a,free); st.stock-=n; for(let k=0;k<n;k++) st.items.push({id:206,action:null}); st.held=(st.held||0)+n; j={success:true,amount:n,message:`You bought ${n}x Xanax`}; }
      else if(step==='travelHome') j={success:true,message:'Flying to Torn'};
      return {ok:true,status:200,text:async()=>'\n'+JSON.stringify(j)}; }
    if(u.includes('/v2/user/travel')) return {ok:true,json:async()=>({travel:{arrival_at:1}})};
    if(u.includes('selections=log')) return {ok:true,json:async()=>({log:st.held?{a:{data:{item:206,quantity:st.held}}}:{}})};
    return {ok:true,status:200,json:async()=>[]}; };
  w.MutationObserver=class{observe(){}}; w.HTMLElement.prototype.setPointerCapture=()=>{};
  if(st.nohosp) w.document.body.classList.remove('hospital'); w.eval(src.replace('location.reload()','0')); const d=w.document;
  const tap=async()=>{ const b=d.getElementById('qb-btn'); b.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:5,clientY:5})); b.dispatchEvent(new w.MouseEvent('pointerup',{clientX:5,clientY:5})); await wait(1500); };
  const label=()=>{const b=d.getElementById('qb-btn'); return b.textContent.replace(/\s+/g,' ').trim()+(b.classList.contains('drop')?'  [BLINK]':'');};
  await wait(2500); console.log(`\n== ${name} ==`);
  for (let i=0;i<steps;i++){ console.log(`  ${i+1}: ${label()}`); await tap(); }
  console.log(`  end: ${label()}`);
  console.log('  sent:', reqs.filter(r=>!/^GET (inventory|shop)/.test(r)).join(' | '));
}
(async()=>{
  await run('Hospital: DBK + 2 bags + Ipecac', {items:[{id:614,action:'Unequip'},{id:732,action:'Use'},{id:732,action:'Use'},{id:1363,action:'Use'}]}, 6);
  await run('Not in hospital, DBK + 1 bag', {items:[{id:614,action:'Unequip'},{id:732,action:'Use'}], nohosp:true}, 3);
  await run('Shelf empty: no blink, no trash', {items:[{id:614,action:'Unequip'},{id:732,action:'Use'}], nohosp:true, stock:0}, 1);
  await run('Only 10 in stock: trash nothing (28 slots free)', {items:[{id:614,action:'Unequip'},{id:732,action:'Use'}], nohosp:true, stock:10}, 2);
  process.exit(0);
})();
