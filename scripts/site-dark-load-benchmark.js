'use strict';
// What dark mode costs on a medium page: the same local page loaded with the site engine off and on, alternating.
// «load» is loadURL() resolving (the page's load event); «dark» is the moment the library reports the page darkened.
// Run with: npx electron scripts/site-dark-load-benchmark.js
const {app,BrowserWindow}=require('electron');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-darkbench-')));
const {createSiteDark}=require('../electron/site-dark.js');
const RUNS=15;
// About 3,000 elements, 400 style rules in an external sheet, text, links, tables and 40 images.
const css=Array.from({length:400},(_,i)=>`.c${i}{color:hsl(${i%360} 40% 25%);background:hsl(${(i*7)%360} 50% 96%);border:1px solid hsl(${i%360} 20% 80%);padding:2px 4px}`).join('\n');
const card=i=>`<article class="c${i%400}"><h2 class="c${(i+1)%400}">Section ${i}</h2><p class="c${(i+2)%400}">A paragraph of ordinary reading text with a <a class="c${(i+3)%400}" href="#">link</a> and <b>bold</b> words.</p><table><tr><td class="c${(i+4)%400}">one</td><td>two</td></tr></table>${i%8===0?'<img alt="" width="40" height="40" src="/p.gif">':''}</article>`;
const html='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/s.css"><body style="background:#fff;color:#111">'+Array.from({length:320},(_,i)=>card(i)).join('');
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const median=list=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)];
(async()=>{try{
 await app.whenReady();
 const server=http.createServer((q,s)=>{const u=q.url.split('?')[0];const [type,body]=u==='/s.css'?['text/css',css]:u==='/p.gif'?['image/gif',gif]:['text/html; charset=utf-8',html];s.writeHead(200,{'content-type':type,'cache-control':'no-store'});s.end(body)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port+'/?';
 async function once(mode){
  const engine=createSiteDark({getStore:()=>({siteDark:{mode,sites:{}}}),persistSoon(){},notifyAll(){},themeDark:()=>false});
  const win=new BrowserWindow({show:false,width:1200,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  engine.attach(win.webContents,{isPrivate:false});
  const start=performance.now();
  await win.webContents.loadURL(base+Math.random());
  const load=performance.now()-start;
  let dark=null;
  if(mode==='always'){
   for(;;){
    if(await win.webContents.executeJavaScript("(()=>{const m=getComputedStyle(document.body).backgroundColor.match(/\\d+/g);return !!document.querySelector('style.darkreader')&&Number(m[0])<80})()",true))break;
    if(performance.now()-start>20000)throw Error('never darkened');
    await delay(4);
   }
   dark=performance.now()-start;
  }
  engine.dispose();win.destroy();await delay(150);
  return{load,dark};
 }
 await once('never');await once('always'); // warm-up, not counted
 const off=[],on=[],dark=[];
 for(let n=0;n<RUNS;n++){off.push((await once('never')).load);const r=await once('always');on.push(r.load);dark.push(r.dark)}
 const result={electron:process.versions.electron,runs:RUNS,loadOffMs:Math.round(median(off)),loadOnMs:Math.round(median(on)),darkReadyMs:Math.round(median(dark)),addedLoadMs:Math.round(median(on)-median(off)),darkRangeMs:[Math.round(Math.min(...dark)),Math.round(Math.max(...dark))]};
 console.log('RESULT '+JSON.stringify(result));
 server.close();app.exit(0);
}catch(error){console.error('FAIL benchmark:',error&&error.message||error);app.exit(1)}})();
app.on('window-all-closed',()=>{});
