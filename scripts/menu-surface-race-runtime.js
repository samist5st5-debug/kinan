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
 const row=id=>({id,filename:id+'.txt',status:'completed',scan:'clean',received:100,total:100});
 const a=row('fixture-A'),b=row('fixture-B');
 await sh('window.fixtureActions=[];window.addEventListener("click",e=>{const n=e.target.closest("[data-recent-download=remove]");if(n){fixtureActions.push(n.dataset.id);e.preventDefault();e.stopImmediatePropagation()}},true);browser.downloads='+JSON.stringify([a,b])+';openDownloadsPopover();1');
 const popup=await until('detached',detached);await delay(500);const p=await popup.webContents.executeJavaScript(coords('[data-recent-download=remove][data-id=fixture-A]'));assert(p);
 win.focus();popup.webContents.focus();event(popup,p,'mouseDown');await delay(100);
 await sh('browser.downloads='+JSON.stringify([b,a])+';drawRecentDownloads();1');
 await until('new visual revision',()=>popup.webContents.executeJavaScript('document.querySelector("[data-dl-row]")?.dataset.dlRow==="fixture-B"'));
 event(popup,p,'mouseUp');await delay(200);assert.deepEqual(await sh('fixtureActions'),[],'stale down/up must not act on new B or old A');
 const fresh=await popup.webContents.executeJavaScript(coords('[data-recent-download=remove][data-id=fixture-B]'));
 event(popup,fresh,'mouseDown');event(popup,fresh,'mouseUp');await until('fresh legitimate click',async()=>JSON.stringify(await sh('fixtureActions'))===JSON.stringify(['fixture-B']));
 console.log('PASS replaced row between actual native down/up dropped; new legitimate B action delivered exactly once');
 event(popup,fresh,'mouseUp');await delay(100);assert.deepEqual(await sh('fixtureActions'),['fixture-B'],'duplicate up has no action');
 // Owned neutral window takes focus; no desktop/screen input is used.
 event(popup,fresh,'mouseDown');await delay(60);const neutral=new BrowserWindow({width:300,height:200,show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await neutral.loadURL('about:blank');neutral.show();neutral.focus();await until('owner blurred',()=>!win.isFocused());
 neutral.close();win.focus();popup.webContents.focus();event(popup,fresh,'mouseUp');await delay(180);
 assert.deepEqual(await sh('fixtureActions'),['fixture-B'],'blur invalidates pending pointer; duplicate release cannot act');
 console.log('PASS duplicate release and owner-window blur invalidate stale press');
 // Switch owner tab while a down is pending. The old menu must park and never act in the new tab.
 event(popup,fresh,'mouseDown');await delay(60);
 await sh('kinan.newTab('+JSON.stringify(url+'next')+');1');await until('new owner',()=>!popup.getVisible());
 event(popup,fresh,'mouseUp');await delay(150);assert.deepEqual(await sh('fixtureActions'),['fixture-B']);assert.equal(await sh('document.getElementById("downloadsPopover").hidden'),true);
 console.log('PASS tab switch invalidates old menu and pending pointer');
 // Opening a modal must supersede the detached menu, without the old view on top.
 await sh('popupMenu("main");1');await until('menu visible',detached);
 await sh('kex.openSettings("profile");1');await until('higher surface wins',()=>!popup.getVisible());
 console.log('PASS higher settings surface hides detached menu');
 finish();
})().catch(finish);
