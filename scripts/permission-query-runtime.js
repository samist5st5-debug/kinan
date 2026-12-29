'use strict';
// Real Electron tabs, isolated temporary profile, synthetic pages only (hark/permissions).
// navigator.permissions.query must read "prompt" while no answer is saved, "denied" when blocked, "granted" when
// allowed, in the page and in its embedded frames; Hark keeps reading "denied". Not a Windows acceptance test.
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-permission-query-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP *.fixture.test ~NOTFOUND, MAP app.hark.com ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'en',sitePermissions:{
 'https://blocked.fixture.test':{geolocation:'block',media:'block',notifications:'block'},
 'https://allowed.fixture.test':{geolocation:'allow',notifications:'allow'}}}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));let win;
const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout '+label)}
const deadline=setTimeout(()=>{console.error('FAIL permission query runtime deadline');app.exit(1)},90000);
const page=request=>{
 const url=new URL(request.url);let body='<h1>'+url.hostname+'</h1>';
 if(url.pathname==='/'&&url.hostname==='site.fixture.test')body+='<iframe src="/frame"></iframe><iframe src="https://other.fixture.test/frame"></iframe><iframe allow="geolocation; camera; microphone" src="https://delegated.fixture.test/frame"></iframe>';
 return new Response('<!doctype html><meta charset=utf-8><title>'+url.hostname+'</title>'+body,{headers:{'content-type':'text/html; charset=utf-8'}});
};
const NAMES=['geolocation','notifications','camera','microphone','clipboard-read','midi'];
const query='Promise.all('+JSON.stringify(NAMES)+'.map(async name=>{try{return [name,(await navigator.permissions.query({name})).state]}catch(e){return [name,"error"]}})).then(Object.fromEntries)';
const tabOf=url=>webContents.getAllWebContents().find(w=>w.getURL()===url);
async function open(url){
 const id=await js('kinan.newTab('+JSON.stringify(url)+')');await js('kinan.activate('+id+')');
 await until('loaded '+url,()=>{const w=tabOf(url);return w&&!w.isLoading()});return tabOf(url);
}
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',page);await session.fromPartition('persist:hark').protocol.handle('https',page);
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 const site=await open('https://site.fixture.test/');
 const top=await site.executeJavaScript(query);
 assert.deepEqual(top,{geolocation:'prompt',notifications:'prompt',camera:'prompt',microphone:'prompt','clipboard-read':'prompt',midi:'denied'},'normal site with nothing saved: '+JSON.stringify(top));
 // The status object keeps working: state is a getter, onchange is still the page's, instanceof holds.
 assert.deepEqual(await site.executeJavaScript('navigator.permissions.query({name:"geolocation"}).then(s=>[s instanceof PermissionStatus,typeof s.onchange,s.state,Object.prototype.toString.call(s)])'),[true,'object','prompt','[object PermissionStatus]']);
 assert.equal(await site.executeJavaScript('navigator.permissions.query({name:"nope"}).then(()=>"resolved",e=>e.name)'),'TypeError','invalid names still reject like Chromium');
 await until('frames',()=>site.mainFrame.framesInSubtree.length>=4);
 const frame=host=>site.mainFrame.framesInSubtree.find(f=>f!==site.mainFrame&&new URL(f.url).hostname===host);
 const same=await frame('site.fixture.test').executeJavaScript(query);
 assert.equal(same.geolocation,'prompt','same-origin frame: '+JSON.stringify(same));assert.equal(same.notifications,'prompt');
 const other=await frame('other.fixture.test').executeJavaScript(query);
 assert.equal(other.geolocation,'denied','cross-origin frame without allow= keeps Chromium denied: '+JSON.stringify(other));
 assert.equal(other.camera,'denied');assert.equal(other.notifications,'denied','notifications are never offered to a cross-origin frame');
 const delegated=await frame('delegated.fixture.test').executeJavaScript(query);
 assert.equal(delegated.geolocation,'prompt','cross-origin frame with allow=geolocation: '+JSON.stringify(delegated));assert.equal(delegated.camera,'prompt');
 const blocked=await (await open('https://blocked.fixture.test/')).executeJavaScript(query);
 assert.deepEqual([blocked.geolocation,blocked.camera,blocked.microphone,blocked.notifications,blocked['clipboard-read']],['denied','denied','denied','denied','prompt'],'saved blocks: '+JSON.stringify(blocked));
 const allowed=await (await open('https://allowed.fixture.test/')).executeJavaScript(query);
 assert.deepEqual([allowed.geolocation,allowed.notifications,allowed.camera],['granted','granted','prompt'],'saved allows: '+JSON.stringify(allowed));
 // The website still has no bridge, and the page world never sees KINAN's helper.
 assert.deepEqual(await site.executeJavaScript('({node:typeof require,bridge:typeof kinan,ipc:typeof ipcRenderer})'),{node:'undefined',bridge:'undefined',ipc:'undefined'});
 assert.equal(site.getLastWebPreferences().sandbox,true);assert.equal(site.getLastWebPreferences().contextIsolation,true);
 // Hark keeps its answer: denied.
 await js('kinan.harkToggle()');let hark;await until('Hark ready',()=>{hark=tabOf('https://app.hark.com/');return hark&&!hark.isLoading()});
 const harkStates=await hark.executeJavaScript(query);
 assert(Object.values(harkStates).every(s=>s==='denied'),'Hark unchanged: '+JSON.stringify(harkStates));
 console.log('PASS permission query Electron runtime: page and allowed frames read prompt until answered, blocked reads denied, allowed reads granted, cross-origin frames without policy stay denied, Hark stays denied.');
 clearTimeout(deadline);await pause(100);app.exit(0);
}catch(error){console.error('FAIL permission query runtime',error);app.exit(1)}})();
