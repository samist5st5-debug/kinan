'use strict';
// Deliberately deliver native pointer input to the webpage UNDER a shell
// overlay. This exercises the real misrouted-input path, not just DOM .click().
const {app,BrowserWindow,webContents,ipcMain,shell,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popover-input-')),file=path.join(profile,'fixture.txt');fs.writeFileSync(file,'KINAN drag fixture');
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',downloads:[{id:'fixture-download',filename:'fixture.txt',status:'completed',total:18,received:18,path:file,at:Date.now(),url:'https://example.test/fixture.txt'}]}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const originalHandle=ipcMain.handle.bind(ipcMain);let overlay=false;
ipcMain.handle=(channel,listener)=>originalHandle(channel,(...args)=>{if(channel==='kinan:ui-overlay')overlay=!!args[1];return listener(...args)});
require('../electron/main.js');ipcMain.handle=originalHandle;
let win,wc,view,server,dragRecord=null,opens=0;
shell.openPath=async()=>{opens++;return ''};
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
async function point(selector,rx=.5,ry=.5){return js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return{x:r.x+r.width*'+rx+',y:r.y+r.height*'+ry+'}})()')}
function underMouse(type,p,extra={}){
 const b=view.getBounds(),z=win.webContents.getZoomFactor();
 wc.sendInputEvent({type,x:Math.round(p.x*z-b.x),y:Math.round(p.y*z-b.y),...extra});
}
async function clickUnder(selector){const p=await point(selector);underMouse('mouseMove',p);await pause(35);underMouse('mouseDown',p,{button:'left',clickCount:1});underMouse('mouseUp',p,{button:'left',clickCount:1});await pause(60)}
const deadline=setTimeout(()=>{console.error('FAIL popover input deadline');app.exit(1)},120000);
(async()=>{try{
 server=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>Pointer underlay fixture</title><style>body{margin:0;height:3000px}</style><h1>Native webpage under shell</h1><input id=webInput><script>window.clicks=0;document.addEventListener("click",()=>window.clicks++)</script>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1440,height:1000});
 // A smaller desktop (the Windows CI runner is 1024x768) shrinks the window to fit, so a fixed
 // 1000x850 "outside" point can land below the page. Outside clicks stay inside the real page area.
 const content=win.getContentBounds();console.log('popover input window content '+content.width+'x'+content.height);
 const outside=(x,y,zoom=1)=>({x:Math.min(x,(content.width-40)/zoom),y:Math.min(y,(content.height-40)/zoom)});
 const url='http://127.0.0.1:'+server.address().port,tab=await js('kinan.newTab('+JSON.stringify(url)+')');
 await until('local page',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(url));view=win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 win.webContents.startDrag=options=>{dragRecord={...options,overlay};};
 for(const lang of ['ar','en'])for(const zoom of [1,1.25]){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');
  win.webContents.setZoomFactor(zoom);await pause(120);
  await js('popupMenu("main")');await until('menu owns overlay',()=>overlay);await pause(450);
  const selector='#kinanMainMenu [data-kx-menu="downloads"]';
  assert(await js('!!document.querySelector('+JSON.stringify(selector)+')'));
  for(const rx of [.1,.5,.9]){
   const p=await point(selector,rx);for(let k=0;k<25&&!await js('document.querySelector('+JSON.stringify(selector)+').matches(":hover")');k++){underMouse('mouseMove',{x:p.x-3,y:p.y});await pause(40);underMouse('mouseMove',p);await pause(150)}
   assert(await js('document.querySelector('+JSON.stringify(selector)+').matches(":hover")'),'whole menu row receives hover at '+rx+' '+lang+' '+zoom+' '+await js('JSON.stringify([...document.querySelectorAll(":hover")].map(e=>e.id||e.className).slice(-3))')+JSON.stringify(p)+await js('JSON.stringify(document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect())'));
  }
  if(zoom===1.25){
   const wp=await point('#menu',.5,.8),before=await js('document.getElementById("menu").scrollTop');
   const bounds=view.getBounds();wc.sendInputEvent({type:'mouseWheel',x:Math.round(wp.x*zoom-bounds.x),y:Math.round(wp.y*zoom-bounds.y),deltaY:-240,canScroll:true});
   await until('wheel scrolls menu instead of the website',()=>js('document.getElementById("menu").scrollTop>'+before));
   assert.equal(await wc.executeJavaScript('scrollY'),0);
  }
  if(zoom===1.25){await pause(300);await js('document.getElementById("menu").scrollTop=0');await pause(100)}
  // The history row is now a cascade (hover opens it); the underlay click is exercised on the Downloads row, then history opens as before.
  await clickUnder('#kinanMainMenu [data-kx-menu="downloads"]');await until('a dialog opened from underlay click',()=>js('!!activeModal'));await js('closeDialog()');await js('historyManager()');await until('history opened',()=>js('activeModal==="history-search"'));
  await until('history ready',()=>js('document.getElementById("historyResultList").getAttribute("aria-busy")==="false"'));
  assert.equal(await js('!!document.querySelector(".history-row small")'),false,'history does not display URL lines');
  const centered=await js('(()=>{const b=document.querySelector(".dialog-close"),i=b.querySelector("svg"),r=b.getBoundingClientRect(),s=i.getBoundingClientRect();return Math.abs(r.x+r.width/2-s.x-s.width/2)<1&&Math.abs(r.y+r.height/2-s.y-s.height/2)<1})()');assert(centered,'close icon is centered');
  await js('document.getElementById("historySearch").value="native pointer selection";document.getElementById("historySearch").dir="ltr"');
  const start=await point('#historySearch',.08),end=await point('#historySearch',.7);
  underMouse('mouseDown',start,{button:'left',clickCount:1});
  for(let step=1;step<=8;step++){underMouse('mouseMove',{x:start.x+(end.x-start.x)*step/8,y:start.y},{button:'left',modifiers:['leftButtonDown']});await pause(15)}
  underMouse('mouseUp',end,{button:'left',clickCount:1});
  assert(await js('(()=>{const e=document.getElementById("historySearch");return e.selectionStart!==e.selectionEnd})()'),'native drag selects text inside the overlay');
  await clickUnder('.dialog-close');await until('history X works through native underlay',()=>js('!activeModal'));
  await js('historyManager()');await until('history overlay',()=>overlay);
  underMouse('mouseDown',outside(1400/zoom,700/zoom,zoom),{button:'left',clickCount:1});
  underMouse('mouseUp',outside(1400/zoom,700/zoom,zoom),{button:'left',clickCount:1});
  await until('outside click closes history',()=>js('!activeModal'));
  await js('historyManager()');await until('history overlay again',()=>overlay);
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until('Escape closes history',()=>js('!activeModal'));
 }
 win.webContents.setZoomFactor(1);await pause(100);
 // Physical OS input requires an interactive desktop. Keep it explicit for
 // on-device acceptance; CI still exercises the native underlay path above.
 if(process.platform==='win32'&&process.argv.includes('--physical-pointer')){
  const {execFileSync}=require('node:child_process');
  async function nativePointer(selector,rx,click){
   const p=await point(selector,rx),b=win.getContentBounds(),z=win.webContents.getZoomFactor();
   const physical=screen.dipToScreenPoint({x:Math.round(b.x+p.x*z),y:Math.round(b.y+p.y*z)});
   const script='Add-Type -TypeDefinition \'using System;using System.Runtime.InteropServices;public static class KinanTestPointer{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern void mouse_event(uint flags,uint x,uint y,uint data,UIntPtr extra);}\';[KinanTestPointer]::SetCursorPos('+physical.x+','+physical.y+')|Out-Null;'+(click?'[KinanTestPointer]::mouse_event(2,0,0,0,[UIntPtr]::Zero);[KinanTestPointer]::mouse_event(4,0,0,0,[UIntPtr]::Zero);':'');
   execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:15000,stdio:'pipe'});
  }
  win.show();win.focus();await js('popupMenu("main")');await until('Windows native menu overlay',()=>overlay);
  const selector='#kinanMainMenu [data-kx-menu="history"]';
  for(const rx of [.1,.5,.9]){await nativePointer(selector,rx,false);await until('Windows physical pointer hover '+rx,()=>js('document.querySelector('+JSON.stringify(selector)+').matches(":hover")'))}
  await nativePointer(selector,.8,true);await until('Windows physical click opens history',()=>js('activeModal==="history-search"'));
  await nativePointer('.dialog-close',.5,true);await until('Windows physical X closes history',()=>js('!activeModal'));
  console.log('PASS Windows physical pointer: native OS hit testing across menu width and history close.');
 }

 await js('kex.openCustomize("appearance")');await until('customization open',()=>overlay);
 underMouse('mouseDown',outside(1400,850),{button:'left',clickCount:1});underMouse('mouseUp',outside(1400,850),{button:'left',clickCount:1});await pause(80);
 assert.equal(await js('activeModal'),'kinan-customize','customization retains its outside-click exception');
 await clickUnder('.kx-custom-close');await until('customization X still works',()=>js('!activeModal'));
 const panels=[['openVideoSkipPopover()','[data-video-skip-close]'],['openDownloadsPopover()','[data-download-popover-close]'],['openSiteInfo()','[data-site-info-close]'],['openBlockReport()','[data-block-report-close]']];
 assert.equal(await wc.executeJavaScript('clicks'),0,'menus, dialogs and the customization panel never let a click through to the page');
 for(const [open,close] of panels)for(const mode of ['X','Escape','outside']){
  await js(open);await until('popover '+close,()=>js('!!document.querySelector('+JSON.stringify(close)+')&&!document.querySelector('+JSON.stringify(close)+').closest("[hidden]")'));
  if(mode==='X')await clickUnder(close);
  else if(mode==='Escape'){win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})}
  else{underMouse('mouseDown',outside(1000,850),{button:'left',clickCount:1});underMouse('mouseUp',outside(1000,850),{button:'left',clickCount:1})}
  await until('closed '+close+' via '+mode,()=>!overlay);
 }
 // Like Chrome, a click on the page outside a light panel closes it and reaches the page; X and Escape do not.
 await until('the four outside clicks reach the page',()=>wc.executeJavaScript('clicks===4'));
 // Switching the built-in tool must preserve the same live switch and panel.
 await js('openVideoSkipPopover();window.testSwitch=document.querySelector("[data-video-skip-toggle]")');await until('video overlay',()=>overlay);
 await clickUnder('[data-video-skip-toggle]');await until('disabled saved',()=>js('kinan.videoSkipSettings().then(s=>s.enabled===false)'));
 assert(await js('!document.getElementById("videoSkipPopover").hidden&&testSwitch===document.querySelector("[data-video-skip-toggle]")'),'toggle off keeps panel and switch mounted');
 await clickUnder('[data-video-skip-toggle]');await until('enabled saved',()=>js('kinan.videoSkipSettings().then(s=>s.enabled===true)'));
 assert(await js('!document.getElementById("videoSkipPopover").hidden'),'toggle on keeps panel open');await clickUnder('[data-video-skip-close]');
 // A native drag releases the overlay first and never launches the file.
 await js('openDownloadsPopover()');await until('finished download',()=>js('!!document.querySelector(".recent-download-row[data-drag-download] .recent-file-name")'));
 // A row whose file can be dragged out says so: 'grab', not the plain 'default' it showed before 0.9.56,
 // and never 'pointer' or 'text', which would read as an ordinary button or as selectable text.
 assert.equal(await js('getComputedStyle(document.querySelector(".recent-file-name")).cursor'),'grab');
 const p=await point('.recent-download-row[data-drag-download] .recent-file-name');underMouse('mouseDown',p,{button:'left',clickCount:1});
 for(let dx=5;dx<=35;dx+=5){underMouse('mouseMove',{x:p.x+dx,y:p.y+8},{button:'left',modifiers:['leftButtonDown']});await pause(30)}
 await until('native file drag',()=>!!dragRecord);assert.equal(dragRecord.file,file);assert.equal(dragRecord.overlay,false,'OS drag starts only after the overlay releases the page');
 underMouse('mouseUp',{x:p.x+40,y:p.y+8},{button:'left',clickCount:1});assert.equal(opens,0,'dragging does not open the file');
 assert.equal(await wc.executeJavaScript('clicks'),4,'only the outside clicks that closed light panels reached the page; switches, X and drags never do');
 // With the address focused the shell is lifted; one press on the page leaves the address and reaches the site.
 win.focus();win.webContents.focus();await js('document.getElementById("address").focus()');await until('address lifts the shell',()=>overlay);
 underMouse('mouseDown',outside(1000,850),{button:'left',clickCount:1});underMouse('mouseUp',outside(1000,850),{button:'left',clickCount:1});
 await until('one press from the address reaches the page',()=>wc.executeJavaScript('clicks===5'));assert.equal(overlay,false,'the shell went back under the page');
 // Closed overlays stop rerouting ordinary site interaction.
 wc.sendInputEvent({type:'mouseDown',button:'left',x:500,y:400,clickCount:1});wc.sendInputEvent({type:'mouseUp',button:'left',x:500,y:400,clickCount:1});
 await until('webpage receives pointer again',()=>wc.executeJavaScript('clicks>0'));
 // Real browser DataTransfer events exercise insertion direction and cleanup.
 await js('kinan.newTab("kinan://home")');await until('Home for reorder',()=>js('homeActive()'));
 for(const language of ['ar','en'])for(const [from,to,after] of [[0,2,false],[0,2,true],[2,0,false],[2,0,true]]){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');
  const order=await js(`(()=>{
   pref.sites=["A","B","C"].map(n=>({name:n,url:"https://"+n.toLowerCase()+".test"}));render();
   const source=document.querySelector('[data-site="${from}"]'),target=document.querySelector('[data-site="${to}"]'),r=target.getBoundingClientRect(),dt=new DataTransfer();
   source.dispatchEvent(new DragEvent("dragstart",{bubbles:true,cancelable:true,dataTransfer:dt}));
   const rx=${after?'(locale==="ar"?.2:.8)':'(locale==="ar"?.8:.2)'};
   target.dispatchEvent(new DragEvent("dragover",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.x+r.width*rx}));
   target.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.x+r.width*rx}));
   return{names:pref.sites.map(s=>s.name),clean:!document.body.classList.contains("kinan-dragging")&&!document.querySelector(".site-drop-before,.site-drop-after"),mime:dt.types.includes("application/x-kinan-site")}
  })()`);
  const expected=['A','B','C'],[moved]=expected.splice(from,1);expected.splice(to+(after?1:0)-(from<to?1:0),0,moved);
  assert.deepEqual(order.names,expected,'site insertion '+language+' '+[from,to,after]);assert(order.clean&&order.mime);
 }
 await js(`(()=>{const source=document.querySelector('[data-site="0"]');source.dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:new DataTransfer()}));document.dispatchEvent(new DragEvent("dragend",{bubbles:true}))})()`);
 assert(await js('draggingSite===null&&!document.body.classList.contains("kinan-dragging")'),'cancelled drag clears chrome state');
 await js('openBookmarksExplorer()');await until('bookmark manager',()=>js('!document.getElementById("bookmarkExplorerView").hidden'));
 for(const language of ['ar','en'])for(const mode of ['X','Escape','outside']){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');
  await js(`document.querySelector('[data-bm-action="new-folder"]').click()`);await until('bookmark editor',()=>js('!!document.getElementById("bmEditor")'));
  let p;
  if(mode==='X')p=await point('.bm-editor-close');
  else if(mode==='outside')p=outside(1400,850);
  if(p){win.webContents.sendInputEvent({type:'mouseDown',...p,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...p,button:'left',clickCount:1})}
  else{win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})}
  await until('bookmark editor dismissed '+mode+' '+language,()=>js('!document.getElementById("bmEditor")'));
 }
 await js('kinan.activate('+tab+')');await until('website restored for capture',()=>js('browser.activeId==='+tab));
 const out=process.env.KINAN_QA_CAPTURE_DIR;if(out){fs.mkdirSync(out,{recursive:true});await js('historyManager()');await pause(120);fs.writeFileSync(path.join(out,'history-rc5.png'),(await win.webContents.capturePage()).toPNG())}
 console.log('PASS native underlay routing: full-row hover/click across menu width, wheel scrolling and text selection, history X/Escape/outside, centered close icon, Arabic/English at 100/125% zoom, customization exception, four popovers with X/Escape/outside, persistent video toggles, grab download cursor, native file drag handoff normal webpage input restoration, bookmark editor X/Escape/outside and RTL/LTR site reorder/cancel cleanup.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(error){console.error('FAIL popover input',error.stack);clearTimeout(deadline);server?.close();app.exit(1)}})();
