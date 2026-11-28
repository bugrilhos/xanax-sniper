// 1) phone storage nearly full: setItem throws past a limit -> probe must still save (slimmed)
// 2) two page loads / tabs writing: neither erases the other
const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/probe/shop-probe-1.3.0.bak.js','utf8');
const big='<div id="tt-travel-table" class="advanced">'+Array.from({length:300},(_,i)=>`<div class="row"><a class="item" href="https://www.torn.com/page.php?sid=ItemMarket#x${i}">Xanax ${i}</a><input></div>`).join('')+'</div>';
function page(store){
  const dom=new JSDOM(`<html><head></head><body><div id="travel-root"><ul><li><button aria-label="Blood Bag : A+ slot 2">x</button></li></ul></div>${big}</body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel'});
  const w=dom.window; const {Request,Headers,FormData,Blob}=globalThis; Object.assign(w,{Request,Headers,FormData,Blob});
  // shared quota-limited storage
  Object.defineProperty(w,'localStorage',{value:{getItem:k=>store.m.has(k)?store.m.get(k):null,setItem:(k,v)=>{const tot=[...store.m].reduce((a,[kk,vv])=>a+(kk===k?0:vv.length),0)+v.length; if(tot>store.lim) throw new Error('QuotaExceeded'); store.m.set(k,String(v));},removeItem:k=>store.m.delete(k)}});
  w.fetch=async()=>({status:200,clone(){return{text:async()=>'{"success":true,"pad":"'+'x'.repeat(5000)+'"}'}}});
  w.eval(src); return w;
}
const store={m:new Map([['torn_other_stuff','y'.repeat(60000)]]),lim:150000};
const A=page(store);
(async()=>{
  for(let i=0;i<40;i++){ A.document.querySelector('button').dispatchEvent(new A.MouseEvent('click',{bubbles:true})); await A.fetch('https://www.torn.com/page.php?sid=travelData&step=buy&itemID=206&amount=30'); }
  await new Promise(r=>setTimeout(r,2600));
  let log=JSON.parse(store.m.get('shop_probe_log')); 
  console.log('A saved entries',log.length,'size',store.m.get('shop_probe_log').length,'buys kept',log.filter(e=>/step=buy/.test(e.url||'')).length, 'TT links in snaps', /ItemMarket#x/.test(store.m.get('shop_probe_log')));
  console.log('A panel:',A.document.getElementById('sp-cnt').textContent);
  const B=page(store);
  await B.fetch('https://www.torn.com/page.php?sid=travelData&step=useItem');
  await new Promise(r=>setTimeout(r,2600));
  // A (still open) writes again after B
  await A.fetch('https://www.torn.com/page.php?sid=travelData&step=travelHome');
  await new Promise(r=>setTimeout(r,2600));
  log=JSON.parse(store.m.get('shop_probe_log'));
  console.log('after both: useItem kept',log.some(e=>/useItem/.test(e.url||'')),'travelHome kept',log.some(e=>/travelHome/.test(e.url||'')),'starts',log.filter(e=>e.k==='start').length);
  process.exit(0);
})();
