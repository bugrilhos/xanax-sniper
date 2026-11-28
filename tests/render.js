const fs=require('fs'); const {JSDOM}=require('jsdom');
const src=fs.readFileSync('/home/claude/xs/torn-xanax-sniper-2.22.0.user.js','utf8');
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
