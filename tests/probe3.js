const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/probe/shop-probe.user.js','utf8');
const dom=new JSDOM(`<html><head></head><body><div id="travel-root"></div></body></html>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel'});
const w=dom.window;
const {Request,Headers,FormData,Blob}=globalThis; Object.assign(w,{Request,Headers,FormData,Blob});
w.fetch=async()=>({status:200,clone(){return{text:async()=>'{"success":true}'}}});
w.eval(src);
setTimeout(async()=>{
  const fd=new FormData(); fd.append('slotID','732244487'); fd.append('rfcv','SECRETX');
  await w.fetch(new Request('https://www.torn.com/page.php?sid=travelData&step=useItem&rfcv=SECRETY',{method:'POST',body:fd}));
  await w.fetch('https://www.torn.com/page.php?sid=travelData&step=travelHome',{method:'POST',body:JSON.stringify({confirm:1}),headers:{'content-type':'application/json'}});
  await w.fetch('https://ciypcijbvyybqastkadl.supabase.co/rest/v1/x'); 
  setTimeout(()=>{ const log=JSON.parse(w.localStorage.getItem('shop_probe_log')); log.filter(x=>x.url).forEach(x=>console.log(x.k,x.url.slice(0,70),'| body:',x.body.slice(0,160),'| hdr:',JSON.stringify(x.headers))); console.log('secrets leaked:',/SECRET/.test(JSON.stringify(log))); process.exit(0);},2600);
},200);
