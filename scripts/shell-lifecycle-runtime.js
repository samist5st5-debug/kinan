'use strict';
// Actual Electron/IPC/DOM lifecycle with local webpages and an injected VPN
// fixture. No account, installed profile or real VPN service is touched.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {app,BrowserWindow,ipcMain}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-shell-lifecycle-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
// With a built engine in build/vpn the in-browser VPN is the default provider and would bypass the WARP fixture below.
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({vpnSelection:'warp'}));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
let vpnStatus='disconnected',pendingAction=null,tunnelReachable=true,commands=[];
const warp=require('../electron/vpn/cloudflare-warp');
warp.createCloudflareWarpBridge=()=>({
 installed:()=>true,
 status:async()=>({supported:true,installed:true,status:vpnStatus,verified:vpnStatus==='connected'}),
 change:async action=>{
  commands.push(action);
  if(action==='connect')await new Promise(resolve=>{pendingAction=resolve});
  else if(tunnelReachable)await new Promise(resolve=>{pendingAction=resolve});
  vpnStatus=action==='connect'?'connected':'disconnected';
  return {ok:true,state:{status:vpnStatus,verified:vpnStatus==='connected'}};
 }
});
warp.verifyBrowserTunnel=async()=>tunnelReachable;
// A panel raises the transparent shell view above the live page (which stays attached and keeps its size).
const shellView=()=>win.contentView.children.find(v=>v.webContents===win.webContents);
const covered=view=>win.contentView.children.includes(view)&&win.contentView.children.at(-1)===shellView();
const shown=view=>win.contentView.children.includes(view)&&!covered(view);
const overlayCalls=[],handle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>handle(channel,async(...args)=>{
 if(channel==='kinan:ui-overlay')overlayCalls.push(args[1]);
 return listener(...args);
});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main');ipcMain.handle=handle;
let win,server;const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const js=async code=>{
 try{return await win.webContents.executeJavaScript(code,true)}
 catch(error){throw Error('Shell fixture failed at '+code+': '+error.message)}
};
async function until(label,fn){for(let i=0;i<200;i++){if(await fn())return;await wait(50)}throw Error('Timeout: '+label)}
const ui=code=>until(code,()=>js(code));
const deadline=setTimeout(()=>finish(Error('Shell lifecycle timed out')),90000);
function finish(error){clearTimeout(deadline);server?.close();if(error)console.error(error.stack);else console.log('PASS actual Electron shell: X/backdrop/Escape, overlay coalescing and native reattachment, late snapshots, navigation/fullscreen cleanup, layer hit-testing, sidebar page state and VPN OFF/Connecting/ON/Disconnecting/OFF, duplicate-click lock and Chromium-failure rollback (injected VPN fixture, no live tunnel).');app.exit(error?1:0)}
(async()=>{try{
 await app.whenReady();await until('window',()=>{win=BrowserWindow.getAllWindows()[0];return !!win});
 win.setBounds({x:0,y:0,width:1440,height:1000});await ui('typeof kex!=="undefined" && !!browser.tabs.length');
 server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local lifecycle fixture</title><input><a href="/next">Next</a>')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 for(const language of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');await ui('document.documentElement.lang==='+JSON.stringify(language));
  for(const theme of ['soft','midnight']){
   await js('pref.theme='+JSON.stringify(theme)+';pref.sidebarVisible=true;applyTheme();kex.sync();render()');
   // Focus restoration from X must not pin a pointer-operated sidebar open.
   await js('kex.openCustomize("sidebar")');await ui('activeModal==="kinan-customize"');
   assert(await js('(()=>{const b=document.querySelector(".kx-studio-head .kx-custom-close"),r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(".kx-custom-close")===b})()'),'X is above the backdrop and clickable');
   await js('document.querySelector(".shade").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
   await ui('!activeModal && !document.querySelector(".shade")');
   await js('kex.openCustomize("sidebar")');await ui('activeModal==="kinan-customize"');
   await js('document.querySelector(".kx-studio-head .kx-custom-close").click()');await ui('!activeModal && !document.querySelector(".shade")');
   assert(await js('!document.getElementById("quickSidebar").inert'));
  }
  await js('kinan.navigate(browser.activeId,'+JSON.stringify(url)+')');
  await ui('current()?.url.startsWith("http://127.0.0.1:") && !current().loading');
  const view=win.contentView.children.find(v=>v.webContents&&v.webContents!==win.webContents);
  assert(view,'Local webpage has a native view');
  assert(await js('!document.getElementById("quickSidebar").hidden && document.body.classList.contains("kx-sidebar-on")'));
  await js('kex.appearance()');assert(await js('document.body.classList.contains("kx-sidebar-on")'),'Theme refresh preserves enabled sidebar on websites');
  if(language==='ar'){
   // A minimized window reports 0x0: the page and the shell keep their size, and the page is not laid out again.
   const before={page:view.getBounds(),shell:shellView().getBounds(),width:await view.webContents.executeJavaScript('innerWidth')};
   win.minimize();await wait(700);
   assert.deepEqual(view.getBounds(),before.page,'Minimizing must not squash the page');
   assert.deepEqual(shellView().getBounds(),before.shell,'Minimizing must not squash the shell');
   win.restore();await wait(700);
   assert.equal(await view.webContents.executeJavaScript('innerWidth'),before.width,'The page is not laid out again after restore');
  }
  await js('openDownloadsPopover()');await until('shell goes above the live webpage',()=>covered(view));
  await js('document.getElementById("downloadsPopover").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
  assert(await js('!document.getElementById("downloadsPopover").hidden'),'A click inside the downloads popover keeps it open');
  await js('document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
  await until('native webpage restored by an outside click',()=>shown(view));
  assert(await js('document.getElementById("downloadsPopover").hidden'),'A click anywhere outside closes the downloads popover');
  await js('openDownloadsPopover()');await until('shell above the page again',()=>covered(view));
  await js('document.querySelector("[data-download-popover-close]").click()');
  await until('native webpage restored by X',()=>shown(view));
  const start=overlayCalls.length;
  await js('popupMenu("main");showDialog("<input>","lifecycle-fixture")');
  await until('modal covers webpage',()=>covered(view));
  assert.deepEqual(overlayCalls.slice(start),[true],'A menu-to-modal transition requests one overlay');
  await js('document.querySelector("[data-close-dialog]").click()');await until('X restores website',()=>shown(view));
  await js('showTabContext(browser.activeId,200,50);openDownloadsPopover();closeDownloadsPopover()');
  await until('all transient panels closed',()=>shown(view));
  // A close path must include every other surface in its overlay calculation.
  await js('popupMenu("main");document.getElementById("tabContext").hidden=false;overlay();hideMenu()');
  await until('remaining context menu owns overlay',()=>covered(view));
  await js('closeTabContext()');await until('last surface restores website',()=>shown(view));
  await js('showDialog("<input>","lifecycle-fixture");closeDialog()');
  await wait(150);assert(shown(view),'A late overlay request cannot cover the page after immediate X');
  await js('openDownloadsPopover()');
  win.webContents.send('kinan:website-fullscreen',true);
  await ui('document.body.classList.contains("website-fullscreen") && document.getElementById("downloadsPopover").hidden');
  win.webContents.send('kinan:website-fullscreen',false);
  await ui('!document.body.classList.contains("website-fullscreen")');
  await js('openDownloadsPopover();kinan.home()');
  await ui('current()?.url==="kinan://home" && document.getElementById("downloadsPopover").hidden');
  await js('showDialog("<input>","lifecycle-fixture");document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');await ui('!activeModal');
 }
 // Real main-process encrypted-toggle handler, with only the OS provider injected.
 await js('toolbarWarpCheckedAt=0;refreshWarpToolbar(true)');
 assert(await js('document.getElementById("vpn").classList.contains("is-disconnected")'));
 await js('document.getElementById("vpn").click()');await ui('document.getElementById("vpn").classList.contains("is-connecting")');
 assert(await js('document.getElementById("vpn").disabled && document.getElementById("vpn").getAttribute("aria-busy")==="true"'));
 await js('toggleWarpToolbar();document.getElementById("vpn").click()');assert.deepEqual(commands,['connect']);
 pendingAction();pendingAction=null;await ui('document.getElementById("vpn").classList.contains("is-connected") && !document.getElementById("vpn").disabled');
 await js('document.getElementById("vpn").click()');await ui('document.getElementById("vpn").classList.contains("is-disconnecting")');
 assert.match(await js('document.getElementById("vpn").title'),/Disconnecting/);
 await until('disconnect reached provider',()=>!!pendingAction);pendingAction();pendingAction=null;
 await ui('document.getElementById("vpn").classList.contains("is-disconnected") && !document.getElementById("vpn").disabled');
 tunnelReachable=false;
 await js('document.getElementById("vpn").click()');await until('failed connection fixture pending',()=>!!pendingAction);pendingAction();pendingAction=null;
 await ui('!document.getElementById("vpn").disabled && document.getElementById("vpn").classList.contains("is-disconnected")');
 assert.deepEqual(commands,['connect','disconnect','connect','disconnect'],'Unreachable Chromium session rolls WARP back');
 finish();
 }catch(error){finish(error)}})();
