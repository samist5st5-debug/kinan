'use strict';
const {appSource}=require('./ui-source.js');
// Behavioral regressions for the reported crash and offline blocking. No OS
// VPN, real browsing profile, browser process or external request is used.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {allowPopup}=require('../electron/popup-policy.js');
const {liveContents,pageState,ownsPage}=require('../electron/page-state.js');
const {createAdBlocker,domainFromRule,hostBlocked,parseHosts}=require('../electron/adblock/ad-blocker.js');
const {createCloudflareWarpBridge,verifyBrowserTunnel}=require('../electron/vpn/cloudflare-warp.js');
const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'../electron/view-layout.js'),'utf8');
const downloadsController=fs.readFileSync(path.join(__dirname,'../electron/downloads-controller.js'),'utf8');
function functionSource(name,next){return main.slice(main.indexOf('function '+name+'('),main.indexOf('function '+next+'('))}
function plain(value){return JSON.parse(JSON.stringify(value))}
(async()=>{
 const empty={canGoBack:false,canGoForward:false,muted:false};
 for(const tab of [null,{view:null},{view:{}},{view:{get webContents(){throw Error('destroyed')}}},{view:{webContents:{isDestroyed:()=>true}}}])assert.deepEqual(pageState(tab),empty);
 const wc={id:3,isDestroyed:()=>false,navigationHistory:{canGoBack:()=>true,canGoForward:()=>false},isAudioMuted:()=>true};
 const tab={id:1,view:{webContents:wc}},profile={tabs:[tab],win:{isDestroyed:()=>false}};
 assert.deepEqual(pageState(tab),{canGoBack:true,canGoForward:false,muted:true});
 assert(ownsPage(profile,tab,wc));
 // Replay close() re-entering state()/did-fail-load before it returns.
 let closed=0,removed=0;const owners=new Map([[3,{tab}]]);
 wc.close=()=>{closed++;assert.equal(tab.view,null);assert(!owners.has(3));assert(!ownsPage(profile,tab,wc));assert.deepEqual(pageState(tab),empty)};
 profile.win.contentView={removeChildView:()=>removed++};
 const context=vm.createContext({liveContents,ownsPage,pageState,pageOwners:owners,videoSkipService:{disposeContents:id=>assert.equal(id,3)},getVideoSkipService:()=>({disposeContents:id=>assert.equal(id,3)}),setWebsiteFullscreen:()=>{}});
 vm.runInContext(functionSource('releasePage','showTab')+';this.release=releasePage',context);
 context.release(profile,tab);assert.equal(closed,1);assert.equal(removed,1);context.release(profile,tab);assert.equal(closed,1);
 // Fullscreen preserves an existing F11 session, and fills a video session
 // without overwriting that manual window state.
 let fullscreen=false;const messages=[];
 const full={activeId:1,manualFullscreen:false,win:{isDestroyed:()=>false,isFullScreen:()=>fullscreen,setFullScreen:value=>{fullscreen=value},webContents:{send:(_key,value)=>messages.push(value)}}};
 const fullContext=vm.createContext({resizeView:()=>{},beginFullscreenTransition:()=>{}});
 vm.runInContext(functionSource('setWebsiteFullscreen','releasePage')+';this.set=setWebsiteFullscreen',fullContext);
 fullContext.set(full,true,2);assert.equal(fullscreen,false,'Background page cannot hide browser chrome');
 full.bounds={y:132,viewportWidth:1366};full.sidebarWidth=48;
 fullContext.set(full,true,1);assert(fullscreen);
 full.bounds={y:0,viewportWidth:1366};full.sidebarWidth=0;
 fullContext.set(full,false);assert(!fullscreen);assert.deepEqual(messages,[true,false]);
 assert.deepEqual(plain(full.bounds),{y:132,viewportWidth:1366});assert.equal(full.sidebarWidth,48);
 fullContext.set(full,false);assert(!fullscreen,'Duplicate exit still restores chrome without re-entering video');
 full.manualFullscreen=true;fullscreen=true;fullContext.set(full,false);assert(fullscreen,'pageshow without video must preserve F11');
 full.manualFullscreen=true;fullscreen=true;fullContext.set(full,true,1);fullContext.set(full,false);assert(fullscreen,'Leaving video preserves F11');
 // Execute the renderer's real geometry sender for collapsed/expanded/hidden
 // physical-left rails. A translated 48px rail showing 7px reserves only 7px.
 const ui=appSource();let sent;
 const rail={hidden:false,getBoundingClientRect:()=>({width:48,right:7})};
 const metrics=vm.createContext({window:{devicePixelRatio:1},innerWidth:1366,api:{bounds:value=>{sent=value;return Promise.resolve()}},
  document:{documentElement:{style:{getPropertyValue:()=>'',setProperty:()=>{}}},body:{classList:{contains:()=>false}}},locale:'ar',
  sidebarSideFor:language=>language==='en'?'right':'left',chromePopoverTop:()=>96,
  $:id=>id==='quickSidebar'?rail:{getBoundingClientRect:()=>({bottom:132})}});
 vm.runInContext(ui.slice(ui.indexOf('let boundsFrame='),ui.indexOf('// Screen readers name a dialog') /* split plan phase 3: bookmarkFolderName moved to ui/features/bookmark-bar.js */)+';this.send=sendBounds',metrics);
 metrics.send();assert.equal(sent.sidebarWidth,7);assert.equal(sent.y,132);assert.equal(sent.sidebarSide,'left');
 rail.getBoundingClientRect=()=>({width:48,right:48});metrics.send();assert.equal(sent.sidebarWidth,48);
 // English mirrors the rail to the right edge: a rail slid 41px off the right edge reserves its last 7px.
 metrics.locale='en';rail.getBoundingClientRect=()=>({width:48,left:1359,right:1407});metrics.send();assert.equal(sent.sidebarWidth,7);assert.equal(sent.sidebarSide,'right');
 rail.getBoundingClientRect=()=>({width:48,left:1318,right:1366});metrics.send();assert.equal(sent.sidebarWidth,48);metrics.locale='ar';
 rail.hidden=true;metrics.send();assert.equal(sent.sidebarWidth,0);assert.equal(sent.viewportWidth,1366);
 // The actual session policy permits a clicked fullscreen request but still
 // respects an explicit site block and refuses automatic/sensitive grants.
 const permissionStore={sitePermissions:{'https://blocked.example':{fullscreen:'block'}}};
 const permissionContext=vm.createContext({store:permissionStore,URL,permitted:new Set(['fullscreen','media'])});
 const policyStart=downloadsController.indexOf('const isChromeUi=');
 vm.runInContext(downloadsController.slice(policyStart,downloadsController.indexOf('ses.setPermissionCheckHandler',policyStart))+';this.allow=allowed',permissionContext);
 assert(permissionContext.allow('fullscreen','https://video.example'));
 assert(!permissionContext.allow('fullscreen','https://blocked.example'));
 assert(!permissionContext.allow('media','https://video.example'));
 assert(!permissionContext.allow('automatic-fullscreen','https://video.example'));
 // Replay the real all-site clear handler against isolated renderer storage.
 const storage=new Map([['kinan-home-v1','{"tasks":[{"text":"Keep me"}]}'],['kinan-wallpaper-v1','data:image/png;base64,private']]);
 const snapshotBefore=[...storage];let clearCount=0,canPersist=true;
 const renderer=vm.createContext({localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)}});
 const backupStore={};let clearHandler;
 // the real module with its dependencies injected, not a slice of main.js text
 require('../electron/cookies-ipc.js').registerCookiesIpc({handle:(_name,handler)=>{if(_name==='clear-all-site-data')clearHandler=handler},getStore:()=>backupStore,persist:()=>canPersist,accountSession:()=>null,accountLogins:new Map(),getLoginSessions:()=>({purge(){},checkpoint:async()=>{}}),safeWebURL:()=>true});
 const clearingProfile={private:false,win:{isDestroyed:()=>false,webContents:{executeJavaScript:code=>Promise.resolve(vm.runInContext(code,renderer))}},
  networkSession:{clearStorageData:async()=>{clearCount++;storage.clear()},clearCache:async()=>{}}};
 assert.equal(await clearHandler(clearingProfile),true);assert.deepEqual([...storage],snapshotBefore);assert.equal(clearCount,1);assert(backupStore.uiStorageRecovery['kinan-home-v1']);
 canPersist=false;assert.equal(await clearHandler(clearingProfile),false);assert.equal(clearCount,1,'Failed backup must prevent deletion');
 canPersist=true;clearingProfile.networkSession.clearCache=async()=>{throw Error('cache unavailable')};
 await assert.rejects(clearHandler(clearingProfile),/cache unavailable/);assert.deepEqual([...storage],snapshotBefore,'Finally restores KINAN data even when cache clearing fails');
 // Blocklists must not turn path/conditional rules into whole-site bans.
 assert.equal(domainFromRule('||example.com/video^'),'');
 assert.equal(domainFromRule('||example.com^$script,third-party'),'');
 assert.equal(domainFromRule('@@||example.com^'),'');
 assert.equal(domainFromRule('||ads.example.test^'),'ads.example.test');
 assert(!hostBlocked(parseHosts('||youtube.com/api/stats/ads^'),'youtube.com'));
 assert(!allowPopup({blocking:true,target:'https://ads.example',now:100}));
 assert(allowPopup({blocking:true,target:'https://example.com',intent:{url:'https://example.com',at:100},now:200}));
 assert(!allowPopup({blocking:true,target:'https://ads.example',intent:{url:'https://example.com',at:100},now:200}));
 assert(!allowPopup({blocking:true,target:'https://example.com',intent:{url:'https://example.com',at:100},now:2000}));
 assert(allowPopup({blocking:false,target:'https://example.com'}));
 assert(allowPopup({blocking:true,policy:'allow',target:'https://example.com'}));
 assert(!allowPopup({blocking:false,policy:'block',target:'https://example.com'}));
 // A click on a real control (a button whose code opens the file) is a request; plain page space is not.
 assert(allowPopup({blocking:true,target:'https://github.com/a/b/archive/x.zip',controlAt:100,now:200}),'a control click allows the window its code opens');
 assert(allowPopup({blocking:true,target:'https://github.com/a/b/archive/x.zip',controlAt:100,now:4000}),'still allowed after a short wait for the network');
 assert(!allowPopup({blocking:true,target:'https://ads.example',controlAt:100,now:6000}),'but not long after the click');
 assert(!allowPopup({blocking:true,target:'https://ads.example',controlAt:0,now:200}),'no click, no window');
 assert(!allowPopup({blocking:true,policy:'block',target:'https://example.com',controlAt:100,now:200}),'a saved block still wins over a click');
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-regression-'));
 try{
  const blocker=createAdBlocker({cachePath:path.join(temp,'hosts.txt'),fetchImpl:async()=>{throw Error('offline')}});
  await blocker.initialize();const offline=blocker.status();assert(offline.ready&&offline.rules>5000,'Offline build must not fall back to only 20 hosts');
  let handler;const session={webRequest:{onBeforeRequest:(_filter,cb)=>{handler=cb}}};
  assert(blocker.attach(session));assert.equal(blocker.attach(session),false);
  const request=url=>{let value,count=0;handler({url,resourceType:'script'},result=>{value=result;count++});assert.equal(count,1);return value};
  assert.equal(request('https://ad.doubleclick.net/pixel').cancel,true);
  assert.equal(request('https://www.youtube.com/api/stats/ads').cancel,true);
  assert.equal(request('https://www.youtube-nocookie.com/pagead/ads').cancel,true);
  assert.equal(request('https://www.youtube.com/get_midroll_info').cancel,true);
  assert.deepEqual(request('https://www.youtube.com/watch?v=test'),{});
  assert.deepEqual(request('https://www.youtube.com/youtubei/v1/player'),{});
  assert.deepEqual(request('https://rr1.googlevideo.com/videoplayback'),{});
  assert.deepEqual(request('https://www.google.com/'),{});
  blocker.setEnabled(false);assert.deepEqual(request('https://ad.doubleclick.net/pixel'),{});assert(!blocker.isBlocked('https://ad.doubleclick.net/'));
  blocker.setEnabled(true);const update=await blocker.refresh(true);assert.equal(update.ok,false);assert.equal(blocker.status().rules,offline.rules,'Failed update retains active list');
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
 // A failed WARP verification must end at a usable disconnected state.
 let connected=false;const commands=[];
 const warp=createCloudflareWarpBridge({platform:'win32',programFiles:'C:\\Program Files',fsModule:{statSync:()=>({isFile:()=>true})},
  verify:async()=>false,wait:async()=>{},runner:(_exe,args,_options,cb)=>{
   commands.push(args[0]);if(args[0]==='connect')connected=true;if(args[0]==='disconnect')connected=false;
   cb(null,args[0]==='status'?'Status update: '+(connected?'Connected':'Disconnected'):'');
  }});
 const failed=await warp.change('connect');assert.equal(failed.ok,false);assert.equal(failed.state.status,'disconnected');assert(!connected);assert(commands.includes('disconnect'));
 assert.equal(await verifyBrowserTunnel({fetch:async()=>new Response('ip=127.0.0.1\nwarp=on\n')}),true);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>new Response('warp=off\n')}),false);
 assert.equal(await verifyBrowserTunnel({fetch:async()=>{throw Error('DNS/HTTPS failure')}}),false);
 assert.deepEqual(plain(pageState({view:{webContents:{isDestroyed:()=>false}}})),empty);
 console.log('PASS reported tab-close crash, fullscreen permissions/F11, preserving KINAN storage on success/failure, offline blocking, safe rule parsing, disable/enable, failed-update retention and WARP rollback.');
})().catch(error=>{console.error(error);process.exitCode=1});
{const fsx=require('node:fs'),px=require('node:path'),rd=n=>fsx.readFileSync(px.join(__dirname,'..',n),'utf8');assert(rd('ui/index.html').includes('class="download-line"')&&!rd('ui/index.html').includes('download-ring')&&appSource().includes("classList.toggle('has-ring'")&&rd('ui/experience-v2.css').includes('.nav-downloads.has-ring .download-line'),'The downloads button shows a thin progress line under the icon while a transfer runs, not a ring')}
