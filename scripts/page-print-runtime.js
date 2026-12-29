'use strict';
// A page's own window.print() opens KINAN's print preview, the same as Ctrl+P, never the system dialog (owner
// 2026-12-11, item 17). Real Electron, KINAN's own main.js, a throwaway profile, one local http server. Each way a
// page prints itself is tried in a tab, and each must open a new print-preview.html and never reach Chromium's own
// print (Windows' dialog): the top page's button, window.print() as the page loads, an iframe from the same site, a
// script-written about:blank iframe (iframe.contentWindow.print()), a srcdoc iframe, a popup window with an address,
// and an about:blank popup written by its opener (w.document.write(...); w.print()).
// The native hand-off is counted by wrapping webContents.print in main and by the page's «kinan:print-native» reply.
// Run: npm run check:page-print (Linux: xvfb-run -a). The Windows dialog itself is not seen here: on Windows the same
// path is taken, but that was not run on Windows.
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-print-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/printers-win.js').createPrintersWin=()=>({defaultPrinter:async()=>'',capabilities:async()=>({}),status:async()=>({online:true}),forget(){},openPreferences:async()=>false});
// Chromium's own print (the system dialog) as main would start it
const nativeCalls=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=10000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){last=error}await pause(60)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const page=body=>'<!doctype html><html dir="rtl"><meta charset="utf-8"><title>طباعة</title><body>'+body+'</body></html>';
const routes={
 '/top':page('<h1>تقرير</h1><button id="p" onclick="window.print()">اطبع</button>'),
 '/onload':page('<h1>إيصال</h1><script>addEventListener("load",()=>setTimeout(()=>window.print(),50))</script>'),
 '/frame':page('<h1>إطار</h1><iframe id="f" src="/inner"></iframe>'),
 '/inner':page('<p>داخل الإطار</p><button id="p" onclick="window.print()">اطبع الإطار</button>'),
 '/blankframe':page('<h1>إطار فارغ</h1><script>const f=document.createElement("iframe");document.body.append(f);f.contentDocument.write("<p>ملصق للطباعة</p>");f.contentDocument.close();window.go=()=>f.contentWindow.print()</script>'),
 '/srcdoc':page('<h1>srcdoc</h1><iframe id="f" srcdoc="<p>نص للطباعة</p><button id=p onclick=print()>اطبع</button>"></iframe>'),
 '/opener':page('<h1>نافذة</h1><button id="u" onclick="goUrl()">افتح</button> <button id="b" onclick="goBlank()">اكتب واطبع</button><script>window.goUrl=()=>{window.open("/popup","pp","width=500,height=400")};window.goBlank=()=>{const w=window.open("","pb","width=500,height=400");w.document.write("<p>فاتورة مكتوبة</p>");w.document.close();w.print()}</script>'),
 '/popup':page('<p>نافذة منبثقة</p><script>addEventListener("load",()=>setTimeout(()=>print(),50))</script>')};
const server=http.createServer((req,res)=>{const body=routes[req.url.split('?')[0]];res.writeHead(body?200:404,{'Content-Type':'text/html; charset=utf-8'});res.end(body||'')});
require('../electron/main.js');
let win;const js=code=>win.webContents.executeJavaScript(code,true);
const results=[];
(async()=>{
 const deadline=setTimeout(()=>{console.error('FAIL page print: deadline');app.exit(1)},170000);
 await app.whenReady();
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 // count Chromium's own print, started from main (webContents.print) or by a page's native window.print reply
 const wcProto=Object.getPrototypeOf(win.webContents);const realPrint=wcProto.print;
 wcProto.print=function(...a){nativeCalls.push('webContents.print '+this.getURL());void realPrint};
 const realSend=wcProto.send;wcProto.send=function(ch,...a){if(ch==='kinan:print-native')nativeCalls.push('print-native '+this.getURL());return realSend.call(this,ch,...a)};
 const previews=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&/print-preview\.html/.test(w.getURL()));
 const closePreviews=async()=>{for(const p of previews()){try{const o=BrowserWindow.fromWebContents(p);if(o&&o!==win)o.destroy();else p.close()}catch{}}await pause(300)};
 const tabWc=async url=>until('tab '+url,()=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL().startsWith(base+url)),8000);
 const open=async url=>{await js('kinan.newTab('+JSON.stringify(base+url)+').then(id=>kinan.activate(id))');const w=await tabWc(url);await until('loaded '+url,()=>!w.isLoading(),8000);await pause(300);return w};
 const click=async(w,frameSel,sel)=>{ // a real press on an element (in an iframe when frameSel is given)
  const r=await w.executeJavaScript(`(()=>{let x=0,y=0,d=document;${frameSel?`const f=document.querySelector(${JSON.stringify(frameSel)});const fr=f.getBoundingClientRect();x=fr.left;y=fr.top;d=f.contentDocument;`:''}const b=d.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:x+b.left+b.width/2,y:y+b.top+b.height/2}})()`,true);
  for(const type of ['mouseDown','mouseUp'])w.sendInputEvent({type,x:Math.round(r.x),y:Math.round(r.y),button:'left',clickCount:1});
 };
 const gesture=async(w,code)=>{w.focus();await w.executeJavaScript(code,true)}; // executeJavaScript(…,true) is a user gesture
 const cases=[
  ['the page\'s own Print button',async()=>{const w=await open('/top');await click(w,null,'#p')}],
  ['window.print() as the page loads',async()=>{await open('/onload')}],
  ['an iframe from the same site prints itself',async()=>{const w=await open('/frame');await until('inner',()=>w.executeJavaScript('!!document.querySelector("#f").contentDocument?.querySelector("#p")',true),5000);await click(w,'#f','#p')}],
  ['a script-written about:blank iframe (contentWindow.print())',async()=>{const w=await open('/blankframe');await gesture(w,'window.go(),1')}],
  ['a srcdoc iframe prints itself',async()=>{const w=await open('/srcdoc');await until('srcdoc',()=>w.executeJavaScript('!!document.querySelector("#f").contentDocument?.querySelector("#p")',true),5000);await click(w,'#f','#p')}],
  ['a popup window with an address prints on load',async()=>{const w=await open('/opener');await click(w,null,'#u')}],
  ['an about:blank popup written by its opener (w.print())',async()=>{const w=await open('/opener');await click(w,null,'#b')}]];
 for(const [label,run] of cases){
  await closePreviews();const n0=nativeCalls.length;
  let ok=false,why='';
  try{await run();await until('preview',()=>previews().length>0,8000);await pause(400);ok=nativeCalls.length===n0;if(!ok)why='native print as well: '+nativeCalls.slice(n0).join(', ')}
  catch(error){why='wc: '+webContents.getAllWebContents().filter(w=>!w.isDestroyed()).map(w=>w.getURL().slice(0,50)).join(' , ')+' — '+String(error.message||error)+(nativeCalls.length>n0?' — native: '+nativeCalls.slice(n0).join(', '):'')}
  results.push({label,ok,why});console.log((ok?'  ok   ':'  FAIL ')+label+(why?' — '+why:''));
  for(const w of BrowserWindow.getAllWindows())if(w!==win&&!previews().some(p=>BrowserWindow.fromWebContents(p)===w)&&!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html'))try{w.destroy()}catch{}
 }
 await closePreviews();
 const bad=results.filter(r=>!r.ok);
 console.log((bad.length?'FAIL':'PASS')+' page print: '+(results.length-bad.length)+' of '+results.length+' ways a page prints itself open KINAN\'s preview and never the system dialog'+(bad.length?'; failing: '+bad.map(r=>r.label).join(' | '):''));
 clearTimeout(deadline);server.close();app.exit(bad.length?1:0);
})().catch(error=>{console.error('FAIL page print:',error);app.exit(1)});
