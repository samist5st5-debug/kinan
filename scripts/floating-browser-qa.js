'use strict';
// Resource/lifecycle checks with deterministic windows. Native rendering is a Windows acceptance gate.
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),fs=require('node:fs'),path=require('node:path');
const {ENGINES,searchHome}=require('../electron/floating/floating-search.js');
const {createFloatingBrowser,webAddress,floatingTools,MAIN_DEFAULT_TOOLS}=require('../electron/floating/floating-browser.js');
const {createFloatingFeature,floatingSender}=require('../electron/floating/floating-browser-feature.js');
const {applyFloatingMaterial,roundedShape,materialFor}=require('../electron/floating/floating-material.js');
const {createServiceManager}=require('../electron/service-lifecycle.js');
const {createStoreWriter}=require('../electron/store-writer.js');
const {createInternalEvents}=require('../electron/internal-events.js');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve}};
const windows=[];let objectId=0;
class Contents extends EventEmitter{
 constructor(){super();this.id=++objectId;this.destroyed=false;this.url='';this.mainFrame={};this.messages=[];this.navigationHistory={canGoBack:()=>false,canGoForward:()=>false}}
 isDestroyed(){return this.destroyed}getURL(){return this.url}getTitle(){return 'Floating fixture'}send(...args){this.messages.push(args)}
 setWindowOpenHandler(fn){this.popup=fn}async loadURL(url){assert.equal(typeof url,'string');this.emit('did-start-navigation',{},url,false,true);this.url=url;this.emit('did-navigate',{},url);this.emit('did-finish-load')}
 close(){this.destroyed=true;this.removeAllListeners()}reload(){this.reloaded=true}
}
class Window extends EventEmitter{
 constructor(options){super();this.id=++objectId;this.options=options;this.bounds={x:0,y:0,width:800,height:84,...options};this.webContents=new Contents();this.contentView={setBackgroundColor:()=>{},addChildView:view=>{this.view=view}};this.destroyed=false;windows.push(this)}
 isDestroyed(){return this.destroyed}isVisible(){return !!this.visible}getBounds(){return this.bounds}getContentSize(){return[this.bounds.width,this.bounds.height]}setFullScreen(v){if(!!this.fullscreen===!!v)return;this.fullscreen=v;if(v){this.previousBounds=this.bounds;this.bounds={...this.bounds,width:1440,height:1000}}else if(this.previousBounds)this.bounds=this.previousBounds;this.emit(v?'enter-full-screen':'leave-full-screen')}isFullScreen(){return !!this.fullscreen}setBounds(b){this.bounds=b}setMenuBarVisibility(){}setAlwaysOnTop(){}showInactive(){this.visible=true}show(){this.visible=true}focus(){}hide(){this.visible=false}
 async loadFile(file){this.webContents.url=require('node:url').pathToFileURL(file).href;this.webContents.emit('did-finish-load')}
 close(){this.destroy()}
 destroy(){if(this.destroyed)return;this.destroyed=true;this.webContents.close();this.emit('closed')}
}
class View{constructor(options){this.options=options;this.webContents=options.webContents||new Contents()}getBounds(){return this.bounds||{x:0,y:0,width:0,height:0}}setBounds(b){this.bounds=b}setVisible(v){this.visible=v}}
const screen={getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1440,height:1000}}),getDisplayMatching:()=>screen.getPrimaryDisplay()};
const session={defaultSession:{}};
(async()=>{
 for(const [engine,urls] of Object.entries(ENGINES)){assert.equal(searchHome(engine),urls.home);assert.equal(webAddress('test query',engine),urls.search+'test%20query')}
 assert.equal(webAddress('test','__proto__'),ENGINES.google.search+'test');
 assert.equal(webAddress('example.com'),'https://example.com/');assert.equal(webAddress('two words'),'https://www.google.com/search?q=two%20words');assert.equal(webAddress('abc','bing'),'https://www.bing.com/search?q=abc');
 assert.equal(webAddress('example.com:8080'),'https://example.com:8080/');assert.equal(webAddress('localhost:3000'),'http://localhost:3000/');assert.equal(webAddress('127.0.0.1:8080'),'http://127.0.0.1:8080/');
 // Audit 2026-12-16 #1: the main address bar's rules (loopback over http) plus local-network devices over http; a public host stays https.
 for(const [typed,url] of [['192.168.1.1','http://192.168.1.1/'],['10.0.0.2:8000/a','http://10.0.0.2:8000/a'],['172.20.1.5','http://172.20.1.5/'],['router.lan','http://router.lan/'],['printer.local/x','http://printer.local/x'],['[::1]:3000','http://[::1]:3000/'],['8.8.8.8','https://8.8.8.8/'],['https://192.168.1.1','https://192.168.1.1/'],['file.pdf','https://www.google.com/search?q=file.pdf']])assert.equal(webAddress(typed),url,typed);assert.equal(webAddress('//example.com/x'),'https://example.com/x');
 assert.equal(webAddress('1.5'),'https://www.google.com/search?q=1.5');
 for(const value of ['','file:///secret','javascript:alert(1)','data:text/html,test','mailto:a@b.c','https://u:pass@example.com',{},null])assert.equal(webAddress(value),null);
 const shape=roundedShape(800,84);assert.equal(shape.length,84);assert(shape.every(r=>r.width>0));assert(shape[0].width<shape[42].width);
 let materialName=null,shapeApplied=false;
 const material={isDestroyed:()=>false,getBounds:()=>({width:800,height:84}),setShape:s=>{shapeApplied=true;assert.equal(s.length,84)},setBackgroundMaterial:value=>{materialName=value},setBackgroundColor:()=>{},contentView:{setBackgroundColor:()=>{}}};
 const cancel=applyFloatingMaterial(material,{platform:'win32',release:'10.0.19045'});assert.equal(materialName,null,'no system backdrop is ever set');assert(shapeApplied);cancel();
 // No Acrylic (owner report 2026-12-16): DWM drew it over the whole rectangle, a light square behind the 18px corners on
 // Windows 11. Every system, Windows 11 22H2+ included, gets a fully transparent window and the CSS sheet only.
 for(const [platform,release] of [['win32','10.0.22621'],['win32','10.0.26100'],['win32','10.0.22000'],['win32','10.0.19045'],['linux','6.8.0'],['darwin','24.0.0'],['win32','']])assert.equal(materialFor(platform,release),'none');
 {const marks=[];const wc=Object.assign(new EventEmitter(),{isDestroyed:()=>false,executeJavaScript:code=>{marks.push(code);return Promise.resolve()}});
  const win={...material,webContents:wc,setBackgroundMaterial:value=>{materialName=value}};const stop=applyFloatingMaterial(win,{platform:'win32',release:'10.0.22631'});
  assert.equal(materialName,null,'Windows 11 22H2+ gets no Acrylic either');wc.emit('dom-ready');assert.match(marks[0],/dataset\.material="none"/);stop();wc.emit('dom-ready');assert.equal(marks.length,1,'mark listener removed');
  // The region keeps the antialiased corner pixels (floor): the first row of an 18px corner starts within the corner.
  const rows=roundedShape(400,56,18);assert(rows[0].x<18&&rows[0].x>=0&&rows[28].x===0&&rows[55].x===rows[0].x)}
 {const surf=fs.readFileSync(path.join(__dirname,'../electron/floating/floating-surface.css'),'utf8');assert(!/data-material="acrylic"/.test(surf),'no Acrylic-only tint left');
  const tint=Number(surf.match(/--g-tint-a:(\.\d+)/)[1]);assert(tint>=.65&&tint<=.8,'translucent light grey');
  const rgb=surf.match(/--g-tint-rgb:([0-9 ]+)/)[1].split(' ').map(Number);
  const luminance=channels=>channels.reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*((v/255+.055)/1.055)**2.4,0);
  for(const name of ['ink','sec']){
   const hex=surf.match(new RegExp('--g-'+name+':#([a-f0-9]{6})'))[1];
   const ink=hex.match(/../g).map(n=>parseInt(n,16));
   assert((luminance(rgb.map(v=>v*tint))+.05)/(luminance(ink)+.05)>=4.5,'readable '+name+' over black');
  }
  for(const f of fs.readdirSync(path.join(__dirname,'../electron/floating')).filter(f=>f.endsWith('.js')))assert(!/setBackgroundMaterial\s*\(/.test(fs.readFileSync(path.join(__dirname,'../electron/floating',f),'utf8').replace(/\/\/.*$/gm,'')),'no setBackgroundMaterial call in '+f)}
 // Corners (2026-12-17): every floating corner is the main window's token on the corner setting's scale (--r-k, set from
 // html[data-look-radius] that floating-preload.js marks from main's floating:corners); only true pills (a switch, a
 // progress bar, a colour dot) stay round, as on the main window. Main hands in look.radius (getCorners).
 {const dir=path.join(__dirname,'../electron/floating'),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
  const surf=read('floating-surface.css');
  assert.match(surf,/--r-k:1;--r-xs:calc\(6px \* var\(--r-k\)\);--r-sm:calc\(9px \* var\(--r-k\)\);--r-md:calc\(12px \* var\(--r-k\)\);--r-lg:calc\(16px \* var\(--r-k\)\);--r-xl:calc\(20px \* var\(--r-k\)\)/,'the main window\'s --r-* ladder (ui/design-v2.css)');
  assert.match(surf,/html\[data-look-radius="sharp"\]\{--r-k:\.5\}html\[data-look-radius="round"\]\{--r-k:1\.35\}/,'the main window\'s scale');
  assert.match(surf,/--g-r:var\(--r-lg\)/,'the sheet is the popover shell corner');
  const design=fs.readFileSync(path.join(__dirname,'../ui/design-v2.css'),'utf8');
  assert.match(design,/body\[data-look-radius="sharp"\]\{--r-k:\.5\}/);assert.match(design,/body\[data-look-radius="round"\]\{--r-k:1\.35\}/);
  const pills={'floating-panel.css':2,'floating-tabcard.css':1}; // (the floating downloads bar is the shared km-progress)
  for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.css')&&f!=='floating-tabs.css')){
   const values=[...read(f).replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/border(?:-[a-z]+)*-radius:([^;}!]+)/g)].map(m=>m[1].trim());
   const fixed=values.filter(v=>!/^(?:var\(--(?:r-(?:xs|sm|md|lg|xl)|g-r|tab-r)\)|calc\(\d+(?:\.\d+)?px \* var\(--r-k\)\)|inherit|999px|50%)$/.test(v));
   assert.deepEqual(fixed,[],f+': no fixed corner left');
   assert.equal(values.filter(v=>v==='999px'||v==='50%').length,pills[f]||0,f+': only the true pills stay round');
  }
  assert.doesNotMatch(read('floating-tabs-theme.css'),/--r-k:1|calc\(12px \* 1\)/,'the tab row takes the scale, not a fixed soft');
  const preload=read('floating-preload.js');assert.match(preload,/floating:corners/);assert.match(preload,/dataset\.lookRadius/);
  assert.match(fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8'),/getCorners:\(\)=>THEME_PREFS\.saved\(store\.uiPreferences\)\.look\.radius/);
  const {cornersOf}=require('../electron/floating/floating-corners.js');
  assert.deepEqual({...cornersOf('sharp')},{name:'sharp',scale:.5,sheet:8,hoverCard:6,page:5});
  assert.deepEqual({...cornersOf('round')},{name:'round',scale:1.35,sheet:21.6,hoverCard:16.2,page:14});
  assert.equal(cornersOf('nonsense').name,'soft');
  for(const f of ['floating-browser.js','floating-surfaces.js'])assert.doesNotMatch(read(f),/radius:\s*18\b|RADIUS=18/,f+': no fixed 18px window shape')}
 // The bar's add-on tools follow the main toolbar's toolbarItems list and order (main.js hands it in).
 assert.deepEqual(floatingTools(undefined),['adblock','private','vpn','video-skip','screenshot']);
 assert.deepEqual(floatingTools(['home','videoSkip','vpn','canvas','settings']),['video-skip','vpn','settings']);
 assert.deepEqual(floatingTools([]),[]);
 // The address takes the room left after fixed navigation and the visible tools.
 {const dir=path.join(__dirname,'../electron/floating'),css=fs.readFileSync(path.join(dir,'floating-bar.css'),'utf8'),bar=fs.readFileSync(path.join(dir,'floating-bar.js'),'utf8'),html=fs.readFileSync(path.join(dir,'floating-bar.html'),'utf8');
  assert.match(css,/#bar\{[^}]*grid-template-columns:var\(--navigation-w\) minmax\(0,1fr\) max-content/);
  assert.match(bar,/budget=bar\.clientWidth[\s\S]*getPropertyValue\('--navigation-w'\)[\s\S]*getPropertyValue\('--address-min'\)/,'the tools budget reserves navigation and address independently of what is shown');
  assert(!/overflow-x:auto/.test(css),'a narrow bar never scrolls its buttons out of reach (audit 2026-12-16 #5)');
  assert.match(bar,/MAX_TOOLS=6/);assert.match(bar,/ResizeObserver\(\(\)=>layoutTools\(\)\)/,'relayout on resize');assert.match(html,/class="more"[^>]*aria-haspopup="menu"/);
  for(const id of ['reader','translate','bookmark'])assert.match(html,new RegExp('id="search"[\\s\\S]*data-action="'+id+'"'),'per-site icon in the field: '+id);assert.match(html,/id="siteInfo"/);
  const surf=fs.readFileSync(path.join(dir,'floating-surfaces.js'),'utf8');assert.match(surf,/tools:'floating-tools.html'/);
  // Owner report 2026-12-16: «…» is the last button of the tools (after downloads and history), in the page and in the layout.
  const toolsNav=html.match(/<nav class="tools"[\s\S]*?<\/nav>/)[0],buttons=[...toolsNav.matchAll(/<button[^>]*>/g)].map(m=>m[0]);assert.match(buttons.at(-1),/class="more"/,'«…» last in the page');
  assert.match(bar,/\.concat\(moreButton\)/,'«…» last in the layout');
  // The site button in the field is a real button that opens the site card; reader stays in the floating window.
  assert.match(html,/<button[^>]*id="siteInfo"[^>]*data-action="site"/);
  for(const kind of ['bookmarks','site','adblock','video-skip','screenshot'])assert.match(surf,new RegExp("'?"+kind+"'?:'floating-[a-z-]+\\.html'"),'card file for '+kind);
  const feature=fs.readFileSync(path.join(dir,'floating-browser-feature.js'),'utf8');assert(!/openReader/.test(feature),'reader mode no longer opens a main-window tab');assert.match(feature,/c\.toggleReader\(\)/)}
 {const app=fs.readFileSync(path.join(__dirname,'../ui/app.js'),'utf8'),def=JSON.parse(app.match(/const DEFAULT_TOOLBAR_ITEMS=(\[[^\]]*\])/)[1].replace(/'/g,'"'));
  assert.deepEqual(def.filter(id=>MAIN_DEFAULT_TOOLS.includes(id)),[...MAIN_DEFAULT_TOOLS],'the floating default order is the shell DEFAULT_TOOLBAR_ITEMS order')}
 let store={floatingBrowserEnabled:true,language:'ar',searchEngine:'google'},prep=deferred(),actions=[];
 const controller=createFloatingBrowser({BrowserWindow:Window,WebContentsView:View,screen,session,getStore:()=>store,prepareSession:()=>prep.promise,onAction:a=>actions.push(a)});
 await controller.start();const bar=windows.at(-1);await controller.start();assert.equal(windows.at(-1),bar);
 const event={sender:bar.webContents,senderFrame:bar.webContents.mainFrame};assert(controller.ownsSender(event));assert(!controller.ownsSender({...event,senderFrame:{}}));assert(!controller.ownsSender({sender:new Contents()}));
 const pending=controller.navigate('example.com');controller.stop();prep.resolve();assert.equal(await pending,false);assert(bar.isDestroyed());assert.deepEqual(controller.contents(),[]);
 await controller.start();prep=deferred();const older=controller.navigate('old.example'),newer=controller.navigate('new.example');prep.resolve();assert.equal(await older,false);assert.equal(await newer,true);assert.equal(controller.contents()[0].getURL(),'https://new.example/');await controller.navigate('example.com');const page=controller.contents()[0];assert(page);assert.equal(page.getURL(),'https://example.com/');const pageWindow=windows.at(-1);
 pageWindow.hide();await controller.start();assert(pageWindow.visible);
 await controller.action('fullscreen');assert(pageWindow.isFullScreen());assert.equal(pageWindow.view.bounds.width,1440);assert.equal(pageWindow.view.bounds.height,1000);assert.equal(controller.state().fullscreen,true);assert.equal(await controller.action('fullscreen'),true);assert(!pageWindow.isFullScreen());
 controller.collapse();assert(!pageWindow.visible);assert(!windows.at(-2).isDestroyed());assert.equal(controller.state().expanded,false);
 await controller.action('reload');assert(page.reloaded);assert(pageWindow.visible);assert.equal(await controller.navigate('file:///etc/passwd'),false);await controller.action('downloads');assert.deepEqual(actions,['downloads']);
 controller.stop();controller.stop();assert(page.isDestroyed());assert(pageWindow.isDestroyed());assert(windows.every(w=>w.isDestroyed()));
 // Native downloads can be announced after loadURL rejects, or originate from an in-page link.
 const downloadSession={defaultSession:new EventEmitter()};
 const downloadController=createFloatingBrowser({BrowserWindow:Window,WebContentsView:View,screen,session:downloadSession,getStore:()=>({floatingBrowserEnabled:true})});
 await downloadController.start();await downloadController.navigate('example.com');const downloadPage=downloadController.contents()[0];
 downloadPage.loadURL=async url=>{downloadPage.emit('did-start-navigation',{},url,false,true);throw Object.assign(new Error('fixture'),{code:'ERR_FAILED'})};
 const downloadPending=downloadController.navigate('https://example.com/file');await new Promise(r=>setImmediate(r));
 assert.equal(downloadController.state().phase,'loading');
 downloadSession.defaultSession.emit('will-download',{}, {getURL:()=> 'https://example.com/file'},downloadPage);
 assert.equal(await downloadPending,true);assert.equal(downloadController.state().phase,'');
 downloadPage.emit('did-start-navigation',{},'https://example.com/clicked-file',false,true);
 downloadSession.defaultSession.emit('will-download',{}, {getURLChain:()=> ['https://example.com/clicked-file']},downloadPage);
 assert.equal(downloadController.state().phase,'');
 const canceledDownload=downloadController.navigate('https://example.com/canceled');await new Promise(r=>setImmediate(r));downloadController.stop();
 assert.equal(await canceledDownload,false);assert.equal(downloadSession.defaultSession.listenerCount('will-download'),0);
 // Document readiness, subframe isolation and page-owned Escape are independent of full resource load.
 const reliable=createFloatingBrowser({BrowserWindow:Window,WebContentsView:View,screen,session,getStore:()=>({floatingBrowserEnabled:true})});
 await reliable.start();await reliable.navigate('https://primary.example/');const reliablePage=reliable.contents()[0],reliableHost=windows.at(-1);
 reliablePage.emit('did-start-navigation',{},'https://primary.example/',false,true);reliablePage.emit('dom-ready');assert(reliableHost.view.visible);
 reliablePage.emit('will-redirect',{preventDefault(){}},'https://frame.example/',false,false);reliablePage.emit('render-process-gone');
 await reliable.action('reload');assert.equal(reliablePage.getURL(),'https://primary.example/');
 let swallowed=false;reliablePage.emit('before-input-event',{preventDefault(){swallowed=true}},{type:'keyDown',key:'Escape'});assert(!swallowed);assert(reliableHost.visible);
 assert.equal(reliablePage.popup({url:'https://popup.example/'}).action,'deny');reliable.controlClick();assert.equal(reliablePage.popup({url:'https://popup.example/'}).action,'allow');
 reliable.stop();
 // A narrow monitor must not push the bar or page outside the work area.
 const narrow={getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:300,height:400}}),getDisplayMatching:()=>narrow.getPrimaryDisplay()};
 const narrowController=createFloatingBrowser({BrowserWindow:Window,WebContentsView:View,screen:narrow,session,getStore:()=>({floatingBrowserEnabled:true,language:'ar'})});
 await narrowController.start();const narrowBar=windows.at(-1);assert(narrowBar.getBounds().width<=300);assert(narrowBar.getBounds().x>=0);
 await narrowController.navigate('example.com');const narrowPage=windows.at(-1);assert(narrowPage.getBounds().y+narrowPage.getBounds().height<=400);narrowController.stop();
 let saved=true;store={floatingBrowserEnabled:false};const events=createInternalEvents(),services=createServiceManager();
 const feature=createFloatingFeature({services,getStore:()=>store,storeWriter:createStoreWriter({getStore:()=>store,persist:()=>saved}),BrowserWindow:Window,WebContentsView:View,screen,session,getBrowserVpn:()=>null,getAdblock:()=>null,setupDownloads:()=>{},profiles:new Map(),createWindow:()=>null,HOME:'home',events});
 assert.equal((await feature.start()).ok,true);assert.equal(services.getState('kinan.floating').state,'disabled');assert.equal(await feature.toggle(),false);
 await Promise.all([feature.toggle(true),feature.toggle(true)]);assert.equal(windows.filter(w=>!w.isDestroyed()).length,1);assert.equal(store.floatingBrowserEnabled,true);assert.equal(services.getState('kinan.floating').state,'ready');
 const chrome=windows.at(-1),sender={sender:chrome.webContents,senderFrame:chrome.webContents.mainFrame};assert(floatingSender(feature,'floating-action',sender));assert.equal(floatingSender(feature,'vault-list',sender),null);
 await feature.navigate('example.com');saved=false;assert.equal(await feature.action('bookmark'),false);assert.equal(store.bookmarks,undefined);saved=true;assert.equal(await feature.action('bookmark'),true);assert.equal(store.bookmarks.length,1);assert.equal(await feature.action('bookmark'),true);assert.equal(store.bookmarks.length,0,'the star removes a saved page');assert.equal(await feature.action('bookmark'),true);assert.equal(store.bookmarks.length,1);
 saved=false;assert.equal(await feature.toggle(false),false);assert.equal(store.floatingBrowserEnabled,true);assert(!chrome.isDestroyed());saved=true;
 assert.equal(await feature.toggle(false),true);assert(chrome.isDestroyed());assert.equal(services.getState('kinan.floating').state,'disabled');await feature.toggle(true);const unexpected=windows.at(-1);unexpected.destroy();await new Promise(r=>setImmediate(r));assert.equal(services.getState('kinan.floating').state,'stopped');await feature.toggle(true);assert.equal(windows.filter(w=>!w.isDestroyed()).length,1);await services.disposeAll();assert.equal(events.count('language.changed'),0);
 // surface panels are restricted by role, adblock exclusions win, and late status never survives stop.
 const scopeStore={floatingBrowserEnabled:true,adBlockAllowedSites:['excluded.example'],history:[{url:'https://main-only.example/',title:'Main browser visit',at:2}],floatingHistory:[{url:'https://excluded.example/',title:'Saved visit',at:1}]},scopeEvents=createInternalEvents(),scopeServices=createServiceManager(),heldStatus=deferred(),disposed=[],dragCalls=[];
 const zoomSteps=[];
 const scoped=createFloatingFeature({pageTools:{zoom:step=>zoomSteps.push(step),readerable:async()=>false,translateOffer:async()=>null,isTranslated:()=>false},services:scopeServices,getStore:()=>scopeStore,storeWriter:createStoreWriter({getStore:()=>scopeStore,persist:()=>true}),BrowserWindow:Window,WebContentsView:View,screen,session,events:scopeEvents,getBrowserVpn:()=>null,getAdblock:()=>({attach(){},status:()=>({enabled:true}),cosmetics:()=>'.advert{display:none}'}),setupDownloads:()=>{},onContentsDisposed:id=>disposed.push(id),downloadDrag:(contents,id)=>{dragCalls.push([contents,id]);return id==='ok'},controls:{invoke:name=>name==='encrypted-status'?heldStatus.promise:{enabled:true}}});
 await scoped.start();const testBar=windows.at(-1);await scoped.navigate('https://excluded.example/');const scopedPage=scoped.contents()[0];
 for(const key of ['+','-','0'])scopedPage.emit('before-input-event',{preventDefault(){}},{key,type:'keyDown',control:true});
 scoped.pageOwner(scopedPage).floatingZoom(1);
 assert.deepEqual(zoomSteps,[1,-1,0,1]);
 assert.deepEqual(scopedPage.messages.filter(m=>m[0]==='kinan:page-adblock-state').at(-1)[1],{enabled:false,css:''});
 {
  const page=windows.at(-1),original=testBar.bounds,oldPage=page.bounds;
  const sourceOf=w=>scoped.senderProfile('floating-action',{sender:w.webContents,senderFrame:w.webContents.mainFrame});
  for(const language of ['ar','en'])for(const width of [870,560,280])for(const kind of ['downloads','history','bookmarks','site','adblock','video-skip','screenshot']){
   scopeStore.language=language;
   testBar.bounds={x:100,y:40,width,height:84};page.bounds={x:100,y:132,width,height:240};
   const x=kind==='history'?20:width-54;
   testBar.webContents.executeJavaScript=async()=>({x:12,width:32});
   assert(await scoped.action(kind,{anchor:{x,width:32,action:kind}}));
   const panel=windows.at(-1),source=sourceOf(panel);
   await scoped.action('surface-fit',{height:740},source);
   const b=panel.bounds;
   assert(b.x>=100&&b.x+b.width<=100+width&&b.x<=100+x+32&&b.x+b.width>=100+x);
   assert(b.y>=132&&b.y+b.height<=372);
   testBar.bounds={...testBar.bounds,width:260};testBar.emit('resize');
   assert.equal(panel.bounds.width,260);
   testBar.bounds=original;page.bounds=oldPage;testBar.emit('resize');
   await new Promise(resolve=>setTimeout(resolve,150));
   assert.equal(panel.bounds.x,original.x+(language==='ar'?0:12));
   assert.equal(panel.bounds.width,({history:440,bookmarks:400,downloads:400,site:380,adblock:360,'video-skip':340,screenshot:300})[kind]);
   panel.close();
  }
  delete scopeStore.language;
  const id=scoped.state().activeId;
  assert(await scoped.action('tab-menu',{id,x:80,y:15}));
  const menu=windows.at(-1),source=sourceOf(menu);
  const {rows}=await scoped.action('tabmenu-state',null,source);
  assert(rows.find(r=>r.label==='tabCloseOthers').disabled);
  assert.equal(await scoped.action('tabmenu-select',{index:999},source),false);
  assert(await scoped.action('tabmenu-select',{index:rows.find(r=>r.label==='tabPin').index},source));
  // the menu leaves first (close motion, floating-surfaces.js leave: --t-fast), then its window closes
  await new Promise(resolve=>setTimeout(resolve,200));
  assert(menu.isDestroyed()&&scoped.state().tabs.find(t=>t.id===id).pinned);
  await scoped.action('tab-pin',{id});
  scopedPage.emit('context-menu',{}, {x:22,y:35});
  const siteMenu=windows.at(-1);
  assert.equal(sourceOf(siteMenu).floatingSurface,'tabmenu');
  assert(siteMenu.bounds.x>=original.x&&siteMenu.bounds.x+siteMenu.bounds.width<=original.x+original.width);
  siteMenu.close();
 }
 assert.equal(await scoped.action('history'),true);const historyPanel=windows.at(-1);assert.equal(historyPanel.options.transparent,true);assert.equal(historyPanel.options.backgroundColor,'#00000000');
 const panelSource=scoped.senderProfile('floating-action',{sender:historyPanel.webContents,senderFrame:historyPanel.webContents.mainFrame});assert.equal(panelSource.floatingSurface,'history');assert.equal(scoped.senderProfile('floating-navigate',{sender:historyPanel.webContents,senderFrame:historyPanel.webContents.mainFrame}),null);
 assert.equal(await scoped.action('adblock',undefined,panelSource),false);assert.equal(await scoped.action('downloads-state',undefined,panelSource),false);{const titles=(await scoped.action('history-state',{},panelSource)).items.map(x=>x.title);assert(titles.includes('Saved visit'));assert(!titles.includes('Main browser visit'),'floating history stays apart from the main browser history')}
 assert.equal(await scoped.action('history-open',{url:'https://unlisted.example/'},panelSource),false);assert.equal(await scoped.action('history-open',{url:'https://main-only.example/'},panelSource),false);assert.equal(await scoped.action('history-clear',undefined,panelSource),true);assert.deepEqual(scopeStore.floatingHistory,[]);assert.equal(scopeStore.history.length,1);await scoped.action('history-close',undefined,panelSource);await new Promise(resolve=>setTimeout(resolve,200));assert(historyPanel.isDestroyed());
 // Drag-out from the floating downloads window: only that window may ask, and the drag starts from its own contents
 // (main's download drag checks decide: finished, present, not flagged). History panel and the bar itself cannot.
 {assert.equal(await scoped.action('downloads'),true);const dlPanel=windows.at(-1);const dlSource=scoped.senderProfile('floating-action',{sender:dlPanel.webContents,senderFrame:dlPanel.webContents.mainFrame});assert.equal(dlSource.floatingSurface,'downloads');
  assert.equal(await scoped.action('download-drag',{id:'ok'},dlSource),true,'floating downloads window drags a finished file');assert.equal(dragCalls.length,1);assert.equal(dragCalls[0][0],dlPanel.webContents,'drag starts from the floating downloads window');assert.equal(dragCalls[0][1],'ok');
  assert.equal(await scoped.action('download-drag',{id:'gone'},dlSource),false,'a refused drag answers false (the window shows the message)');
  assert.equal(await scoped.action('download-drag',{id:7},dlSource),false);assert.equal(dragCalls.at(-1)[1],'','a non-text id is never passed on');
  const n=dragCalls.length;assert.equal(await scoped.action('download-drag',{id:'ok'}),false,'the floating bar itself cannot drag');
  assert.equal(await scoped.action('history'),true);const hp=windows.at(-1);const hs=scoped.senderProfile('floating-action',{sender:hp.webContents,senderFrame:hp.webContents.mainFrame});
  assert.equal(await scoped.action('download-drag',{id:'ok'},hs),false,'the history panel cannot drag');assert.equal(dragCalls.length,n);await scoped.action('history-close',undefined,hs);await scoped.action('downloads-close',undefined,dlSource)}
 // A tool card answers only its own actions (floating-panels.js): the bookmarks list cannot clear site data, switch the
 // ad blocker or clear history, and opens only a saved bookmark.
 {assert.equal(await scoped.action('bookmarks',{anchor:{x:10,width:32}}),true);const bp=windows.at(-1);const bs=scoped.senderProfile('floating-action',{sender:bp.webContents,senderFrame:bp.webContents.mainFrame});assert.equal(bs.floatingSurface,'bookmarks');
  for(const name of ['site-clear','adblock-toggle','history-clear','capture','downloads-state'])assert.equal(await scoped.action(name,undefined,bs),false,name+' refused from the bookmarks card');
  assert.equal((await scoped.action('panel-state',undefined,bs)).kind,'bookmarks');assert.equal(await scoped.action('bookmark-open',{url:'https://unlisted.example/'},bs),false);
  assert.equal(scoped.senderProfile('floating-navigate',{sender:bp.webContents,senderFrame:bp.webContents.mainFrame}),null);await scoped.action('panel-close',undefined,bs)}
 const lateStatus=scoped.action('status');await scoped.toggle(false);heldStatus.resolve({status:'connected',verified:true});assert.equal(await lateStatus,null);assert.deepEqual(disposed,[scopedPage.id]);await scopeServices.disposeAll();
 const controls=require('../electron/floating/floating-controls.js').createFloatingControls();let called=0;
 controls.wrap(()=>{})('encrypted-toggle',()=>{called++;return{ok:true}});assert.equal(controls.invoke('encrypted-toggle',{private:true}),false);assert.equal(controls.invoke('vault-list',{private:false}),false);assert.equal(controls.invoke('encrypted-toggle',{private:false}).ok,true);assert.equal(called,1);
 require('../ui/kinan-icons.js');
 for(const file of ['floating-tabmenu.html','floating-bar.html','floating-downloads.html'])for(const [,name] of fs.readFileSync(path.join(__dirname,'../electron/floating/'+file),'utf8').matchAll(/data-icon="([^"]+)"/g))assert(globalThis.KinanIcons.has(name),'Existing library icon required: '+name);
 for(const file of ['floating-bar.html','floating-downloads.html','floating-history.html','floating-bookmarks.html','floating-site.html','floating-adblock.html','floating-video-skip.html','floating-screenshot.html']){const text=fs.readFileSync(path.join(__dirname,'../electron/floating/'+file),'utf8');assert(text.includes('Content-Security-Policy'),'CSP in '+file);assert(!/<script>/.test(text))}
 {const panel=fs.readFileSync(path.join(__dirname,'../electron/floating/floating-panel.js'),'utf8');for(const [,name] of panel.matchAll(/KinanIcons\.el\('([a-z-]+)'\)|glyph\('([a-z-]+)'\)|row\('([a-z-]+)'/g))if(name)assert(globalThis.KinanIcons.has(name),'icon '+name);
  for(const [,key] of panel.matchAll(/tr\('([A-Za-z0-9_]+)'\)/g))for(const lang of ['ar','en'])assert(require('../ui/i18n.js').translations[lang][key],'label '+key+' '+lang)}
 for(const file of ['floating-bar.html','floating-downloads.html','floating-history.html'])for(const [,name] of fs.readFileSync(path.join(__dirname,'../electron/floating/'+file),'utf8').matchAll(/data-icon="([^"]+)"/g))assert(globalThis.KinanIcons.has(name));
 const html=fs.readFileSync(path.join(__dirname,'..','electron','floating','floating-bar.html'),'utf8');assert(html.includes('Content-Security-Policy'));assert(!/<script>(?!<)/.test(html));
 const labels=require('../ui/i18n.js');for(const [,key] of html.matchAll(/data-label="([^"]+)"/g))for(const lang of ['ar','en'])assert(labels.t(lang,key));
 console.log('PASS floating unit: URL allowlist, Glassline without a system backdrop (no Acrylic, corner-safe region), «…» last, tool cards (files, CSP, icons, labels), star add/remove, main-toolbar add-on tools, exact sender/frame, pending stop, independent collapse, no duplicate windows, settings rollback, event disposal, bilingual CSP');
})().catch(error=>{console.error(error);process.exitCode=1});
