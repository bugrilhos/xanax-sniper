// count shop reads over 20 s with an empty shelf, then a drop
const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.37.1.user.js','utf8');
const dom=new JSDOM(`<html><body><div class="content-wrapper"><div id="travel-root"><a>Travel home</a></div></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel',pretendToBeVisual:true});
const w=dom.window; w.Element.prototype.getClientRects=function(){return this.isConnected?[1]:[]}; w.localStorage.setItem('uks_api','K');
let stock=0, reads=[]; const t0=Date.now();
w.fetch=async(url)=>{ const u=String(url);
  if(u.includes('step=shop')){ reads.push(((Date.now()-t0)/1000).toFixed(1)); return {ok:true,text:async()=>JSON.stringify({shops:[{stock:[{ID:206,stock,price:700000}]}]})}; }
  if(u.includes('step=inventory')) return {ok:true,text:async()=>JSON.stringify({slots:Array.from({length:30},(_,i)=>({ID:i,item:null,action:null}))})};
  if(u.includes('/v2/user/travel')) return {ok:true,json:async()=>({travel:{arrival_at:1}})};
  return {ok:true,json:async()=>({log:{}}),text:async()=>'{}'}; };
w.MutationObserver=class{observe(){}}; w.HTMLElement.prototype.setPointerCapture=()=>{};
w.eval(src);
setTimeout(()=>{ stock=500; }, 14000);
setTimeout(()=>{ const b=w.document.getElementById('qb-btn'); console.log('shop reads at (s):', reads.join(' ')); console.log('button after drop:', b.textContent.replace(/\s+/g,' ').trim(), b.classList.contains('drop')?'[BLINK]':''); process.exit(0); }, 20000);
