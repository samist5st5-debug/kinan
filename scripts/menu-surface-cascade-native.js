'use strict';
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-race-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});require('../electron/main.js');
let win,server;const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=18000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(30)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),100000).unref();
const detached=()=>win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true);
const coords=selector=>`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`;
const event=(surface,point,type)=>{const k=surface.webContents.getZoomFactor();surface.webContents.sendInputEvent({type,button:'left',clickCount:1,x:Math.round(point.x*k),y:Math.round(point.y*k)})};
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Fixture</title><style>html,body{background:#28456c}</style><main>Fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.show();win.focus();const url='http://hark.com:'+server.address().port+'/';await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;kinan.newTab('+JSON.stringify(url)+');1');await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(1300);
 await sh('window.fixtureHistoryActions=0;window.addEventListener("click",e=>{if(e.target.closest("[data-kx-menu=history-full]")?.closest(".kx-cascade-items"))fixtureHistoryActions++},true);1');
 for(const lang of ['ar','en']){
  await sh('kinan.setLanguage('+JSON.stringify(lang)+');popupMenu("main");1');
  const popup=await until('main detached',detached);await delay(400);
  await sh('KINAN_SUBMENU.open(document.querySelector("#menu .kx-cascade-trigger"));fixtureHistoryActions=0;1');
  await until('cascade mirrored',()=>popup.webContents.executeJavaScript('!!document.querySelector("#kxSubmenu [data-kx-menu=history-full]")'));await delay(350);
  win.focus();popup.webContents.focus();
  const selector='#kxSubmenu [data-kx-menu=history-full]';
  let pt=await popup.webContents.executeJavaScript(coords(selector));assert(pt);
  event(popup,pt,'mouseDown');await delay(70);
  await sh('(()=>{const oldHistory=document.querySelector("#menu .kx-cascade-items [data-kx-menu=history-full]");oldHistory.replaceWith(oldHistory.cloneNode(true))})();1');
  event(popup,pt,'mouseUp');await delay(250);
  assert.equal(await sh('fixtureHistoryActions'),0,'old source original replaced: stale native click blocked');console.log("STALE_ACTION",await sh('({count:fixtureHistoryActions,modal:activeModal,visible:!!document.getElementById("historyResultList")?.getClientRects().length})'));assert.equal(await sh('!!document.getElementById("historyResultList")?.getClientRects().length'),false);
  await sh('KINAN_SUBMENU.close();KINAN_SUBMENU.open(document.querySelector("#menu .kx-cascade-trigger"));1');await delay(400);
  pt=await popup.webContents.executeJavaScript(coords(selector));assert(pt);
  await sh('document.querySelector("#kxSubmenu [data-kx-menu=history-full]").click();document.querySelector("#menu .kx-cascade-items [data-kx-menu=history-full]").click();1');
  assert.equal(await sh('fixtureHistoryActions'),0);assert.equal(await sh('activeModal'),null);
  event(popup,pt,'mouseDown');event(popup,pt,'mouseUp');
  await until('actual history command',()=>sh('fixtureHistoryActions===1&&!!document.getElementById("historyResultList")?.getClientRects().length'));
  await until('detached closed by actual command',()=>!popup.getVisible());
  event(popup,pt,'mouseUp');await delay(150);assert.equal(await sh('fixtureHistoryActions'),1,'duplicate hidden release no action');
  await sh('closeDialog();1');await delay(200);
  // Keyboard activation of a fresh copied row takes the same guarded route.
  await sh('popupMenu("main");fixtureHistoryActions=0;KINAN_SUBMENU.open(document.querySelector("#menu .kx-cascade-trigger"),true);1');
  await until('keyboard cascade mirror',()=>popup.webContents.executeJavaScript('!!document.querySelector("#kxSubmenu [data-kx-menu=history-full]")'));await delay(350);
  win.focus();popup.webContents.focus();
  popup.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});
  popup.webContents.sendInputEvent({type:'char',keyCode:'\r'});
  popup.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
  await until('keyboard actual history command',()=>sh('fixtureHistoryActions===1&&!!document.getElementById("historyResultList")?.getClientRects().length'));
  await until('keyboard detached closed',()=>!popup.getVisible());await sh('closeDialog();1');await delay(180);
  // Enter on the trigger must only open the submenu, never also select
  // its freshly focused first row; Escape then restores the main menu.
  await sh('popupMenu("main");document.querySelector("#menu .kx-cascade-trigger").focus();fixtureHistoryActions=0;1');
  await until('trigger mirrored focus',async()=>{const key=await sh('KinanMenuSurface.focusKey()');return key&&await popup.webContents.executeJavaScript('window.menuSurfaceFocusKey()')===key});win.focus();popup.webContents.focus();
  popup.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});popup.webContents.sendInputEvent({type:'char',keyCode:'\r'});popup.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
  await until('trigger opens submenu only',()=>sh('!document.getElementById("kxSubmenu").hidden'));await delay(300);assert.equal(await sh('fixtureHistoryActions'),0);assert.equal(await sh('activeModal'),null);
  popup.webContents.focus();popup.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});popup.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until('Escape returns to main',()=>sh('document.getElementById("kxSubmenu").hidden&&!document.getElementById("menu").hidden'));
  // A regular main-menu button uses the same native Enter char path.
  await sh('document.querySelector("#menu [data-kx-menu=downloads]").focus();1');
  await until('main button mirrored focus',async()=>{const key=await sh('KinanMenuSurface.focusKey()');return key&&await popup.webContents.executeJavaScript('window.menuSurfaceFocusKey()')===key});
  win.focus();popup.webContents.focus();
  popup.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});popup.webContents.sendInputEvent({type:'char',keyCode:'\r'});popup.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
  await until('actual ordinary button opens downloads',()=>sh('activeModal==="download-manager"&&!!document.getElementById("downloadManagerList")?.getClientRects().length'));
  await until('ordinary button menu detached closed',()=>!popup.getVisible());await sh('closeDialog();1');await delay(180);
  console.log('PASS '+lang+' native cascade click+Enter exact history originals once; stale replacement, direct/synthetic and duplicate rejected; trigger opens only, Escape returns, ordinary main Enter opens downloads');
 }
 finish();
})().catch(finish);