const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.43.0.user.js','utf8').replace('// Your purchases of an item','window.__t={analyzeHistory,getSpreadMs}; // Your purchases of an item');
// Your purchases of an item');
const dom=new JSDOM(`<div></div>`,{runScripts:'outside-only',url:'https://www.torn.com/index.php'});
const w=dom.window; w.fetch=async()=>({ok:true,json:async()=>[]}); w.MutationObserver=class{observe(){}};
try{ w.eval(src); }catch(e){ console.log('eval err', e.message); }
const AH=w.__t.analyzeHistory, spread=0;
const M=60000, base=Date.UTC(2026,10,20,9,0);
const T=(h,m)=>Date.UTC(2026,10,20,h,m);
// rows: every minute from 08:00 to endT, quantity by function
const rows=(endT, qf)=>{ const r=[]; for(let t=T(8,0); t<=endT; t+=M) r.push({created_at:new Date(t).toISOString(), quantity:qf(t)}); return r; };
const f=t=>new Date(t).toISOString().slice(11,16);
const show=(name,an)=>console.log(name.padEnd(46), 'lastEmpty', an.lastEmptyMs?f(an.lastEmptyMs):'-', 'src', an.anchorSrc, 'pending', an.pendingBurst?f(an.pendingBurst):'-', 'lastDrop', an.lastDropMs?f(an.lastDropMs):'-');
const step=118*M;
// A: restock 09:18 seen by Prom (stock 09:18-09:19), empty from 09:20; false burst 11:07; Prom restock 11:44
const qA=t=> (t>=T(9,18)&&t<T(9,20)) || (t>=T(11,44)&&t<T(11,46)) ? 900 : 0;
show('A @11:20 false burst 11:07, Prom live', AH(rows(T(11,20),qA),'jap',step,T(11,20),[],[{t:new Date(T(11,7)).toISOString(),n:4}]));
show('A @11:50 Prom saw 11:44 restock', AH(rows(T(11,50),qA),'jap',step,T(11,50),[],[{t:new Date(T(11,7)).toISOString(),n:4}]));
// B: Prom saw 15:03 restock, empty from 15:05; real restock 17:03 sold out in blind minute; burst 17:03
const qB=t=> (t>=T(15,3)&&t<T(15,5)) ? 900 : 0;
const bB=[{t:new Date(T(17,3)).toISOString(),n:13}];
show('B @17:10 burst 17:03, Prom window still open', AH(rows(T(17,10),qB),'jap',step,T(17,10),[],bB));
show('B @17:40 Prom window over, still empty', AH(rows(T(17,40),qB),'jap',step,T(17,40),[],bB));
show('B @17:10 + your buy 17:03', AH(rows(T(17,10),qB),'jap',step,T(17,10),[{timestamp:new Date(T(17,3)+20000).toISOString(),quantity:29}],bB));
// C: Prom stale since 17:00, burst 17:03, now 17:20
show('C @17:20 Prom quiet since 17:00, burst 17:03', AH(rows(T(17,0),qB),'jap',step,T(17,20),[],bB));
