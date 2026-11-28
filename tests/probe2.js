const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/probe/shop-probe.user.js','utf8');
const rows=Array.from({length:30},(_,i)=>`<li class="row___x"><span class="name">Item${i}</span><input><button>Buy</button></li>`).join('');
const dom=new JSDOM(`<html><head></head><body><div class="content-wrapper"><div id="travel-root" data-model='{"country":"japan"}'><ul>${rows}<li class="row___x"><span class="name">Xanax</span><input type="number" class="qty"><button class="buy___b">Buy</button></li></ul><button>Return to Torn</button></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]}; w.fetch=async()=>({status:200,clone(){return{text:async()=>'{"success":true}'}}});
w.eval(src);
setTimeout(async()=>{ const d=w.document;
  let t=process.hrtime.bigint(); d.querySelector('.qty').click(); const ms1=Number(process.hrtime.bigint()-t)/1e6;
  t=process.hrtime.bigint(); d.querySelector('.qty').click(); const ms2=Number(process.hrtime.bigint()-t)/1e6;
  d.querySelector('.buy___b').click(); d.querySelector('.qty').value='30'; d.querySelector('.qty').setAttribute('value','30'); await w.fetch('/page.php?sid=travelData',{method:'POST',body:'step=buy'});
  // a confirm box shows up
  const dl=d.createElement('div'); dl.setAttribute('role','dialog'); dl.innerHTML='Buy 30 Xanax? <button>Yes</button>'; d.body.appendChild(dl);
  setTimeout(()=>{ const log=JSON.parse(w.localStorage.getItem('shop_probe_log')); console.log(log.map(x=>x.k+(x.note?'('+x.note+')':'')).join(' | ')); console.log('tap overhead ms:',ms1.toFixed(1),ms2.toFixed(1),'| xanax row:',log.find(x=>x.xanaxRow)?.xanaxRow.path); process.exit(0); },1500);
},300);
