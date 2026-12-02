const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xanax-sniper/script/xanax-sniper.user.js','utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const NAMES={66:'Morphine',614:'Diamond Bladed Knife',732:'Blood Bag : A+',735:'Blood Bag : O-',731:'Empty Blood Bag',1363:'Ipecac Syrup',206:'Xanax'};
async function run(name, st, steps, idleMs=0){
  const dom=new JSDOM(`<html><body class="${st.nohosp?'':'hospital'}"><div class="content-wrapper"><div id="travel-root"><p id="cash">You are in Japan and have $${(st.cash??50000000).toLocaleString("en-US")}</p><a>Travel home</a><ul id="inv"></ul></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window, d=w.document; w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]}; w.localStorage.setItem('uks_api','K');
  st.stock=st.stock??500; st.bad=[]; const SL=30, page=[];
  const drawInv=()=>{ d.getElementById('inv').innerHTML=st.items.map((it,i)=>`<li><button aria-label="${NAMES[it.id]} slot ${i+1}"></button></li>`).join(''); };
  drawInv();
  const slots=()=>Array.from({length:SL},(_,i)=>{const it=st.items[i]; return {ID:1000+i,item:it?{ID:it.id,isTrashable:it.id!==614||!!st.dbkTrashable,name:NAMES[it.id]}:null,action:it?it.action:null};});
  w.fetch=async(url,o={})=>{ const u=String(url);
    if(u.includes('sid=travelData')){ const step=u.match(/step=([^&]+)/)[1]; page.push(step+(o.body?' '+o.body:'')); let j;
      if(step==='inventory') j={slots:slots()};
      else if(step==='actionForm'){ const it=st.items[JSON.parse(o.body).slotID-1000]; j={success:true,message:`Would you like to use the <strong>${NAMES[it.id]}</strong>?`}; }
      else if(step==='useItem'){ const it=st.items.splice(JSON.parse(o.body).slotID-1000,1)[0]; drawInv();
        if (st.bagWeak && it.id===732) j={success:true,message:'You used a Blood Bag : A+. Your life has increased to 1,000 / 7,000.'};
        else { st.apiHosp=false; st.hospReal=false; d.body.classList.remove('hospital'); j={success:true,message:`You used ${NAMES[it.id]}... <b>You are out of the hospital!</b>`}; } }
      else if(step==='trashItem'){ const it=st.items.splice(JSON.parse(o.body).slotID-1000,1)[0]; const inHosp=st.apiHosp||st.hospReal; if(it.id===614) st.bad.push('trashed the DBK'); if(it.id===206) st.bad.push('trashed Xanax'); if(it.id===732 && !st.items.some(x=>x.id===732)) st.bad.push('trashed the LAST A+ bag'); if(inHosp && (it.id===732||it.id===66)) st.bad.push('trashed '+NAMES[it.id]+' while in hospital'); drawInv(); j={success:true,message:`You trashed x1 ${NAMES[it.id]}.`}; }
      else if(step==='shop') j={shops:[{stock:[{ID:206,stock:st.stock,price:700000}]}]};
      else if(step==='buy' && st.hospReal){ j={success:false,message:'You cannot buy items while you are in hospital.'}; }
      else if(step==='buy'){ const a=+u.match(/amount=(\d+)/)[1]; const n=Math.min(a,SL-st.items.length,st.stock); st.stock-=n; for(let k=0;k<n;k++) st.items.push({id:206,action:null}); drawInv(); j={success:true,amount:n,message:`You bought ${n}x Xanax`}; }
      else if(step==='travelHome') j={success:true,message:'Flying to Torn'};
      return {ok:true,status:200,text:async()=>'\n'+JSON.stringify(j),clone(){return this;}}; }
    if(u.includes('selections=basic')) return {ok:true,json:async()=>({status:{state:st.apiHosp?'Hospital':'Okay'}})};
    if(u.includes('/v2/user/travel')) return {ok:true,json:async()=>({travel:{arrival_at:1}})};
    return {ok:true,json:async()=>({log:{}})}; };
  w.MutationObserver=class{observe(){}}; w.HTMLElement.prototype.setPointerCapture=()=>{};
  w.eval(src.replace('location.reload()','0'));
  const tap=async()=>{ const b=d.getElementById('qb-btn'); b.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:5,clientY:5})); b.dispatchEvent(new w.MouseEvent('pointerup',{clientX:5,clientY:5})); await wait(1500); };
  const label=()=>{const b=d.getElementById('qb-btn'); return b.textContent.replace(/\s+/g,' ').trim()+(b.className.includes('drop')?' [BLINK?]':'');};
  await wait(2500+idleMs); console.log(`\n== ${name} ==`); console.log('  page requests before any tap:', page.length ? page.join(', ') : 'none');
  for (let i=0;i<steps;i++){ if(st.swapAfter===i && i>0){ st.items.splice(1,1); drawInv(); } if(st.dropAt===i){ st.stock=500; console.log('  -- Xanax restocks (500) --'); } const n0=page.length; const l=label(); await tap(); console.log(`  ${i+1}: ${l}  →  sent: ${page.slice(n0).join(' | ')}`); }
  console.log('  left:', st.items.filter(x=>x.id!==206).map(x=>NAMES[x.id]).join(', ')||'(nothing)', '+', st.items.filter(x=>x.id===206).length, 'Xanax', st.bad.length?'   ❌ '+st.bad.join('; '):'   ✓ rules kept');
}
(async()=>{
  const DBK={id:614,action:'Unequip'}, IPE={id:1363,action:'Use'}, AP={id:732,action:'Use'}, MOR={id:66,action:'Use'}, ON={id:735,action:'Use'}, EB={id:731,action:'Use'};
  await run('1. Out of hospital: DBK (Torn wrongly says trashable) + Ipecac + A+ + Morphine', {items:[{...DBK},{...IPE},{...AP},{...MOR}], nohosp:true, apiHosp:false, dbkTrashable:true}, 5);
  await run('2. Out of hospital: DBK + Ipecac + O- bag (no A+)', {items:[{...DBK},{...IPE},{...ON}], nohosp:true, apiHosp:false}, 5);
  await run('3. Out of hospital: DBK + two A+ bags', {items:[{...DBK},{...AP},{...AP}], nohosp:true, apiHosp:false}, 5);
  await run('4. In hospital at the drop: DBK + A+ + Morphine', {items:[{...DBK},{...AP},{...MOR}], nohosp:true, apiHosp:true}, 5);
  await run('5. In hospital at the drop: DBK + two A+ + Morphine', {items:[{...DBK},{...AP},{...AP},{...MOR}], nohosp:true, apiHosp:true}, 6);
  await run('6. Just mugged, API still says OK: DBK + Ipecac + A+ + Morphine', {items:[{...DBK},{...IPE},{...AP},{...MOR}], nohosp:true, apiHosp:false, hospReal:true}, 7);
  await run('7. Waiting in hospital before the drop: DBK + Ipecac + A+ + Morphine + O- + Empty bag, drop after tap 4', {items:[{...DBK},{...IPE},{...AP},{...MOR},{...ON},{...EB}], nohosp:true, apiHosp:true, stock:0, dropAt:4}, 8);
  process.exit(0);
})();
