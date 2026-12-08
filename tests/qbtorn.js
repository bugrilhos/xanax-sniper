// In Torn (before the flight): loadout taps. Torn does NOT redraw the slot icons after an add (like the real page).
const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync(process.argv[2],'utf8'); const wait=ms=>new Promise(r=>setTimeout(r,ms));
const NAMES={66:'Morphine',199:'Swiss Army Knife',732:'Blood Bag : A+',1363:'Ipecac Syrup'};
async function run(name, st, taps){
  const dom=new JSDOM(`<html><body><div class="content-wrapper"><div id="travel-root"><div class="departPanel___x"></div><ul id="inv"></ul></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window, d=w.document; w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]}; w.localStorage.setItem('uks_api','K');
  const SL=30, page=[];
  d.getElementById('inv').innerHTML=st.slots.map((id,i)=>`<li><button aria-label="${NAMES[id]} slot ${i+1}"></button></li>`).join('');   // drawn once, never redrawn
  const slots=()=>Array.from({length:SL},(_,i)=>{const id=st.slots[i]; return {ID:1000+i,item:id?{ID:id,isTrashable:id!==199,name:NAMES[id]}:null,action:id?(id===199?'Unequip':'Use'):null};});
  w.fetch=async(url,o={})=>{ const u=String(url);
    if(u.includes('sid=travelData')){ const step=u.match(/step=([^&]+)/)[1]; page.push(step+(o.body?' '+o.body:'')); let j;
      if(step==='inventory') j={slots:slots()};
      else if(step==='addSlotItem'){ const id=JSON.parse(o.body).itemID; if((st.home[id]||0)>0){ st.home[id]--; st.slots.push(id); j={success:true,message:`${NAMES[id]} added to your travel inventory.`}; } else j={success:false,message:`You don't have any ${NAMES[id]}.`}; }
      else j={success:false,message:'unexpected '+step};
      return {ok:true,status:200,text:async()=>'\n'+JSON.stringify(j),clone(){return this;}}; }
    return {ok:true,json:async()=>({})}; };
  w.MutationObserver=class{observe(){}}; w.HTMLElement.prototype.setPointerCapture=()=>{};
  w.eval(src);
  const tap=async()=>{ const b=d.getElementById('qb-btn'); b.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:5,clientY:5})); b.dispatchEvent(new w.MouseEvent('pointerup',{clientX:5,clientY:5})); await wait(1200); };
  const label=()=>d.getElementById('qb-btn').textContent.replace(/\s+/g,' ').trim();
  await wait(2500); console.log(`\n== ${name} ==`);
  for(let i=0;i<taps;i++){ const n0=page.length, l=label(); await tap(); console.log(`  ${i+1}: ${l}  →  sent: ${page.slice(n0).join(' | ')}`); }
  console.log('  now showing:', label());
  console.log('  slots:', st.slots.map(id=>NAMES[id]).join(', '));
}
(async()=>{
  await run('A. Knife only; home has Ipecac, 3 A+, Morphine', {slots:[199], home:{1363:2,732:3,66:1}}, 4);
  await run('B. Knife only; home has Ipecac, 1 A+, Morphine', {slots:[199], home:{1363:2,732:1,66:1}}, 4);
  await run('C. Knife only; home has Ipecac, no A+, Morphine', {slots:[199], home:{1363:2,66:2}}, 4);
  process.exit(0);
})();
