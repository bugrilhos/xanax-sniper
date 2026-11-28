const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.24.0.user.js','utf8');
const panel=JSON.parse(fs.readFileSync('panel.json','utf8'));
const dom=new JSDOM(`<div class="content-wrapper"></div>`,{runScripts:'outside-only',url:'https://www.torn.com/page.php?sid=travel'});
const w=dom.window; w.localStorage.setItem('uks_target_country','jap');
// stub network: panel RPC + empty others
w.GM_xmlhttpRequest=undefined;
w.fetch=async(url)=>({ok:true,status:200,json:async()=> url.includes('jw_panel')?panel:[]});
w.MutationObserver=class{observe(){}};
w.eval(src.replace("(function() {","window.__t=(function() {").replace(/\}\)\(\);\s*$/,'})();'));
setTimeout(()=>{
  w.document.getElementById('uks-tab-watch').dispatchEvent(new w.Event('click'));
  setTimeout(()=>{
    const v=w.document.getElementById('uks-watch-view');
    console.log('display:',v.style.display,'| text:',v.textContent.replace(/\s+/g,' ').slice(0,700));
    console.log('svg?',!!w.document.getElementById('jw-chart'),'bars:',w.document.querySelectorAll('#jw-chart rect').length);
    fs.writeFileSync('watch.html','<html><body style="background:#000;width:380px">'+w.document.querySelector('style#uk-sniper-styles').outerHTML+w.document.getElementById('uk-sniper-panel').outerHTML+'</body></html>');
  },800);
},300);
setTimeout(()=>{
  const d=w.document, svg=d.getElementById('jw-chart'), ov=d.getElementById('jw-overlay');
  svg.getBoundingClientRect=()=>({left:0,width:340,top:0,height:160});
  const series=panel.series; const n=series.length;
  // pick a minute with no prometheus row and no tick
  let gap=series.findIndex((s,i)=>i>5 && s.pq==null && s.here==null && s.dep===0 && !s.buy);
  const P={l:26}, iW=340-26-32, cx=P.l+gap/(n-1)*iW;
  ov.dispatchEvent(new w.MouseEvent('mousemove',{clientX:cx}));
  console.log('hovered gap minute idx',gap,'-> info:',d.getElementById('jw-chart-info').textContent.replace(/\s+/g,' ').trim());
  console.log('dot q opacity',d.getElementById('jw-dot-q').getAttribute('opacity'),'vline x',d.getElementById('jw-vline').getAttribute('x1'),'(gap x',cx.toFixed(1)+')');
  console.log('hosp text:', (d.getElementById('uks-watch-view').textContent.match(/🏥[^A-Z]*/)||['none'])[0]);
  process.exit(0);
},1500);
