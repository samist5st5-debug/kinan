'use strict';
// Owns the floating card, its page and all their resources. No main globals or browser theme.
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {applyFloatingMaterial,roundedShape} = require('./floating-material.js');
const {cornersOf}=require('./floating-corners.js');
const BAR_FILE = path.join(__dirname, 'floating-bar.html');
const BAR_URL = pathToFileURL(BAR_FILE).href;
const {SEARCH,searchEngine,searchHome}=require('./floating-search.js');
const I18N=require('../../ui/i18n.js');
const PAGE_FILE=path.join(__dirname,'floating-page.html');
const {allowPopup,documentURLAllowed,webOrigin}=require('../popup-policy.js');
// Addresses for other programs (zoommtg:, mailto:...) take the tabs' path (external-links.js): same question, block list,
// per-site "Always allow" and click rules, with the floating window as the question's window.
const {notWeb}=require('../external-links.js');

// A bare host may carry a port (`example.com:8080`, `localhost:3000`). Requiring a real
// TLD or an IP literal stops a decimal like `1.5` from being normalised into `1.0.0.5`.
// The add-on tools («الإضافات») the main toolbar shows — its toolbarItems list (handed in by main.js as getToolbarItems:
// the same list and order the shell's applyToolbarItems reads in ui/app.js, whether a tool sits on the toolbar or in its
// add-ons launcher) — limited to the ones that can act on the floating page (their floating actions in the feature). A
// profile that never saved the list has the shell's DEFAULT_TOOLBAR_ITEMS order. scripts/floating-browser-qa.js keeps
// the two in step. Layout data only: the floating windows still take no colour from the main browser.
// adblock, vpn, videoSkip toggle on the floating page; screenshot copies the floating page; private, settings and
// bookmarks act in a main window as their toolbar icons do. The rest of the shell's icons need its own panels (not here).
const FLOATING_TOOLS=Object.freeze({adblock:'adblock',vpn:'vpn',videoSkip:'video-skip',screenshot:'screenshot',private:'private',settings:'settings',bookmarks:'bookmarks'});
const MAIN_DEFAULT_TOOLS=Object.freeze(['adblock','private','vpn','videoSkip','screenshot']);
function floatingTools(saved){
 const list=Array.isArray(saved)?saved:MAIN_DEFAULT_TOOLS;
 return [...new Set(list.filter(id=>typeof id==='string'&&Object.hasOwn(FLOATING_TOOLS,id)))].map(id=>FLOATING_TOOLS[id]);
}
const HOST_PORT = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?$/i;
function looksLikeHost(value) {
  const authority = value.split(/[/?#]/, 1)[0];
  if (!authority) return false;
  if (/^localhost(?::\d{1,5})?$/i.test(authority)) return true;
  if (/^\[[0-9a-f:.]+\](?::\d{1,5})?$/i.test(authority)) return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?$/.test(authority)) return true;
  return HOST_PORT.test(authority);
}
// A typed address without a scheme is read by the main address bar's own rules (ui/address-input.js addressTarget:
// localhost and loopback open over http, a real or local domain or an IP opens, «3.14» or «file.pdf» is searched).
// Audit 2026-12-16 #1: the floating bar sent every bare host to https, so `localhost:3000` or `127.0.0.1:8080` failed
// with ERR_SSL_PROTOCOL_ERROR. A device on the local network (a private IPv4 address, or a .local/.lan/.home/.internal
// name: a router, a printer, a NAS) almost never has a certificate, so it opens over http too; `https://` typed in full
// is kept as typed.
const {addressTarget}=require('../../ui/address-input.js');
const LAN_IP=/^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254)\.\d+\.\d+$/;
const LAN_NAME=/\.(?:local|lan|home|internal|intranet)$/i;
function plainHttpHost(host){const h=String(host||'').toLowerCase();return LAN_IP.test(h)||LAN_NAME.test(h)}
function typedAddress(value){
  const target=addressTarget(value);if(!target)return null;
  try{const url=new URL(target);if(url.protocol==='https:'&&plainHttpHost(url.hostname))return 'http://'+value;}catch{return null}
  return target;
}
function webAddress(input, engine = 'google') {
  const value = typeof input === 'string' ? input.trim().slice(0, 8192) : '';
  if (!value) return null;
  const search = SEARCH[searchEngine(engine)] + encodeURIComponent(value);
  let target;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    target = value; // explicit scheme, validated below
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z][a-z0-9+.-]*:\d/i.test(value)) {
    return null; // mailto:, javascript:, data:, file: without // are never browsable here
  } else if (value.startsWith('//')) {
    target = looksLikeHost(value.slice(2)) ? 'https:' + value : search;
  } else {
    target = typedAddress(value) || search;
  }
  try {
    const url = new URL(target);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

// Floating tabs (2026-12-16): the floating window holds tabs like the main window's horizontal strip. Every tab has its own
// page (a WebContentsView in the one page window; only the current tab, or both halves of a split, are shown) and its own
// page state (loading phase, failure, reader view, warning page, click gesture). A page that opens a window
// (window.open, target=_blank, a sign-in popup) gets a tab beside its opener, with the native guest (opener and POST kept),
// instead of a second floating bar. Tabs, their groups, pins, accounts and split are kept in store.floatingTabs
// (feature: persist), so they come back after collapsing, closing and reopening the floating window, or a restart.
// The main window's group colours (ui/features/tab-context-menu.js GROUP_COLOR_IDS), each named by its tabColor_ key.
const MAX_TABS=40,GROUP_COLORS=['blue','red','yellow','green','pink','purple','cyan','orange','grey'];
function createFloatingBrowser({
  BrowserWindow, WebContentsView, screen, session, getStore,
  prepareSession = async () => {}, prepareContents = () => {},
  onZoom = () => {}, onAction = () => {}, onClose = () => {}, onClosed = () => {}, onPage = () => {}, onPageDisposed = () => {},
  onContextMenu=()=>{},onVisit=()=>{},onFavicon=()=>{},userAgent='',initialPosition=null,popupBlocked=()=>false,popupNavigationBlocked=()=>false,warn = () => {},siteDark = () => null,
  externalLinks=null,openTab=()=>false,popupBlocking=()=>true,getToolbarItems=()=>null,getTabPreferences=()=>({}),readerDocument=async()=>null,
  securityPage=()=>null,dialog=null,nativeText=key=>key,
  // Floating tabs: accounts as the main browser keeps them ({id,name,color}) and the session of one (main.js accountSession),
  // the saved tabs to start from, and where to keep them when they change.
  getAccounts=()=>[],accountSession=()=>null,savedTabs=()=>null,saveTabs=()=>{},siteIcon=()=>'',
  // The main browser's corner setting (look.radius), and the system whose native window shapes follow it (floating-corners.js).
  getCorners=()=>'soft',platform=process.platform
}) {
  let bar = null, pageWindow = null;
  let position = initialPosition, expanded = false, generation = 0, collapses = 0;
  let manualFullscreen=false,htmlFullscreen=false;
  let disposeMaterial = () => {},disposeScreen=()=>{},downloadProbe=null;
  let tabs=[],activeId=0,groups=[],split=null,nextId=1,nextGroup=1,restored=false;
  let hangPrompt=null,publishTimer=null;
  const downloadSessions=new Map(); // session -> listener (one per session the tabs use)
  const live = win => win && !win.isDestroyed();
  const wcOf=t=>t?.view?.webContents&&!t.view.webContents.isDestroyed()?t.view.webContents:null;
  const active=()=>tabs.find(t=>t.id===activeId)||null;
  const tabOf=wc=>wc?tabs.find(t=>wcOf(t)===wc)||null:null;
  // The current tab's page first (callers read contents()[0] as «the page»), then every other loaded tab.
  const contents=()=>{const a=wcOf(active());return [...(a?[a]:[]),...tabs.map(wcOf).filter(wc=>wc&&wc!==a)]};
  const page=()=>wcOf(active());
  function makeTab({url='',title='',pinned=false,groupId=null,accountId=null,opener=0}={}){
    return {id:nextId++,view:null,url,title,favicon:'',loading:false,audible:false,muted:false,pinned,groupId,accountId,opener,
      phase:'',errorCode:'',lastURL:url,loadingURL:'',hasDocument:false,reader:null,warning:null,documentOrigin:'',downloadGeneration:-1,
      loadTimer:null,popupIntent:null,hungReload:false,shot:'',activatedAt:0,
      // The page's click state, shaped like a tab's (controlClickAt, controlClick, externalQuiet, externalLastAt): the popup
      // policy and external-links.js read and write it exactly as they do for a tab.
      gate:{id:0,controlClickAt:0,controlClick:null,externalQuiet:null,externalLastAt:0,subframeExternal:null}};
  }
  const clearLoad=t=>{if(t?.loadTimer)clearTimeout(t.loadTimer);if(t)t.loadTimer=null};
  const hostOf=url=>{try{return new URL(url).hostname}catch{return ''}};
  const accountOk=id=>!!id&&getAccounts().some(a=>a.id===id);

  // ---- restore and persist ----
  function restore(){
    if(restored)return;restored=true;
    const saved=savedTabs();if(!saved||!Array.isArray(saved.tabs))return;
    const gmap=new Map();
    for(const g of Array.isArray(saved.groups)?saved.groups:[]){if(!g||typeof g.id!=='string')continue;const id='g'+nextGroup++;gmap.set(g.id,id);groups.push({id,name:String(g.name||'').slice(0,60),color:GROUP_COLORS.includes(g.color)?g.color:'blue',collapsed:g.collapsed===true})}
    for(const s of saved.tabs.slice(0,MAX_TABS)){
      const url=typeof s?.url==='string'&&/^https?:\/\//i.test(s.url)?s.url:'';if(!url)continue;
      tabs.push(makeTab({url,title:String(s.title||'').slice(0,300),pinned:s.pinned===true,groupId:gmap.get(s.groupId)||null,accountId:accountOk(s.accountId)?s.accountId:null}));
    }
    const at=Number.isInteger(saved.active)?saved.active:0;activeId=(tabs[at]||tabs[0])?.id||0;
    if(Array.isArray(saved.split)&&saved.split.length===2&&tabs[saved.split[0]]&&tabs[saved.split[1]]&&saved.split[0]!==saved.split[1])split={ids:[tabs[saved.split[0]].id,tabs[saved.split[1]].id]};
    tidy();
  }
  function snapshot(){
    const list=tabs.filter(t=>/^https?:\/\//i.test(tabURL(t)));
    return {tabs:list.map(t=>({url:tabURL(t),title:String(t.title||'').slice(0,300),pinned:t.pinned,groupId:t.groupId,accountId:t.accountId})),
      active:Math.max(0,list.findIndex(t=>t.id===activeId)),groups:groups.map(g=>({id:g.id,name:g.name,color:g.color,collapsed:g.collapsed})),
      split:split?split.ids.map(id=>list.findIndex(t=>t.id===id)):null};
  }
  // Pinned tabs first, the tabs of a group side by side (where its first tab is), groups without tabs gone, a split of two
  // tabs that still exist: the same order rules as the main strip keeps.
  function tidy(){
    const pins=tabs.filter(t=>t.pinned),rest=tabs.filter(t=>!t.pinned);for(const t of pins)t.groupId=null;
    const out=[],placed=new Set();
    for(const t of rest){if(!t.groupId){out.push(t);continue}if(placed.has(t.groupId))continue;placed.add(t.groupId);out.push(...rest.filter(x=>x.groupId===t.groupId))}
    tabs=[...pins,...out];
    groups=groups.filter(g=>tabs.some(t=>t.groupId===g.id));
    if(split&&!(split.ids.length===2&&split.ids.every(id=>tabs.some(t=>t.id===id))))split=null;
    if(!tabs.some(t=>t.id===activeId))activeId=tabs[0]?.id||0;
  }
  function changed(){tidy();try{saveTabs(snapshot())}catch{}publish()}
  // Corners (2026-12-17): the bar's sheet and its tab row draw the main browser's corner setting with the main window's
  // tokens (floating-surface.css); main tells each document the setting (floating:corners) when it loads and when it
  // changes. The windows' native shapes follow too: the bar's click-through region (Windows) and the page window.
  function corners(){return cornersOf(getCorners())}
  function sendCorners(win){if(live(win)&&!win.webContents.isDestroyed())win.webContents.send('floating:corners',corners().name)}
  // The page window is an opaque native window (no CSS corner): on Windows its region is cut to the main window's page
  // card corner (floating-corners.js PAGE_RADIUS, 5/10/14px), square in fullscreen. The region has no antialiasing (a 1px stair
  // at the corner); other systems keep the window's own corners.
  function shapePage(){
    if(platform!=='win32'||!live(pageWindow))return;
    try{const full=manualFullscreen||htmlFullscreen||pageWindow.isFullScreen(),b=pageWindow.getBounds();pageWindow.setShape?.(full?[]:roundedShape(b.width,b.height,corners().page))}catch{}
  }
  function restyle(){sendCorners(bar);disposeMaterial.reshape?.();shapePage();publish()}

  function tabURL(t){const wc=wcOf(t);if(!wc)return t.url||'';if(warningActive(t))return t.warning.url;if(readerActive(t))return t.reader.url;return wc.getURL()||t.url||''}
  function state() {
    const a=active(),wc=page(),prefs=getTabPreferences()||{};
    return {
      enabled: getStore().floatingBrowserEnabled === true,
      expanded,
      locale: getStore().language === 'en' ? 'en' : 'ar',
      tools: floatingTools(getToolbarItems()),
      url: pageURL(),
      searchEngine:searchEngine(getStore().searchEngine),phase:a?.phase||'',errorCode:a?.errorCode||'',
      fullscreen:manualFullscreen||htmlFullscreen,hasPage:live(pageWindow)&&!!a,
      canGoBack:!!wc?.navigationHistory.canGoBack(),
      canGoForward:!!wc?.navigationHistory.canGoForward(),
      // The tab row: what the main strip's tiles read (ui/features/tab-tile.js), for the floating window's tabs.
      activeId,split:split?{ids:split.ids.slice(),rtl:getStore().language!=='en'}:null,
      tabs:tabs.map(t=>{const url=tabURL(t),icon=siteIcon(url);return{id:t.id,url,title:t.title||'',favicon:icon,loading:!!t.loading,sleeping:!wcOf(t),loadFailed:t.phase==='error',
        pinned:t.pinned,groupId:t.groupId,accountId:t.accountId,muted:t.muted,audible:t.audible,siteGroup:null}}),
      groups:groups.map(g=>({...g})),accounts:getAccounts().map(a=>({id:a.id,name:a.name,color:a.color})),
      tabPrefs:{hoverPreview:prefs.tabHoverPreview===true,images:prefs.tabPreviewImages!==false,searchButton:prefs.tabSearchButton!==false},
      corners:{...corners()}
    };
  }
  function readerActive(t=active()){const wc=wcOf(t);return !!t?.reader&&!!wc&&wc.getURL()===t.reader.dataUrl}
  function warningActive(t=active()){const wc=wcOf(t);return !!t?.warning&&!!wc&&wc.getURL()===t.warning.dataUrl}
  // The page's address as the user knows it: the article's own address while the reader view is shown, the failed address
  // while a warning page stands in for it.
  function pageURL(){const a=active();return a?tabURL(a):''}
  function readerState(){const a=active();return{active:readerActive(a),url:readerActive(a)?a.reader.url:''}}
  async function toggleReader(){
    const t=active(),wc=wcOf(t);if(!wc||!live(pageWindow))return false;
    if(readerActive(t)){
      const target=t.reader.url;t.reader=null;
      try{if(wc.navigationHistory.canGoBack())wc.navigationHistory.goBack();else void wc.loadURL(target).catch(()=>{})}catch{return false}
      publish();return true;
    }
    const url=wc.getURL();if(!/^https?:\/\//i.test(url))return false;
    const dataUrl=await readerDocument(wc);
    // Audit #13: the page moved on while the article was read: nothing to say (null), not «this is no article» (false).
    if(page()!==wc||wc.getURL()!==url)return null;
    if(!dataUrl)return false;
    t.reader={url,dataUrl};t.loadingURL=dataUrl;
    try{await wc.loadURL(dataUrl)}catch{if(t.reader?.dataUrl===dataUrl)t.reader=null;publish();return false}
    reveal();publish();return readerActive(t);
  }
  function reveal(){if(!live(pageWindow))return;expanded=true;layoutPage();showViews();pageWindow.show()}
  // A panel's action that needs the page in view (a screenshot of it) shows the collapsed page again.
  function expand(){if(!live(pageWindow)||!page())return false;if(!expanded){reveal();publish()}return true}
  function toast(key){if(live(bar)&&!bar.webContents.isDestroyed()&&typeof key==='string')bar.webContents.send('floating:toast',key)}
  function publishPage(){
    if(!live(pageWindow)||pageWindow.webContents.isDestroyed())return;
    const a=active(),phase=a?.phase||'',locale=getStore().language==='en'?'en':'ar',key=phase==='error'?'Error':phase==='download'?'Download':'Loading';
    pageWindow.webContents.send('floating:page-state',{locale,title:I18N.t(locale,'kxFloatPage'+key),detail:I18N.t(locale,'kxFloatPage'+key+'Help'),code:a?.errorCode||''});
  }
  function showPhase(t,next,code=''){
    if(!t)return;
    t.phase=next;t.errorCode=String(code).match(/^ERR_[A-Z_]+$/)?.[0]||'';
    clearLoad(t);
    if(t.phase==='loading'){t.loadTimer=setTimeout(()=>{t.loadTimer=null;showPhase(t,'error','ERR_TIMED_OUT');wcOf(t)?.stop?.()},30000);t.loadTimer.unref?.()}
    showViews();publish();
  }
  // State changes come in bursts (a load, a title, an icon): the bar gets one message per turn of the event loop.
  function publish() {
    if(publishTimer)return;
    publishTimer=setImmediate(()=>{publishTimer=null;publishNow()});
  }
  function publishNow(){
    publishPage();
    if (live(bar) && !bar.webContents.isDestroyed()) bar.webContents.send('floating:state', state());
  }
  function area() {
    return position
      ? screen.getDisplayMatching({...position, width: 1, height: 1}).workArea
      : screen.getPrimaryDisplay().workArea;
  }
  // The window holds the tab row (TAB_ROW px, the main strip's tiles) over the 38px Glassline bar, in one glass sheet.
  const TAB_ROW=46,BAR_ROW=38,FRAME=2;
  function barBounds() {
    const a = area();
    // Never wider than the work area: a 320px floor overflowed narrow monitors.
    const width = Math.min(1040, Math.max(240, a.width - 32), a.width), height = TAB_ROW+BAR_ROW+FRAME;
    const centered = a.x + (a.width - width) / 2;
    return {
      x: Math.round(Math.max(a.x, Math.min(position?.x ?? centered, a.x + a.width - width))),
      y: Math.round(Math.max(a.y, Math.min(position?.y ?? a.y + 32, a.y + a.height - height))),
      width, height
    };
  }
  function settleDownload(value){
    const probe=downloadProbe;downloadProbe=null;
    if(probe){clearTimeout(probe.timer);probe.resolve(value)}
  }
  function awaitDownload(t,current){
    if(t.downloadGeneration===current)return Promise.resolve(true);
    settleDownload(false);
    return new Promise(resolve=>{
      const timer=setTimeout(()=>settleDownload(false),250);
      downloadProbe={generation:current,tab:t,resolve,timer};
    });
  }
  // Bounds are only set when they change: the bar's move events repeat layoutPage, and every repeated
  // setBounds made the window and the page lay out and paint again (hundreds of times leaving fullscreen).
  const sameBounds=(a,b)=>a.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height;
  // The tabs in view: the current one, or both halves of a split when the current tab is in it (the right half on the
  // right, as the main window lays a split out).
  function shownTabs(){const a=active();if(!a)return[];if(split&&split.ids.includes(a.id)){const pair=split.ids.map(id=>tabs.find(t=>t.id===id)).filter(Boolean);return pair.length===2?pair:[a]}return[a]}
  function showViews(){
    if(!live(pageWindow))return;
    const shown=shownTabs(),size=pageWindow.getContentSize?.()||[pageWindow.getBounds().width,pageWindow.getBounds().height];
    const W=Math.max(1,size[0]),H=Math.max(1,size[1]),GAP=4,full=manualFullscreen||htmlFullscreen;
    const pair=shown.length===2&&!full,rtl=getStore().language!=='en';
    for(const t of tabs){
      if(!t.view)continue;
      const index=shown.indexOf(t),visible=index>=0&&(!full||t===active());
      const ready=!t.phase||t.phase==='loading'&&t.hasDocument;
      t.view.setVisible?.(visible&&ready);
      if(!visible)continue;
      let bounds={x:0,y:0,width:W,height:H};
      if(pair){const half=Math.floor((W-GAP)/2),first=(index===0)!==rtl;bounds={x:first?0:W-half,y:0,width:half,height:H}}
      if(!sameBounds(t.view.getBounds(),bounds))t.view.setBounds(bounds);
    }
  }
  function fitPage(){showViews()}
  function layoutPage() {
    if (!live(bar) || !live(pageWindow)) return;
    if(manualFullscreen||htmlFullscreen){fitPage();return}
    // Still on its way out of fullscreen: leave-full-screen lays it out once at its floating size.
    if(pageWindow.isFullScreen())return;
    const b = bar.getBounds(), a = area();
    const below = a.y + a.height - (b.y + b.height + 8),above = b.y - a.y - 8;
    // Audit #14: with under 120px free above and below the bar, the page is never pushed past the work area: it takes
    // the 120px it needs inside the work area (over the bar's edge if it must) instead of spilling off the screen.
    let height = Math.min(560, Math.max(below, above)), y = below >= above ? b.y + b.height + 8 : b.y - height - 8;
    if(height<120){height=Math.min(120,a.height);y=below>=above?a.y+a.height-height:a.y}
    const bounds={x:b.x,y:Math.round(Math.max(a.y,Math.min(y,a.y+a.height-height))),width:b.width,height:Math.round(height)};
    if(!sameBounds(pageWindow.getBounds(),bounds))pageWindow.setBounds(bounds);
    fitPage();
  }
  // Fullscreen is one window change: the page follows the window (resize -> fitPage) and the floating size comes
  // back once, on leave-full-screen, instead of being set while the window is still fullscreen.
  function applyFullscreen(){
    if(!live(pageWindow))return;
    const wanted=manualFullscreen||htmlFullscreen;
    if(wanted){if(live(bar))bar.hide();pageWindow.show();pageWindow.focus?.()}
    // A non-resizable Windows host keeps its floating size constraints in fullscreen.
    // Unlock it for the native transition and restore the lock only after leaving.
    if(wanted&&process.platform==='win32')pageWindow.setResizable?.(true);
    if(pageWindow.isFullScreen()!==wanted)pageWindow.setFullScreen(wanted);
    else if(wanted)fitPage();
    else{if(live(bar))bar.showInactive();layoutPage()}
    publish();
  }
  function exitFullscreen(){
    manualFullscreen=false;htmlFullscreen=false;
    const wc=page();
    if(wc)void wc.executeJavaScript?.('document.fullscreenElement ? document.exitFullscreen() : undefined',true)?.catch(()=>{});
    applyFullscreen();
  }
  // The page's keys: the bar's own (Ctrl+L, Ctrl+H, Alt+arrows, F11, Esc out of fullscreen) and the main window's tab keys
  // (Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PageDown/PageUp, Ctrl+1..8, Ctrl+9 for the last tab).
  function zoomInput(event,input){
    if(input.type!=='keyDown'||!(input.control||input.meta)||input.alt)return false;
    const step=['+','='].includes(input.key)?1:input.key==='-'?-1:input.key==='0'?0:null;
    if(step===null)return false;
    event.preventDefault();onZoom(step);return true;
  }
  function keyInput(event,input){
    if(zoomInput(event,input))return;
    if(input.type!=='keyDown'||input.isAutoRepeat)return;
    const ctrl=(input.control||input.meta)&&!input.alt;
    if(ctrl&&/^l$/i.test(input.key)){event.preventDefault();focusAddress();return}
    if(ctrl&&/^h$/i.test(input.key)){event.preventDefault();void onAction('history');return}
    const tabKey=ctrl?tabShortcut(input):null;
    if(tabKey){event.preventDefault();void tabAction(tabKey.name,tabKey.data);return}
    if(input.alt&&['ArrowLeft','ArrowRight'].includes(input.key)){event.preventDefault();void action(input.key==='ArrowLeft'?'back':'forward');return}
    if(input.key==='F11'){event.preventDefault();void action('fullscreen')}
    else if(input.key==='Escape'){
      if(manualFullscreen||htmlFullscreen){event.preventDefault();exitFullscreen()} // Sites keep Escape for their own dialogs.
    }
  }
  function tabShortcut(input){
    const key=String(input.key||''),shift=!!input.shift;
    if(/^t$/i.test(key)&&!shift)return{name:'tab-new'};
    if(/^w$/i.test(key)&&!shift)return{name:'tab-close',data:{id:activeId}};
    if(key==='Tab')return{name:shift?'tab-previous':'tab-next'};
    if(key==='PageDown'&&!shift)return{name:'tab-next'};
    if(key==='PageUp'&&!shift)return{name:'tab-previous'};
    if(/^[1-9]$/.test(key)&&!shift)return{name:'tab-index',data:{index:Number(key)}};
    return null;
  }

  function focusAddress(){
    if(!live(bar))return;bar.show();bar.focus?.();bar.webContents.focus?.();bar.webContents.send('floating:focus-address');
  }
  // Collapse keeps the card and loaded pages available. Disable/quit destroys both windows.
  function collapse() {
    if(manualFullscreen||htmlFullscreen)exitFullscreen();
    // Audit 2026-12-16 #3: collapsing no longer cancels the navigation in flight (Esc right after Enter showed «request
    // failed» for a page that loaded); it only keeps a navigation still preparing from showing the page again.
    collapses++;
    if (live(pageWindow)) pageWindow.hide();
    expanded = false;
    publish();
    return true;
  }
  function releaseTab(t){
    clearLoad(t);if(downloadProbe?.tab===t)settleDownload(false);
    if(hangPrompt?.tab===t)closeHangPrompt();
    const view=t.view;t.view=null;t.loading=false;t.audible=false;t.hasDocument=false;
    if(view?.webContents&&!view.webContents.isDestroyed()){
      onPageDisposed(view.webContents);
      try{pageWindow?.contentView?.removeChildView?.(view)}catch{}
      view.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
      view.webContents.close({waitForBeforeUnload: false});
    }
  }
  function destroyPage() {
    settleDownload(false);for(const [ses,listener] of downloadSessions)ses.removeListener?.('will-download',listener);downloadSessions.clear();
    manualFullscreen=false;htmlFullscreen=false;closeHangPrompt();
    for(const t of tabs)releaseTab(t);
    const win = pageWindow;
    pageWindow = null;
    expanded = false;
    if (live(win)) win.destroy();
  }
  function stop() {
    generation++;
    disposeScreen();disposeScreen=()=>{};disposeMaterial();
    disposeMaterial = () => {};
    // The tabs are kept (store.floatingTabs) before their pages go, so the next start opens them again.
    if(tabs.length){try{saveTabs(snapshot())}catch{}}
    destroyPage();tabs=[];groups=[];split=null;activeId=0;restored=false;
    const win = bar;
    bar = null;
    if (live(win)) {
      const b = win.getBounds();
      position = {x: b.x, y: b.y};
      win.destroy();
    }
  }
  async function start() {
    restore();
    if (live(bar)) {
      bar.showInactive();
      if (expanded && live(pageWindow)) { layoutPage(); pageWindow.show();if(manualFullscreen||htmlFullscreen)bar.hide(); }
      return;
    }
    bar = new BrowserWindow({
      ...barBounds(), show: false, frame: false, transparent: true, resizable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, 'floating-preload.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false
      }
    });
    const win = bar;
    win.webContents.on('before-input-event',zoomInput);
    win.contentView.setBackgroundColor('#00000000');
    win.setMenuBarVisibility(false);
    win.setAlwaysOnTop(true, 'floating');
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('did-finish-load', () => {
      if (bar !== win) return;
      publishNow();
      win.showInactive();
    });
    win.on('move', () => {
      if (bar !== win || !live(win)) return;
      const moved = win.getBounds();
      position = {x: moved.x, y: moved.y};
      layoutPage();
    });
    win.on('close', event => {event.preventDefault();onClose()});
    win.on('closed', () => {
      if (bar !== win) return;
      bar = null;
      generation++;
      disposeScreen();disposeScreen=()=>{};disposeMaterial();
      if(tabs.length){try{saveTabs(snapshot())}catch{}}
      destroyPage();tabs=[];groups=[];split=null;activeId=0;restored=false;
      onClosed();
    });
    win.on('resize',layoutPage);
    const displayChanged=()=>{if(!live(win)||bar!==win)return;const b=barBounds();position={x:b.x,y:b.y};win.setBounds(b);layoutPage()};
    for(const name of ['display-added','display-removed','display-metrics-changed'])screen.on?.(name,displayChanged);
    disposeScreen=()=>{for(const name of ['display-added','display-removed','display-metrics-changed'])screen.removeListener?.(name,displayChanged)};
    win.webContents.on('dom-ready',()=>{if(bar===win)sendCorners(win)});
    disposeMaterial = applyFloatingMaterial(win, {onChange: publish, radius: ()=>corners().sheet});
    try { await win.loadFile(BAR_FILE); }
    catch {
      if (bar === win) { warn('floating-shell-load-failed'); stop(); }
      throw Error('floating-shell-load-failed');
    }
  }

  // The one page window: it holds every tab's page (only the shown ones visible) over the status page (loading, error,
  // download) that stands in for a page that is not ready.
  function ensureWindow(){
    if(live(pageWindow))return pageWindow;
    pageWindow = new BrowserWindow({
      show: false, frame: false, resizable:false, fullscreenable:true, skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#ffffff',
      webPreferences: {preload:path.join(__dirname,'floating-page-preload.js'),contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false}
    });
    const win = pageWindow;
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.webContents.on('did-finish-load',publishPage);
    win.webContents.on('before-input-event',keyInput);
    void win.loadFile(PAGE_FILE).then(publishPage).catch(()=>warn('floating-status-load-failed'));
    win.setMenuBarVisibility(false);
    win.setAlwaysOnTop(true, 'floating');
    win.on('resize',()=>{fitPage();shapePage()});
    win.on('enter-full-screen',()=>{fitPage();shapePage()});
    win.on('leave-full-screen',()=>{if(process.platform==='win32')win.setResizable?.(false);manualFullscreen=false;htmlFullscreen=false;if(live(bar))bar.showInactive();layoutPage();shapePage();publish()});
    win.on('closed', () => {
      if (pageWindow !== win) return;
      generation++;settleDownload(false);manualFullscreen=false;htmlFullscreen=false;closeHangPrompt();
      for(const t of tabs){clearLoad(t);const wc=t.view?.webContents;t.view=null;t.phase='';t.hasDocument=false;t.loading=false;if(wc&&!wc.isDestroyed()){onPageDisposed(wc);wc.close({waitForBeforeUnload:false})}}
      if(live(bar))bar.showInactive();
      pageWindow = null;
      expanded = false;
      publish();
    });
    return win;
  }
  function tabSession(t){if(t.accountId){const ses=accountSession(t.accountId);if(ses)return ses;t.accountId=null}return session.defaultSession}
  function watchDownloads(ses){
    if(!ses||downloadSessions.has(ses))return;
    const onDownload=(_event,item,sender)=>{
      const t=tabOf(sender);if(!t)return;const wc=sender;
      const urls=[item.getURL?.(),...(item.getURLChain?.()||[])];
      if(!urls.includes(t.loadingURL))return;
      t.downloadGeneration=generation;
      // Links clicked inside a page also download, without going through navigate().
      if(t.hasDocument){t.lastURL=wc.getURL()||t.lastURL;showPhase(t,'')}else showPhase(t,'download');
      if(downloadProbe?.generation===generation&&downloadProbe.tab===t)settleDownload(true);
    };
    ses.on?.('will-download',onDownload);downloadSessions.set(ses,onDownload);
  }
  // A tab's page: its WebContentsView (its account's session for an account tab), with every handler the single floating
  // page had, each one bound to its own tab.
  function ensureView(t,nativeGuest=null){
    if(wcOf(t))return wcOf(t);
    if(t.view)releaseTab(t);
    const win=ensureWindow(),ses=tabSession(t);
    // Remote content gets no privileged bridge. Full tab add-on integration is a separate
    // acceptance gate; downloads, network filtering and VPN policy use the existing session.
    const view = new WebContentsView({...(nativeGuest?{webContents:nativeGuest.webContents}:{}),webPreferences: {
      preload: path.join(__dirname,'..','page-preload.js'), session: ses, contextIsolation: true, nodeIntegration: false,
      sandbox: true, webviewTag: false, plugins: true, spellcheck: true,
      // Chrome's autoplay policy (V8): sound waits for a click on the page; muted autoplay still runs.
      autoplayPolicy: 'document-user-activation-required',
      // On Windows let applyFullscreen unlock the host before the HTML transition.
      disableHtmlFullscreenWindowResize:process.platform==='win32'
    }});
    t.view=view;const wc=view.webContents;
    // The floating window is a website window like any tab: the same site-dark choice, and it never writes settings.
    siteDark?.()?.attach(wc,{isPrivate:false});
    if(userAgent)wc.setUserAgent?.(userAgent);
    if(t.muted)wc.setAudioMuted?.(true);
    view.setVisible?.(false);
    win.contentView.addChildView(view);
    watchDownloads(wc.session||ses);
    const current=()=>t.view?.webContents===wc&&tabs.includes(t);
    const origin=()=>webOrigin(wc.getURL())?wc.getURL():t.documentOrigin;
    t.gate.id=wc.id;
    wc.setWindowOpenHandler(details=>{
      const source=origin(),intent=t.popupIntent;t.popupIntent=null;
      if(!current())return{action:'deny'};
      // window.open('zoommtg:...'): only right after a click, asked for the frame that was clicked (as in a tab).
      if(notWeb(details.url)){external(t,details.url,source,{requireClick:true,isMainFrame:t.gate.controlClick?.top!==false,frameUrl:t.gate.controlClick?.frame||''});return{action:'deny'}}
      if(!documentURLAllowed(details.url,source)||popupBlocked(details.url,source)||tabs.length>=MAX_TABS)return{action:'deny'};
      const policy=getStore().sitePermissions?.[webOrigin(source)]?.popups;
      const controlAt=t.gate.controlClickAt,click=t.gate.controlClick||null;
      // Popup blocking follows the tabs' switch (the ad blocker on and the site not excluded): popup-policy.js decides.
      if(!allowPopup({policy,blocking:popupBlocking(source)!==false,intent,controlAt,click,target:details.url,sourceURL:source}))return{action:'deny'};
      t.gate.controlClickAt=0;
      // Ctrl+click / middle click on a link (Chrome's background tab) opens a background tab here, as in the main window.
      const background=details.disposition==='background-tab';
      return{action:'allow',outlivesOpener:true,overrideBrowserWindowOptions:{webPreferences:{session:wc.session||session.defaultSession,sandbox:true,contextIsolation:true,nodeIntegration:false,nodeIntegrationInSubFrames:false,nodeIntegrationInWorker:false,webviewTag:false,autoplayPolicy:'document-user-activation-required',preload:path.join(__dirname,'..','page-preload.js')}},
        createWindow:options=>adoptTab(t,options,details.url,source,{controlClickAt:controlAt,controlClick:click},background)};
    });
    wc.on('will-navigate',(event,url)=>{
      // The reader page's «summary» chip is a reserved address a tab's window answers (reader-mode.js SUMMARY_URL); the
      // floating window has no summary card, so the press stays on the article instead of loading an address that never resolves.
      if(/^https:\/\/kinan-reader\.invalid\//i.test(url)){event.preventDefault();return}
      if(notWeb(url)){event.preventDefault();if(current())external(t,url,origin());return}
      if(t.opener&&popupNavigationBlocked(url,origin())){event.preventDefault();return}
      if(!documentURLAllowed(url,origin()))event.preventDefault()
    });
    wc.on('will-redirect',(event,url,_sameDocument,isMainFrame)=>{
      // A server redirect to another program's address: asked like a tab's (a frame needs a click inside it).
      if(notWeb(url)){event.preventDefault();if(current())external(t,url,origin(),{isMainFrame:isMainFrame!==false,frameUrl:String(event?.frame?.url||'')});return}
      if(t.opener&&popupNavigationBlocked(url,origin())){event.preventDefault();return}
      if(!documentURLAllowed(url,origin())){event.preventDefault();return}
      if(current()&&isMainFrame!==false){t.loadingURL=url;t.lastURL=url}
    });
    wc.on('did-start-navigation',(_event,url,sameDocument,isMainFrame)=>{
      // As in a tab: an iframe's app address keeps the click for the question; a new page drops the old click.
      if(current()&&isMainFrame===false&&notWeb(url))t.gate.subframeExternal={href:url,at:Date.now(),frameUrl:String(_event?.frame?.url||'')};
      if(current()&&isMainFrame!==false&&!sameDocument&&!notWeb(url)){t.gate.controlClickAt=0;t.gate.controlClick=null;t.popupIntent=null}
      if(!current()||isMainFrame===false||sameDocument||!documentURLAllowed(url,origin())||proceedLink(url))return;
      t.loadingURL=url;t.lastURL=url;t.url=url;showPhase(t,'loading');
    });
    const ready=()=>{if(!current()||wc.getURL()!==t.loadingURL)return;t.hasDocument=true;showPhase(t,'')};
    wc.on('dom-ready',ready);wc.on('did-finish-load',ready);
    wc.on('did-navigate',(_event,url)=>{if(current()){t.documentOrigin=webOrigin(url)||t.documentOrigin;if(/^https?:/i.test(url))t.url=url;onVisit(wc,url)}});
    wc.on('did-navigate-in-page',(_event,url,isMainFrame)=>{if(current()&&isMainFrame!==false){t.lastURL=url;t.loadingURL=url;t.url=url;onVisit(wc,url)}});
    wc.on('page-favicon-updated',(_event,urls)=>{if(current()&&Array.isArray(urls))onFavicon(wc,urls)});
    wc.on('page-title-updated',(_event,title)=>{if(current()){if(!readerActive(t)&&!warningActive(t))t.title=String(title||'').slice(0,300);onVisit(wc,wc.getURL(),true);publish()}});
    wc.on('context-menu',(_event,params)=>{if(current())onContextMenu(wc,params,t.view.getBounds())});
    wc.on('did-fail-load',(_event,code,description,url,isMainFrame)=>{
      if(!current()||isMainFrame===false||notWeb(url)||proceedLink(url)||t.loadingURL&&url!==t.loadingURL)return;
      if(showSecurityPage(t,wc,code,description,url))return;
      if(code===-3)return;
      showPhase(t,'error',description);
    });
    wc.on('render-process-gone',()=>{if(!current())return;if(hangPrompt?.tab===t)closeHangPrompt();if(t.hungReload){t.hungReload=false;return}t.hasDocument=false;showPhase(t,'error','ERR_RENDERER_FAILED')});
    // Audit #7: a page that stops answering gets the tabs' question (page-actions.js askAboutHungPage): wait, or reload it.
    wc.on('unresponsive',()=>{if(current())askAboutHang(t,wc)});
    wc.on('responsive',()=>{if(current()&&hangPrompt?.tab===t)closeHangPrompt()});
    wc.on('did-start-loading',()=>{if(current()){t.loading=true;publish()}});
    wc.on('did-stop-loading',()=>{if(current()){t.loading=false;publish()}});
    wc.on('audio-state-changed',event=>{if(current()){t.audible=!!(event?.audible??wc.isCurrentlyAudible?.());publish()}});
    for(const name of ['did-navigate','did-navigate-in-page'])wc.on(name,()=>{if(current())changed()});
    wc.on('before-input-event',keyInput);
    wc.on('enter-html-full-screen',()=>{if(current()&&t===active()){htmlFullscreen=true;applyFullscreen()}});
    wc.on('leave-html-full-screen',()=>{if(current()){htmlFullscreen=false;applyFullscreen()}});
    // The page closed itself (window.close() of a window it opened, a sign-in popup that is done): its tab closes.
    wc.on('close',()=>{if(current())void closeTab(t.id)});
    prepareContents(wc);
    onPage(wc);
    layoutPage();
    return wc;
  }
  const proceedLink=url=>{try{return new URL(url).hostname==='kinan-proceed.invalid'}catch{return false}};
  function showSecurityPage(t,wc,code,description,url){
    let failure=null;try{failure=securityPage({url,code,description,session:wc.session})}catch{}
    if(!failure?.markup)return false;
    let shown=url;if(failure.kind==='http'){try{const u=new URL(url);u.protocol='http:';shown=u.href}catch{}}
    const dataUrl='data:text/html;charset=utf-8,'+encodeURIComponent(failure.markup);
    t.warning={url:shown,dataUrl,kind:failure.kind,generation};t.lastURL=shown;t.loadingURL=dataUrl;t.hasDocument=true;
    // As in a tab, the failed address leaves no entry of its own: Back from the warning returns to the page before it.
    wc.once('did-navigate',()=>{try{const h=wc.navigationHistory,i=h.getActiveIndex()-1;if(i>=0&&h.getEntryAtIndex(i)?.url===url)h.removeEntryAtIndex(i)}catch{}});
    showPhase(t,'');void wc.loadURL(dataUrl).catch(()=>{});return true;
  }
  // The warning page's «back» button (security-pages.js token, main.js onBack): the page before, else the home page.
  function securityBack(wc){
    const t=tabOf(wc);if(!t)return false;
    t.warning=null;
    try{if(wc.navigationHistory.canGoBack()){wc.navigationHistory.goBack();return true}}catch{}
    void loadInTab(t,searchHome(getStore().searchEngine));return true;
  }
  function closeHangPrompt(){if(hangPrompt){hangPrompt.controller.abort();hangPrompt=null}}
  function askAboutHang(t,wc){
    if(hangPrompt||!dialog||!live(pageWindow))return;
    const controller=new AbortController(),prompt={tab:t,controller};hangPrompt=prompt;
    const host=hostOf(tabURL(t));
    dialog.showMessageBox(pageWindow,{type:'warning',title:nativeText('appName'),message:nativeText('pageHangTitle'),detail:host,
      buttons:[nativeText('pageHangWait'),nativeText('pageHangReload')],defaultId:0,cancelId:0,noLink:true,signal:controller.signal})
     .then(({response})=>{
       if(hangPrompt===prompt)hangPrompt=null;
       if(response!==1||wc.isDestroyed()||!tabs.includes(t)||wcOf(t)!==wc)return;
       t.hungReload=true; // the reload, not a crash: no error page
       try{wc.forcefullyCrashRenderer()}catch{}
       try{wc.reload()}catch{t.hungReload=false}
     }).catch(()=>{if(hangPrompt===prompt)hangPrompt=null});
  }
  // Loads an address in a tab (its page made if needed); the page is shown when the tab is the current one.
  async function loadInTab(t,url,{show=true}={}){
    const current = ++generation,seen=collapses;settleDownload(false);
    try {
      await prepareSession(tabSession(t));
      // Stop, a newer navigation or a closed tab invalidates pending session preparation.
      if (current !== generation || !live(bar) || !tabs.includes(t)) return false;
      const wc = ensureView(t);
      t.reader=null;t.warning=null;t.lastURL=url;t.loadingURL=url;t.url=url;t.downloadGeneration=-1;showPhase(t,'loading');
      prepareContents(wc);
      if(show&&t===active()&&collapses===seen)reveal();
      publish();
      await wc.loadURL(url);
      return current === generation;
    } catch(error) {
      if(current!==generation||!live(bar)||!tabs.includes(t))return false;
      // The security gate's warning page took the failure's place (did-fail-load): that is the page now, not an error.
      if(t.warning&&t.warning.generation===current)return true;
      // Electron's loadURL can reject with the abort of the load it replaced (the new tab's home page, still on its way when
      // the address was typed): «(-3) loading '<the other address>'». This load goes on; its own failure, if any, comes
      // through did-fail-load and the 30s timer.
      const message=String(error?.message||'');
      if(/\(-3\) loading '/.test(message)&&!message.includes("'"+url.slice(0,2048)+"'")&&wcOf(t))return true;
      const attachment=['ERR_ABORTED','ERR_FAILED'].includes(error?.code)?await awaitDownload(t,current):false;
      if(current!==generation||!live(bar))return false;
      if(attachment){
        if(t.hasDocument){t.lastURL=wcOf(t)?.getURL()||t.lastURL;showPhase(t,'')}
        else showPhase(t,'download');return true;
      }
      warn('floating-navigation-failed');if(t.errorCode!=='ERR_TIMED_OUT')showPhase(t,'error',error?.code);return false;
    }
  }
  // The address bar: the current tab goes there (a first tab is made when there is none).
  async function navigate(input) {
    const url = webAddress(input, getStore().searchEngine);
    if (!url || !live(bar)) return false;
    let t=active();
    if(!t){t=makeTab({url});tabs.push(t);activeId=t.id;changed()}
    return loadInTab(t,url);
  }
  // ---- tabs ----
  function activate(id,{show=true}={}){
    const t=tabs.find(x=>x.id===id);if(!t||!live(bar))return false;
    const before=active();
    if(before&&before!==t)void picture(before);
    activeId=t.id;t.activatedAt=Date.now();
    if(before&&before!==t&&(manualFullscreen||htmlFullscreen))exitFullscreen();
    // A tab restored from the last session (or whose page was closed) loads its page when it is opened.
    if(!wcOf(t)){if(t.url){void loadInTab(t,t.url,{show});return true}}
    if(show)reveal();else showViews();
    changed();return true;
  }
  // The hover card's picture of a page (as the main window keeps one per tab, electron/tab-snapshots.js): taken when the
  // tab is left, in memory only, and only while the main browser's «page picture in the preview» is on.
  async function picture(t){
    const prefs=getTabPreferences()||{},wc=wcOf(t);
    if(prefs.tabHoverPreview!==true||prefs.tabPreviewImages===false||!wc||!expanded||!/^https?:/i.test(tabURL(t)))return;
    try{const image=await wc.capturePage();if(image.isEmpty?.())return;t.shot=image.resize({width:320}).toJPEG(72).toString('base64')}catch{}
  }
  function insertAt(t,index){tabs.splice(Math.max(0,Math.min(index,tabs.length)),0,t)}
  // A new tab: after the current one (in its group), opened at the floating home page unless an address is given.
  function newTab({url='',accountId=null,after=activeId,activate:open=true,groupId}={}){
    if(tabs.length>=MAX_TABS||!live(bar))return false;
    const target=url&&webAddress(url)?webAddress(url):searchHome(getStore().searchEngine);
    const base=tabs.find(x=>x.id===after);
    const t=makeTab({url:target,accountId:accountOk(accountId)?accountId:null,groupId:groupId!==undefined?groupId:base&&!base.pinned?base.groupId:null});
    insertAt(t,base?tabs.indexOf(base)+1:tabs.length);
    if(open){activeId=t.id;t.activatedAt=Date.now()}
    changed();void loadInTab(t,target,{show:open});
    return t.id;
  }
  // A page's new window as a tab beside its opener (the native guest keeps window.opener and a POST body).
  function adoptTab(opener,options,url,source,click=null,background=false){
    if(!live(bar))throw Error('floating-popup-owner-closed');
    const t=makeTab({url,opener:opener.id,groupId:opener.pinned?null:opener.groupId,accountId:opener.accountId});
    t.documentOrigin=webOrigin(source);
    // The click's permission goes with the new tab (a tab's popup gets it too): its redirect to an app may be asked.
    if(click){t.gate.controlClickAt=click.controlClickAt||0;t.gate.controlClick=click.controlClick||null}
    let at=tabs.indexOf(opener)+1;while(at<tabs.length&&tabs[at].opener===opener.id)at++;
    insertAt(t,at);t.lastURL=url;t.loadingURL=url;
    const wc=ensureView(t,options);
    if(!background){activeId=t.id;t.activatedAt=Date.now()}
    showPhase(t,'loading');changed();if(!background)reveal();
    return wc;
  }
  async function closeTab(id){
    const t=tabs.find(x=>x.id===id);if(!t)return false;
    const index=tabs.indexOf(t),wasActive=t.id===activeId;
    if(split?.ids.includes(t.id))split=null;
    releaseTab(t);tabs.splice(index,1);
    if(wasActive){
      // As Chrome: the tab it was opened from when that is still beside it, else the next tab, else the one before.
      const back=tabs.find(x=>x.id===t.opener&&Math.abs(tabs.indexOf(x)-index)<=1)||tabs[index]||tabs[index-1]||null;
      activeId=back?.id||0;
      if(back){if(!wcOf(back)&&back.url)void loadInTab(back,back.url);else showViews()}
      else collapse();
    }
    changed();return true;
  }
  async function tabAction(name,data={}){
    const id=Number(data?.id),t=tabs.find(x=>x.id===id);
    switch(name){
      case 'tab-new':{const made=newTab({accountId:typeof data?.accountId==='string'?data.accountId:null,after:Number(data?.after)||activeId});if(made)focusAddress();return !!made}
      // «Open link in new tab» from the page's menu: a tab beside the current one, opened in the background as in Chrome.
      case 'tab-new-url':{const url=typeof data?.url==='string'?webAddress(data.url):null;return !!url&&!!newTab({url,activate:data?.background===false})}
      case 'tab-activate':return activate(id);
      case 'tab-close':return closeTab(Number.isFinite(id)&&id?id:activeId);
      case 'tab-next':case 'tab-previous':{
        if(tabs.length<2)return false;const i=tabs.findIndex(x=>x.id===activeId),step=name==='tab-next'?1:-1;
        return activate(tabs[(i+step+tabs.length)%tabs.length].id);
      }
      case 'tab-index':{const n=Number(data?.index);if(!tabs.length||!(n>=1&&n<=9))return false;return activate((n===9?tabs[tabs.length-1]:tabs[n-1])?.id)}
      case 'tab-pin':if(!t)return false;t.pinned=!t.pinned;if(t.pinned){t.groupId=null;if(split?.ids.includes(t.id))split=null}changed();return true;
      case 'tab-mute':{if(!t)return false;t.muted=data?.muted===undefined?!t.muted:data.muted===true;wcOf(t)?.setAudioMuted?.(t.muted);publish();return true}
      case 'tab-duplicate':return !!t&&!!newTab({url:tabURL(t),after:t.id,accountId:t.accountId});
      case 'tab-reload':{const wc=wcOf(t);if(!wc){if(t?.url)return loadInTab(t,t.url,{show:t===active()});return false}wc.reload();return true}
      case 'tab-close-others':{if(!t)return false;for(const x of tabs.filter(x=>x!==t&&!x.pinned))await closeTab(x.id);return true}
      case 'tab-close-right':{if(!t)return false;for(const x of tabs.slice(tabs.indexOf(t)+1))await closeTab(x.id);return true}
      case 'tab-group-new':{if(!t||t.pinned)return false;const g={id:'g'+nextGroup++,name:'',color:GROUP_COLORS[(groups.length)%GROUP_COLORS.length],collapsed:false};groups.push(g);t.groupId=g.id;
        // The new group stands where its tab was.
        changed();return g.id}
      case 'tab-group-add':{const g=groups.find(x=>x.id===data?.groupId);if(!t||!g||t.pinned)return false;t.groupId=g.id;
        const last=[...tabs].reverse().find(x=>x.groupId===g.id&&x!==t);if(last){tabs.splice(tabs.indexOf(t),1);insertAt(t,tabs.indexOf(last)+1)}changed();return true}
      case 'tab-group-remove':if(!t||!t.groupId)return false;{const g=t.groupId;t.groupId=null;const last=[...tabs].reverse().find(x=>x.groupId===g);if(last){tabs.splice(tabs.indexOf(t),1);insertAt(t,tabs.indexOf(last)+1)}}changed();return true;
      case 'group-toggle':{const g=groups.find(x=>x.id===data?.groupId);if(!g)return false;g.collapsed=!g.collapsed;changed();return true}
      case 'group-color':{const g=groups.find(x=>x.id===data?.groupId);if(!g||!GROUP_COLORS.includes(data?.color))return false;g.color=data.color;changed();return true}
      case 'group-name':{const g=groups.find(x=>x.id===data?.groupId);if(!g)return false;g.name=String(data?.name||'').trim().slice(0,60);changed();return true}
      case 'group-ungroup':{const g=groups.find(x=>x.id===data?.groupId);if(!g)return false;for(const x of tabs)if(x.groupId===g.id)x.groupId=null;changed();return true}
      case 'group-close':{const g=groups.find(x=>x.id===data?.groupId);if(!g)return false;for(const x of tabs.filter(x=>x.groupId===g.id))await closeTab(x.id);return true}
      // Split view in the floating window: the two tabs side by side in the page window (the current tab and the one
      // asked for, else the tab after it), as one tile in the strip; ending it keeps both tabs.
      case 'tab-split':{const a=t||active();if(!a||a.pinned)return false;const other=tabs.find(x=>x.id===Number(data?.with))||tabs[tabs.indexOf(a)+1]||tabs[tabs.indexOf(a)-1];
        if(!other||other===a||other.pinned)return false;
        // The pair stands together in the strip, as the main window's split tile.
        tabs.splice(tabs.indexOf(other),1);insertAt(other,tabs.indexOf(a)+1);other.groupId=a.groupId;
        split={ids:[a.id,other.id]};activeId=a.id;if(!wcOf(other)&&other.url)void loadInTab(other,other.url,{show:false});
        if(!wcOf(a)&&a.url)void loadInTab(a,a.url);else reveal();changed();return true}
      case 'split-end':split=null;showViews();changed();return true;
      // Open this tab's page in an account (as the main window's «Open in account»), a new tab beside it.
      case 'tab-account':{if(!t)return false;const accountId=data?.accountId==='main'?null:data?.accountId;if(accountId&&!accountOk(accountId))return false;
        return !!newTab({url:tabURL(t),after:t.id,accountId})}
    }
    return false;
  }
  function tabInfo(id){const t=tabs.find(x=>x.id===Number(id));if(!t)return null;const url=tabURL(t);
    return{id:t.id,url,title:t.title||'',favicon:siteIcon(url),sleeping:!wcOf(t),groupId:t.groupId,accountId:t.accountId,pinned:t.pinned,muted:t.muted,audible:t.audible,
      shot:t.shot?'data:image/jpeg;base64,'+t.shot:'',split:split?.ids.includes(t.id)?split.ids.map(x=>tabs.find(y=>y.id===x)).filter(Boolean).map(y=>({id:y.id,title:y.title||'',url:tabURL(y)})):null}}
  async function action(name) {
    if (!live(bar)) return false;
    if(String(name).startsWith('tab-')||String(name).startsWith('group-')||name==='split-end')return tabAction(name);
    const t=active(),wc = page();
    if(name==='collapse'){
      if(expanded)return collapse();
      if(!t)return false;
      if(!wc){if(t.url)return loadInTab(t,t.url);return false}
      reveal();publish();return true;
    }
    if(name==='home')return navigate(searchHome(getStore().searchEngine));
    if(name==='fullscreen'){
      if(!wc&&!await navigate(searchHome(getStore().searchEngine)))return false;
      if(manualFullscreen||htmlFullscreen)exitFullscreen();else{manualFullscreen=true;expanded=true;applyFullscreen()}
      return true;
    }
    if(name==='reload'&&(!wc||t?.phase==='error'||warningActive(t)))return t?loadInTab(t,(warningActive(t)?t.warning.url:t.lastURL||t.url)||searchHome(getStore().searchEngine)):navigate(searchHome(getStore().searchEngine));
    if (['back', 'forward', 'reload'].includes(name)) {
      if (!wc) return false;
      if (name === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      else if (name === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      else if (name === 'reload') wc.reload();
      else return false;
      reveal();publish();
      return true;
    }
    return onAction(name);
  }
  // page-channels-ipc.js: controlClickAt is set first (time), then controlClick (frame and kind of the click).
  function controlClick(details,wc){const t=tabOf(wc)||active();if(!t)return false;if(details===undefined){t.gate.controlClickAt=Date.now();t.gate.controlClick=null}else t.gate.controlClick=details&&typeof details==='object'?details:null;return true}
  // The question goes over the floating page window; a background tab or a collapsed (hidden) page is a background tab:
  // it may ask only right after a click. No private floating window exists, so "Always allow" is offered as in a normal tab.
  function external(t,value,sourceURL,frame={}){
    if(!externalLinks||!live(pageWindow))return notWeb(value);
    const shown=expanded&&pageWindow.isVisible()&&shownTabs().includes(t);
    return externalLinks.request({win:pageWindow,private:false,activeId:shown?t.gate.id:-1},t.gate,value,sourceURL,frame);
  }
  // Electron's 'openExternal' permission (an iframe's own app address, a redirect Chromium hands over): as main.js does
  // for a tab, an iframe's address needs a click inside that frame.
  function externalFromPermission(wc,details){
    const t=tabOf(wc);if(!t||!details?.externalURL)return false;
    const sub=t.gate.subframeExternal,fromFrame=!!sub&&sub.href===details.externalURL&&Date.now()-sub.at<3000;
    const top=(()=>{try{return wc.getURL()}catch{return ''}})();
    return external(t,details.externalURL,/^https?:/i.test(top)?top:t.documentOrigin||details.requestingUrl,
      {isMainFrame:!fromFrame&&details.isMainFrame!==false,frameUrl:(fromFrame&&sub.frameUrl)||details.requestingUrl||''});
  }
  const gesture=wc=>(tabOf(wc)||active())?.gate||{id:0,controlClickAt:0,controlClick:null};
  function linkIntent(url,wc){const t=tabOf(wc)||active();if(t&&webAddress(url))t.popupIntent={url,at:Date.now()}}
  // Quick Peek's place (Alt+click / long press on a link): a new tab beside the page.
  function peek(wc,url){const t=tabOf(wc);if(!t||!webAddress(url)||!/^https?:\/\//i.test(url))return false;return !!newTab({url,after:t.id})}
  function ownsSender(event) {
    return !!(live(bar) && event?.sender === bar.webContents && !event.sender.isDestroyed()
      && event.sender.getURL() === BAR_URL && event.senderFrame === event.sender.mainFrame);
  }
  return {start, stop, dispose: stop, restyle, navigate, securityBack, action, collapse, state, publish, ownsSender, contents, controlClick,linkIntent,focusAddress,externalFromPermission,gesture,pageURL,readerState,toggleReader,toast,expand,
    tabAction,tabInfo,peek,tabOf:wc=>tabOf(wc)?.id||0,snapshot,
    panelPage:()=>expanded&&live(pageWindow)?pageWindow:null,
    profile:()=>live(bar)?{win:bar,private:false,networkSession:session.defaultSession}:null};
}
module.exports = {createFloatingBrowser, webAddress, BAR_URL, floatingTools, MAIN_DEFAULT_TOOLS};
