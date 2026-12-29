'use strict';
/* KINAN Browser localized client UI: all product copy comes from ui/i18n.js.
   User-authored data and external website content are intentionally not machine translated. */
const api=window.kinan;
KinanIcons.mount(document);
KinanIcons.mount(document.getElementById('kinanSettingsTemplate')?.content||document);
const I18N=window.KINAN_I18N;
const $=id=>document.getElementById(id);
const {esc}=KINAN_TEXT;
let locale='ar';
// localeSaved: this window's storage holds a language. When it does not (a new or lost storage), the profile's own
// language is taken at startup (restoreNativeUiPreferences) instead of pushing the Arabic default over it.
let localeSaved=false;
try{const saved=localStorage.getItem('kinan-language-v1');localeSaved=saved==='ar'||saved==='en';locale=saved==='en'?'en':'ar'}catch{}
const t=key=>I18N.t(locale,key);
const defaultSites=[
  {key:'siteGoogle',name:'',url:'https://www.google.com'},
  {key:'siteFigma',name:'',url:'https://www.figma.com'},
  {key:'siteGithub',name:'',url:'https://github.com'},
  {key:'siteDrive',name:'',url:'https://drive.google.com'},
  {key:'siteChatgpt',name:'',url:'https://chatgpt.com'}
];
const widgets=['sites','clock','date','weather','tasks','apps','league'];
const base=()=>({
  order:widgets.slice(),home:window.KINAN_HOME.defaults(),homeLayoutVersion:4,
  sizes:{sites:12,clock:3,date:6,weather:4,tasks:6,apps:6,league:6},
  widgets:window.KINAN_WIDGETS.defaults(),sites:defaultSites.map(s=>({...s})),
  tasks:[],
  league:window.KINAN_LEAGUE.migratePrefs(),theme:'soft',
  wallpaper:window.KINAN_HOME_APPEARANCE.normalize(),bookmarkBarVisible:true,
  toolbarItems:['home','split','bookmark','downloads','adblock','private','vpn','extensions','videoSkip','hark','canvas','pdfEditor'],
  toolbarSides:{home:'nav',split:'nav',bookmark:'nav',hark:'nav',videoSkip:'menu'}
});
let pref=base();
let browser={tabs:[],bookmarks:[],apps:[],history:[],downloads:[],activeId:null,private:false,adBlockEnabled:true};
const blockCounts=new Map(); // tab id -> requests blocked on its current page
let openWidgetMenu=null,dragId=null,noticeTimer=0,activeModal=null,settingSection='appearance',lastActivePageKey=null;
let dashboardMounted=false,lastDashboardApps='';
let selectedTabs=new Set(),selectionAnchor=null; // tabs picked with Ctrl / Shift (never the single current tab alone)
let tabContextId=null,themedMenuSeq=0,themedMenuFocus=null,draggingTabId=null,lastTabPaintSignature=null,tabOverflowItems=[],tabStripItems=[];
let toolbarWarpState={supported:false,installed:false,status:'unknown',verified:null};
let toolbarWarpBusy=false,toolbarWarpCheckedAt=0;
let uiPreferenceRevision=0,uiPreferenceTimer=null,uiWritesPending=0,returnFocusTo=null;
let applicationVersion=''; // the real version arrives from the main process at start
let pendingAutofillCandidate=null,autofillCandidateQueue=[];
// Declared here, not in app-events.js: app-toolbar.js's refresh() can run before app-events.js loads, and a let read
// before its declaration throws. Used by app-toolbar.js and app-events.js (one shared script scope).
let videoSkipStateRequest=0,videoSkipToolbarState=null;
// The one download the downloads popover shows alone when it opens on a finished download (app-managers.js); '' = the list.
let downloadsPopoverOnly='';
const downloadIconCache=new Map(),downloadIconRequested=new Map();
// A file with no system icon (cancelled, still arriving, or a type Windows draws plainly) gets a badge for its kind.
const FILE_KINDS={doc:'doc docx dot dotx odt rtf',sheet:'xls xlsx xlsm xlsb csv ods',slide:'ppt pptx pps ppsx odp',pdf:'pdf',text:'txt md log',zip:'zip rar 7z tar gz tgz bz2 xz cab iso',audio:'mp3 wav flac aac ogg m4a wma opus',video:'mp4 mkv avi mov wmv webm flv m4v ts',image:'jpg jpeg png gif webp bmp svg ico heic tiff avif',code:'js ts json html css xml py java c cpp cs go rs php sh bat ps1 yml yaml sql',app:'exe msi apk dmg msix appx jar',font:'ttf otf woff woff2',book:'epub mobi azw3'};
function fileTypeBadge(name){
 const ext=(String(name||'').match(/\.([A-Za-z0-9]{1,8})$/)||[])[1]?.toLowerCase()||'';
 const kind=Object.keys(FILE_KINDS).find(k=>FILE_KINDS[k].split(' ').includes(ext))||'other';
 return '<span class="file-badge file-badge-'+kind+'" aria-hidden="true"><b>'+esc((ext||'file').slice(0,4).toUpperCase())+'</b></span>';
}
const SHORTCUTS=window.KINAN_SHORTCUTS;
// Shown as the key reads on the keyboard (Ctrl+, not Ctrl+Comma); the stored binding keeps its name.
const shortcutText=id=>(SHORTCUTS.bindings(browser.shortcuts)[id]||'').replace(/\bComma$/,',');
const runCommand=(id,targetId)=>api.shortcutRun(id,targetId);
function receiveCommand(id){
  if(id==='closeTab')return void closeCurrentOrSelected();
  if(id==='bookmark')return quickBookmarkDialog();
  if(id==='bookmarkMenu')return popupMenu('bookmarks');
  if(id==='history')return historyManager();
  if(id==='downloads')return downloadManager();
  if(id==='tabSearch')return tabSearchDialog();
  if(id==='canvas')return void window.KinanCanvas?.toggle();
  if(id==='commandBar')return void openCommandBar(); // app-commands.js
  if(id==='find')return kex.openFind();
  if(id==='reader')return toggleReader();
  if(id==='screenshot')return openScreenshotPopover();
  if(id==='captureVisible')return void runScreenshot('visible',0);
  if(id==='captureRegion')return void runScreenshot('region',0);
  if(id==='captureFull')return void runScreenshot('full',0);
  if(id==='captureHistory')return void KinanCaptureToast.openHistory();
  if(id==='captureVideo')return void openScreenshotPopover('video');
  if(id==='priceWatch')return openPriceWatchPopover();
  if(id==='mediaPanel')return openMediaPanel();
  if(id==='pdfEditor')return void openPdfEditor(); // app-managers.js (nothing while the editor is switched off)
  if(id==='splitView')return void toggleSplitView();
  if(id==='extensions')return kex.openSettings('extensions');
  if(id==='passwords')return kex.openSettings('autofill');
  if(id==='privacy')return kex.openSettings('privacy');
  if(id==='sessions')return void sessionsManager();
  if(id==='notes')return void notesManager();
  if(id==='stickyNote')return void window.KINAN_NOTES_UI?.add(); // app-sticky-notes.js
  if(id==='translate')return void translateCurrentPage();
  if(id==='siteStyles')return void window.KINAN_SITE_DARK?.open(); // «مظهر الموقع», ui/site-dark.js
  if(id==='clipboard')return void openClipboardPanel(); // app-panels.js (refused in a private window)
  if(id==='snapLayouts')return void openSnapLayouts({keyboard:true}); // app-snap-layouts.js
  if(id==='bookmarkBar'){pref.bookmarkBarVisible=pref.bookmarkBarVisible===false;save();refresh();return}
  // The tab strip's right-click menu (electron/context-menus.js showTabStripMenu).
  if(id==='verticalTabs'){pref.verticalTabs=pref.verticalTabs!==true;save();refresh();return}
  if(id==='tabSettings')return kex.openCustomize('tabs');
  // app-commands.js: the same path (and message) as the command bar.
  if(id==='homeColor')return void runCommandPlan({action:'feature',id:'homeGradient',on:null});
  if(id==='detachAccount')return void runCommandPlan({action:'account-detach'});
  if(id==='quickPeekNoLink')return notice('quickPeekNoLink');
  // The owner's map (2026-12-12): each key opens the feature's own button or switch, the same path as a click on it.
  if(id==='findNext')return void window.KINAN_FIND?.next(); // F3 (find-bar.js)
  if(id==='readerHighlight'){if(!current()?.reader)return notice('readerSummaryNeedsReader');closeReaderSettings();return void summarizeReader()} // app-panels.js
  if(id==='siteNote'){if($('siteNoteButton')?.hidden)return notice('siteNoteUnavailable');return void openNotePanel()} // app-panels.js
  if(id==='adblockSite')return void toggleAdblockSite(); // app-panels.js, the block report's «this site» switch
  if(id==='privateNetwork')return void toggleWarpToolbar(); // app-toolbar.js, the toolbar's «شبكة كنان الخاصة» button
  if(id==='videoSkip')return void openVideoSkipPopover(); // app-events.js
  if(id==='videoTranslate')return void window.KINAN_VIDEO_SUBTITLES?.toggleSite(); // app-video-subtitles.js, the chip's «this site» switch
  if(id==='coupons')return void openCouponsPopover(); // app-price-watch.js
  if(id==='pipNoVideo')return notice('pipNoVideo');
}
// render, showDialog, closeDialog and refresh live in later app-*.js files. KINAN_EXPERIENCE runs once while this
// file loads (before they exist), so they are passed as lookups made at call time; app-boot.js calls refresh() again.
const kex=window.KINAN_EXPERIENCE({api,esc,t,save,render:(...a)=>render(...a),applyWallpaper,setTheme,setLanguage,
  showDialog:(...a)=>showDialog(...a),closeDialog:(...a)=>closeDialog(...a),hideMenu,overlay,notify:notice,getPref:()=>pref,getBrowser:()=>browser,
  shortcutText,runCommand,getLocale:()=>locale,version:()=>applicationVersion,isHome:()=>homeActive(),
  openWidgets:()=>library(),openBookmarks:()=>openBookmarksExplorer(),
  openHistory:()=>historyManager(),openDownloads:()=>downloadManager(),
  openTabSearch:()=>tabSearchDialog(),refreshBrowser:()=>{if(typeof refresh==='function')refresh()},refreshVpnToolbar:()=>{toolbarWarpCheckedAt=0;return refreshWarpToolbar(true)},
  legacyAction:action=>doAction(action),toggleSplit:()=>toggleSplitView(),openCommandBar:()=>openCommandBar(),openLegacyPrivacy:()=>settingsPanel('privacy'),
  printPage:()=>printCurrentPage(),openSessions:()=>void sessionsManager(),openNotes:()=>void notesManager(),
  savePage:()=>saveCurrentPage(),
  toggleReader:()=>toggleReader(),
  translatePage:()=>translateCurrentPage()
});
const explorer=window.KINAN_BOOKMARKS_EXPLORER({
  root:$('bookmarkExplorerView'),api,t,
  notify:key=>notice(key),
  flow:nav=>kex.placeFlow(nav,'bookmarks')
});

const homeBoard=window.KINAN_HOME_BOARD.create({getPref:()=>pref,save:()=>save(),render:()=>render(),t,api,notice:key=>notice(key),getLocale:()=>locale});
let homeWallSections=null;window.KINAN_HOME_BOARD_LIVE=homeBoard;
// The first-run setup window (first-run.js): a new install, and during testing the first start of each new version.
function startSetup(result){
  // first-run.js loads after this file; the preferences answer can arrive before it has run.
  if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",()=>startSetup(result),{once:true});return}
  if(window.KINAN_SETUP)void window.KINAN_SETUP.run(result);
}
function openBookmarksExplorer(){
  closeTabContext();hideMenu();
  const existing=browser.tabs.find(tab=>tab.url==='kinan://bookmarks');
  return existing?api.activate(existing.id):api.newTab('kinan://bookmarks');
}
function quickBookmarkDialog(tab=current()){
  const url=String(tab?.url||'');
  if(!validURL(url)){notice('tabSaveNotAvailable');return}
  const found=browser.bookmarks.find(b=>b.url===url);
  const options=[{id:'',name:t('bookmarkExplorerUnfiled')},...(browser.bookmarkFolders||[])]
    .map(item=>'<option value="'+esc(item.id)+'" '+((found?.folderId||'')===item.id?'selected':'')+'>'+esc(item.name)+'</option>').join('');
  const title=found?.title||tab.title||new URL(url).hostname;
  const html='<h2>'+esc(t('bookmarkExplorerQuickSave'))+'</h2>'+
    '<form id="bmQuickSaveForm" class="single-site-form" data-url="'+esc(url)+'">'+
    '<label>'+esc(t('bookmarkExplorerAddName'))+
    '<input id="bmQuickTitle" name="title" maxlength="120" required value="'+esc(title)+'"></label>'+
    '<label>'+esc(t('bookmarkExplorerSelectFolder'))+
    '<select name="folderId" id="bmQuickFolder">'+options+'</select></label>'+
    '<div class="modalactions"><button type="submit" class="primary">'+esc(t('bookmarkExplorerSave'))+'</button>'+
    '<button type="button" data-close-dialog>'+esc(t('bookmarkExplorerCancel'))+'</button></div></form>';
  showDialog(html,'quick-bookmark');
  // UI audit B2: under the star, like every other toolbar popover (one placement rule), not a sheet at the far edge.
  positionChromePopover($('dialogRoot').querySelector('.modal'),$('bookmark'),360);
  $('bmQuickTitle')?.focus();$('bmQuickTitle')?.select();
}
const PRAYER=window.KINAN_PRAYER;
let lastCalendarDay=PRAYER.keyFor(new Date());
let weatherData=null,weatherStatus='loading',weatherBusy=false,lastWeatherAttempt=0;
const HW=window.KINAN_HOME_WIDGETS,widgetCtx=()=>({t,esc,locale,hour12:pref.widgets.clock.hour12});
let weatherLocateFailed=false,weatherPositionDone=false;
// Home cards redraw only when their markup really changed: rewriting identical HTML restarts images and animations,
// which showed as the weather, clubs, clock and shortcut tiles blinking on every refresh.
const paintedHtml=new WeakMap();
function paintOnce(node,html){if(!node||paintedHtml.get(node)===html)return false;paintedHtml.set(node,html);node.innerHTML=html;return true}
function renderWeather(){
  const node=$('homeWeather');if(!node||!pref.home.sections.weather)return;
  // The card's shape (compact or expanded, in Home elements) decides how much of the forecast shows.
  // The drawn shape (home-board.js may keep an expanded card compact when it would cover another card).
  const shape=node.dataset.size==='full'?'full':'compact';
  paintOnce(node,HW.weatherHtml({status:weatherStatus,data:weatherData,locateFailed:weatherLocateFailed},shape,widgetCtx()));
}
window.KINAN_RENDER_WEATHER=renderWeather;
// Where this computer is, from the Windows location service (Chromium's WinRT provider; KINAN's own window only). It
// never waits long: no answer, a refusal or location turned off in Windows leaves the choice to the main process.
function windowsPosition(){
  return new Promise(resolve=>{
    if(!navigator.geolocation){resolve(null);return}
    const done=setTimeout(()=>resolve(null),7000);
    try{navigator.geolocation.getCurrentPosition(p=>{clearTimeout(done);resolve({latitude:p.coords.latitude,longitude:p.coords.longitude})},
      ()=>{clearTimeout(done);resolve(null)},{enableHighAccuracy:false,timeout:6500,maximumAge:30*60*1000})}catch{clearTimeout(done);resolve(null)}
  });
}
// The place is the device's (electron/device-location.js): the Windows position, else the IP guess only when it agrees
// with the device's time zone and region (a VPN elsewhere never moves it), else the time zone's city.
async function loadWeather(force=false){
  if(weatherBusy)return;
  if(!force&&weatherStatus==='ready'&&Date.now()-lastWeatherAttempt<15*60*1000)return;
  if(!force&&weatherStatus==='unavailable'&&Date.now()-lastWeatherAttempt<5*60*1000)return; // a redraw is not a retry
  lastWeatherAttempt=Date.now();weatherBusy=true;weatherLocateFailed=false;
  // A refresh keeps the forecast on screen; the loading state is only for a card with nothing to show yet.
  if(!weatherData?.ok){weatherStatus='loading';renderWeather()}
  try{
    const found=await api.weatherLocate(await windowsPosition());
    if(!found?.ok||!Number.isFinite(found.latitude)||!Number.isFinite(found.longitude)){weatherLocateFailed=true;throw Error('no location')}
    window.KINAN_WEATHER_PLACE={source:found.source||'',city:found.city||''}; // Home elements › Weather names where it came from
    const result=await api.weatherData({latitude:found.latitude,longitude:found.longitude,city:found.city||'',country:found.country||''});
    weatherData=result;weatherStatus=result?.ok?'ready':'unavailable';
    // The first Windows position also moves the prayer times, which may have started from the time zone's city.
    if(found.source==='windows'&&!weatherPositionDone){weatherPositionDone=true;void loadJeddahPrayers(true)}
  }catch{if(!weatherData?.ok){weatherData=null;weatherStatus='unavailable'}}
  finally{weatherBusy=false;renderWeather()}
}
function migrate(saved){
  if(!saved||typeof saved!=='object'||Array.isArray(saved))return base();
  const p={...base(),...saved,sizes:{...base().sizes,...saved.sizes},
   wallpaper:{...base().wallpaper,...saved.wallpaper}};
  // Upgrade only legacy default layouts. User-customized dimensions stay intact.
  if(saved.sizes?.clock===4 && saved.sizes?.date===4 && saved.sizes?.weather===4){
    p.sizes.clock=3;p.sizes.date=6;p.sizes.weather=4;
  }
  if(Number(saved.homeLayoutVersion||1)<2){
    if(saved.sizes?.weather===3)p.sizes.weather=4;
    if(saved.sizes?.league===12)p.sizes.league=6;
    p.homeLayoutVersion=2;
  }
  p.theme=window.KINAN_THEME.themes.includes(p.theme)?p.theme:saved.dark?'midnight':'soft';
  p.order=[...new Set([...(Array.isArray(saved.order)?saved.order:widgets).filter(id=>widgets.includes(id)),...widgets])];
  p.sites=(Array.isArray(saved.sites)?saved.sites:base().sites).map(s=>{
    if(Array.isArray(s)){
      const old=defaultSites.find(d=>d.url===s[1]);
      return old&&['Google','Figma','GitHub','Drive','ChatGPT'].includes(s[0])?{...old}:{key:null,name:String(s[0]||''),url:String(s[1]||'')};
    }
    return {key:s.key||null,name:String(s.name||''),url:String(s.url||''),icon:typeof s.icon==='string'?s.icon:''};
  });
  p.tasks=(Array.isArray(saved.tasks)?saved.tasks:base().tasks).map(task=>({...task,key:task.key||null,text:String(task.text||''),done:!!task.done}));
  // Followed teams (unlimited clubs and national teams, {id,league}); older saves kept up to three Roshn ids.
  p.league=window.KINAN_LEAGUE.migratePrefs(saved.league,saved.clubs);
  delete p.clubs;
  p.widgets=window.KINAN_WIDGETS.migrate({widgets:saved.widgets}).widgets;
  delete p.styles; // the clock and date designs (one of each since 0.9.151)
  p.wallpaper=window.KINAN_HOME_APPEARANCE.normalize(p.wallpaper);
  // Preserve a previously selected local image, without tying it to theme (a gradient or ready-made wallpaper from an older save reads as the default art).
  if(!saved.wallpaper?.mode){
    try{if(localStorage.getItem('kinan-wallpaper-v1'))p.wallpaper.mode='image'}catch{}
    if(saved.wallVisible===false)p.wallpaper.mode='color';
  }
  delete p.wallpaperPreset;delete p.wallVisible;
  if(Number(saved.homeLayoutVersion||1)<4)p.homeLayoutVersion=4;
  return keepUnknown(saved,window.KINAN_THEME.migrate(window.KINAN_HOME.migrate({...p,home:saved.home,widgetsLegacy:saved.widgets?.version===2?null:saved.widgets})));
}
// Values this version does not know (saved by a newer or an older KINAN: a theme, a look option, a toolbar icon or
// side) are kept aside in preservedUnknown and written back with every save, so they are never reset by this version;
// the shell itself only renders what it knows. One the user changes here is dropped (forgetChangedUnknown).
const KNOWN_TOOLBAR_ITEMS=['home','split','bookmark','downloads','adblock','private','vpn','extensions','videoSkip','screenshot','mediaPanel','priceWatch','history','bookmarks','settings','hark','canvas','pdfEditor'];
const UNKNOWN_NAME=/^[A-Za-z][\w-]{0,39}$/;
function keepUnknown(saved,p){
  const T=window.KINAN_THEME,old=saved.preservedUnknown&&typeof saved.preservedUnknown==='object'?saved.preservedUnknown:{};
  const kept={theme:old.theme,toolbarItems:Array.isArray(old.toolbarItems)?old.toolbarItems.filter(id=>UNKNOWN_NAME.test(id)):[],
    toolbarSides:{...(old.toolbarSides&&typeof old.toolbarSides==='object'?old.toolbarSides:{})},look:{...(old.look&&typeof old.look==='object'?old.look:{})}};
  if(typeof saved.theme==='string'&&!T.themes.includes(saved.theme)&&UNKNOWN_NAME.test(saved.theme))kept.theme=saved.theme;
  if(Array.isArray(saved.toolbarItems))for(const id of saved.toolbarItems)if(typeof id==='string'&&UNKNOWN_NAME.test(id)&&!KNOWN_TOOLBAR_ITEMS.includes(id)&&!kept.toolbarItems.includes(id))kept.toolbarItems.push(id);
  if(saved.toolbarSides&&typeof saved.toolbarSides==='object')for(const [id,side] of Object.entries(saved.toolbarSides))
    if(UNKNOWN_NAME.test(id)&&typeof side==='string'&&UNKNOWN_NAME.test(side)&&(!KNOWN_TOOLBAR_ITEMS.includes(id)||!['nav','menu','pack','right','left'].includes(side)))kept.toolbarSides[id]=side;
  if(saved.look&&typeof saved.look==='object')for(const [key,[values]] of Object.entries(T.LOOK)){const raw=saved.look[key];
    if(typeof raw==='string'&&UNKNOWN_NAME.test(raw)&&!values.includes(raw)&&!Object.hasOwn(T.LEGACY_ACCENT,raw))kept.look[key]=raw}
  // A look option this version has no field for at all (plain value only).
  if(saved.look&&typeof saved.look==='object')for(const [key,raw] of Object.entries(saved.look))
    if(UNKNOWN_NAME.test(key)&&!Object.hasOwn(T.LOOK,key)&&!['customColor','customAccent','themeName','fontLocal','tabs'].includes(key)&&(typeof raw==='boolean'||(typeof raw==='number'&&Number.isFinite(raw))||(typeof raw==='string'&&raw.length<=100)))kept.look[key]=raw;
  // fontLocal is a LOOK field: a copy kept here (profiles saved by 0.9.93) would be written back over a newer pick.
  delete kept.look.fontLocal;
  if(!kept.theme)delete kept.theme;if(!kept.toolbarItems.length)delete kept.toolbarItems;
  for(const key of ['toolbarSides','look'])if(!Object.keys(kept[key]).length)delete kept[key];
  if(Object.keys(kept).length)p.preservedUnknown=kept;else delete p.preservedUnknown;
  return p;
}
function forgetChangedUnknown(changed){
  const kept=pref.preservedUnknown;if(!kept)return;
  if(changed.has('theme'))delete kept.theme;
  if(changed.has('look')&&kept.look)for(const key of Object.keys(kept.look))if(Object.hasOwn(window.KINAN_THEME.LOOK,key)&&pref.look?.[key]!==window.KINAN_THEME.LOOK[key][1])delete kept.look[key];
  if(changed.has('toolbarSides')&&kept.toolbarSides)for(const id of Object.keys(kept.toolbarSides))if(KNOWN_TOOLBAR_ITEMS.includes(id))delete kept.toolbarSides[id];
  for(const key of ['toolbarSides','look'])if(kept[key]&&!Object.keys(kept[key]).length)delete kept[key];
  if(!Object.keys(kept).length)delete pref.preservedUnknown;
}
// What is written out: the shell's preferences with the kept unknown values put back in their place.
function outgoingPreferences(){
  const kept=pref.preservedUnknown;if(!kept)return pref;
  return{...pref,theme:kept.theme||pref.theme,
    toolbarItems:[...(pref.toolbarItems||[]),...(kept.toolbarItems||[]).filter(id=>!pref.toolbarItems?.includes(id))],
    toolbarSides:{...(pref.toolbarSides||{}),...(kept.toolbarSides||{})},look:{...(pref.look||{}),...(kept.look||{})}};
}
let localPrefsFound=false;
try{const stored=localStorage.getItem('kinan-home-v1');localPrefsFound=!!stored;pref=migrate(JSON.parse(stored||'null'))}catch{pref=base()}
// Interface preferences across windows and restarts. Every window holds the whole preference object; each field
// carries the time it last changed (pref.fieldStamps), and the newest change of each field wins everywhere:
//  - save() writes localStorage at once, merging first any newer field another window saved meanwhile;
//  - the other windows hear it through the storage event and take the newer fields (syncFromOtherWindow);
//  - the main process keeps a copy (store.uiPreferences) merged the same way, field by field (ui-preferences.js);
//  - a window that closes hands its last copy over synchronously (flushUiPreferences), so closing right after a
//    change never loses it, and at startup the main copy only replaces fields it changed more recently.
const SETTINGS_VERSION=2; // 2: logical toolbar sides, the eight colors, field times (unreleased after 0.9.78)
let savedFields={},uiPreferencesRestored=false;
// Changes made before the main copy has answered at startup (automatic migrations, not the user) get no time, so
// they never outrank the profile's saved values (a profile from before field times keeps winning, as before).
const fieldsOf=value=>{const out={};for(const key of Object.keys(value||{}))if(key!=='fieldStamps')out[key]=JSON.stringify(value[key]);return out};
function uiPreferencesLoaded(){savedFields=fieldsOf(pref)}
function stamps(){if(!pref.fieldStamps||typeof pref.fieldStamps!=='object'||Array.isArray(pref.fieldStamps))pref.fieldStamps={};
  for(const k in pref.fieldStamps)if(!Number.isFinite(pref.fieldStamps[k])||pref.fieldStamps[k]>Date.now()+60000)delete pref.fieldStamps[k];
  return pref.fieldStamps}
// Takes from another copy every field it changed later than this one did. Returns whether anything was taken.
function takeNewerFields(other){
  if(!other||typeof other!=='object'||!other.fieldStamps||typeof other.fieldStamps!=='object')return false;
  const mine=stamps();let taken=false;
  for(const [key,time] of Object.entries(other.fieldStamps)){
    if(key==='fieldStamps'||!Number.isFinite(time)||time>Date.now()+60000||!(time>(mine[key]||0)))continue;
    if(Object.hasOwn(other,key))pref[key]=other[key];else delete pref[key];
    mine[key]=time;taken=true;
  }
  return taken;
}
function layoutPreferences(){
  const out=outgoingPreferences(),times={},mine=stamps(),tabs={};
  for(const k of ['tabSearchButton','tabHoverPreview','tabPreviewImages','verticalTabs','verticalTabsIcons','verticalTabsHoverExpand','verticalTabsSavedButton'])if(typeof pref[k]==='boolean'){tabs[k]=pref[k];if(mine[k])times[k]=mine[k]}
  for(const key of ['theme','home','widgets','cardMode','sidebarVisible','sidebarAutoHide','sidebarSide','reducedMotion','showHints','highContrast','floatingBrowserEnabled','fontScale',
    'bookmarkBarVisible','toolbarItems','toolbarSides','look','wallpaper','savedThemes','settingsVersion'])if(mine[key])times[key]=mine[key];
  return{theme:out.theme,stamps:times,dashboardLayout:{...tabs,home:pref.home,widgets:pref.widgets,
    cardMode:out.cardMode,sidebarVisible:out.sidebarVisible,sidebarAutoHide:out.sidebarAutoHide,sidebarSide:out.sidebarSide,
    reducedMotion:out.reducedMotion,showHints:pref.showHints,highContrast:pref.highContrast,floatingBrowserEnabled:pref.floatingBrowserEnabled,fontScale:pref.fontScale,
    bookmarkBarVisible:out.bookmarkBarVisible,toolbarItems:out.toolbarItems,toolbarSides:out.toolbarSides,look:out.look,
    wallpaper:out.wallpaper,savedThemes:out.savedThemes,settingsVersion:SETTINGS_VERSION}};
}
function save(){
  uiPreferenceRevision++;
  pref.settingsVersion=SETTINGS_VERSION;
  const now=Date.now(),current=fieldsOf(pref),mine=stamps(),changed=new Set();
  if(uiPreferencesRestored)for(const key of new Set([...Object.keys(current),...Object.keys(savedFields)]))
    if(current[key]!==savedFields[key]){mine[key]=Math.max(now,(mine[key]||0)+1);changed.add(key)}
  forgetChangedUnknown(changed);
  // Another window may have saved newer fields since this one last read them: keep those.
  try{if(takeNewerFields(JSON.parse(localStorage.getItem('kinan-home-v1')||'null'))){pref=migrate(pref);queueMicrotask(redrawSyncedPreferences)}}catch{}
  savedFields=fieldsOf(pref);
  try{localStorage.setItem('kinan-home-v1',JSON.stringify(outgoingPreferences()))}catch{notice('error')}
  // Keep full user dashboard data in its existing local store; mirror only
  // whitelisted visual preferences to the Electron application's atomic JSON.
  clearTimeout(uiPreferenceTimer);
  uiPreferenceTimer=setTimeout(()=>{uiPreferenceTimer=null;uiWritesPending++;api.uiPreferencesSet(layoutPreferences()).then(ok=>{if(ok===false)notice('kxOperationFailed')},()=>notice('kxOperationFailed')).finally(()=>{uiWritesPending--})},120);
}
// The debounced copy still waiting when the window closes (or KINAN quits) is handed over synchronously.
function flushUiPreferences(){
  if(!uiPreferenceTimer&&!uiWritesPending)return;
  clearTimeout(uiPreferenceTimer);uiPreferenceTimer=null;
  try{api.uiPreferencesFlush?.(layoutPreferences())}catch{}
}
window.addEventListener('beforeunload',flushUiPreferences);
window.addEventListener('pagehide',flushUiPreferences);
function redrawSyncedPreferences(){
  try{applyLocale();kex.appearance();if(homeActive())render();kex.sync();if(typeof refresh==='function')refresh()}catch{}
}
// Another KINAN window saved its preferences (same profile, same storage): take the newer fields and redraw.
window.addEventListener('storage',event=>{
  if(event.key!=='kinan-home-v1'||!event.newValue)return;
  let other;try{other=JSON.parse(event.newValue)}catch{return}
  const wallpaperBefore=JSON.stringify(pref.wallpaper);
  if(!takeNewerFields(other))return;
  pref=migrate(pref);
  redrawSyncedPreferences();savedFields=fieldsOf(pref);
  if(JSON.stringify(pref.wallpaper)!==wallpaperBefore)window.KINAN_FOLDER_WALLPAPER_SYNC?.();
});
async function restoreNativeUiPreferences(){
  const recoveryRevision=uiPreferenceRevision;
  try{
    const recovery=await api.uiStorageRecovery?.();
    if(recovery&&typeof recovery==='object'&&recoveryRevision===uiPreferenceRevision){
      let recovered=false;
      for(const key of ['kinan-home-v1','kinan-wallpaper-v1','kinan-language-v1'])
        if(localStorage.getItem(key)===null&&typeof recovery[key]==='string'){localStorage.setItem(key,recovery[key]);recovered=true}
      if(recovered){
        localPrefsFound=localPrefsFound||localStorage.getItem('kinan-home-v1')!==null;pref=migrate(JSON.parse(localStorage.getItem('kinan-home-v1')||'null'));
        locale=localStorage.getItem('kinan-language-v1')==='en'?'en':'ar';
        window.KINAN_HOME_APPEARANCE.setImage(localStorage.getItem('kinan-wallpaper-v1')||'');
      }
    }
  }catch{}
  api.uiPreferences().then(result=>{
    // Field by field (below): a change saved meanwhile has a newer time and is kept, so the answer is always applied
    // (before, any save in flight, even an automatic one, made startup skip the main copy entirely).
    uiPreferencesRestored=true;setTimeout(migrateAddonPack,0);
    if(!localeSaved&&(result?.language==='ar'||result?.language==='en')){localeSaved=true;syncLanguage(result.language)}
    if(!result?.ui){
      savedFields=fieldsOf(pref);
      api.uiPreferencesSet(layoutPreferences()).catch(()=>{});
      startSetup(result);
      return;
    }
    // Field by field: the main copy replaces a field only when it changed it more recently than this window's
    // localStorage did (a profile from before field times: the main copy wins, as before).
    const restored=result.ui,layout=restored.dashboardLayout||{},theirs=restored.stamps||{},mine=stamps(),take={};
    // Wallpaper and saved themes were kept only here before the main copy held them: without times
    // on either side this window's own value stays (the main copy fills them in when this storage lost them).
    const LOCAL_FIRST=['wallpaper','savedThemes'];
    const newer=key=>(theirs[key]||0)>(mine[key]||0)||(!theirs[key]&&!mine[key]&&!(LOCAL_FIRST.includes(key)&&localPrefsFound));
    if(restored.theme&&newer('theme')){take.theme=restored.theme;if(theirs.theme)mine.theme=theirs.theme}
    for(const [key,value] of Object.entries(layout)){
      if(key==='settingsVersion'||!newer(key))continue;
      take[key]=key==='styles'?{...pref.styles,...value}:key==='sizes'?{...pref.sizes,...value}:value;
      if(theirs[key])mine[key]=theirs[key];
    }
    pref=migrate({...pref,...take});
    try{localStorage.setItem('kinan-home-v1',JSON.stringify(outgoingPreferences()))}catch{}
    applyLocale();kex.appearance();if(homeActive())render();kex.sync();
    // The baseline for the next save: what the shell's own normalizing (ensure) made of it is not a user change.
    savedFields=fieldsOf(pref);
    startSetup(result);
  }).catch(e=>{uiPreferencesRestored=true;savedFields=fieldsOf(pref);migrateAddonPack()}); // preview/older profiles keep their existing local data
}
// translate-page answers translated | restored | same-language (already in the chosen language) | fallback (not Arabic or English: Google Translate opened) | offered (the
// on-device translation could not run and main asked whether to open Google Translate) | failed | false (not a web page).
// The local pass can take a few seconds on a long page, so a notice says it started.
// A second click while a long page is still being translated shows the original at once (main restores it and stops
// the pass); only the newest click's answer is shown.
let translating=0,translateSeq=0;
function translateCurrentPage(action){
  if(typeof hideTranslateHint==='function')hideTranslateHint();
  const showNotice=()=>seq===translateSeq&&$('translatePopover')?.hidden!==false;
  const seq=++translateSeq,busy=translating>0;translating++;
  const started=busy?0:setTimeout(()=>{if(showNotice())notice('translateWorking')},250);
  const indicator=$('translateButton');
  indicator?.setAttribute('aria-busy','true');
  const pulse=(KinanMotion.reduced()?null:indicator?.animate?.([{opacity:1},{opacity:.45},{opacity:1}],{duration:KinanMotion.ms('--t-loop',1200),easing:KinanMotion.token('--ease-wave'),iterations:Infinity}));
  const done=key=>{clearTimeout(started);pulse?.cancel();translating--;if(!translating)indicator?.removeAttribute('aria-busy');if(key&&showNotice())notice(key)};
  return api.translatePage(action).then(async result=>{
    if(result==='translated'||result==='restored'){await refresh();if(!$('translatePopover')?.hidden)renderTranslatePopover()}
    // Already in the chosen language (Settings, the interface language by default): say which, not «failed».
    if(result==='same-language'){done('');Promise.resolve(api.translateSettings?.()).catch(()=>null).then(d=>{const to=d?.settings?.target||locale;
      if(showNotice())notice(t('translateSameLanguage').replace(/\{(l|اللغة)\}/g,()=>translateLanguageLabel(to)))});return result}
    done(result==='translated'?'translateDone':result==='restored'?'translateRestored':
    result==='failed'?'translateFailed':result==='no-model'?'translateNoModel':result==='fallback'||result==='offered'?'':'translateUnavailable');return result}).catch(()=>{done('translateFailed');return 'failed'});
}
// Split view (electron/view-layout.js). Without a tab id (toolbar, shortcut, sidebar, commands) it opens a NEW split:
// a new tab beside the current one, Google or Home as the new-tab setting says; on a split it ends it. With a tab id
// (the tab menu) that tab takes one pane and a new tab opens in the other (0.9.84: it no longer takes the tab beside
// it). The pair is one merged tab in the strip (app-toolbar.js), each half with its own close button.
async function toggleSplitView(tabId){
  const result=await api.splitView('new',tabId??null,locale==='ar').catch(()=>null);
  if(result&&!result.ok)notice(result.reason==='no-partner'?'kxSplitNeedsTab':'kxSplitNeedsSite');
}
// The physical sides of a split: which tab is in the right pane and which in the left (the start pane is on the right
// when the split is laid out right to left), so «Close right view» always closes what is on the right on screen.
function splitSides(split=browser.split){
  if(!split)return null;
  const [start,end]=split.ids;return split.rtl?{right:start,left:end,rightAction:'close-start',leftAction:'close-end'}:{right:end,left:start,rightAction:'close-end',leftAction:'close-start'};
}
// notice(key) shows a short message at the bottom. An optional action {label, run} adds one button after it (sticky
// notes' «Undo»): the message then stays a little longer, and pressing the button hides it and runs the action once.
// The toast rises from the bar on the motion system's spring and leaves faster than it came (kinan-motion.css §7);
// action.count (repeated removals merged into one toast) shows as a rolling count after the words.
function hideNotice(){
  const node=$('notice');if(!node||node.hidden)return;
  node.classList.remove('km-toast-in');node.classList.add('km-toast-out');
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{node.hidden=true;node.classList.remove('has-action','km-toast-out')},KinanMotion.ms('--t-fast'));
}
function notice(key,action){
  const msg=I18N.translations[locale][key]||key,node=$('notice');
  clearTimeout(noticeTimer);
  const again=!node.hidden&&!node.classList.contains('km-toast-out');
  node.classList.remove('km-toast-out');
  if(action&&typeof action.run==='function'){
    const text=document.createElement('span'),button=document.createElement('button');
    text.textContent=msg;button.type='button';button.className='notice-action';
    if(Number(action.count)>1){const count=document.createElement('span');count.className='km-count';text.append(' ',count);const fmt=v=>'('+new Intl.NumberFormat(locale).format(Math.round(v))+')';KinanMotion.springValue(count,Number(action.count)-1,fmt);KinanMotion.springValue(count,Number(action.count),fmt)}
    button.textContent=I18N.translations[locale][action.label]||action.label||'';
    let used=false;
    button.addEventListener('click',event=>{event.stopPropagation();if(used)return;used=true;hideNotice();action.run()});
    node.replaceChildren(text,button);node.classList.add('has-action');
  }else{node.textContent=msg;node.classList.remove('has-action')}
  node.hidden=false;
  if(!again){node.classList.remove('km-toast-in');void node.offsetWidth;node.classList.add('km-toast-in')}
  // The native page view covers the lower shell while browsing.
  const bar=$('addressForm')?.getBoundingClientRect();
  node.style.top=bar?.height?Math.max(0,bar.bottom-node.offsetHeight)+'px':'';
  node.style.bottom=bar?.height?'auto':'';
  node.style.pointerEvents=action?.run?'auto':'none';
  noticeTimer=setTimeout(hideNotice,Number(action?.ms)>0?Number(action.ms):KinanMotion.hold(action?'--t-undo':'--t-notice',action?6000:4000));
}
function localText(value,fallback='webPage'){
  // Translate KINAN's built-in interface, not real web-page titles, file names
  // or user-authored site/task names. Hiding their original language loses data.
  const raw=String(value||'').trim();
  return raw || t(fallback);
}
function displayTab(tab){
  if(tab?.url==='kinan://settings')return t('settingsTitle');
  if(tab?.url==='kinan://bookmarks')return t('bookmarkExplorer');
  if(!tab||tab.url==='kinan://home')return t('home');
  // KINAN's own Home title (before the tab knows its address, or from an older session) is Home, not «New tab»
  // (audit 2026-12-06). A real web page keeps its own title, even when the site calls itself «الرئيسية».
  const webPage=/^https?:/i.test(String(tab.url||''));
  if(!webPage&&(tab.title==='الرئيسية'||tab.title==='Home'))return t('home');
  if(!webPage&&(tab.title==='علامة تبويب جديدة'||tab.title==='New tab'))return t('newTab');
  if(tab.title==='جارٍ التحميل…'||tab.title==='Loading'||tab.title===t('loading')||!tab.title)
    return t('tabBusy');
  if(tab.title==='تعذر فتح الصفحة')return t('pageFailed');
  // A background reload keeps the real page title while the icon spins.
  return localText(tab.title,'webPage');
}
// English is the mirror of Arabic: the quick sidebar sits on the left in Arabic and on the right in English, unless a
// side was chosen in Customize → Side panel (pref.sidebarSide 'left'|'right'; 'auto' follows the language).
function sidebarSideFor(language){const side=pref?.sidebarSide;return side==='left'||side==='right'?side:language==='en'?'right':'left'}
function updateInterfaceDirection(){
  const side=sidebarSideFor(locale);
  document.body.dataset.kxSide=side;
  // Native WebContentsView never participates in CSS layout. Always recompute
  // its bounds when the direction flips, even while a webpage is visible.
  api.sidebarLayout(!$('quickSidebar').hidden,side,pref.sidebarAutoHide===true).catch(()=>{});
  sendBounds();
  requestAnimationFrame(sendBounds);
}
const DEFAULT_TOOLBAR_ITEMS=['home','split','canvas','bookmark','downloads','adblock','private','vpn','extensions','videoSkip','screenshot','mediaPanel','priceWatch','hark','pdfEditor'];
const OPTIONAL_TOOLBAR_ITEMS=[...DEFAULT_TOOLBAR_ITEMS,'history','bookmarks','settings'];
// Icons live on one of two logical sides of the address bar: 'nav' (next to back/forward/reload: right in Arabic,
// left in English) or 'menu' (by the main menu). Profiles saved before the mirror change (unreleased after 0.9.78) hold the Arabic physical side:
// 'right' was the nav side and 'left' the menu side.
// The add-ons with a toolbar icon start in the add-ons launcher ('pack'), read from the one add-ons registry
// (electron/internal-addons.js); the page media panel is a toolbar tool, not an add-on, and starts there too.
const DEFAULT_TOOLBAR_SIDES={home:'nav',split:'nav',bookmark:'nav',hark:'nav',...Object.fromEntries(KINAN_ADDONS.toolbarIds().map(id=>[id,'pack'])),mediaPanel:'pack'};
function logicalToolbarSide(side){return side==='nav'||side==='right'?'nav':side==='menu'||side==='left'?'menu':side==='pack'?'pack':null}
function toolbarSide(id){return logicalToolbarSide(pref.toolbarSides?.[id])||DEFAULT_TOOLBAR_SIDES[id]||'menu'}
const toolbarNodes=()=>({home:$('home'),split:$('splitToolbar'),private:$('privateToolbar'),bookmark:$('bookmark'),downloads:$('downloadsToolbar'),adblock:$('adblock'),vpn:$('vpn'),extensions:$('addons'),history:$('historyToolbar'),bookmarks:$('bookmarksToolbar'),settings:$('settingsToolbar'),hark:$('harkToggle'),videoSkip:$('videoSkip'),screenshot:$('screenshotToolbar'),mediaPanel:$('mediaPanelToolbar'),priceWatch:$('priceWatchToolbar'),pdfEditor:$('pdfEditorToolbar'),canvas:$('canvasToolbar')});
let toolbarOverflowItems=[];
function normalizedToolbarItems(value){
  const incoming=Array.isArray(value)?value:DEFAULT_TOOLBAR_ITEMS;
  return [...new Set(incoming.filter(id=>OPTIONAL_TOOLBAR_ITEMS.includes(id)))];
}
// The extension tools move into the extensions card once (sami, 2026-11-24), after the saved profile is restored; then the side is the user's own choice.
function migrateAddonPack(){
  try{if(localStorage.getItem('kinan-addon-pack-v1'))return;localStorage.setItem('kinan-addon-pack-v1','1')}catch{return}
  pref.toolbarSides={...(pref.toolbarSides||{})};for(const id of ['adblock','vpn','videoSkip','screenshot','priceWatch'])pref.toolbarSides[id]='pack';
  if(typeof save==='function')save();applyToolbarItems();
}
function applyToolbarItems(){
  // Hark became a customizable toolbar item: show it once for profiles saved before that, then respect the user's choice.
  try{if(!localStorage.getItem('kinan-hark-toolbar-v1')){localStorage.setItem('kinan-hark-toolbar-v1','1');if(Array.isArray(pref.toolbarItems)&&!pref.toolbarItems.includes('hark'))pref.toolbarItems=[...pref.toolbarItems,'hark'];if(typeof save==='function')save()}}catch{}
  // Split view and the private-window button (2026-11-13) show once for profiles saved before them; split sits after Home.
  try{if(!localStorage.getItem('kinan-split-private-toolbar-v1')){localStorage.setItem('kinan-split-private-toolbar-v1','1');const list=[...pref.toolbarItems].filter(id=>id!=='split'&&id!=='private'),home=list.indexOf('home'),block=list.indexOf('adblock');list.splice(home+1,0,'split');list.splice(block<0?list.length:list.indexOf('adblock')+1,0,'private');pref.toolbarItems=list;if(typeof save==='function')save()}}catch{}
  try{if(!localStorage.getItem('kinan-video-skip-toolbar-v1')){localStorage.setItem('kinan-video-skip-toolbar-v1','1');pref.toolbarItems=[...new Set([...pref.toolbarItems,'videoSkip'])];if(typeof save==='function')save()}}catch{}
  // The price watcher joins the toolbar once for profiles saved before it (2026-11-14), then follows the user's choice.
  try{if(!localStorage.getItem('kinan-price-watch-toolbar-v1')){localStorage.setItem('kinan-price-watch-toolbar-v1','1');pref.toolbarItems=[...new Set([...pref.toolbarItems,'priceWatch'])];if(typeof save==='function')save()}}catch{}
  // The board button was always on the toolbar; as a customizable icon it stays, last, for profiles saved before that.
  try{if(!localStorage.getItem('kinan-canvas-toolbar-v1')){localStorage.setItem('kinan-canvas-toolbar-v1','1');pref.toolbarItems=[...new Set([...pref.toolbarItems,'canvas'])];if(typeof save==='function')save()}}catch{}
  // The page media panel joins the toolbar once for profiles saved before it, then follows the user's choice.
  try{if(!localStorage.getItem('kinan-media-panel-toolbar-v1')){localStorage.setItem('kinan-media-panel-toolbar-v1','1');pref.toolbarItems=[...new Set([...pref.toolbarItems,'mediaPanel'])];if(typeof save==='function')save()}}catch{}
  // Once more (Windows test item 6, 2026-12-11): Settings dropped the icon it did not know (ui/kinan-experience.js), so a
  // profile that had opened Settings lost it; it joins again once, beside the other pack icons, then follows the user.
  try{if(!localStorage.getItem('kinan-media-panel-toolbar-v2')){localStorage.setItem('kinan-media-panel-toolbar-v2','1');pref.toolbarItems=[...new Set([...pref.toolbarItems,'mediaPanel'])];pref.toolbarSides={...(pref.toolbarSides||{}),mediaPanel:'pack'};if(typeof save==='function')save()}}catch{}
  const visible=new Set(normalizedToolbarItems(pref.toolbarItems));
  pref.toolbarItems=[...visible];
  const nodes=toolbarNodes(),cluster=$('toolbarOptional'),navigation=$('toolbarNavigation');
  if(!pref.toolbarSides||typeof pref.toolbarSides!=='object')pref.toolbarSides={};
  for(const id of Object.keys(pref.toolbarSides))if(logicalToolbarSide(pref.toolbarSides[id]))pref.toolbarSides[id]=logicalToolbarSide(pref.toolbarSides[id]);
  // The star is not a toolbar icon any more: it sits in the address field (owner, 2026-12-09), so the layout leaves it where the page puts it.
  const order=[...visible].filter(id=>id!=='bookmark'),menuIds=order.filter(id=>toolbarSide(id)==='menu'),navIds=order.filter(id=>toolbarSide(id)==='nav');
  if(cluster)menuIds.forEach((id,index)=>{if(cluster.children[index]!==nodes[id])cluster.insertBefore(nodes[id],cluster.children[index]||null)});
  // The nav side keeps reload, forward and back at the outer edge (right in Arabic, left in English: the row mirrors).
  if(navigation)navIds.forEach((id,index)=>{if(navigation.children[index]!==nodes[id])navigation.insertBefore(nodes[id],navigation.children[index]||null)});
  if(nodes.home&&!nodes.home.querySelector('svg'))nodes.home.innerHTML=KinanIcons.svg('home');
  for(const [id,node] of Object.entries(nodes))if(node)node.hidden=!visible.has(id);
  if(nodes.pdfEditor&&pref.pdfEditorEnabled===false)nodes.pdfEditor.hidden=true;
  const bar=$('bookmarkBar');if(bar)bar.hidden=pref.bookmarkBarVisible===false;
  document.body.classList.toggle('bookmark-bar-hidden',pref.bookmarkBarVisible===false);
  fitToolbar();
  if(!visible.has('bookmark')){
    // Hidden actions remain available from shortcuts and the main menu.
    $('bookmark')?.setAttribute('aria-hidden','true');
  }else $('bookmark')?.removeAttribute('aria-hidden');
}
const NARROW_TOOLBAR_WIDTH=900,TOOLBAR_FIELD_MIN=150,TOOLBAR_FIELD_LAST=96;
function fitToolbar(){
  // The PDF editor switched off (Settings › Add-ons) keeps its place in the list but shows nowhere.
  const nodes=toolbarNodes(),items=normalizedToolbarItems(pref.toolbarItems).filter(id=>id!=='pdfEditor'||pref.pdfEditorEnabled!==false),launched=new Set(addonTools()),selected=items.filter(id=>toolbarSide(id)==='menu'&&!launched.has(id)),more=$('toolbarMore');
  if(!more)return;
  // Below the old 900px window minimum only: the nav-side extras (home, star, Hark) join the overflow menu too, and
  // the address keeps room for its own buttons (site note, account, connection), so it stays usable down to 560px.
  const narrow=innerWidth<NARROW_TOOLBAR_WIDTH,navExtras=items.filter(id=>toolbarSide(id)==='nav'&&id!=='bookmark');
  for(const id of navExtras)if(nodes[id])nodes[id].hidden=narrow;
  const right=$('toolbarNavigation')?.getBoundingClientRect().width||220;
  // The address yields space down to 280px; extras move into their own menu.
  const available=Math.max(40,innerWidth-right-280-100-(narrow?96:0));
  let slots=Math.floor(available/41),limit=Math.min(selected.length,slots);
  if(limit<selected.length)limit=Math.max(0,limit-1);
  toolbarOverflowItems=narrow?[...navExtras]:[];
  selected.forEach((id,i)=>{nodes[id].hidden=i>=limit;if(i>=limit)toolbarOverflowItems.push(id)});
  more.hidden=!toolbarOverflowItems.length;
  // The extension tools live in one launcher (ui/app-managers.js): they stay in the DOM, collapsed, so their popovers still anchor at the launcher button.
  for(const [id,node] of Object.entries(nodes))if(node&&id!=='extensions'){node.classList.toggle('in-launcher',launched.has(id));if(launched.has(id))node.hidden=false}
  if(launched.size&&nodes.extensions)nodes.extensions.hidden=false;
  if(!launched.size)closeAddonsLauncher();
  // Measured pass (review fix 2026-12-12, Sami: a 620px window with vertical tabs drew the toolbar buttons over the
  // address field). The budget above guesses from the window width; the row is what counts (vertical tabs and the
  // window buttons take part of it). The two clusters keep their own width (they never shrink under their buttons) and
  // the field gets the rest: while it would get less than TOOLBAR_FIELD_MIN, the next menu-side icon moves into «المزيد»,
  // then the nav-side extras, then «تقدم» (also on Alt+Right), the extensions launcher, and «تحديث» (F5) only
  // when the field would get less than TOOLBAR_FIELD_LAST. Nothing is drawn over the field; past that the field gets whatever is left.
  const row=document.querySelector('#browserChrome .navigation');for(const id of ['forward','reload','addons'])$(id)?.classList.remove('tb-folded');
  if(row&&row.clientWidth>0){
   const cs=getComputedStyle(row),gap=parseFloat(cs.columnGap)||0;
   const inner=row.clientWidth-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0)-2*gap;
   const start=row.querySelector(':scope>.toolbar-start'),end=$('toolbarNavigation');
   const tight=(min=TOOLBAR_FIELD_MIN)=>{more.hidden=!toolbarOverflowItems.length;return (start?.scrollWidth||0)+(end?.scrollWidth||0)+min>inner};
   const fold=id=>{const n=nodes[id]||$(id);if(!n||n.hidden||n.classList.contains('tb-folded')||n.classList.contains('in-launcher'))return;if(id==='extensions'||id==='forward'||id==='reload')n.classList.add('tb-folded');else n.hidden=true;toolbarOverflowItems.push(id)};
   for(let k=Math.min(limit,selected.length)-1;k>=0&&tight();k--)if(selected[k]!=='extensions'||!launched.size)fold(selected[k]);
   for(const id of navExtras)if(tight())fold(id);
   for(const id of ['forward','extensions'])if(tight())fold(id);
   if(tight(TOOLBAR_FIELD_LAST))fold('reload');
  }
  toolbarOverflowItems=[...new Set(toolbarOverflowItems)];
  more.hidden=!toolbarOverflowItems.length;
}
// The «⋯» menu names each tool in the interface language (Sami 2026-12-12: the Arabic menu read «bookmarks», «split»,
// «hark»… - the ids). A button's title is not a name to rely on: kinan-hint moves it into the tip on the first hover
// (ui/kinan-hint.js), so a folded button often has none. Each tool has its i18n key here; the button's own words come
// first only when they are in the current language (its tip, with a shortcut hint such as «(Alt+Home)»).
const TOOLBAR_MORE_LABELS={home:'home',split:'kxSplitView',private:'privateWindow',bookmark:'bookmark',downloads:'downloads',adblock:'adBlocker',vpn:'encryptedConnection',extensions:'extensions',history:'history',bookmarks:'kxToolbarBookmarksOpen',settings:'settings',hark:'kxToolbarHark',videoSkip:'videoSkipTitle',screenshot:'screenshotTitle',mediaPanel:'mediaPanelTitle',priceWatch:'priceWatchTitle',pdfEditor:'pdfEditorTitle',canvas:'canvasTitle',forward:'forward',reload:'reload'};
function toolbarMoreLabel(id,node){
  const key=TOOLBAR_MORE_LABELS[id],name=key?t(key):'',hint=['home','forward','reload'].includes(id)&&shortcutText(id)?' ('+shortcutText(id)+')':'';
  const own=String(node?.getAttribute('title')||node?.dataset.kTip||'').trim();
  if(own&&name&&own.startsWith(name))return own;
  return name?name+hint:(own||node?.getAttribute('aria-label')||id);
}
function closeToolbarMore(){
  const menu=$('toolbarMoreMenu');if(!menu||menu.hidden)return;
  menu.hidden=true;$('toolbarMore')?.setAttribute('aria-expanded','false');
  overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden);
}
function openToolbarMore(){
  const menu=$('toolbarMoreMenu');if(!menu)return;
  if(!menu.hidden){closeToolbarMore();return}
  const nodes=toolbarNodes();
  menu.innerHTML=toolbarOverflowItems.map(id=>'<button type="button" role="menuitem" data-toolbar-overflow="'+id+'"><span aria-hidden="true">'+((nodes[id]||$(id))?.querySelector('svg')?.outerHTML||({home:(KinanIcons.svg("home")),bookmark:(KinanIcons.svg("star")),downloads:(KinanIcons.svg("download")),extensions:(KinanIcons.svg("extensions")),history:(KinanIcons.svg("clock")),settings:(KinanIcons.svg("settings")),hark:(KinanIcons.svg("sidebar"))}[id]||(KinanIcons.svg("privacy"))))+'</span><span>'+esc(toolbarMoreLabel(id,nodes[id]||$(id)))+'</span></button>').join('');
  menu.hidden=false;$('toolbarMore').setAttribute('aria-expanded','true');positionChromePopover(menu,$('toolbarMore'),270);overlay(true);
}
function applyLocale(){
  document.documentElement.lang=locale;
  document.documentElement.dir=I18N.dir(locale);
  document.body.dataset.locale=locale;
  updateInterfaceDirection();
  document.title=t('appName');
  const languageShort=$('languageShort');if(languageShort)languageShort.textContent=locale==='ar'?'ع':'EN';
  document.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=t(el.dataset.i18n)});
  document.querySelectorAll('[data-i18n-title]').forEach(el=>el.title=t(el.dataset.i18nTitle));
  // KINAN's own tip instead of the white native tooltip: the words and the shortcut travel in data-k-tip, shown by
  // kinan-hint.js in the theme's popover colours (the rail on Home sits on a dark card, where a white box glares).
  document.querySelectorAll('[data-i18n-tip]').forEach(el=>{el.dataset.kTip=t(el.dataset.i18nTip);el.removeAttribute('title')});
  // The rail's note button names its shortcut too (shortcuts.js), as the native tooltip used to.
  const noteTip=document.getElementById('homeNotesFloating');
  if(noteTip)noteTip.dataset.kTip=t('hbNoteNew')+(shortcutText('stickyNote')?' ('+shortcutText('stickyNote')+')':'');
  // Hark's button carries its shortcut the same way (it used to be a hardcoded Arabic title that stayed Arabic in
  // English, and the toolbar's overflow menu reads its label from that title).
  const harkTip=document.getElementById('harkToggle');
  if(harkTip){const label=t('kxToolbarHark')+' (Ctrl+Shift+H)';harkTip.title=label;harkTip.dataset.kTip=label;harkTip.setAttribute('aria-label',label)}
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el=>el.placeholder=t(el.dataset.i18nPlaceholder));
  document.querySelectorAll('[data-i18n-aria]').forEach(el=>el.setAttribute('aria-label',t(el.dataset.i18nAria)));
  applyToolbarItems();
  applyTheme();
}
function setLanguage(code){
  if(code!=='ar'&&code!=='en')return;
  locale=code;
  try{localStorage.setItem('kinan-language-v1',code)}catch{}
  applyLocale();renderBrowser();if(homeActive())render();api.setLanguage(code).catch(()=>{});if(activeModal==='settings')settingsPanel(settingSection);
  if(activeModal==='library')library();
  if(current()?.url==='kinan://bookmarks')explorer.update(browser,locale);if(activeModal==='wallpaper')wallpaperSettings();
  if(!$('menu').hidden)popupMenu('main');
  kex.refresh();
  notice('languageSaved');
}
function syncLanguage(code){
  if(code!==locale && ['ar','en'].includes(code)){
    locale=code;try{localStorage.setItem('kinan-language-v1',code)}catch{}
    applyLocale();renderBrowser();if(homeActive())render();
    if(activeModal==='settings')settingsPanel(settingSection);
    if(current()?.url==='kinan://bookmarks')explorer.update(browser,locale);
  }
}
// A kinanConfirm() question counts as open too: it can outlive the dialog or panel it was asked from, and the shell must
// stay above the page while it is up (before, the shell shrank to the toolbar and only the question's shade showed).
// Regression guard (AGENTS.md «أعطال تعود»): every class added here raises the shell above the page, which reorders the
// window's native views and shakes the bars on Windows. A surface shown by hover goes in a small kept view instead
// (electron/hint-view.js, electron/side-peek-view.js); kx-sidebar-ghost must never be listed here.
// kx-vtabs-peek (the icon rail opened by the pointer) is not listed either: it pushes the page aside with a glide
// (vtabsPeekGlide in app-toolbar.js); raising the shell for it made heavy pages flash black on Windows (owner 2026-12-09).
function hasOpenOverlay(){
  return !!activeModal||confirmOpen()||['menu','tabContext','bookmarkBarMenu','toolbarMoreMenu','tabOverflowMenu','homeAddMenu','downloadsPopover','siteInfoPopover','adBlockPopover','videoSkipPopover','screenshotPopover','siteDarkPopover','priceWatchPopover','couponsPopover','mediaPanelPopover','readerPopover','notePopover','addressSuggest','clipboardPanel','autofillSaveBubble','popupBlockedBubble','updateBubble','zoomBubble','groupPopover','addonsLauncher','captureToast','captureEditor','translateHint','tabPreview','homeSuggest','snapLayouts']
    .some(id=>{const panel=$(id);return panel&&!panel.hidden})||$('translatePopover')?.hidden===false||$('address')?.dataset.raised==='1'||$('query')?.dataset.raised==='1'||$('kHintTip')?.dataset.beside==='1'||$('kinanCanvas')?.hidden===false||$('updateCard')?.hidden===false||$('kinanFindBar')?.hidden===false||document.body.classList.contains('kx-sidebar-peek')||$('mediaClipEditor')?.hidden===false;
}
let overlaySyncQueued=false,lastOverlayOpen=null;
function confirmOpen(){return !!document.getElementById('confirmRoot')?.firstChild}
function passiveOverlayOnly(){
  if(activeModal||confirmOpen()||document.getElementById('kinanSetup')||$('kinanCanvas')?.hidden===false||$('kinanFindBar')?.hidden===false||$('address')?.dataset.raised==='1'||$('query')?.dataset.raised==='1')return false;
  const open=['captureEditor','menu','tabContext','bookmarkBarMenu','toolbarMoreMenu','tabOverflowMenu','homeAddMenu','downloadsPopover','siteInfoPopover','adBlockPopover','videoSkipPopover','screenshotPopover','siteDarkPopover','priceWatchPopover','couponsPopover','mediaPanelPopover','readerPopover','notePopover','addressSuggest','clipboardPanel','autofillSaveBubble','popupBlockedBubble','translateHint','homeSuggest','groupPopover','addonsLauncher'].some(id=>{const panel=$(id);return panel&&!panel.hidden});
  return !open&&$('translatePopover')?.hidden!==false&&(!$('tabPreview')?.hidden||!$('zoomBubble')?.hidden||$('updateBubble')?.hidden===false||$('updateCard')?.hidden===false||$('captureToast')?.hidden===false||$('kHintTip')?.dataset.beside==='1'||document.body.classList.contains('kx-sidebar-peek'));
}
// Paint barrier shared by ordinary shell raises and the Quick Peek menu mask.
function afterShellPaint(run){
  if(typeof requestAnimationFrame!=='function'){run();return}
  let done=false;const once=()=>{if(!done){done=true;run()}};
  requestAnimationFrame(()=>requestAnimationFrame(once));setTimeout(once,60);
}
function overlay(){
  // Read the final DOM once per turn. Closing one surface and opening another
  // must not shrink and re-expand the shell between them.
  if(overlaySyncQueued)return;
  // While a tab is dragged the shell stays as it is: raising or lowering it re-parents the shell's view, which ends the OS
  // drag at once (a site tile's accounts card closing at dragstart did that). The tab strip's dragend syncs it again.
  if(typeof draggingTabId!=='undefined'&&draggingTabId!==null)return; // typeof: QA runs overlay() alone
  overlaySyncQueued=true;
  queueMicrotask(()=>{
    overlaySyncQueued=false;
    // A tab hover card alone raises the shell above the page so the card is not cut at the page's top edge, but it
    // is 'passive': the page keeps the keyboard focus (Chrome's hover card never takes it).
    const isOpen=hasOpenOverlay()||!!document.getElementById('kinanSetup'),state=isOpen&&passiveOverlayOnly()?'passive':isOpen;
    if(typeof KinanMenuSurface!=='undefined'&&KinanMenuSurface.sync(state))return;
    if(lastOverlayOpen===state)return;
    lastOverlayOpen=state;
    const seq=overlay.seq=(overlay.seq||0)+1,under=typeof shellUnder==='function'?shellUnder:()=>false;
    if(!state){api.uiOverlay(state).then(()=>{if(seq===overlay.seq&&lastOverlayOpen===false)under(true)}).catch(()=>{lastOverlayOpen=null});return}
    // Raised: the page frame's hole is cleared and drawn first (two frames, or 60ms in a window that draws none), so the
    // shell never lies over the page with its hole filled.
    const wasUnder=under(false),raise=()=>{if(seq===overlay.seq)api.uiOverlay(state).catch(()=>{lastOverlayOpen=null})};
    if(!wasUnder){raise();return}
    afterShellPaint(raise);
  });
}
// Owner 2026-12-13 (phone video of hark.com on Windows: a black strip between the page and the vertical tab list as it
// opens and while the window is resized). While the shell lies under the page it paints every pixel: the page frame
// fills its hole (zen-sheet.css html.kx-shell-under). A shell frame Windows presents late, after the page has moved or
// been resized, then shows KINAN's wash there, never a clear hole (black on Windows, or the window's backing). Only while
// the shell is raised above the page (a menu, a panel, a hover card) is the hole clear, so the page shows through it.
// scripts/vtabs-site-colour-runtime.js. Answers whether it was under before.
function shellUnder(on){const h=document.documentElement;if(!h)return false;const was=h.classList.contains('kx-shell-under');h.classList.toggle('kx-shell-under',!!on);return was}
shellUnder(true);function hideMenu(keepOverlay=false){
  if($('menu').hidden)return;
  $('menu').hidden=true;$('mainmenu')?.setAttribute('aria-expanded','false');
  $('menu').classList.remove('kx-menu');
  // Switching directly from a menu item to settings or a submenu must not
  // briefly restore WebContentsView above the new overlay.
  if(!keepOverlay)overlay(!!activeModal);
  KinanFocus.closed($('menu')); // UI audit B6 (focus-return.js)
}
// System follows Windows between light and dark.
const systemDark=window.matchMedia?.('(prefers-color-scheme: dark)');
function themeMode(){return window.KINAN_THEME.resolve(pref.theme,systemDark?.matches)}
systemDark?.addEventListener?.('change',()=>{if(pref.theme==='system'){applyTheme();applyWallpaper()}});
function applyTheme(){
  const mode=themeMode();
  // A theme choice repaints at once: no transition or animation runs while it applies, so nothing slides, fades or shakes.
  // render() calls this on every draw: only a real change of brightness or look stops the motion, or every
  // toggle anywhere would cancel the running animations and restart them 300ms later (the shaking sami saw).
  const key=JSON.stringify([mode,pref.look]);
  if(key!==applyTheme.last){
    applyTheme.last=key;document.body.classList.add('kx-theme-switching');
    clearTimeout(applyTheme.timer);applyTheme.timer=setTimeout(()=>document.body.classList.remove('kx-theme-switching'),300);
  }
  document.body.classList.toggle('dark',mode.dark);
  document.body.classList.toggle('theme-midnight',mode.dark);
  window.KINAN_THEME.apply(document.body,pref.look,mode.dark);
}
function setTheme(theme){
  if(!window.KINAN_THEME.themes.includes(theme))return;
  pref.theme=theme;save();applyTheme();render();
  if(activeModal==='settings')settingsPanel(settingSection);
}
// A wallpaper the person picks is shown at once: «my colour on Home» would otherwise cover it. Automatic folder
// rotation does not come through here.
function leaveHomeColour(){if(pref.look?.homeGradient)pref.look.homeGradient=false}
function applyWallpaper(){window.KINAN_HOME_APPEARANCE.apply(pref);window.KINAN_HOME_BOARD_LIVE?.wallSync()}
function current(){return browser.tabs.find(tab=>tab.id===browser.activeId)}
function keepActiveTabVisible(){
  if(performance.now()<(window.KINAN_VTABS_PEEK_HOLD||0))return; // the rail's width change keeps its scroll (setVtabsPeek)
  // While every tab fits, the strip never scrolls. Past Chrome's minimum width it scrolls just enough to show the
  // current tab, and no further.
  const tabs=$('tabs'),sc=tabScroller(),cur=tabs.querySelector('.tab.current'),side=!!tabs.closest('#verticalTabs');
  if(tabs.querySelector('.tab.accounts-open'))return; // a tab open under the pointer is not scrolled away (app-account-tabs.js)
  if(!side&&!tabs.classList.contains('is-scrolling')){sc.scrollLeft=0;return}
  if(!cur||!sc.contains(cur))return; // a pinned tile is always in view
  // Only the scrolling part moves (scrollIntoView would also nudge the strip around it). A grouped tab brings its group header along when both fit.
  const reveal=el=>{
    const box=sc.getBoundingClientRect(),r=el.getBoundingClientRect(),pad=6;
    if(side){sc.scrollTop+=r.top<box.top+pad?r.top-box.top-pad:r.bottom>box.bottom-pad?r.bottom-box.bottom+pad:0}
    else sc.scrollLeft+=r.left<box.left+pad?r.left-box.left-pad:r.right>box.right-pad?r.right-box.right+pad:0; // scrollLeft grows toward the screen's right in both directions
  };
  if(cur.classList.contains('grouped')){let h=cur.previousElementSibling;while(h&&!h.classList.contains('tab-group-heading')&&h.classList.contains('grouped'))h=h.previousElementSibling;if(h?.classList.contains('tab-group-heading'))reveal(h)}
  reveal(cur);
}
