const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xanax-sniper/script/xanax-sniper.user.js','utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const NAMES={66:'Morphine',732:'Blood Bag : A+',1363:'Ipecac Syrup'};
async function run(name, hasMorph, bagsOwned=5){
  const dom=new JSDOM(`<html><body><div class="content-wrapper"><div id="travel-root"><div class="departPanel___x"><button>TRAVEL</button></div><ul id="inv"></ul></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
  const w=dom.window, d=w.document; w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]}; w.localStorage.setItem('uks_api','K');
  const inv=[], sent=[];
  const draw=()=>{ d.getElementById('inv').innerHTML=inv.map((id,i)=>`<li><button aria-label="${NAMES[id]} slot ${i+1}"></button></li>`).join(''); };
  w.fetch=async(url,o={})=>{ const u=String(url);
    if(u.includes('sid=travelData')){ const step=u.match(/step=([^&]+)/)[1]; let j;
      if(step==='addSlotItem'){ const id=JSON.parse(o.body).itemID; sent.push('add '+NAMES[id]);
        if(id===66 && !hasMorph) j={success:false,message:"You don't have any Morphine."}; else if(id===732 && inv.filter(x=>x===732).length>=bagsOwned) j={success:false,message:"You don't have any more Blood Bag : A+."}; else { inv.push(id); draw(); j={success:true,message:`Added <b>${NAMES[id]}</b>.`}; } }
      else if(step==='inventory') j={slots:[]}; else j={};
      return {ok:true,status:200,text:async()=>JSON.stringify(j),clone(){return this;}}; }
    return {ok:true,json:async()=>({})}; };
  w.MutationObserver=class{observe(){}}; w.HTMLElement.prototype.setPointerCapture=()=>{};
  w.eval(src);
  const tap=async()=>{ const b=d.getElementById('qb-btn'); b.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:5,clientY:5})); b.dispatchEvent(new w.MouseEvent('pointerup',{clientX:5,clientY:5})); await wait(1500); };
  const label=()=>d.getElementById('qb-btn').textContent.replace(/\s+/g,' ').trim();
  await wait(2500); console.log(`\n== ${name} ==`);
  for(let i=0;i<5;i++){ const l=label(), n=sent.length; await tap(); console.log(`  ${i+1}: ${l} → ${sent.slice(n).join(', ')||'nothing sent'}`); }
  console.log('  end:', label());
}
(async()=>{ await run('Have Morphine', true); await run('No Morphine, plenty of bags', false); await run('No Morphine, only 1 bag', false, 1); process.exit(0); })();
