'use strict';
const {liveStore}=require('./live-store.js');
const {fileErrorCode}=require('./error-log.js');
const {openContext}=require('./controller-contexts.js');
// Window controller (the taskbar shortcuts and jump list, and creating a browser window with its shell view, restore of saved windows, close handling and event wiring), moved out of main.js with the code unchanged.
const HARK=require('./hark-panel.js');
const {WINDOW_MIN}=require('./snap-layouts.js');
const {POPUP_MIN,POPUP_CHROME_ESTIMATE,popupWindowSize}=require('./popup-policy.js');
const THEME=require('../ui/theme-preferences.js');
const SAVED_SESSIONS=require('./saved-sessions.js');
const {isFileURL}=require('./launch-targets.js');
const {jumpListTasks}=require('./jump-list.js');
const {refreshPinnedShortcuts,appDetails,launcherPath,isPortable}=require('./taskbar-shortcut.js');
const fs = require('node:fs');
const {normalizeClientHints}=require('./browser-agent.js');
const {trackBacking}=require('./window-backing.js');
const path = require('node:path');

// context: built by controllerContext('window',{session,ui,services}) (controller-contexts.js); only the names in its contract can be read.
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createWindowController(context){
 const {getStore,getAdblock,nativeTheme,BrowserWindow,WebContentsView,app,dialog,session,shell,BOOKMARKS,HOME,SETTINGS,applyShellZoom,browserUserAgent,confirmCloseWithDownloads,hasIndependentWindows,errorLog,harkServices,lifecycle,nativeText,newTab,notify,profiles,releasePage,resizeView,endFullscreenTransition,safeWebURL,saveSessionWindows,scheduleSessionSave,services,setWebsiteFullscreen,setupDownloads,releasePrivateDownloads,showTab,showTabStripMenu,toggleHark,windowTitle,printEscape,events}=openContext('window',context);
 const store=liveStore(getStore);
// any file or folder picked in an Open dialog (an extension folder, a backup), which has no use here.
// The taskbar entry and the jump list's own item take their icon from the pinned shortcut; keep ours current.
function refreshTaskbarShortcuts(){
  if(process.platform!=='win32'||!app.isPackaged||isPortable())return; // portable: never repoint the installed copy's pins
  try{const done=refreshPinnedShortcuts({shell,fs,execPath:process.execPath,appId:'com.kinan.browser'});if(done.length)console.log('Refreshed pinned shortcut icons:',done.length)}
  catch(error){const code=String(error?.code??'');console.warn('Pinned shortcut refresh failed:',/^[A-Z][A-Z0-9_]{1,31}$/.test(code)?code:'unknown')}
}
function updateJumpList(){
  if(process.platform!=='win32'||!app.isPackaged)return;
  try{
    app.clearRecentDocuments();
    // New window, Private window, Floating browser (jump-list.js), in the interface language; the portable EXE's
    // resources live in a temporary folder, so it keeps the launcher's own icon. Called at every start
    // (so after an update too) and again when the language changes.
    app.setJumpList([{type:'tasks',items:jumpListTasks({nativeText,program:launcherPath(),iconDirectory:isPortable()?null:path.join(process.resourcesPath||'','jumplist')})}]);
  }catch(error){console.warn('Jump list update failed:',fileErrorCode(error))}
}
// The first paint matches the saved theme, so a dark profile does not flash a light window while the shell loads.
// Keep the native backing neutral between compositor frames. Match the theme brightness without its tint,
// since Windows can expose the backing before it has a complete frame. The shell paints its own gradient.
function windowBackground(isPrivate){
  const saved=THEME.saved(store.uiPreferences),mode=THEME.resolve(saved.theme,!!nativeTheme?.shouldUseDarkColors);
  if(isPrivate)return'#090d14';
  return THEME.pageColor({...saved.look,tint:'none'},mode.dark);
}
function paintWindow(p,colour){
  if(!p.win||p.win.isDestroyed())return;
  try{p.win.setBackgroundColor(colour);p.win.contentView.setBackgroundColor(colour)}catch{}
}
// Owner 2026-12-12 («وميض أبيض عند تصغير المتصفح إلى شريط المهام»): Windows' minimise animation shows only this backing
// (window-backing.js says why), so after the first paint it is the measured average of what the window shows. A theme
// change keeps the measured colour and measures again once the shell has redrawn; the theme's neutral colour is only
// the first paint, before anything was measured. Nothing here runs on minimise or restore (scripts/minimize-colour-qa.js).
function paintWindowBackgrounds(){
  for(const p of profiles.values()){
    if(!p.win||p.win.isDestroyed())continue;
    const colour=p.backing?.current?.()||windowBackground(p.private);
    paintWindow(p,colour);
    p.scheduleBacking?.();
  }
}
// extra.adopt: the caller puts the first tab in (a page opened as a window); extra.popup {width,height,x,y}: a small window.
function createWindow(isPrivate=false,initialURL=HOME,restore=null,initialAccountId=null,extra={}) {
  const box=extra.popup||null;
  let restorePending=extra.startupRestore===true;
  const completeRestore=ok=>{
    if(!restorePending)return;
    restorePending=false;
    if(!ok)lifecycle.restoreFailed=true;
    if(--lifecycle.remainingRestores===0&&!lifecycle.restoreFailed){
      lifecycle.sessionReady=true;scheduleSessionSave();
    }
  };
  // A popup: its size is the page area (popupWindowSize), with the popup minimum set before that size applies.
  const first=box?popupWindowSize(box,POPUP_CHROME_ESTIMATE):null;
  const win=new BrowserWindow({width:first?.width||1450,height:first?.height||910,useContentSize:!!box,...(Number.isFinite(box?.x)&&Number.isFinite(box?.y)?{x:box.x,y:box.y}:{}),
    minWidth:box?POPUP_MIN.width:WINDOW_MIN.width,minHeight:box?POPUP_MIN.height:WINDOW_MIN.height,show:false,
    backgroundColor:windowBackground(isPrivate),title:windowTitle(isPrivate),icon:path.join(__dirname,'../assets/brand/icon-256.png'),
    frame:false,titleBarStyle:'hidden',
    autoHideMenuBar:true,
    webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,webviewTag:false}});
  // The shell lives in its own WebContentsView so it can be stacked above the page views
  // (a BrowserWindow's own contents always sit below them). win.webContents keeps meaning
  // "the shell" everywhere: IPC sender checks, events and tests all go through it.
  const ui=new WebContentsView({webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,
    sandbox:true,nodeIntegration:false,webviewTag:false}});
  win.contentView.setBackgroundColor(windowBackground(isPrivate));
  ui.setBackgroundColor('#00000000');
  win.contentView.addChildView(ui);
  Object.defineProperty(win,'webContents',{get:()=>ui.webContents,configurable:true});
  // Live owners define the session lifetime. A new generation never waits for old cleanup.
  const shared=isPrivate&&[...profiles.values()].find(other=>other.private)?.networkSession;
  const p={win,private:isPrivate,popupWindow:!!box,popupBox:box?{width:box.width,height:box.height}:null,tabs:[],groups:[],closedTabs:[],activeId:null,seq:0,bounds:null,sidebarWidth:0,sidebarSide:'left',websiteFullscreen:false,overlayOpen:false,ui,
    networkSession:isPrivate?shared||session.fromPartition('kinan-private-'+Date.now()+'-'+Math.random()):session.defaultSession};
  p.networkSession.setUserAgent(browserUserAgent);
  if(!shared)normalizeClientHints(p.networkSession,process.versions.chrome,isPrivate?require('./private-cookies.js'):null);
  if(process.platform==='win32'&&!isPrivate&&!box)p.prepareThumbnail=require('./window-thumbnail.js')(win);
  profiles.set(win.id,p);
  // The backing follows the window's own average, measured when it settles: a load (main.js notify), a tab or layout
  // change (view-layout.js resizeView), focus, a theme change. Never in the minimise or restore path.
  // Owner 2026-12-13 (toolbar hover flash): never repainted while the pointer moves over the toolbar's tips (a tip shown,
  // or one within the last 1.5 s): on Windows a repaint is a full-window erase. It is measured again once that is over.
  // The pointer moving over the shell (the bars: a sweep over the icons goes faster than a tip's delay) counts too.
  ui.webContents.on('input-event',(event,input)=>{if(input?.type==='mouseMove')p.shellPointerAt=Date.now()});
  const pointerOnTips=()=>!!p.hintOnScreen||!!p.sidePeekOnScreen||Date.now()-Math.max(p.hintActiveAt||0,p.shellPointerAt||0)<1500;
  p.backing=trackBacking(win,{paint:colour=>paintWindow(p,colour),fallback:()=>windowBackground(isPrivate),
    may:async()=>{if(!pointerOnTips())return true;p.scheduleBacking(1600);return false},
    // Owner 2026-12-13 (hark.com's blue behind the vertical tab list and at the window edges while resizing): only the
    // shell, KINAN's own bars, rail and Home, makes the backing; a website or the Hark card never colours it.
    own:view=>view===p.ui});
  p.scheduleBacking=delay=>p.backing.schedule(delay);
  win.on('focus',()=>p.scheduleBacking());
  // Esc closes the print preview when it is open (print-preview.js); otherwise the page keeps its own Esc.
  ui.webContents.on('before-input-event',(event,input)=>{
    if(input.type!=='keyDown'||input.key!=='Escape'||input.control||input.shift||input.alt)return;
    try{if(printEscape&&printEscape(p))event.preventDefault()}catch{}
  });
  ui.webContents.on('before-mouse-event',(_event,input)=>{if(input.type==='mouseUp')p.chromePointerSource=null});
  win.on('blur',()=>{p.chromePointerSource=null});
  // A website's navigator.setAppBadge (WhatsApp, Gmail, X...) reached the Windows taskbar as a "99+" over the K icon that
  // opening KINAN never cleared. Chrome shows a badge only for an installed web app, never for a tab: KINAN shows none.
  const clearTaskbarBadge=()=>{if(process.platform!=='win32'||win.isDestroyed())return;try{win.setOverlayIcon(null,'')}catch{}};
  win.on('focus',clearTaskbarBadge);win.once('ready-to-show',clearTaskbarBadge);
  // Native File/Edit/View/Window/Help menus are intentionally removed.
  // Trusted shell controls are physically left; native page coordinates remain LTR.
  win.setMenuBarVisibility(false);
  // Tell Windows which program and icon this window belongs to, so the jump list's own entry uses them.
  if(process.platform==='win32'&&app.isPackaged){try{win.setAppDetails(appDetails({execPath:launcherPath(),appId:'com.kinan.browser'}))}catch(error){console.warn('setAppDetails failed:',fileErrorCode(error))}}
  ui.webContents.once('did-finish-load',()=>{
    if(win.isDestroyed())return;
    applyShellZoom(p,store.uiPreferences?.dashboardLayout?.fontScale);
    if(!box)win.maximize(); // open directly at the available desktop work area
    win.show();
    ui.webContents.focus();
    p.scheduleBacking();
  });  if(isPrivate&&!shared){
    setupDownloads(p.networkSession);
    const privateBlock=require('./adblock/private-adblock.js').init(p.networkSession,store.adBlockEnabled!==false);
     getAdblock()?.attach(p.networkSession);
     if(privateBlock?.enabled)void getAdblock()?.setPrivate?.(p.networkSession,true);
  }
  win.webContents.on('will-navigate',(event)=>event.preventDefault());
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.on('enter-html-full-screen',()=>setWebsiteFullscreen(p,true));
  win.on('leave-html-full-screen',()=>setWebsiteFullscreen(p,false));
  win.on('enter-full-screen',()=>{if(p.fullscreenTransition)endFullscreenTransition(p);else if(p.websiteFullscreen)resizeView(p)});
  win.on('leave-full-screen',()=>{
    if(win.isDestroyed())return;
    p.manualFullscreen=false;endFullscreenTransition(p);
    setWebsiteFullscreen(p,false);
  });
  ui.webContents.on('did-start-loading',()=>{p.overlayOpen=false;resizeView(p)});
  // If the shell itself crashes, it is loaded again (the tabs live in the main process and come back with it).
  // Three times within a minute means something is wrong: KINAN offers to restart instead of looping.
  const shellRestarts=[];
  ui.webContents.on('render-process-gone',(_event,details)=>{
    if(win.isDestroyed()||details?.reason==='clean-exit')return;
    errorLog.write('shell-renderer-gone',details?.reason,details?.exitCode);
    const at=Date.now();while(shellRestarts.length&&at-shellRestarts[0]>60000)shellRestarts.shift();shellRestarts.push(at);
    if(shellRestarts.length<=3){try{ui.webContents.reload()}catch(error){console.warn('Shell reload failed:',fileErrorCode(error))}return}
    dialog.showMessageBox(win,{type:'error',title:nativeText('appName'),message:nativeText('shellStoppedTitle'),detail:nativeText('shellStoppedDetail'),
      buttons:[nativeText('shellRestart'),nativeText('close')],defaultId:0,cancelId:1,noLink:true})
     .then(({response})=>{if(response===0){app.relaunch();app.quit()}else if(!win.isDestroyed())win.close()}).catch(()=>{});
  });
  ui.webContents.on('unresponsive',()=>errorLog.write('shell-unresponsive'));
  win.webContents.once('did-finish-load',()=>{
    clearTimeout(shellDeadline);
    try{
    if(restore && Array.isArray(restore.tabs)&&restore.tabs.length){
      p.restoring=true;
      p.groups=Array.isArray(restore.groups)?restore.groups.filter(g=>g&&typeof g.id==='string')
        .slice(0,25).map(g=>({...g,collapsed:!!g.collapsed})):[];
      // A named session opens with all its tabs; the startup restore keeps the user's limit.
      const limit=restore.namedSession?SAVED_SESSIONS.MAX_TABS:[10,20,35].includes(store.restoreTabLimit)?store.restoreTabLimit:35;
      // Which tab was active is followed through the tabs dropped here and the limit (saved-sessions.js restorePlan).
      const plan=SAVED_SESSIONS.restorePlan(restore,{limit,allowedUrl:u=>u===HOME||u===BOOKMARKS||u===SETTINGS||safeWebURL(u)||isFileURL(u)});
      const saved=plan.tabs;let activeTabId=null;
      for(const [index,savedTab] of saved.entries()){
        const fields=SAVED_SESSIONS.siteFields(savedTab);
        // Only the active tab loads now; the others are restored asleep and load when first selected, so a long
        // session no longer starts dozens of pages at once.
        const asleep={title:typeof savedTab.title==='string'?savedTab.title:'',favicon:safeWebURL(savedTab.favicon)?savedTab.favicon:''};
        const id=newTab(p,savedTab.url,false,fields.accountId||null,{background:true,asleep});
        const tab=p.tabs.find(t=>t.id===id);if(index===plan.activeIndex)activeTabId=id;
        tab.pinned=!!savedTab.pinned;
        // A named session opened while its tabs are still open keeps the fresh key: two tabs never share a card.
        if(typeof savedTab.canvasKey==='string'&&/^k[0-9a-f]{12}$/.test(savedTab.canvasKey)&&
          ![...profiles.values()].some(o=>o.tabs.some(x=>x.canvasKey===savedTab.canvasKey)))tab.canvasKey=savedTab.canvasKey;
        if(fields.siteGroup){tab.siteGroup=fields.siteGroup;tab.siteName=fields.siteName||'';tab.siteOrigin=fields.siteOrigin||'';tab.siteFavicon=fields.siteFavicon||''}
        tab.groupId=p.groups.some(g=>g.id===savedTab.groupId)?savedTab.groupId:null;
      }
      if(!p.tabs.length)newTab(p,HOME);
      p.activeId=p.tabs.some(t=>t.id===activeTabId)?activeTabId:p.tabs[0].id;
      p.restoring=false;showTab(p);
    }else if(!extra.adopt)newTab(p,initialURL,false,initialAccountId);
    // Several files or links opened with KINAN at once: one tab each, in order (launch-targets.js).
    if(!(restore&&Array.isArray(restore.tabs)&&restore.tabs.length)&&!extra.adopt)for(const url of Array.isArray(extra.moreTabs)?extra.moreTabs:[])newTab(p,url,false,initialAccountId);
    notify(p);
    completeRestore(true);
    }catch(error){failInitialShell(error)}
  });
  win.on('system-context-menu',e=>{e.preventDefault();showTabStripMenu(p)});
 win.on('maximize',()=>{if(!win.webContents.isDestroyed())win.webContents.send('kinan:window-maximized',true)});
  win.on('unmaximize',()=>{if(!win.webContents.isDestroyed())win.webContents.send('kinan:window-maximized',false)});
  win.webContents.on('before-input-event',(event,input)=>{if(HARK.isHarkShortcut(input)){event.preventDefault();toggleHark(p)}});
  win.on('resize',()=>resizeView(p));
  win.on('close',event=>{
    if(profiles.size===1&&!hasIndependentWindows()&&!lifecycle.isQuitting&&!confirmCloseWithDownloads(win,()=>{if(!win.isDestroyed())win.close()})){event.preventDefault();return}
    if(!isPrivate&&profiles.size===1&&!lifecycle.isQuitting){
      if(lifecycle.sessionSaveTimer){clearTimeout(lifecycle.sessionSaveTimer);lifecycle.sessionSaveTimer=null}
      saveSessionWindows();
    }
  });
  const windowId=win.id;
  const failInitialShell=(error,timeout=false)=>{
    if(win.isDestroyed())return;
    errorLog.write('shell-initial-load',timeout?'shell-load-timeout':fileErrorCode(error));
    if(profiles.size===1&&!isPrivate)lifecycle.sessionReady=false;
    completeRestore(false);
    win.destroy();
  };
  // Dispose a hidden or broken window when its initial shell never becomes usable.
  const shellDeadline=setTimeout(()=>failInitialShell(null,true),30000);
  shellDeadline.unref?.();
  win.on('closed',()=>{
    clearTimeout(shellDeadline);
    completeRestore(false);
    const clean=fn=>{
      try{void Promise.resolve(fn()).catch(error=>errorLog.write('window-cleanup',fileErrorCode(error)))}
      catch(error){errorLog.write('window-cleanup',fileErrorCode(error))}
    };
    profiles.delete(windowId);
    clean(()=>services.disposeWindow(windowId));harkServices.delete(windowId);
    clean(()=>{if(!ui.webContents.isDestroyed())ui.webContents.close()});
    // The window is already closed; no dialog can be shown to unload these detached pages.
    for(const t of p.tabs)clean(()=>releasePage(p,t,{force:true}));
    // A private window's in-memory session cannot be destroyed: empty it so its cookies, storage and cache
    // do not stay in memory (or reachable) until KINAN exits.
    if(p.private&&p.networkSession!==session.defaultSession&&![...profiles.values()].some(other=>other.networkSession===p.networkSession)){
      getAdblock()?.releasePrivate?.(p.networkSession);
       require('./adblock/private-adblock.js').release(p.networkSession);
       clean(()=>p.networkSession.clearStorageData());
      clean(()=>p.networkSession.clearCache());
      clean(()=>p.networkSession.clearAuthCache?.());
      clean(()=>releasePrivateDownloads(p.networkSession));
    }
  });
  try{void Promise.resolve(ui.webContents.loadFile(path.join(__dirname,'../ui/index.html'))).catch(failInitialShell)}
  catch(error){queueMicrotask(()=>failInitialShell(error))}
  return p;
}
// A saved language reaches the jump list, every window title and every shell (registered once, not per window).
const disposeEvents=[events.on('theme.changed',paintWindowBackgrounds),(()=>{const on=()=>paintWindowBackgrounds();nativeTheme?.on?.('updated',on);return()=>nativeTheme?.removeListener?.('updated',on)})(),events.on('language.changed',()=>{
  updateJumpList();
  for(const view of profiles.values()){
    if(view.win.isDestroyed())continue;
    view.win.setTitle(windowTitle(view.private));
    view.win.webContents.send('kinan:language-changed',store.language);
    // A split keeps its start pane on the reading start, so the panes swap sides with the language.
    if(view.split){view.split.rtl=store.language==='ar';resizeView(view)}
  }
})];
return {refreshTaskbarShortcuts,updateJumpList,createWindow,disposeEvents:()=>{for(const dispose of disposeEvents.splice(0))dispose()}};
}
module.exports={createWindowController};
