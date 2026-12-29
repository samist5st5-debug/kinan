'use strict';
const {liveStore}=require('./live-store.js');
// Hark side panel controller (the per-window Hark service, its card and views, and the card's channels), moved out of main.js with the code unchanged. Main reads it through the returned functions; every card channel looks its owner up first (harkCardOf).
const HARK=require('./hark-panel.js');
const {followPage,showWhenPainted}=require('./window-backing.js');
const {liveContents}=require('./page-state.js');
const ZOOM=require('./browser-zoom.js');
const {normalizeClientHints}=require('./browser-agent.js');
const path = require('node:path');
const THEME=require('../ui/theme-preferences.js');
const harkBackground=({theme,look},systemDark)=>THEME.pageColor(look,THEME.resolve(theme,!!systemDark).dark);
// bg is the shell's page colour with the saved tint, so the card matches every other window.
// A pale first point would vanish on the card: the accent reaches 3:1 on its background, same hue.
// wash is the shell's --wash-stops; high contrast has none.
const harkThemeQuery=(uiPreferences,systemDark)=>{const saved=THEME.saved(uiPreferences);return{theme:saved.theme,accent:THEME.fixContrast(THEME.colorsOf(saved.look).accent,3,harkBackground(saved,systemDark)),bg:harkBackground(saved,systemDark),wash:THEME.highContrast(uiPreferences)?'':THEME.washColors(saved.look,THEME.resolve(saved.theme,!!systemDark).dark).join(','),radius:saved.look.radius}};
const {registerHarkWindow}=require('./service-registry.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createHarkController({onPage,getStore,getAdblock,getBrowserVpn,BrowserWindow,WebContentsView,nativeTheme,screen,session,browserUserAgent,newTab,profiles,resizeView,services,setupDownloads,events}){
 const store=liveStore(getStore);
// Share normal Hark sign-in; private windows use their own in-memory session.
const harkHintSessions=new WeakSet(),harkContents=new Set(),harkServices=new Map();
function harkServiceFor(p){
 let instance=harkServices.get(p.win.id);if(instance)return instance;
 instance=registerHarkWindow(services,p.win.id,{
  createCard:()=>ensureHarkCard(p),getCard:()=>p.harkCard,
  onPrimaryContentsDestroyed:()=>{void services.stop(instance.id)},
  setCard:next=>{
   const previous=p.harkCard;
   if(!next&&previous&&!p.win.isDestroyed())for(const view of [previous.frame,previous.view])if(view&&p.win.contentView.children.includes(view))p.win.contentView.removeChildView(view);
   p.harkCard=next;
  },
  closePopup:()=>{if(p.harkPopup&&!p.harkPopup.isDestroyed())p.harkPopup.close();p.harkPopup=null},
  settingsChanged:()=>{if(!p.win.isDestroyed()){resizeView(p);if(!p.win.webContents.isDestroyed())p.win.webContents.send('kinan:hark-state',false)}}
 });
 harkServices.set(p.win.id,instance);return instance;
}
function harkCardReady(card){return !!liveContents(card)&&!!liveContents({view:card?.frame})}
function harkWebPreferences(p){return{session:p.private?p.networkSession:session.fromPartition(HARK.HARK_PARTITION),preload:path.join(__dirname,'page-preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}}
async function loadNetworkPage(wc,url,signal){
  await getBrowserVpn()?.applySession(wc.session);
  if(!signal?.aborted&&!wc.isDestroyed())return wc.loadURL(url);
}
function configureHarkContents(p,wc){
  const resources=harkServiceFor(p).service.ownContents(wc);
  if(harkContents.has(wc))return resources;
  harkContents.add(wc);resources.own(()=>harkContents.delete(wc));
  setupDownloads(wc.session);
  getAdblock()?.attach(wc.session);
  wc.session.setUserAgent(browserUserAgent);wc.setUserAgent(browserUserAgent);
  if(!harkHintSessions.has(wc.session)){harkHintSessions.add(wc.session);normalizeClientHints(wc.session,process.versions.chrome)}
  getBrowserVpn()?.applyContents(wc);
  wc.setWindowOpenHandler(details=>{
    const kind=HARK.classifyLink(details);
    if(resources.signal.aborted||p.win.isDestroyed())return{action:'deny'};
    if(kind==='tab'){setImmediate(()=>{if(!resources.signal.aborted&&!p.win.isDestroyed())newTab(p,details.url,false,null,{route:true})});return{action:'deny'}}
    if(kind==='popup')return{action:'allow',overrideBrowserWindowOptions:{width:500,height:700,autoHideMenuBar:true,parent:p.win,webPreferences:harkWebPreferences(p)}};
    return{action:'deny'};
  });
  resources.own(()=>{if(!wc.isDestroyed())wc.setWindowOpenHandler(()=>({action:'deny'}))});
  // Keep this guard until native destruction: Chromium may already have
  // accepted an OAuth popup when stop aborts the parent resources.
  const onCreated=popup=>{if(resources.signal.aborted||p.win.isDestroyed()){popup.destroy();return}configureHarkContents(p,popup.webContents)};
  wc.on('did-create-window',onCreated);
  wc.once('destroyed',()=>wc.removeListener('did-create-window',onCreated));
  resources.on(wc,'before-input-event',(event,input)=>{if(HARK.isHarkShortcut(input)){event.preventDefault();void toggleHark(p)}});
  return resources;
}
function createHarkView(p){
  const view=new WebContentsView({webPreferences:harkWebPreferences(p)});
  view.setBackgroundColor('#ffffffff');
  const resources=configureHarkContents(p,view.webContents);
  // UX audit 2026-12-11 (item 11): the card opened as a blank white box until Hark arrived. The page stays hidden until its
  // first load ends (or fails, so its error shows) and the frame under it shows a loader meanwhile (kinan:hark-card-loading).
  view.setVisible(false);
  const loaded=()=>{
   if(view.webContents.isDestroyed())return;
   try{view.setVisible(true)}catch{}
   const card=p.harkCard;if(card?.view!==view||!card.loading)return;
   card.loading=false;const frame=liveContents({view:card.frame});if(frame)frame.send('kinan:hark-card-loading',false);
  };
  resources.on(view.webContents,'did-stop-loading',loaded);
  resources.on(view.webContents,'did-fail-load',(_event,code,_description,_url,mainFrame)=>{if(mainFrame&&code!==-3)loaded()});
  // The side panel follows the browser's one zoom level (browser-zoom.js) once it has loaded.
  resources.on(view.webContents,'dom-ready',()=>ZOOM.applyPage(view.webContents));
  harkServiceFor(p).service.ownContents(view.webContents,{primary:true});
  loadNetworkPage(view.webContents,HARK.HARK_URL,resources.signal).catch(()=>{if(!resources.signal.aborted)console.warn('Hark navigation failed:','NAVIGATION_FAILED')});
  return view;
}
function popOutHark(p){
  if(p.harkPopup&&!p.harkPopup.isDestroyed()){p.harkPopup.show();p.harkPopup.focus();return true}
  const area=screen.getDisplayMatching(p.win.getBounds()).workArea;
  // A 380x600 window 40px above the taskbar, shrunk and clamped so a short work area never pushes it off-screen.
  const width=Math.min(380,area.width),height=Math.min(600,area.height);
  // Owner 2026-12-12: shown once Hark has painted (never an empty white window first), its backing following the page.
  const popup=new BrowserWindow({width,height,x:area.x+20,y:area.y+Math.max(0,area.height-height-40),autoHideMenuBar:true,show:false,
    title:'Hark',icon:path.join(__dirname,'../assets/brand/icon-256.png'),webPreferences:harkWebPreferences(p)});
  p.harkPopup=popup;popup.setMenuBarVisibility(false);showWhenPainted(popup);followPage(popup);
  const resources=configureHarkContents(p,popup.webContents);
  loadNetworkPage(popup.webContents,HARK.HARK_URL,resources.signal).catch(()=>{if(!resources.signal.aborted)console.warn('Hark navigation failed:','NAVIGATION_FAILED')});
  popup.on('closed',()=>{if(p.harkPopup===popup)p.harkPopup=null});
  return true;
}
// One Hark card per window: a frame view (drag bar, resize edges) with the Hark page inset inside it.
// Its place lives here in the main process, so it never depends on what the page is showing.
function ensureHarkCard(p){
  if(harkCardReady(p.harkCard))return p.harkCard;
  if(p.harkCard)throw Error('hark-restart-required');
  const frame=new WebContentsView({webPreferences:{preload:path.join(__dirname,'hark-card-preload.js'),contextIsolation:true,
    sandbox:true,nodeIntegration:false,webviewTag:false}});
  frame.setBackgroundColor(harkBackground(THEME.saved(store.uiPreferences),nativeTheme.shouldUseDarkColors));
  try{if(typeof frame.setBorderRadius==='function')frame.setBorderRadius(12)}catch{}
  const wc=frame.webContents,resources=harkServiceFor(p).service.ownContents(wc,{primary:true});
  wc.loadFile(path.join(__dirname,'../ui/hark-card.html'),{query:{lang:store.language==='en'?'en':'ar',...harkThemeQuery(store.uiPreferences,nativeTheme.shouldUseDarkColors)}}).catch(()=>{if(!resources.signal.aborted)console.warn('Hark frame navigation failed:','FRAME_LOAD_FAILED')});
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  resources.on(wc,'will-navigate',event=>event.preventDefault());
  resources.on(wc,'before-input-event',(event,input)=>{if(HARK.isHarkShortcut(input)){event.preventDefault();void toggleHark(p)}});
  // The frame starts with its loader on; it hears whether Hark is still loading once it can listen.
  resources.on(wc,'dom-ready',()=>{if(!wc.isDestroyed())wc.send('kinan:hark-card-loading',!!p.harkCard?.loading)});
  p.harkCard={open:false,rect:null,frame,loading:true,view:createHarkView(p)};
  return p.harkCard;
}
async function toggleHark(p,force){
  if(p.win.isDestroyed()||(force===false&&!p.harkCard))return false;
  const instance=harkServiceFor(p);
  if(services.getState(instance.id).state==='failed'||(p.harkCard&&!harkCardReady(p.harkCard))){
    const stopped=await services.stop(instance.id);
    if(!stopped.ok){console.warn('Hark: could not restart a failed service',stopped.error||stopped.state);return false}
  }
  if(p.win.isDestroyed())return false;
  const started=await services.start(instance.id);
  if(!started.ok||p.win.isDestroyed()){if(!started.ok)console.warn('Hark: service did not start',started.error||started.state);return false}
  const card=ensureHarkCard(p);
  // While the card is a bubble, the icon, the Home button and Ctrl+Shift+H bring the card back first.
  if(typeof force!=='boolean'&&card.open&&card.collapsed){setHarkCollapsed(p,false);return true}
  const open=typeof force==='boolean'?force:!card.open;
  if(open===card.open)return card.open;
  card.open=open;
  resizeView(p);
  if(!p.win.webContents.isDestroyed())p.win.webContents.send('kinan:hark-state',card.open);
  return card.open;
}
function setHarkCollapsed(p,collapsed){
  const card=p.harkCard;if(!harkCardReady(card)||p.win.isDestroyed()||card.collapsed===collapsed)return;
  const size=contentSizeOf(p);
  if(collapsed)card.bubble=HARK.bubbleFromCard(card.rect||HARK.defaultCardRect(size),size);
  else card.rect=HARK.cardFromBubble(card.bubble||HARK.bubbleFromCard(card.rect||HARK.defaultCardRect(size),size),card.rect||HARK.defaultCardRect(size),size);
  card.collapsed=collapsed;
  try{if(typeof card.frame.setBorderRadius==='function')card.frame.setBorderRadius(collapsed?24:12)}catch{}
  if(!card.frame.webContents.isDestroyed())card.frame.webContents.send('kinan:hark-card-mode',collapsed);
  resizeView(p);
}
function harkCardOf(sender){
  for(const p of profiles.values()){
    const card=p.harkCard;
    if(!p.win.isDestroyed()&&liveContents({view:card?.frame})===sender&&card?.rect)return{p,card};
  }
  return null;
}
function contentSizeOf(p){const [width,height]=p.win.getContentSize();return{width,height}}
const cardDelta=value=>Number.isFinite(value)?Math.max(-2000,Math.min(2000,Math.round(value))):0;
onPage('kinan:hark-card-move',(event,payload)=>{
  const owner=harkCardOf(event.sender);if(!owner)return;
  const {p,card}=owner;
  if(card.collapsed)card.bubble=HARK.clampBubbleRect({x:card.bubble.x+cardDelta(payload?.dx),y:card.bubble.y+cardDelta(payload?.dy)},contentSizeOf(p));
  else card.rect=HARK.clampCardRect({...card.rect,x:card.rect.x+cardDelta(payload?.dx),y:card.rect.y+cardDelta(payload?.dy)},contentSizeOf(p));
  resizeView(p);
});
onPage('kinan:hark-card-resize',(event,payload)=>{
  const owner=harkCardOf(event.sender);if(!owner||owner.card.collapsed||!/^(l|r|b|bl|br)$/.test(String(payload?.edge)))return;
  const {p,card}=owner;
  card.rect=HARK.resizeCardRect(card.rect,payload.edge,cardDelta(payload.dx),cardDelta(payload.dy),contentSizeOf(p));
  resizeView(p);
});
onPage('kinan:hark-card-pop',event=>{const owner=harkCardOf(event.sender);if(owner){popOutHark(owner.p);toggleHark(owner.p,false)}});
onPage('kinan:hark-card-collapse',(event,value)=>{const owner=harkCardOf(event.sender);if(owner)setHarkCollapsed(owner.p,!!value)});
onPage('kinan:hark-card-close',event=>{const owner=harkCardOf(event.sender);if(owner)toggleHark(owner.p,false)});
// Open Hark cards follow a saved theme/color and a saved language (one listener each for all windows).
const cardContents=()=>[...profiles.values()].map(view=>view.harkCard?.frame?.webContents).filter(wc=>wc&&!wc.isDestroyed());
const disposeEvents=[
 events.on('theme.changed',()=>{const query=harkThemeQuery(store.uiPreferences,nativeTheme.shouldUseDarkColors);for(const wc of cardContents())wc.send('kinan:hark-card-theme',query)}),
 events.on('language.changed',()=>{for(const wc of cardContents())wc.send('kinan:hark-card-lang',store.language)})
];
return {harkServices,harkCardReady,toggleHark,harkContents,disposeEvents:()=>{for(const dispose of disposeEvents.splice(0))dispose()}};
}
module.exports={createHarkController};
