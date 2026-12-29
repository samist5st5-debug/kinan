'use strict';
// Exercise the real tab/view/handler functions, not a second implementation.
// Native Chromium WindowProxy/POST/printing behaviour is covered by the runtime
// fixture; these tests verify ownership, policy and adoption without Electron.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const policy=require('../electron/popup-policy.js');
const source=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../electron/view-layout.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../electron/tabs-controller.js'),'utf8');
const extract=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const origin='https://reports.example',now=40000;
for(const target of [origin+'/invoice','about:blank','about:blank#invoice','blob:'+origin+'/report']){
 assert(policy.documentURLAllowed(target,origin),target);
 // Chrome keeps a click for 5 seconds; only a document the page builds itself (about:blank, its own blob:) may
 // arrive later (up to 10 s), never another address (fix/browsing-weaknesses, item 13).
 assert.equal(policy.allowPopup({blocking:true,target,sourceURL:origin,controlAt:now-6000,now}),!target.startsWith('http'),'a slow report document still opens; an address does not');
 assert(policy.allowPopup({blocking:true,target,sourceURL:origin,controlAt:now-4000,now}),'within 5 seconds everything the control opens');
 assert(!policy.allowPopup({blocking:true,target,sourceURL:origin,controlAt:now-11000,now}),'reports wait at most 10 seconds');
 assert(!policy.allowPopup({blocking:true,target,sourceURL:origin,controlAt:now-30000,now}),'old gestures expire');
 assert(!policy.allowPopup({blocking:true,policy:'block',target,sourceURL:origin,controlAt:now-1,now}),'saved block wins');
 assert(!policy.allowPopup({blocking:true,target,sourceURL:origin,now}),'no gesture is blocked');
}
for(const target of ['file:///etc/passwd','javascript:alert(1)','data:text/html,report','chrome://settings','about:config','blob:https://other.example/id','blob:null/id']){
 assert(!policy.documentURLAllowed(target,origin),target);
}
assert(!policy.documentURLAllowed('about:blank','file:///tmp/a'));
assert(!policy.allowPopup({blocking:true,target:'https://other.example/ad',sourceURL:origin,controlAt:now-6000,now}));
assert(policy.allowPopup({blocking:true,target:'https://other.example/login',sourceURL:origin,controlAt:now-500,now}));
assert(!policy.allowPopup({blocking:true,target:origin,sourceURL:origin,controlAt:now+1,now}));
let sequence=0,loads=[],applied=[],shown=0;
class Contents extends EventEmitter{
 constructor(session,url=''){super();this.session=session;this.url=url;this.id=++sequence;this.dead=false}
 isDestroyed(){return this.dead} getURL(){return this.url} getTitle(){return 'report'}
 setUserAgent(){} setWindowOpenHandler(handler){this.open=handler}
 loadURL(url){loads.push({wc:this,url});this.url=url;return Promise.resolve()}
 close(){if(this.dead)return;this.dead=true;this.emit('destroyed')}
}
class View{
 constructor(options){this.options=options;this.webContents=options.webContents||new Contents(options.webPreferences.session)}
 setBackgroundColor(){}
}
const networkSession={},accountSession={},p={seq:0,activeId:0,tabs:[],groups:[],closedTabs:[],networkSession,
 win:{isDestroyed:()=>false,contentView:{removeChildView(){}}}};
const statusPages=[],pageOwners=new Map(),liveContents=t=>t?.view&&!t.view.webContents.isDestroyed()?t.view.webContents:null;
const ctx={...policy,attachHarkVisual:require('../electron/hark-visual-compatibility.js').attachHarkVisual,...require('../electron/tab-order.js'),isFileURL:require('../electron/launch-targets.js').isFileURL,WebContentsView:View,path,__dirname:path.join(__dirname,'../electron'),
 store:{sitePermissions:{}},ACC:{find:(_all,id)=>id==='account'?{}:null,normalizeAccounts:()=>[]},
 tabSession:(_p,t)=>t.accountId?accountSession:networkSession,liveContents,
 ownsPage:(profile,t,wc)=>profile.tabs.includes(t)&&liveContents(t)===wc&&!profile.win.isDestroyed(),
 SNAPSHOTS:require('../electron/tab-snapshots.js'),ZOOM:require('../electron/browser-zoom.js'),READER:require('../electron/reader-mode.js'),pageOwners,videoSkipService:null,getVideoSkipService:()=>null,videoSkipChannels:new Map(),videoSkipStates:new Map(),mediaCatalog:{clear(){}},blockReport:{reset(){}},nativeText:key=>key,
 browserUserAgent:'test',getBrowserVpn:()=>({applyContents:wc=>applied.push(wc),applySession:()=>Promise.resolve()}),pagesReady:()=>Promise.resolve(),getSiteIconService:()=>null,
 getAdBlocker:()=>({status:()=>({enabled:true}),isBlocked:url=>url.includes('ads.example')}),adBlockOn:()=>true,
 // Site dark mode is attached from attachView; this harness has no engine, only the call it makes.
 siteDark:()=>({attach(){}}),
 // The PDF editor service is looked up per navigation; this harness opens no editor tabs.
 getPdfEditor:()=>null,
 HOME:'kinan:home',BOOKMARKS:'kinan:bookmarks',SETTINGS:'kinan:settings',localPage:url=>url.startsWith('kinan:'),
 parseTarget:url=>url,safeWebURL:url=>/^https?:/.test(url),showTab:()=>{shown++},notify(){},
 setWebsiteFullscreen(){},rememberHistory(){},updateHistoryTitle(){},routeAfterNavigation(){},showHttpStatusPage:(_p,_t,_wc,code,addr)=>statusPages.push(code+' '+addr),blockCounts:{resetBlockCount(){},recordBlocked(){}},
 blockingOffForPage:()=>false,scheduleReaderCheck(){},setImmediate:fn=>fn(),console,Date,Promise,ROUTE_STATUS:new Set(),HARK:{isHarkShortcut:()=>false},
 SHORTCUTS:{match:()=>null},setTimeout,clearTimeout,externalLinks:{request:()=>false},notWeb:()=>false};
vm.createContext(ctx);
ctx.withoutHash=url=>String(url||'').replace(/#.*$/,'');
vm.runInContext(extract('function releasePage(', 'function showTab(')+
 extract('function popupAdBlocked(', 'const FRAME_REASONS=')+
 extract('function attachView(', 'async function saveWebsitePage(')+
 extract('function newTab(', 'function navigate(')+extract('function closeTab(', 'function restoreClosedTab('),ctx);
(async()=>{
 const id=ctx.newTab(p,origin+'/start',false,'account');await new Promise(r=>setImmediate(r));
 const opener=p.tabs.find(t=>t.id===id),wc=liveContents(opener);assert.equal(wc.session,accountSession);
 assert.equal(loads.length,1,'ordinary tabs still load once after VPN setup');
 const open=(url,extra={})=>{opener.controlClickAt=Date.now();return wc.open({url,...extra})};
 const body={data:[{type:'rawData',bytes:Buffer.from('invoice=42')}],contentType:'application/x-www-form-urlencoded'};
 const response=open(origin+'/post',{postBody:body,referrer:{url:origin+'/start'}});
 assert.equal(response.action,'allow');assert.equal(response.outlivesOpener,true);
 const prefs=response.overrideBrowserWindowOptions.webPreferences;
 assert.equal(prefs.session,accountSession);assert(prefs.sandbox&&prefs.contextIsolation);
 for(const key of ['nodeIntegration','nodeIntegrationInWorker','webviewTag'])assert.equal(prefs[key],false);
 // The page helper runs in subframes too (to see clicks in a cross-origin player); still sandboxed and isolated, no Node.
 assert.equal(prefs.nodeIntegrationInSubFrames,true);
 assert(prefs.preload.endsWith('page-preload.js'));
 const guest=new Contents(accountSession,origin+'/post');
 assert.equal(response.createWindow({webContents:guest}),guest,'return Chromium\'s exact guest, preserving its request and WindowProxy');
 const child=p.tabs.at(-1);assert.equal(child.accountId,'account');assert(child.nativePopup);
 assert.equal(child.view.options.webContents,guest);assert(pageOwners.has(guest.id));assert(applied.includes(guest));
 assert.equal(loads.length,1,'never replace the native POST with loadURL/GET');assert.equal(p.activeId,child.id);
 guest.emit('did-navigate',{},origin+'/post',200);assert.equal(child.url,origin+'/post');
guest.emit('did-navigate',{},origin+'/gone',404);assert(statusPages.includes('404 '+origin+'/gone'),'an HTTP status from the server reaches the status-page check');
 ctx.videoSkipChannels.set(guest.id,'test-channel');ctx.videoSkipStates.set(guest.id,{videoId:'test'});
 guest.emit('close');assert(!p.tabs.includes(child),'window.close removes its tab');assert(!pageOwners.has(guest.id));
 assert(!ctx.videoSkipChannels.has(guest.id),'closing a report also clears its internal add-on channel state');
 assert(!ctx.videoSkipStates.has(guest.id),'closing a report clears segment state too');
 assert.equal(p.closedTabs.length,0,'script-closed report is not offered as a restorable GET');
 const before=p.activeId;
 const background=open(origin+'/background',{disposition:'background-tab'}),bg=new Contents(accountSession,origin+'/background');
 background.createWindow({webContents:bg});assert.equal(p.activeId,before,'middle-click keeps the current tab active');
 for(const target of ['about:blank','blob:'+origin+'/doc']){
  const r=open(target),g=new Contents(accountSession,target);assert.equal(r.action,'allow');r.createWindow({webContents:g});
  // A page's new tab goes beside its opener (tab-order.js openedTabIndex), not necessarily last: found by its guest.
  const tab=p.tabs.find(t=>t.view?.options?.webContents===g);g.emit('did-navigate',{},target,200);assert.equal(tab.url,target);
  let prevented=false;g.emit('will-navigate',{preventDefault(){prevented=true}},'file:///tmp/private');assert(prevented);
  prevented=false;g.emit('will-navigate',{preventDefault(){prevented=true}},'blob:'+origin+'/other');assert(!prevented);
  g.emit('destroyed');assert(!p.tabs.includes(tab),'external guest destruction removes the tab');
 }
 for(const target of ['file:///tmp/a','javascript:alert(1)','data:text/html,x','blob:https://other.example/id']){
  ctx.store.sitePermissions[origin]={popups:'allow'};assert.equal(open(target).action,'deny','allow permission cannot open '+target);
 }
 ctx.store.sitePermissions[origin]={popups:'block'};
 opener.popupIntent={url:origin+'/blocked',at:Date.now()};
 opener.controlClick={frame:origin,top:true};
 assert.equal(open(origin+'/blocked').action,'deny');
 assert.equal(opener.controlClickAt,0,'the rejected opening consumes its click');
 assert.equal(opener.controlClick,null,'the rejected opening drops click provenance');
 assert.equal(opener.popupIntent,null,'the rejected opening drops its link intent');
 delete ctx.store.sitePermissions[origin];assert.equal(open('https://ads.example/x').action,'deny');
 opener.controlClickAt=0;opener.popupIntent=null;assert.equal(wc.open({url:origin+'/unsolicited'}).action,'deny');
 opener.controlClickAt=Date.now();opener.popupIntent={url:origin+'/old',at:Date.now()};
 wc.emit('did-start-navigation',{},origin+'/next',false,true);
 assert.equal(opener.controlClickAt,0);assert.equal(opener.popupIntent,null,'navigation clears old popup permission');
 // An about:blank window sent on to an ad address afterwards: refused, the empty tab closes and the opener
 // shows the blocked notice (items 11 and 5).
 opener.controlClickAt=Date.now();const blank=open('about:blank'),bg2=new Contents(accountSession,'about:blank');
 assert.equal(blank.action,'allow');blank.createWindow({webContents:bg2});const blankTab=p.tabs.find(t=>t.view?.options?.webContents===bg2);
 let stopped=false;bg2.emit('will-navigate',{preventDefault(){stopped=true}},'https://ads.example/landing');
 assert(stopped,'the ad address is refused');assert(!p.tabs.includes(blankTab),'the empty window is closed, not left as a blank tab');
 assert.equal(opener.blocked.count>=1,true,'the opener records what was blocked');assert(opener.blocked.items.some(x=>x.url==='https://ads.example/landing'));
 // A script sending the tab itself to an ad address (tab-under, redirect) is refused; a link to it is not (item 4).
 opener.navIntent=null;stopped=false;wc.emit('will-navigate',{preventDefault(){stopped=true},isMainFrame:true,isSameDocument:false},'https://ads.example/tabunder');
 assert(stopped,'script redirect to an ad address is refused');assert(opener.blocked.items.some(x=>x.kind==='redirect'));
 opener.navIntent={url:'https://ads.example/tabunder',at:Date.now()};stopped=false;
 wc.emit('will-navigate',{preventDefault(){stopped=true},isMainFrame:true,isSameDocument:false},'https://ads.example/tabunder');
 assert(!stopped,'a link the person clicked to that address still goes');
 stopped=false;opener.navIntent=null;wc.emit('will-navigate',{preventDefault(){stopped=true},isMainFrame:true,isSameDocument:false},origin+'/next-page');
 assert(!stopped,'ordinary navigations are untouched');
 assert(shown>1);console.log('PASS page windows: native guest identity, no GET replay, same account/session, sandbox, policy, transient documents, background tabs, close and navigation lifetime.');
})().catch(error=>{console.error(error);process.exitCode=1});
