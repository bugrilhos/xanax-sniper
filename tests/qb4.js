// hospital shown only in the tab title (body class not set)
const fs=require('fs');let src=fs.readFileSync('qb3.js','utf8');
src=src.replace(/\(async\(\)=>\{[\s\S]*$/,`(async()=>{
 await run('Title says Hospital, no body class', '<div id="travel-root"><a>Travel home</a></div>', '', async({label,tap,w})=>{ console.log('  1:',label()); await tap(); console.log('  2:',label()); }, st=>{st.inv=[732];});
 process.exit(0);})();`).replace("w.eval(src.replace","w.document.title='💬 Hospital 1:07:46 | 💬 Traveling | TORN'; w.eval(src.replace");
fs.writeFileSync('qb4run.js',src);
