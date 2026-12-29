'use strict';
// Actual Electron, IPC and isolated preload with synthetic HTTPS fixtures.
// No live YouTube account, Windows native service or VPN is exercised.
const electron=require('electron'),{app,BrowserWindow,session,webContents}=electron;
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module'),assert=require('node:assert/strict');
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-services-runtime-'));
app.setPath('userData',temporary);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const A='abcdefghijk',B='lmnopqrstuv',channel='UC'+'b'.repeat(22),transfers=[];
let manager,service,registrations=0;
const registry=require('../electron/service-registry.js'),register=registry.registerSponsorBlock;
registry.registerSponsorBlock=(value,options)=>{manager=value;registrations++;service=register(value,options);return service};
require('../electron/service-fetch.js').createServiceFetch=()=>async(url,options)=>{
 if(!String(url).startsWith('https://sponsor.ajay.app/'))return new Response('{}',{status:503});
 return new Promise(resolve=>transfers.push({url,signal:options.signal,resolve:()=>resolve(new Response('[]',{status:200}))}));
};
const instrumented=path.join(temporary,'instrumented-page-preload.js');
const probe=`
globalThis.__kinanLifecycleProbe={intervals:new Set(),listeners:[]};
(()=>{const p=globalThis.__kinanLifecycleProbe,nativeInterval=setInterval,nativeClear=clearInterval;
 globalThis.setInterval=function(fn,...args){const id=nativeInterval(fn,...args);if(fn?.name==='rescan')p.intervals.add(id);return id};
 globalThis.clearInterval=function(id){p.intervals.delete(id);return nativeClear(id)};
 const add=EventTarget.prototype.addEventListener,remove=EventTarget.prototype.removeEventListener,names=new Set(['seekIfNeeded','markerPositions','onMetadata','rescan','onOnline','onNavigate']);
 const capture=value=>typeof value==='boolean'?value:!!value?.capture;
 EventTarget.prototype.addEventListener=function(type,fn,options){if(names.has(fn?.name)&&!p.listeners.some(x=>x.target===this&&x.type===type&&x.fn===fn&&x.capture===capture(options)))p.listeners.push({target:this,type,fn,capture:capture(options)});return add.call(this,type,fn,options)};
 EventTarget.prototype.removeEventListener=function(type,fn,options){p.listeners=p.listeners.filter(x=>!(x.target===this&&x.type===type&&x.fn===fn&&x.capture===capture(options)));return remove.call(this,type,fn,options)};
})();
`;
fs.writeFileSync(instrumented,probe+fs.readFileSync(path.join(__dirname,'../electron/page-preload.js'),'utf8'));
const NativeView=electron.WebContentsView;
class InstrumentedView extends NativeView{constructor(options){if(options?.webPreferences?.preload?.endsWith('page-preload.js'))options={...options,webPreferences:{...options.webPreferences,preload:instrumented}};super(options)}}
const facade=Object.create(electron);Object.defineProperty(facade,'WebContentsView',{value:InstrumentedView});
const originalLoad=Module._load,mainPath=path.resolve(__dirname,'../electron/main.js');
Module._load=function(request,parent,...args){if(request==='electron'&&parent?.filename===mainPath)return facade;return originalLoad.call(this,request,parent,...args)};
require(mainPath);Module._load=originalLoad;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
const inspect=wc=>wc.executeJavaScriptInIsolatedWorld(999,[{code:'({intervals:__kinanLifecycleProbe.intervals.size,listeners:__kinanLifecycleProbe.listeners.length})'}]);
async function until(label,test,timeout=12000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(30)}throw Error('Timeout '+label)}
async function ready(win){await until('window ready',()=>!win.isDestroyed()&&js(win,'typeof browser!=="undefined"&&!!browser.activeId'))}
const fixture=()=>new Response('<!doctype html><meta charset=utf-8><meta itemprop="channelId" content="'+channel+'"><title>Lifecycle fixture</title><div id="movie_player"><video class="html5-main-video"></video><div class="ytp-progress-bar-container"></div></div>',{headers:{'content-type':'text/html; charset=utf-8'}});
const deadline=setTimeout(()=>{console.error('FAIL service lifecycle runtime deadline');app.exit(1)},90000);
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',fixture);
 // The first start compiles the bundled filter lists; slower CI disks can take well over the 12s default.
 let first;await until('first shell',()=>{first=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return first},30000);await ready(first);first.setBounds({x:0,y:0,width:1440,height:1000});
 const firstTab=await js(first,'kinan.newTab("https://www.youtube.com/watch?v='+A+'")');let pageOne;
 await until('first request',()=>{pageOne=webContents.getAllWebContents().find(w=>w.getURL().includes('watch?v='+A));return pageOne&&transfers.length===1&&service.diagnostics().tabs===1});
 await until('first player resources',async()=>{const p=await inspect(pageOne);return p.intervals===1&&p.listeners>=4});const initial=await inspect(pageOne);
 assert.equal(registrations,1);
 await js(first,'pref.toolbarItems=pref.toolbarItems.filter(id=>id!=="videoSkip");applyToolbarItems()');
 assert(await js(first,'toolbarNodes().videoSkip.hidden'));assert(!transfers[0].signal.aborted);assert.equal((await inspect(pageOne)).intervals,1);assert.equal(manager.getState('kinan.video-skip').state,'ready');
 await js(first,'kinan.newWindow()');let second;await until('second shell',()=>{second=BrowserWindow.getAllWindows().find(w=>w.id!==first.id&&w.webContents.getURL().endsWith('/ui/index.html'));return second});await ready(second);
 await js(second,'kinan.newTab("https://www.youtube.com/watch?v='+A+'")');let pageTwo;
 await until('shared second request',()=>{pageTwo=webContents.getAllWebContents().find(w=>w.id!==pageOne.id&&w.getURL().includes('watch?v='+A));return pageTwo&&service.diagnostics().tabs===2});assert.equal(transfers.length,1);
 await js(first,'kinan.closeTab('+firstTab+')');await until('first closed',()=>pageOne.isDestroyed());assert(!transfers[0].signal.aborted);transfers[0].resolve();
 await until('second result',()=>js(second,'kinan.videoSkipCurrent().then(s=>s.status==="empty")'));
 await pageTwo.executeJavaScript('history.pushState({},"","/watch?v='+B+'");window.dispatchEvent(new Event("yt-navigate-finish"))');
 await until('next video request',()=>transfers.length===2);
 await js(second,'kinan.videoSkipSet({enabled:false})');assert(transfers[1].signal.aborted);
 await until('disabled resources gone',async()=>{const p=await inspect(pageTwo);return p.intervals===0&&p.listeners===0});assert.equal(service.diagnostics().tabs,0);assert.equal(service.diagnostics().pending,0);assert.equal(service.diagnostics().timers,0);
 transfers[1].resolve();await pause(100);assert.equal(await js(second,'kinan.videoSkipCurrent().then(s=>s.status)'), 'disabled');assert.equal(transfers.length,2);
 await js(second,'kinan.videoSkipSet({enabled:true})');await until('fresh request',()=>transfers.length===3);transfers[2].resolve();
 await until('ready after enable',()=>js(second,'kinan.videoSkipCurrent().then(s=>s.status==="empty")'));
 await until('one player scanner',async()=>{const p=await inspect(pageTwo);return p.intervals===1&&p.listeners===initial.listeners});
 for(let i=0;i<3;i++){
  await js(second,'kinan.videoSkipSet({enabled:false})');await until('cycle off',async()=>{const p=await inspect(pageTwo);return p.intervals===0&&p.listeners===0});
  await js(second,'kinan.videoSkipSet({enabled:true})');await until('cycle on',async()=>{const p=await inspect(pageTwo);return p.intervals===1&&p.listeners===initial.listeners});
 }
 await js(second,'kinan.videoSkipSet({addLocal:{videoId:"'+B+'",start:3,end:4,category:"sponsor"},excludeChannel:"UC'+('c'.repeat(22))+'"})');
 const beforeReset=await js(second,'kinan.videoSkipSettings()');await js(second,'kinan.videoSkipSet({reset:true})');const afterReset=await js(second,'kinan.videoSkipSettings()');assert.deepEqual(afterReset.localSegments,beforeReset.localSegments);assert.deepEqual(afterReset.excludedChannels,beforeReset.excludedChannels);
 let privateSession;const fromPartition=session.fromPartition;session.fromPartition=function(partition,...args){const value=fromPartition.call(this,partition,...args);if(partition.startsWith('kinan-private-'))privateSession=value;return value};
 await js(first,'kinan.private()');let privateWindow;await until('private shell',()=>{privateWindow=BrowserWindow.getAllWindows().find(w=>w.id!==first.id&&w.id!==second.id&&w.webContents.getURL().endsWith('/ui/index.html'));return privateWindow&&privateSession});await ready(privateWindow);await privateSession.protocol.handle('https',fixture);session.fromPartition=fromPartition;
 await js(privateWindow,'kinan.newTab("https://www.youtube.com/watch?v='+A+'")');await until('private active',()=>service.diagnostics().tabs===2);
 assert.equal((await js(privateWindow,'kinan.videoSkipSet({enabled:false})')).ok,false);assert.equal(manager.getState('kinan.video-skip').enabled,true);
 privateWindow.close();await until('private cleaned',()=>service.diagnostics().tabs===1);assert.equal(manager.getState('kinan.video-skip').state,'ready');
 assert.equal(await js(first,'kinan.harkState()'),false);assert.equal((await js(first,'kinan.adblockStatus()')).enabled,true);
 second.close();await until('all pages cleaned',()=>service.diagnostics().tabs===0);assert.equal(service.diagnostics().pending,0);assert.equal(registrations,1);
 console.log('PASS service lifecycle Electron: one implementation, shared requests across windows, icon-only hiding, cancelled late replies, zero disabled preload resources, stable restart listeners, preserved reset data and private-tab cleanup.');
 clearTimeout(deadline);await pause(100);app.exit(0);
 }catch(error){console.error('FAIL service lifecycle Electron:',error.stack);clearTimeout(deadline);await pause(100);app.exit(1)}})();
