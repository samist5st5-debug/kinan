'use strict';
// «الشريط الجانبي» on every page (owner, 2026-12-04): the quick sidebar (Home, Split, Spatial canvas, Bookmarks, History,
// Downloads, Customize, Settings) used to show only on Home, Bookmarks and Settings (a hard-coded page list in sidebar()
// in ui/kinan-experience.js), and main reserved its 48px only for KINAN's own pages (sidebar-layout in
// electron/window-tabs-ipc.js, localPage in view-layout.js). Now it follows the chosen mode on every page, websites too:
//   «دائماً» Always    a reserved 48px column; the page (or the two split panes) is laid out beside it.
//   «عند المرور» On hover  nothing is reserved; the page reaches the window edge and keeps every wheel and click there.
//                     Resting the pointer on the page's very edge tells the shell (kinan:sidebar-edge, main → shell only)
//                     to slide the sidebar in over the page, the way it already slides in on Home.
// This drives view-layout.js and the sidebar-layout handler with fake views and checks the source contracts of the shell.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createViewLayout}=require('../electron/view-layout.js');
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
let nextId=1;
function contents(name){
 const handlers={};
 return{id:nextId++,name,sent:[],isDestroyed:()=>false,on(event,fn){(handlers[event]||(handlers[event]=[])).push(fn);return this},once(event,fn){return this.on(event,fn)},
  send(channel,value){this.sent.push([channel,value])},emit(event,...args){let prevented=false;for(const fn of handlers[event]||[])fn({preventDefault(){prevented=true}},...args);return prevented},
  focus(){},getZoomFactor:()=>shellZoom,sendInputEvent(){},executeJavaScript:()=>Promise.resolve(false)};
}
function view(name){
 let bounds={x:0,y:0,width:1,height:1},visible=true;
 const placements=[];
 return{name,placements,webContents:contents(name),getBounds:()=>({...bounds}),setBounds(b){bounds={...b};placements.push(bounds)},getVisible:()=>visible,setVisible(v){visible=v},setBorderRadius(){}};
}
let winWidth=1200,shellZoom=1; // the shell's zoom factor (browser-zoom.js sets it; resizeView reads it since 2026-12-06)
const ui=view('shell'),children=[];
const win={isDestroyed:()=>false,getContentSize:()=>[winWidth,800],isMinimized:()=>false,isFullScreen:()=>false,webContents:ui.webContents,
 contentView:{children,getBounds:()=>({x:0,y:0,width:winWidth,height:800}),
  addChildView(v,index){const at=children.indexOf(v);if(at>=0)children.splice(at,1);if(Number.isInteger(index))children.splice(index,0,v);else children.push(v)},
  removeChildView(v){const at=children.indexOf(v);if(at>=0)children.splice(at,1)}}};
const localPage=url=>String(url||'').startsWith('kinan://');
const layout=createViewLayout({getStore:()=>({uiPreferences:{},history:[]}),getVideoSkipService:()=>null,attachView(){},harkCardReady:()=>false,
 localPage,notify(){},pageOwners:new Map(),persistSoon(){},safeWebURL:()=>true});
const pageA=view('pageA'),pageB=view('pageB');
const p={win,ui,tabs:[{id:1,url:'https://example.com/',view:pageA},{id:2,url:'https://example.org/',view:pageB},{id:3,url:'kinan://home'}],activeId:1,
 bounds:{y:100,viewportWidth:1200},sidebarWidth:0,sidebarSide:'left',overlayOpen:false,overlayPassive:false};
children.push(ui,pageA);
const handlers={};
registerWindowTabsIpc({handle:(name,fn)=>{handlers[name]=fn},getStore:()=>({}),searchHome:()=>'',HOME:'kinan://home',activateRelativeTab(){},closeTab(){},createWindow(){},
 localPage,navigate(){},newTab(){},notify(){},reloadWebsiteTab(){},resizeView:q=>layout.resizeView(q),restoreClosedTab(){},saveWebsitePage(){},showTab(){},toggleHark(){},updateGroup(){}});
const at=v=>{const b=v.getBounds();return{x:b.x,width:b.width}};
const mode=(visible,side,auto)=>handlers['sidebar-layout'](p,visible,side,auto);

// 1. Always: a website gets the 48px column on the sidebar's side (it used to get 0 because it is not a KINAN page).
let fallbackReads=0;
const contentBounds=win.contentView.getBounds;
win.contentView.getBounds=()=>{fallbackReads++;return contentBounds()};
mode(true,'left',false);
assert.equal(fallbackReads,0,'layout does not read fallback bounds when native content size is available');
const contentSize=win.getContentSize;
win.getContentSize=undefined;layout.resizeView(p);win.getContentSize=contentSize;
assert.equal(fallbackReads,1,'layout still reads the fallback exactly once when native content size is unavailable');
assert.equal(p.sidebarWidth,48,'«Always» reserves the sidebar column on a website too (sidebar-layout only reserved it on KINAN pages)');
assert.deepEqual(at(pageA),{x:48,width:1152},'«Always», Arabic side (left): the website starts beside the 48px column');
mode(true,'right',false);
assert.deepEqual(at(pageA),{x:0,width:1152},'«Always», right side: the website ends at the column');
// 2. The shared zoom (browser-zoom.js) scales the shell: 48 CSS px are 60 window px at 125%.
mode(true,'left',false);winWidth=1500;shellZoom=1.25;layout.resizeView(p);
assert.deepEqual(at(pageA),{x:60,width:1440},'at 125% zoom the column is 48 shell pixels (60 window pixels) wide');
winWidth=1200;shellZoom=1;
// 3. The vertical tab rail on either side still fits next to it.
p.bounds={y:100,viewportWidth:1200,railWidth:56,railSide:'right'};layout.resizeView(p);
assert.deepEqual(at(pageA),{x:48,width:1096},'sidebar left, tab rail right: the page sits between them');
p.bounds={y:100,viewportWidth:1200,railWidth:56,railSide:'left'};layout.resizeView(p);
assert.deepEqual(at(pageA),{x:104,width:1096},'sidebar and tab rail on the same side: the rail sits inside the sidebar column');
// The Quick Peek anchor follows the visible rectangle, not the portion slid beyond either window edge.
mode(false,'left',false);
p.bounds={y:100,viewportWidth:1200,railWidth:56,railShift:140,railSide:'left'};layout.resizeView(p);
assert.deepEqual(at(pageA),{x:196,width:1144},'the native page slides without resizing on the left');
assert.equal(p.pageArea.x,196);
assert.equal(p.pageArea.width,1004,'the overhang at the right is not visible');
p.bounds={y:100,viewportWidth:1200,railWidth:56,railShift:140,railSide:'right'};layout.resizeView(p);
assert.deepEqual(at(pageA),{x:-140,width:1144},'the native page slides without resizing on the right');
assert.equal(p.pageArea.x,0);
assert.equal(p.pageArea.width,1004,'the overhang at the left is not visible');
mode(true,'left',false);
p.bounds={y:100,viewportWidth:1200};
// An extreme expansion on a narrow window still leaves one usable device pixel beside the far sidebar.
mode(true,'right',false);winWidth=160;
p.bounds={y:100,viewportWidth:160,railWidth:56,railShift:140,railSide:'left'};layout.resizeView(p);
assert.deepEqual(at(pageA),{x:111,width:1},'an oversized expansion is clamped before the far sidebar');
assert.equal(p.pageArea.width,1,'Quick Peek gets the clipped visible rectangle');
winWidth=1200;p.bounds={y:100,viewportWidth:1200};mode(true,'left',false);
// Crossing the exact combined rail + sidebar width used to drop the rail entirely.
// The clamped allocation must mirror in both directions, including fractional shell zoom.
for(const zoom of [1,1.25,1.5,2])for(const railSide of ['left','right']){
 shellZoom=zoom;
 const sidebar=Math.round(48*zoom),rail=Math.round(56*zoom);
 mode(true,railSide==='left'?'right':'left',false);
 for(const extra of [0,1,2,50]){
  winWidth=sidebar+rail+extra;
  p.bounds={y:100,viewportWidth:winWidth/zoom,railWidth:56,railSide};
  layout.resizeView(p);
  const width=Math.max(1,extra);
  assert.deepEqual(at(pageA),{x:railSide==='left'?winWidth-sidebar-width:sidebar,width},'rail reservation is continuous');
  assert.equal(p.pageArea.width,width);
 }
}
shellZoom=1;winWidth=1200;p.bounds={y:100,viewportWidth:1200};mode(true,'left',false);
// 4. Split view: both panes move over; a split with Home hides the sidebar (body[data-split-home]) and reserves nothing.
p.split={ids:[1,2],rtl:false};children.push(pageB);layout.resizeView(p);
assert.equal(pageA.getBounds().x,48,'split view: the start pane begins beside the sidebar column');
assert.equal(pageB.getBounds().x+pageB.getBounds().width,1200,'split view: the end pane still reaches the window edge');
for(const zoom of [1,1.25,1.5,2])for(const rtl of [false,true]){
 shellZoom=zoom;
 const gap=Math.round(6*zoom),sidebar=Math.round(48*zoom);
 winWidth=sidebar+Math.round(56*zoom)+1;
 p.split={ids:[1,2],rtl};
 mode(true,rtl?'left':'right',false);
 p.bounds={y:100,viewportWidth:winWidth/zoom,railWidth:56,railShift:140,railSide:rtl?'right':'left'};
 layout.resizeView(p);
 const left=at(rtl?pageB:pageA),right=at(rtl?pageA:pageB);
 assert.equal(right.x-left.x-left.width,gap,'preserve the splitter when the rail is too wide');
 assert.equal(p.pageArea.width,gap+2);
 assert.equal(rtl?left.x:winWidth-right.x-right.width,sidebar);
}
shellZoom=1;winWidth=1200;p.bounds={y:100,viewportWidth:1200};mode(true,'left',false);
p.split={ids:[1,3],rtl:false};layout.resizeView(p);
assert.equal(pageA.getBounds().x,0,'split with Home: the sidebar is hidden there (theme-system.css), so nothing is reserved');
p.split=null;children.splice(children.indexOf(pageB),1);layout.resizeView(p);
// A shell-only tab must not keep the geometry that belonged to the old website.
assert.ok(p.pageArea,'a website supplies its visible area');
p.activeId=3;layout.resizeView(p);
assert.equal(p.pageArea,null,'the old page bounds do not survive a shell-only tab');
p.activeId=1;layout.resizeView(p);
// 5. Website fullscreen still fills the window.
p.websiteFullscreen=true;layout.resizeView(p);assert.deepEqual(at(pageA),{x:0,width:1200},'website fullscreen ignores the sidebar');p.websiteFullscreen=false;
// 6. On hover: nothing is reserved, the page reaches the edge.
mode(true,'left',true);
assert.equal(p.sidebarWidth,0,'«On hover» reserves nothing');
assert.deepEqual(at(pageA),{x:0,width:1200},'«On hover»: the page reaches the window edge');
assert.equal(p.sidebarHover,true,'main knows the sidebar waits at the edge');
// 7. Edge hover: a mouse move on the page's outer edge tells the shell, once; moving away tells it again; the page keeps
//    the event (never prevented: it still gets its own mouse, wheel and clicks there).
const edgeSent=()=>ui.webContents.sent.filter(([c])=>c==='kinan:sidebar-edge').map(([,v])=>v);
const move=(x,y=300,type='mouseMove')=>pageA.webContents.emit('before-mouse-event',{type,x,y,modifiers:[]});
ui.webContents.sent.length=0;
assert.equal(move(2),false,'the edge move still reaches the page');
move(3);move(400);
assert.deepEqual(edgeSent(),[true,false],'the shell hears the edge once when the pointer reaches it and once when it leaves');
move(2);move(2,300,'mouseDown');
assert.deepEqual(edgeSent(),[true,false,true,false],'pressing a button at the edge (a scrollbar drag) cancels the reveal');
ui.webContents.sent.length=0;move(2);
ui.webContents.emit('did-finish-load');move(2);move(3);move(400);
assert.deepEqual(edgeSent(),[true,true,false],'a fresh shell accepts the same edge again without repeated hover events');
mode(true,'right',true);ui.webContents.sent.length=0;move(2);move(1197);
assert.deepEqual(edgeSent(),[true],'on the right side only the right edge counts');
move(600);ui.webContents.sent.length=0;
mode(true,'left',false);move(2);
assert.deepEqual(edgeSent(),[],'«Always» has no edge reveal');
mode(false,'left',false);move(2);
assert.deepEqual(edgeSent(),[],'«Hidden» has no edge reveal');
assert.equal(p.sidebarWidth,0,'«Hidden» reserves nothing');
mode(true,'left',true);p.overlayOpen=true;layout.resizeView(p);ui.webContents.sent.length=0;move(2);
assert.deepEqual(edgeSent(),[],'while a panel holds the shell above the page, the page edge does not reveal the sidebar');
p.overlayOpen=false;layout.resizeView(p);

// Instrument the actual page input listener with an ordinary steady mouse burst.
let nativeChecks=0,measurements=0;
win.isDestroyed=()=>{nativeChecks++;return false};
ui.webContents.isDestroyed=()=>{nativeChecks++;return false};
const geometry=pageA.getBounds;
pageA.getBounds=()=>{measurements++;return geometry()};
mode(true,'left',false);nativeChecks=measurements=0;
for(let i=0;i<10000;i++)move(300+(i%10));
assert.equal(nativeChecks,0,'steady page moves skip native liveness checks');
assert.equal(measurements,0,'steady page moves do not request geometry');
p.overlayOpen=true;layout.resizeView(p);nativeChecks=measurements=0;
assert.equal(move(20,100,'mouseWheel'),false,'native wheel is not consumed by pointer routing');
assert.equal(measurements,0,'wheel over a held overlay skips pointer geometry');
const forwarded=[];ui.webContents.sendInputEvent=input=>forwarded.push(input);
assert.equal(move(20,100,'mouseDown'),true,'raised shell receives press');
p.overlayOpen=false;
assert.equal(move(25,110),true,'captured drag continues when the shell lowers');
assert.deepEqual(forwarded[1].modifiers,['leftButtonDown']);
assert.equal(move(26,120,'mouseUp'),true,'captured drag receives its release');
assert.equal(move(27,121),false,'the next move returns to the page');
p.overlayOpen=true;p.overlayPassive=true;layout.resizeView(p);
assert.equal(move(24,120,'mouseDown'),false,'passive preview keeps native pointer presses on the page');
assert.equal(move(24,120,'mouseWheel'),false,'passive preview keeps the native wheel on the page');
p.overlayPassive=false;
p.overlayOpen=false;layout.resizeView(p);

// 7b. The Hark card (floating, starts at the bottom left) stays clear of the «Always» column.
{const frame=view('harkFrame'),hv=view('harkView'),kids=[];
 const w2={...win,contentView:{...win.contentView,children:kids,addChildView(v,i){const a=kids.indexOf(v);if(a>=0)kids.splice(a,1);if(Number.isInteger(i))kids.splice(i,0,v);else kids.push(v)},removeChildView(v){const a=kids.indexOf(v);if(a>=0)kids.splice(a,1)}}};
 const lay=createViewLayout({getStore:()=>({uiPreferences:{},history:[]}),getVideoSkipService:()=>null,attachView(){},harkCardReady:()=>true,localPage,notify(){},pageOwners:new Map(),persistSoon(){},safeWebURL:()=>true});
 const cardUi=view('cardShell');
 const q={win:w2,ui:cardUi,tabs:[{id:1,url:'https://example.com/',view:pageA},{id:3,url:'kinan://home'}],activeId:1,bounds:{y:100,viewportWidth:1200},sidebarWidth:48,sidebarSide:'left',overlayOpen:false,
  harkCard:{open:true,rect:{x:0,y:200,width:360,height:520},frame,view:hv}};
 kids.push(cardUi,pageA);lay.resizeView(q);lay.resizeView(q);
 assert.equal(frame.placements.length,1,'unchanged Hark frame bounds are not written twice');
 assert.equal(hv.placements.length,1,'unchanged Hark content bounds are not written twice');
 assert.equal(q.harkCard.rect.x,48,'the Hark card starts beside the «Always» column, not over it');
 q.sidebarSide='right';q.harkCard.rect={x:900,y:200,width:360,height:520};lay.resizeView(q);
 assert.equal(q.harkCard.rect.x+q.harkCard.rect.width,1152,'on the right side the card ends at the column');
 q.sidebarWidth=0;q.harkCard.rect={x:0,y:200,width:360,height:520};lay.resizeView(q);
 assert.equal(q.harkCard.rect.x,0,'«On hover» leaves the card where it is');
 q.activeId=3;q.overlayOpen=true;
 cardUi.webContents.sent.length=0;lay.resizeView(q);lay.resizeView(q);
 const holes=()=>cardUi.webContents.sent.filter(([c])=>c==='kinan:hark-hole').map(([,v])=>v);
 const rect={...q.harkCard.rect,contentWidth:1200};
 assert.deepEqual(holes(),[rect],'Home overlay gets exactly one Hark hole for a stable layout');
 cardUi.webContents.emit('did-finish-load');lay.resizeView(q);
 assert.deepEqual(holes(),[rect,rect],'a reloaded shell gets the live hole once, even when its bounds did not change');
 q.harkCard.collapsed=true;lay.resizeView(q);
 const count=frame.placements.length;lay.resizeView(q);
 assert.equal(frame.placements.length,count,'unchanged collapsed Hark bounds are not written twice');
 q.harkCard.open=false;lay.resizeView(q);const cleared=holes().length;
 assert.equal(holes().at(-1),null);
 cardUi.webContents.emit('did-finish-load');
 assert.equal(holes().length,cleared,'a fresh shell does not restore the closed Hark hole');
}

// 8. The shell: no page list, the canvas button, the hover reveal raised passively like the expanded tab rail.
const kx=read('ui/kinan-experience.js'),body=kx.slice(kx.indexOf(' function sidebar(){'),kx.indexOf(' function sync(){'));
assert(!/\['kinan:\/\/home','kinan:\/\/bookmarks','kinan:\/\/settings'\]\.includes\(activeURL\)/.test(body),'sidebar() no longer limits the sidebar to Home, Bookmarks and Settings');
assert(body.includes("['canvas','canvas','canvasTitle']"),'the sidebar has the Spatial canvas button (icon canvas, label canvasTitle)');
assert(/kinan-canvas-open/.test(body),'the canvas button is active while the canvas is open');
assert(/api\.sidebarLayout\(visible,side,auto\)/.test(body),'the shell tells main the mode (Always reserves, On hover does not)');
assert(/x\.dataset\.kxSidebar==='canvas'\)return void window\.KinanCanvas\?\.toggle\(\)/.test(kx),'the canvas button runs the same action as #canvasToolbar and the canvas command');
const app=read('ui/app.js');
assert(/api\.sidebarLayout\(!\$\('quickSidebar'\)\.hidden,side,pref\.sidebarAutoHide===true\)/.test(app),'a language flip keeps the mode');
const overlayFns=app.slice(app.indexOf('function hasOpenOverlay('),app.indexOf('function overlay('));
assert.equal((overlayFns.match(/kx-sidebar-peek/g)||[]).length,2,'the revealed sidebar raises the shell passively (hasOpenOverlay and passiveOverlayOnly), like the expanded tab rail');
const preload=read('electron/preload.js');
assert(preload.includes("api.onSidebarEdge=fn=>{const cb=(_e,value)=>fn(value===true);ipcRenderer.on('kinan:sidebar-edge',cb)"),'the shell listens to kinan:sidebar-edge');
const events=require('./ui-source.js').partSource('app-events.js');
assert(/api\.onSidebarEdge\?\.\(/.test(events)&&/setSidebarPeek/.test(events),'the shell reveals the sidebar from the page edge');
const css=read('ui/experience-v2.css');
assert(/\.kx-sidebar-peek\.kx-sidebar-auto #quickSidebar\{left:0\}/.test(css)&&/body\[data-kx-side="right"\]\.kx-sidebar-peek\.kx-sidebar-auto #quickSidebar\{left:auto;right:0\}/.test(css),'the revealed sidebar slides in on either side');
const canvasCss=read('ui/canvas.css');
assert(/body\.kinan-canvas-open:not\(\.website-fullscreen\) #quickSidebar\{z-index:/.test(canvasCss)&&/\.kinan-canvas\{[^}]*var\(--kx-sidebar-reserve/.test(canvasCss),'the sidebar stays above the canvas, which keeps out of the reserved column');
// sendBounds: «On hover» never reserves the slid-in sidebar's width (it floats over the page).
const shell=require('./ui-source.js').appSource();let sent;
const rail={hidden:false,getBoundingClientRect:()=>({width:48,right:48})};
const metrics=vm.createContext({window:{devicePixelRatio:1},innerWidth:1366,api:{bounds:value=>{sent=value;return Promise.resolve()}},getComputedStyle:()=>({display:'flex'}),
 document:{documentElement:{style:{getPropertyValue:()=>'',setProperty:()=>{}}},body:{classList:{contains:c=>c==='kx-sidebar-auto'}}},locale:'ar',
 sidebarSideFor:()=>'left',chromePopoverTop:()=>96,$:id=>id==='quickSidebar'?rail:{getBoundingClientRect:()=>({bottom:132})}});
vm.runInContext(shell.slice(shell.indexOf('let boundsFrame='),shell.indexOf('// Screen readers name a dialog') /* split plan phase 3: bookmarkFolderName moved to ui/features/bookmark-bar.js */)+';this.send=sendBounds',metrics);
metrics.send();assert.equal(sent.sidebarWidth,0,'a slid-in «On hover» sidebar floats over the page and reserves nothing');
// The words: Arabic and English for the new button's tooltip.
const i18n=read('ui/i18n.js');
assert(i18n.includes('"canvasTitle":"اللوح المكاني"')&&i18n.includes('"canvasTitle":"Spatial canvas"'),'the canvas button has its Arabic and English label');
console.log('PASS sidebar on all pages: «Always» reserves 48px beside every page (zoom, tab rail, split view, fullscreen), «On hover» reserves nothing and slides in from the page edge, and the sidebar opens the spatial canvas.');
