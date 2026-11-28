const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/probe/shop-probe.user.js','utf8');
const dom=new JSDOM(`<html><head></head><body><div class="content-wrapper"><div id="travel-root" data-model='{"country":"japan","rfcv":"SECRET1"}'>
<ul class="shopList"><li class="row___x"><span class="name">Xanax</span><span>Stock 312</span><input type="number" class="qty___a" aria-label="Amount"><button class="buy___b">Buy</button></li>
<li class="row___x"><span class="name">Sake</span><input><button>Buy</button></li></ul><button class="back___c">Return to Torn</button></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel'});
const w=dom.window; w.fetch=async()=>({status:200,clone(){return{text:async()=>'{"success":true,"text":"You bought 30x Xanax"}'}}});
w.eval(src);
setTimeout(async()=>{ const d=w.document;
  await w.fetch('/page.php?sid=travelData&rfcv=SECRET2',{method:'POST',body:new w.URLSearchParams({step:'buy',id:'206',amount:'30',rfcv:'SECRET3'})});
  d.querySelector('.buy___b').click();
  d.querySelector('#sp-snap').click();
  setTimeout(()=>{ const log=JSON.parse(w.localStorage.getItem('shop_probe_log')); const s=JSON.stringify(log);
    console.log('entries',log.map(x=>x.k), '| secrets leaked:', /SECRET/.test(s));
    const snap=log.find(x=>x.k==='snap'); console.log('xanaxRow path:',snap.xanaxRow.path); console.log('home:',snap.homeButtons.map(h=>h.text)); console.log('tap:',log.find(x=>x.k==='tap').path); console.log('fetch body:',log.find(x=>x.k==='fetch').body);
  },300);
},200);
