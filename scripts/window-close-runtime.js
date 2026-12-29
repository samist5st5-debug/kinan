'use strict';
// Local-only Electron fixture. No real credentials or external sites.
// Run: electron scripts/window-close-runtime.js   (npm run check:window-close)
// A sign-in that ends on a page calling window.close() (hark.com's «You're signed in» page does it unconditionally)
// used to destroy the tab's page in Electron (Electron lets every script close its page), leave a grey empty tab and
// show «حدث خطأ غير متوقع في كنان» once KINAN touched the dead page. KINAN now follows Chrome's rule:
//  - a tab with history (the person navigated or signed in through several pages) ignores window.close(): it stays;
//  - a tab with one entry or one opened by a script (window.open) closes cleanly, like Chrome;
//  - no uncaught error, no «unexpected error» box.
const {app,BrowserWindow,webContents,dialog}=require('electron');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-window-close-'));
app.setPath('userData',directory);
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// Every box KINAN raises is recorded instead of shown (the «unexpected error» box among them).
const boxes=[];
dialog.showMessageBox=async(...args)=>{const o=args.find(a=>a&&typeof a==='object'&&'message' in a)||{};boxes.push(String(o.message||''));return {response:1,checkboxChecked:false}};
const uncaught=[];process.prependListener('uncaughtException',e=>uncaught.push(String(e?.stack||e)));
require('../electron/main.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(test,label,timeout=10000){
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){let value;try{value=await test()}catch{}if(value)return value;await wait(50)}
 throw Error('Timed out: '+label);
}
let server,failed=false;
(async()=>{try{
 await app.whenReady();
 const win=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')),'shell');
 const js=code=>win.webContents.executeJavaScript(code,true),state=()=>js('kinan.state()');
 await until(()=>js('typeof kinan!=="undefined"'),'bridge');
 const signedIn='<!doctype html><title>Signed in</title><h1>You\'re signed in</h1><script>window.close()</script>';
 server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');
  if(u.pathname==='/start'){res.writeHead(200,{'content-type':'text/html'});res.end('<title>Start</title><a id=go href="/auth">Sign in</a>');return}
  if(u.pathname==='/auth'){res.writeHead(302,{location:'/return?result=signed_in'});res.end();return}
  if(u.pathname==='/return'){res.writeHead(200,{'content-type':'text/html'});res.end(signedIn);return}
  if(u.pathname==='/opener'){res.writeHead(200,{'content-type':'text/html'});res.end('<title>Opener</title><button id=b onclick="window.open(\'/return\',\'_blank\',\'popup\')">x</button>');return}
  res.writeHead(404);res.end();
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 const tabCount=async()=>(await state()).tabs.length;

 // 1) The Hark case: a tab with history (start page, then the sign-in) lands on a page that calls window.close().
 const before=await tabCount();
 await js('kinan.newTab('+JSON.stringify(base+'/start')+')');
 const page=await until(()=>webContents.getAllWebContents().find(w=>w.getURL()===base+'/start'),'start page');
 await until(()=>page.executeJavaScript('!!document.getElementById("go")'),'start ready');
 await page.executeJavaScript('location.href="/auth"');
 await until(()=>!page.isDestroyed()&&page.getURL().includes('/return'),'return page');
 await wait(1200);
 assert.equal(page.isDestroyed(),false,'a tab with history ignores window.close() (Chrome), its page stays alive');
 assert.equal(await page.executeJavaScript('document.querySelector("h1").textContent'),'You\'re signed in','the signed-in page stays visible');
 assert.equal(await tabCount(),before+1,'the tab stays');
 console.log('ok   window.close() on a tab with history: tab and page stay');

 // 2) A tab whose only page calls window.close(): closes cleanly, like Chrome.
 await js('kinan.newTab('+JSON.stringify(base+'/return?single=1')+')');
 await until(async()=>(await tabCount())===before+1&&!webContents.getAllWebContents().some(w=>!w.isDestroyed()&&w.getURL().includes('single=1')),'single-entry tab closed',8000);
 console.log('ok   window.close() on a one-page tab: the tab closes cleanly');

 // 3) A window the page opened itself (window.open) closes with window.close().
 await js('kinan.newTab('+JSON.stringify(base+'/opener')+')');
 const opener=await until(()=>webContents.getAllWebContents().find(w=>w.getURL()===base+'/opener'),'opener');
 await until(()=>opener.executeJavaScript('!!document.getElementById("b")'),'opener ready');
 const pt=await opener.executeJavaScript('(()=>{const r=document.getElementById("b").getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
 opener.focus();opener.sendInputEvent({type:'mouseDown',...pt,button:'left',clickCount:1});opener.sendInputEvent({type:'mouseUp',...pt,button:'left',clickCount:1});
 await wait(2500);
 assert(!webContents.getAllWebContents().some(w=>!w.isDestroyed()&&w.getURL()===base+'/return'),'the script-opened window closed');
 console.log('ok   window.close() in a window opened by window.open: closes');

 await wait(500);
 assert.deepEqual(uncaught,[],'no uncaught error in the main process');
 assert(!boxes.some(m=>/unexpected error|خطأ غير متوقع/.test(m)),'no «unexpected error» box: '+JSON.stringify(boxes));
 console.log('ok   no uncaught error and no «unexpected error» box');
 console.log('PASS window-close-runtime');
}catch(error){failed=true;console.error('FAIL',error?.stack||error);console.error('uncaught:',uncaught.join('\n---\n'));console.error('boxes:',JSON.stringify(boxes))}
finally{try{server?.close()}catch{}app.exit(failed?1:0)}})();
