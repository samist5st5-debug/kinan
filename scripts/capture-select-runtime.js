'use strict';
// The region picker in a real page: drag and release returns exactly that rectangle; a click alone takes nothing;
// Escape and the right button cancel. Also checks the frozen frame. Run with: npx electron scripts/capture-select-runtime.js
const {app,BrowserWindow}=require('electron');
// Never the person's clipboard, and test windows stay off screen.
require('./capture-quiet-env.js');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-select-'));
app.setPath('userData',path.join(temp,'profile'));
const {regionOverlayScript}=require('../electron/capture/capture-overlay.js');
const WORLD=9977;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function serve(){
 return new Promise(resolve=>{const server=http.createServer((request,response)=>{
  response.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  response.end('<!doctype html><html><head><meta charset="utf-8"><title>select</title></head><body style="margin:0;background:#f7f7f5;color:#111;font:16px system-ui">'
   +'<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:0">'+Array.from({length:24},(_,i)=>'<div style="height:120px;background:'+(i%2?'#dfe7f5':'#f3f4f6')+';display:grid;place-items:center">'+i+'</div>').join('')+'</div></body></html>');
 });server.listen(0,'127.0.0.1',()=>resolve(server))});
}
const fire=(type,x,y)=>`(()=>{const root=window.__kinanCaptureRoot,ov=root.firstElementChild;const ev=new MouseEvent(${JSON.stringify(type)},{clientX:${x},clientY:${y},bubbles:true,cancelable:true});(root.elementFromPoint(${x},${y})||ov).dispatchEvent(ev);return true})()`;
(async()=>{try{
 await app.whenReady();
 const server=await serve();
 const win=new BrowserWindow({show:false,width:1000,height:700,webPreferences:{sandbox:true,contextIsolation:true}});
 const wc=win.webContents;
 await wc.loadURL('http://127.0.0.1:'+server.address().port+'/');
 await pause(400);
 const view=await wc.executeJavaScript('({width:innerWidth,height:innerHeight})',true);
 assert.ok(view.width>600&&view.height>300,'the page has a viewport: '+JSON.stringify(view));
 const shot=await wc.capturePage();
 const frame='data:image/jpeg;base64,'+shot.toJPEG(80).toString('base64');
 const run=(code)=>wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}]);

 // --- drag and release takes the area at once --------------------------------------------------------------
 const pending=run(regionOverlayScript({image:frame,width:view.width,height:view.height,hint:'hint'}));
 await pause(250);
 assert.equal(await run("!!document.getElementById('__kinanCaptureOverlay')"),true,'the picker appears');
 assert.equal(await run("(()=>{const i=__kinanCaptureRoot.querySelector('img');return !!i&&i.src.startsWith('data:image/jpeg')})()"),true,'it shows the frozen frame');
 // The page's own scripts share the DOM but must never reach the frozen frame (it can hold cross-origin pixels).
 const reachable="(()=>{const h=document.getElementById('__kinanCaptureOverlay');return !h||!!h.shadowRoot||!!h.querySelector('*')||[...document.images].some(i=>i.src.startsWith('data:image'))})()";
 assert.equal(await wc.executeJavaScript(reachable,true),false,'the page cannot read the frozen frame');
 assert.equal(await run("__kinanCaptureRoot.querySelectorAll('button,canvas').length"),0,'no buttons, handles or loupe');
 // A click without a drag takes nothing and keeps waiting.
 await run(fire('mousedown',120,120));await run(fire('mouseup',120,120));
 assert.equal(await run("!!document.getElementById('__kinanCaptureOverlay')"),true,'a click alone does not capture');
 await run(fire('mousedown',120,120));await run(fire('mousemove',420,320));
 assert.equal(await run("__kinanCaptureRoot.getElementById('__kinanCaptureBox').style.display"),'block','the dragged area is lit');
 await run(fire('mouseup',420,320));
 assert.deepEqual(await pending,{x:120,y:120,width:300,height:200},'releasing returns exactly the dragged rectangle');
 assert.equal(await run("!!document.getElementById('__kinanCaptureOverlay')"),false,'the picker removes itself');

 // --- Escape and the right button cancel -------------------------------------------------------------------
 for(const leave of ["document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))",fire('contextmenu',200,200)]){
  const cancelPending=run(regionOverlayScript({image:frame,width:view.width,height:view.height}));
  await pause(200);
  await run(leave);
  assert.equal(await cancelPending,null,'cancelling returns no selection');
  assert.equal(await run("!!document.getElementById('__kinanCaptureOverlay')"),false,'cancelling removes the picker');
 }
 win.destroy();server.close();
 console.log('PASS region picker: the frozen frame stays out of the page, releasing the drag takes exactly that area, a click alone takes nothing, Escape and the right button cancel.');
 app.exit(0);
}catch(error){console.error('FAIL region picker:',error&&error.stack||error);app.exit(1)}})();
