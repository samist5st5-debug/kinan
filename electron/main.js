'use strict';
const {performance}=require('node:perf_hooks');
// A desktop-reminder agent left by an earlier version (reminders served the removed Tasks feature) starts KINAN with
// this flag: no window opens; the agent is asked to unregister itself and KINAN exits (legacy-reminder-cleanup.js).
if(process.argv.includes('--kinan-reminder-ui')){const {app}=require('electron');require('./legacy-reminder-cleanup.js').retire({userData:app.getPath('userData')}).finally(()=>app.exit(0));return;}

// A GUI build started from a parent whose pipe has closed gets EPIPE on every console write (even process warnings);
// without a listener that is an uncaught exception and a crash dialog. Logs go to errorLog, so the console may fail.
for(const s of [process.stdout,process.stderr])s?.on('error',()=>{});
const { app, BrowserWindow, WebContentsView, ipcMain, dialog: nativeDialog, shell, session, Menu, clipboard, ClipboardItem, safeStorage, net, screen, nativeImage, nativeTheme } = require('electron');
// The picture copied to the clipboard (capture-ipc.js) is a Blob payload; Node's own Blob is the one Electron accepts.
const { Blob } = require('node:buffer');
// This build's nativeImage has no toWebP, so a WebP screenshot is encoded by a hidden local canvas.
const { createWebpEncoder } = require('./capture/webp-encode.js');
// Safe mode (--kinan-safe-mode): the real profile opens with optional services, session restore and
// profile writes switched off, so a crashing add-on or VPN can be identified without losing the session.
const SAFE_MODE=process.argv.includes('--kinan-safe-mode');
const GPU=require('./hardware-acceleration.js');
// Hardware acceleration is on unless the person or a failing GPU driver turned it off (hardware-acceleration.js).
const HARDWARE_ACCELERATION=GPU.hardwareAccelerationWanted({userData:app.getPath('userData'),safeMode:SAFE_MODE});
if(!HARDWARE_ACCELERATION)app.disableHardwareAcceleration();
// Hardware video decoding is switched off alone after repeated decode failures (hardware-acceleration.js).
const HARDWARE_VIDEO_DECODE=HARDWARE_ACCELERATION&&GPU.hardwareVideoDecodeWanted({userData:app.getPath('userData')});
if(HARDWARE_ACCELERATION&&!HARDWARE_VIDEO_DECODE)app.commandLine.appendSwitch('disable-accelerated-video-decode');
// The first-run setup window (ui/first-run.js). One switch decides when it shows in an installed build:
// 'every-version' while testing (a new install, then the first start of every new version) and 'install' for release
// (a new install only). --kinan-setup shows it once for previews and source runs.
const SETUP_SHOWS='every-version';
const SETUP_PREVIEW=process.argv.includes('--kinan-setup');
const fs = require('node:fs');
const sessionFetch=require('./session-fetch.js').createSessionFetch({net,credentialsFor:authInfo=>browserVpn?.credentialsFor(authInfo)});
const serviceFetch=require('./service-fetch.js').createServiceFetch(session,ses=>browserVpn?.applySession(ses),sessionFetch);
// One identity with the installer's shortcuts (they carry the same id), so Windows shows the taskbar
// button, the pinned icon and the jump list as one app with the current icon, not an older cached one.
if(process.platform==='win32')app.setAppUserModelId('com.kinan.browser');
const instanceOwner=process.platform!=='win32'||app.requestSingleInstanceLock();
if(!instanceOwner){app.quit();return;}
// Setup asks a running KINAN to quit before replacing its files; started alone, this flag never opens a window.
if(process.argv.includes('--kinan-quit')){app.quit();return;}
const QUIT_FLUSH_MS=3000,QUIT_HARD_MS=8000;
// Local error log: crashes, hangs, unhandled errors and every warning the main process prints.
const {fileErrorCode}=require('./error-log.js');
const errorLog=require('./error-log.js').createErrorLog({directory:require('node:path').join(app.getPath('userData'),'logs')});
// Every page waits on this process (scriptlets at document start, ad-blocking decisions), so a busy
// main thread looks like a page that will not load. Note in the log each second it fell behind.
const STALL_SLEEP_MS=60000;
// A gap of a minute or more is the computer asleep or hibernating, not a frozen KINAN: not logged as a stall.
{let tick=Date.now();setInterval(()=>{const now=Date.now(),late=now-tick-1000;tick=now;if(late>=200&&late<STALL_SLEEP_MS)errorLog.write('main-stall',Math.round(late/100)*100+'ms')},1000).unref?.()}
// Off by default: started with --kinan-stall-trace (or KINAN_STALL_TRACE=1), the log also names the timer or event that
// held the main process 200 ms or more ('main-stall-trace', stall-trace.js).
{const STALL_TRACE=require('./stall-trace.js');if(STALL_TRACE.enabled())STALL_TRACE.install({write:(...parts)=>errorLog.write(...parts)})}
{const {classifyConsole}=require('./log-filter.js');for(const level of ['warn','error']){const original=console[level].bind(console);console[level]=(...args)=>{let entry={kind:level,parts:args};try{entry=classifyConsole(level,args)}catch{}if(entry)errorLog.write(entry.kind,...entry.parts);original(...args)}}}
// An unexpected error is recorded instead of ending in Electron's error dialog; KINAN keeps running. The first one
// also saves a sound profile and suggests a restart, once (recoverFromUncaught).
let uncaughtRecovered=false;
// A non-fatal one (touching a page Chromium already destroyed, a broken pipe) is logged only, without the box
// (uncaught-policy.js).
const {isNonFatal}=require('./uncaught-policy.js');
process.on('uncaughtException',error=>{if(isNonFatal(error)){if(error?.code!=='EPIPE')errorLog.write('uncaught-nonfatal',fileErrorCode(error));return}const code=fileErrorCode(error);errorLog.write('uncaught',code);process.stderr.write('Uncaught: '+code+'\n');if(!uncaughtRecovered){uncaughtRecovered=true;try{recoverFromUncaught()}catch(failure){errorLog.write('uncaught-recovery',fileErrorCode(failure))}}});
// A page that cannot load (blocked ad, unknown host, timeout) is shown to the user by the error page; Chromium's
// own ERR_* rejection of loadURL is not a KINAN fault and must not fill the error log.
process.on('unhandledRejection',reason=>{if(/^ERR_[A-Z0-9_]+$/.test(String(reason?.code||''))&&typeof reason?.errno==='number'&&reason.errno<0)return;if(/\bERR_[A-Z0-9_]{3,} \(-\d+\) loading\b/.test(String(reason?.message||'').slice(0,300)))return;errorLog.write('unhandled-rejection',fileErrorCode(reason))});
// A second launch (taskbar, jump list, a link) is handed to this instance. One that arrives while this instance is
// still starting (the profile not read yet) waits and is handled once startup is done, instead of being dropped:
// a jump-list click right after KINAN starts used to do nothing.
const launchQueue=require('./startup/launch-queue.js').createLaunchQueue(message=>console.warn(message));
let launchesReady=false;
// Declared before the second-instance handler below: that handler reads it when another launch arrives, which can
// happen while this module is still evaluating, and a `let` declared later threw a ReferenceError then.
let profileReady=false;
// Web addresses and files on the computer a launch asks for (launch-targets.js): «Open with KINAN», a double-click when
// KINAN is the default for the type, a file dropped on its icon. In development the app path follows the program.
const LAUNCH=require('./launch-targets.js');
const launchTargetsOf=(argv,cwd)=>LAUNCH.launchTargets(argv,{skip:app.isPackaged?1:2,cwd,isWeb:safeWebURL});
// «Open with KINAN» on a picture opens KINAN's picture editor, on a PDF KINAN's PDF editor (owner 2026-12-12); every
// other file and address opens as a tab as before. A private window never takes them (both editors refuse private
// windows), and a PDF opens in Chromium's viewer when the PDF editor add-on is switched off. The editor holds one
// picture: a second picture in the same launch opens as a tab.
const EDITOR_FILES=require('./editor-files.js');
function splitEditorTargets(targets){
  const editors=[],rest=[];
  for(const url of targets){
    let file='';try{if(/^file:/i.test(url))file=require('node:url').fileURLToPath(url)}catch{}
    const kind=file?EDITOR_FILES.kindOf(file):'';
    if(kind)editors.push({kind,file,url});else rest.push(url);
  }
  return{editors,rest};
}
// The shell answers its editor message only once its page has loaded (a window made for this launch is still loading).
const SHELL_LOAD_MS=10000,SHELL_PROBE_MS=2000;
function shellReady(p){
  const wc=p?.win?.webContents;
  if(!wc||wc.isDestroyed()||wc.isCrashed?.())return Promise.resolve(false);
  if(!wc.isLoading())return Promise.resolve(true);
  return new Promise(resolve=>{
    let settleTimer=null;
    const finish=ok=>{
      clearTimeout(deadline);clearTimeout(settleTimer);
      wc.removeListener('did-finish-load',loaded);wc.removeListener('did-fail-load',failed);
      wc.removeListener('destroyed',lost);wc.removeListener('render-process-gone',lost);
      resolve(ok);
    };
    const lost=()=>finish(false);
    const failed=(_event,_code,_description,_url,mainFrame)=>{if(mainFrame!==false)lost()};
    const loaded=()=>{settleTimer=setTimeout(()=>finish(!wc.isDestroyed()&&!wc.isCrashed?.()),400)};
    const deadline=setTimeout(lost,SHELL_LOAD_MS);
    wc.once('did-finish-load',loaded);wc.on('did-fail-load',failed);
    wc.once('destroyed',lost);wc.once('render-process-gone',lost);
  });
}
// If the shell cannot answer, keep the file accessible in Chromium's viewer instead.
async function pdfEditorOn(p){
  const wc=p?.win?.webContents;
  if(!wc||!await shellReady(p)||wc.isDestroyed())return false;
  let enabled=false;
  const probe=Promise.resolve().then(()=>wc.executeJavaScript('typeof pref==="object"&&pref?pref.pdfEditorEnabled!==false:true',true))
    .then(value=>{enabled=value===true});
  return await waitAtMost(probe,SHELL_PROBE_MS)==='ready'&&enabled&&!wc.isDestroyed();
}
async function openInEditors(p,editors){
  let picture=false;
  for(const target of editors){
    if(target.kind==='pdf'&&!await pdfEditorOn(p)){newTab(p,target.url);continue}
    if(target.kind==='pdf'){
      const r=await Promise.resolve().then(()=>getPdfEditor().openFile(p,target.file,{source:'file'})).catch(()=>null);
      if(!r?.ok)newTab(p,target.url);
      continue;
    }
    if(picture){newTab(p,target.url);continue}
    const r=await EDITOR_FILES.readPicture(target.file).catch(()=>null);
    if(!r?.ok){newTab(p,target.url);continue}
    picture=true;
    void shellReady(p).then(ready=>{try{
      if(p.win.isDestroyed())return;
      if(!ready){newTab(p,target.url);return}
      if(p.win.isMinimized())p.win.restore();p.win.focus();
      p.win.webContents.send('kinan:open-image-editor',{dataUrl:r.dataUrl,name:r.name,token:r.token});
    }catch{}});
  }
}
function handleSecondInstance(argv,data,cwd){
  const siteAppId=parseSiteAppArg(argv);
  if(siteAppId){
    if(siteApps.launchArg(argv).ok)return;
    if(!profiles.size&&restoreDeferredSession())return;
    const p=[...profiles.values()][0];if(p){p.win.restore();p.win.focus()}else createWindow(false,HOME);
    return;
  }
  if(argv.includes('--kinan-floating-window')){void floatingBrowser?.open();return}
  if(argv.includes('--kinan-private-window')){createWindow(true,HOME);return}
  const targets=launchTargetsOf(argv,cwd);
  if(targets.length){
    // A link or file from another program opens as a tab of the window in front, as in Chrome (a window only when none
    // is open); several files open one tab each, in order.
    const into=[...profiles.values()].filter(x=>!x.private&&!x.popupWindow&&!x.win.isDestroyed()).sort((a,b)=>b.win.isFocused()-a.win.isFocused()).at(0);
    const {editors,rest}=splitEditorTargets(targets);
    if(into){if(into.win.isMinimized())into.win.restore();for(const url of rest)newTab(into,url);into.win.focus();if(editors.length)void openInEditors(into,editors)}
    else{const win=rest.length?createWindow(false,rest[0],null,null,{moreTabs:rest.slice(1)}):createWindow(false,HOME);if(editors.length)void openInEditors(win,editors)}
    return;
  }
  // Started from the jump list's floating browser only: the saved session was not opened then, so the first
  // window asked for later opens it (and the session is never replaced by that one new window).
  if(!profiles.size&&restoreDeferredSession())return;
  if(argv.includes('--kinan-new-window')){createWindow(false,HOME);return}
  const p=[...profiles.values()][0];if(p){p.win.restore();p.win.focus()}else createWindow(false,HOME);
}
app.on('second-instance',(_event,argv,_cwd,data)=>{if(argv.includes('--kinan-quit')){app.quit();return}if(!profileReady||!launchesReady){launchQueue.enqueue(argv,data,_cwd);return}handleSecondInstance(argv,data,_cwd)});
let deferredSession=null,upgradeNoticeDue=false;
function showUpgradeNotice(){
  upgradeNoticeDue=false;
  if(!storeWriter.update({apply:s=>{s.uiPreferences={...(s.uiPreferences||{}),upgradeNoticeSeen:true}},source:'upgrade-notice'}).ok)return;
  setTimeout(()=>{
    const owner=[...profiles.values()].find(p=>!p.private&&!p.win.isDestroyed());
    const options={type:'info',title:nativeText('kxUpgradeNoticeTitle'),message:nativeText('kxUpgradeNoticeTitle'),detail:nativeText('kxUpgradeNoticeBody'),buttons:[nativeText('kxUpgradeNoticeOk')],noLink:true};
    void (owner?dialog.showMessageBox(owner.win,options):dialog.showMessageBox(options)).catch(error=>console.warn('Upgrade notice unavailable:',fileErrorCode(error)));
  },1500);
}
function restoreDeferredSession(){
  const windows=deferredSession;deferredSession=null;
  if(!windows?.length)return false;
  lifecycle.sessionReady=false;lifecycle.remainingRestores=windows.length;
  for(const windowState of windows)createWindow(false,HOME,windowState,null,{startupRestore:true});
  return true;
}

const path = require('node:path');
const I18N = require('../ui/i18n.js');
const APPLICATION_VERSION=require('../package.json').version;
const {createWebsiteIconService,normalizeSite}=require('./site-icons.js');
const {createIconDecoder}=require('./icon-decoder.js');
let siteIconRevision=0;
const {createWindowsVpnBridge}=require('./vpn/windows-vpn.js');
const {createCloudflareWarpBridge}=require('./vpn/cloudflare-warp.js');
const {createKinanVpnBridge}=require('./vpn/kinan-vpn.js');
const {prepareEncryption}=require('./safe-storage-check.js');
const SAFE=require('./safe-crypto.js');
const {windowStateKey}=require('./window-state-key.js');
const VIDEO_SKIP=require('./video-skip.js');
const {createServiceManager}=require('./service-lifecycle.js');
// Encrypted DNS (electron/dns-privacy.js): the resolver is configured after the profile loads (whenReady).
const DNS_PRIVACY=require('./dns-privacy.js');
const {registerSponsorBlock,registerAdBlock,registerVpn}=require('./service-registry.js');
const {createInternalEvents}=require('./internal-events.js');
const internalEvents=createInternalEvents();
const services=createServiceManager({safeMode:SAFE_MODE,onError:event=>console.warn('Internal service failure:',event),
 onStateChange:({id,windowId,state,previous})=>internalEvents.emit('service.state-changed',{source:id,changedKeys:['state'],windowScope:windowId??'all',state,previous})});
const {createMediaCatalog}=require('./media-download.js');
const ACC=require('./accounts.js');
const SITES=require('../ui/tab-sites.js');
const mediaCatalog=createMediaCatalog();
const {createAdBlocker}=require('./adblock/ad-blocker.js');
const ADBLOCK=require('./adblock/ad-blocker.js');
const windowsVpn=createWindowsVpnBridge();
const freeWarp=createCloudflareWarpBridge();
let kinanVpn=null;
let browserTunnel=null,browserVpn=null;
let videoSkipService=null;
const videoSkipChannels=new Map();
const videoSkipStates=new Map();
let adBlocker=null,adblock=null; // adblock: the managed service; adBlocker: its engine, once it exists
// Blocking is on only when the engine exists and has not been switched off.
const adBlockOn=()=>!!adBlocker&&adBlocker.status().enabled!==false;
// Harmful sites, warning-page buttons and HTTPS first (security-pages.js); runs inside the ad blocker's request hook.
// "Remove tracking from links" (tracking-params.js): a tab's page address loses utm_*, fbclid, gclid... before it is
// requested. A site that puts them back by redirecting gets its way the second time (no redirect loop).
const TRACKING=require('./tracking-params.js'),trackingStripped=new Map();
function trackingGate(details){
  if(!pageOwners.has(details.webContentsId))return null;
  const answer=TRACKING.trackingGate(details,store?.stripTracking!==false);if(!answer)return null;
  const key=details.webContentsId+' '+answer.redirectURL,last=trackingStripped.get(key);
  if(last&&Date.now()-last<10000)return null;
  trackingStripped.set(key,Date.now());if(trackingStripped.size>200)trackingStripped.delete(trackingStripped.keys().next().value);
  return answer;
}
const securityGate=require('./security-pages.js').createSecurityGate({badware:url=>adBlocker?.badware?.(url)||'',getStore:()=>store,
  onBack:id=>{const wc=require('electron').webContents.fromId(id);if(!wc||wc.isDestroyed())return;
    for(const p of profiles.values()){const tab=p.tabs.find(t=>t.view?.webContents===wc);if(!tab)continue;
      if(wc.navigationHistory.canGoBack())wc.navigationHistory.goBack();else navigate(p,tab.id,HOME);return}
    // The floating window shows the same warning pages (floating-browser.js): its «back» goes back there.
    floatingBrowser?.securityBack?.(wc)}});
// A certificate warning the person chose to pass (for this session) is honoured here; everything else is refused.
app.on('certificate-error',(event,wc,url,error,certificate,callback,isMainFrame)=>{if(securityGate.certificateError({session:wc?.session,url,error,fingerprint:certificate?.fingerprint,isMainFrame})){event.preventDefault();callback(true)}else callback(false)});
const {registerBookmarkIpc,sanitizeBookmarkName}=require('./bookmark-ipc.js');
const {registerSessionsNotesIpc}=require('./sessions-notes-ipc.js');
const {registerSiteStyleIpc}=require('./site-style-ipc.js');
const {registerHistoryPermissionsIpc}=require('./history-permissions-ipc.js');
const {registerAccountsIpc}=require('./accounts-ipc.js');
const {registerCookiesIpc}=require('./cookies-ipc.js');
const {registerVaultIpc}=require('./vault/vault-ipc.js');
const {registerBackupIpc}=require('./backup-ipc.js');
const {createWindowController}=require('./window-controller.js');
const {createTabsController}=require('./tabs-controller.js');
// Start-up (hark/startup): the window opens first; website pages wait here for the saved sign-ins, the ad blocker
// (capped, ADBLOCK.EARLY_HOLD_MS) and Widevine (its 5 s cap). Opened once in app.whenReady, open from then on.
const {createPageGate,waitAtMost,restoreLoginsAtMost}=require('./page-gate.js');
const pageGate=createPageGate();
const {createViewLayout}=require('./view-layout.js');
const {createAppIcons}=require('./app-icons.js');
const {createContextMenus}=require('./context-menus.js');
const {createPageActions}=require('./page-actions.js');
const {createLinkRouting}=require('./link-routing.js');
const {createReaderSleepController}=require('./reader-sleep-controller.js');
const {createDownloadsController}=require('./downloads-controller.js');
const {createHarkController}=require('./hark-controller.js');
const {registerVpnIpc}=require('./vpn/vpn-ipc.js');
const {registerDnsIpc}=require('./dns-ipc.js');
const {registerPageChannelsIpc}=require('./page-channels-ipc.js');
const {createFieldMemory}=require('./vault/field-memory.js');
const {createBlockCounts}=require('./adblock/block-counts.js');
const {createBrowserVpnSetup}=require('./vpn/browser-vpn-setup.js');
const {registerAccountTabsIpc}=require('./account-tabs-ipc.js');
const {registerBrowsingDataIpc}=require('./browsing-data-ipc.js');
const BROWSING_DATA=require('./browsing-data.js');
const HISTORY_RETENTION=require('./history-retention.js');
const {registerAppsIpc}=require('./apps-ipc.js');
const {createSiteApps,normalizeSiteApps,parseSiteAppArg}=require('./site-apps.js');
const {registerSiteAppsIpc}=require('./site-apps-ipc.js');
const {launcherPath}=require('./taskbar-shortcut.js');
const {registerWindowTabsIpc}=require('./window-tabs-ipc.js');
const {registerSnapLayoutsIpc}=require('./snap-layouts-ipc.js');
const {registerCommandBarIpc}=require('./command-bar-ipc.js');
const {registerStickyNotesIpc}=require('./sticky-notes-ipc.js');
const {registerClipboardIpc}=require('./clipboard-ipc.js');
const {registerCanvasIpc}=require('./canvas-ipc.js');
const {registerPriceWatchIpc,normalize:normalizePriceWatch,priceFromHtml,EXTRACT:PRICE_WATCH_EXTRACT}=require('./price-watch.js');
const {registerCouponsIpc,normalize:normalizeCoupons}=require('./coupons.js');
const {createComparer}=require('./price-compare/index.js');
const {createComparePool}=require('./price-compare/window-pool.js');
const {registerAppPreferencesIpc}=require('./app-preferences-ipc.js');
const {createFloatingFeature,floatingSender}=require('./floating/floating-browser-feature.js');
const {registerFloatingBrowserIpc}=require('./floating/floating-browser-ipc.js');
const floatingControls=require('./floating/floating-controls.js').createFloatingControls();
const {registerWallpaperFolderIpc}=require('./wallpaper-folder-ipc.js');
const {registerWallpaperOnlineIpc}=require('./wallpaper-online-ipc.js');
const {registerUpdateFeedIpc}=require('./update-feed-ipc.js');
const {registerDiagnosticsIpc}=require('./diagnostics-ipc.js');
const {createLinkPrefetch}=require('./link-prefetch.js');
const {registerHomeDataIpc}=require('./home-data-ipc.js');
const {registerChromeImportIpc}=require('./chrome-import-ipc.js');
const {registerAutofillIpc}=require('./vault/autofill-ipc.js');
const {registerPageToolsIpc}=require('./page-tools-ipc.js');
const {createLocalTranslator,componentRoot:translationRoot}=require('./translation/local-translate.js');
const {createPageTranslation}=require('./translation/page-translation.js');
const {createLanguagePacks}=require('./translation/language-packs.js');
const {createTranslateHint,normalizeNever:normalizeTranslateNever}=require('./translation/translate-hint.js');
const {googleTranslate,targetOf:translationTarget,normalizeTranslation}=require('./translation/translation-settings.js');
const {createTranslationModels}=require('./translation/translation-models.js');
const {registerSettingsIpc}=require('./settings-ipc.js');
const {registerThemePackIpc}=require('./theme-ipc.js');
const {registerVideoSkipIpc}=require('./video-skip-ipc.js');
const {registerVideoSubtitlesIpc}=require('./subtitles/video-subtitles-ipc.js');
const VIDEO_SUBTITLES=require('./subtitles/video-subtitles.js');
const {registerAdblockIpc}=require('./adblock/adblock-ipc.js');
const HARK=require('./hark-panel.js');
const {createDownloadPreview}=require('./download-preview.js');
const {registerDownloadIpc}=require('./download-ipc.js');
const {registerCaptureIpc}=require('./capture/capture-ipc.js');
const {registerMediaPanelIpc}=require('./media-panel-ipc.js');
const {createSiteDark}=require('./site-dark.js');
const {registerSiteDarkIpc}=require('./site-dark-ipc.js');
const downloadPreview=createDownloadPreview({fs,nativeImage,app});
const {createPrintPreview}=require('./print-preview.js');
const {createHintViews}=require('./hint-view.js');
const {createSidePeekViews}=require('./side-peek-view.js');
const {createMenuSurfaces}=require('./menu-surface.js');
const {createPrintersWin}=require('./printers-win.js');
const {liveContents,pageState}=require('./page-state.js');
const ZOOM=require('./browser-zoom.js');
const SHORTCUTS=require('../ui/shortcuts.js');
const {arrange:arrangeGroups}=require('./tab-groups.js');
const {normalizeFinishedDownload,resumeAvailable}=require('./download-state.js');
const {sanitizeUiPreferences,setupDue}=require('./ui-preferences.js');
const THEME_PREFS=require('../ui/theme-preferences.js');
const {loadProfileStoreAsync,saveProfileStoreAsync}=require('./profile-store.js');
const {createStoreWriter}=require('./store-writer.js');
const {controllerContext}=require('./controller-contexts.js');
const {guardChannels,fromTopFrame}=require('./channel-policy.js');
// PDF editor (owner 2026-12-08): its scheme is registered before the app is ready; everything else waits for a PDF tab.
const PDF_EDITOR=require('./pdf/pdf-editor.js');
PDF_EDITOR.registerPdfScheme(require('electron').protocol);
const BLOCK_REPORT=require('./adblock/block-report.js');
const PRIVATE_BLOCK=require('./adblock/private-adblock.js');
const PAGE_BEHAVIOR=require('./page-behavior.js');
const SAVED_SESSIONS=require('./saved-sessions.js');
const READER=require('./reader-mode.js');
const NOTES=require('./site-notes.js');
const TAB_SLEEP=require('./tab-sleep.js');
const FIELD_HISTORY=require('./vault/field-history.js');
const blockReport=BLOCK_REPORT.createBlockReport();
const VAULT=require('./vault/secure-vault.js');
const {createLoginSessionStore}=require('./vault/login-session-store.js');
let loginSessions=null;
const AUTOFILL=require('./vault/autofill-policy.js');
const forcedImageDownloads=new Map(),forcedPositions=new Map();

// Native Views use physical coordinates; HTML retains its own RTL/LTR.
// Otherwise Windows RTL mirroring can reserve the left sidebar on the right.
app.commandLine.appendSwitch('force-ui-direction','ltr');
// The weather card's place comes from the Windows location service (Chromium's WinRT provider), not a network lookup.
if(process.platform==='win32')app.commandLine.appendSwitch('enable-features','WinrtGeolocationImplementation');
// Spellcheck in Arabic and English together in every session (tabs, accounts, private), with whichever variant of
// each the system or Chromium offers (ar, ar-SA, en-US...).
app.on('session-created',ses=>{
  try{
    const available=ses.availableSpellCheckerLanguages||[];
    const pick=prefix=>available.find(l=>l===prefix)||available.find(l=>l.toLowerCase().startsWith(prefix.split('-')[0]+'-'))||available.find(l=>l.toLowerCase().startsWith(prefix.split('-')[0]));
    const wanted=[...new Set([pick('ar'),pick('en-US')].filter(Boolean))];
    if(wanted.length)ses.setSpellCheckerLanguages(wanted);
  }catch(error){console.warn('Spellcheck languages failed:',fileErrorCode(error))}
});
const {browserAgent,normalizeClientHints}=require('./browser-agent.js');
const browserUserAgent=browserAgent(app.userAgentFallback,process.versions.chrome);
app.userAgentFallback=browserUserAgent;

const profiles = new Map();
// Every message box is KINAN's own, drawn in the window's shell with the theme (kinan-dialog.js); file pickers and
// the error boxes shown before any window exists stay Windows' own. The shell-stopped notice uses nativeDialog.
const kinanDialog=require('./kinan-dialog.js');
kinanDialog.setWindowResolver(win=>{
  const list=[...profiles.values()].filter(p=>p.win&&!p.win.isDestroyed());
  if(win)return list.find(p=>p.win===win)||null;
  const focused=BrowserWindow.getFocusedWindow();return list.find(p=>p.win===focused)||list.find(p=>!p.private)||list[0]||null;
});
const dialog=Object.freeze({showMessageBox:kinanDialog.showMessageBox,
  showOpenDialog:(...args)=>nativeDialog.showOpenDialog(...args),showSaveDialog:(...args)=>nativeDialog.showSaveDialog(...args),
  showMessageBoxSync:(...args)=>nativeDialog.showMessageBoxSync(...args),showErrorBox:(...args)=>nativeDialog.showErrorBox(...args)});
const pageOwners = new Map();
const {createHomeFeeds}=require('./home-feeds.js');
// The weather card's place, from the device (device-location.js: Windows location, the IP only when it agrees with the
// device's time zone and region, else the time zone's city). Read by the prayer times and price watch (stores, stock).
const deviceLocation=require('./device-location.js').createDeviceLocation({serviceFetch,
  detectIp:()=>weatherService.detectLocation(),searchCity:(q,o)=>weatherService.searchCity(q,o),manual:()=>store.weatherCity,
  region:()=>{try{return app.getLocaleCountryCode()}catch{return ''}}});
async function weatherPlace(){const found=await deviceLocation.resolve({language:'en'}).catch(()=>null);
  return{country:String(found?.countryCode||deviceLocation.region()||'SA').toUpperCase(),city:found?.city||'',timezone:found?.timezone||deviceLocation.zone()}}
const {prayerSchedule,league}=createHomeFeeds({serviceFetch,app,path,place:weatherPlace});
const weatherService=require('./weather-service.js').createWeatherService({serviceFetch,app,path});
let floatingBrowser=null;
let storePath,clipRecoveryJournal=Promise.resolve(null);
let firstRun=false,setupPending=false;
let store = { bookmarks: [], bookmarkFolders:[], apps: [], siteApps: [], history: [], downloads: [], language: 'ar', siteIcons:{},downloadAskLocation:false,printerOptions:{},windowsPrintDialog:false,sitePermissions:{},adBlockEnabled:true,searchEngine:'google',startupMode:'restore',newTabMode:'google',localProfile:{name:''}, restoreTabLimit:35, captureAfter:'both', captureHistory:[], clipboardHistory:[], clipboardRecording:false, clipboardClearOnClose:false, vault:null, autofillEnabled:true, autoSavePasswords:true, kinanVpn:null, vpnSplitRules:{}, dns:{enabled:false,provider:'cloudflare',customTemplate:''}, accounts:[], accountRoutes:{}, historyRetention:'unlimited', siteStyles:{sites:{}} };
let siteIconService=null;
let siteIconSaveTimer=null;
// Application lifecycle state shared by the window code, the session saving and the quit handling.
const lifecycle={sessionSaveTimer:null,sessionReady:false,isQuitting:false,remainingRestores:0,restoreFailed:false,storageFlushedForQuit:false,exitClearing:null};
let profileRecovered=false,upgradeSnapshot=null;

const nativeText = key => I18N.t(store.language === 'en' ? 'en' : 'ar', key);
const windowTitle = isPrivate => nativeText('appName') + (isPrivate ? ' — ' + nativeText('privateWindow') : '');
// Print preview (print-preview.js): «طباعة» in the page menu, Ctrl+P and the page's own window.print lay the page out
// as paper and show it in KINAN's own preview window, as Chrome does. Built here, after nativeText and store, because
// it reads both while the module loads (reading them earlier threw a temporal-dead-zone ReferenceError in the packaged app).
const {execFile:nativeExecFile}=require('node:child_process');
// The shell contract the preview needs: raising its two views above everything (the paper under the bar), removing
// them, the page area they live in, and whether the shell may hand Esc over (not during a website's fullscreen).
const printContract={
 top(session){
  const win=session.owner.win;
  if(win.isDestroyed())return;
  for(const view of [session.paper,session.bar]){try{win.contentView.removeChildView(view)}catch{}}
  try{win.contentView.addChildView(session.paper);win.contentView.addChildView(session.bar)}catch(error){console.warn('Print preview could not raise its views:',error?.message||error)}
 },
 remove(session){
  const win=session.owner?.win;
  if(!win||win.isDestroyed())return;
  for(const view of [session.paper,session.bar])if(view){try{win.contentView.removeChildView(view)}catch{}}
 },
 rect(p){
  let width=0,height=0;
  try{const size=p.win.getContentSize();width=size[0];height=size[1]}
  catch{try{const box=p.win.contentView.getBounds();width=box.width;height=box.height}catch{}}
  const top=(p.bounds?.y??132);
  const area=p.pageArea&&p.pageArea.width>0?p.pageArea:{x:0,y:top,width,height:Math.max(0,height-top)};
  return {x:area.x,y:area.y,width:area.width,height:area.height};
 },
 canTakeEsc(p){return !p.websiteFullscreen}
};
// One window: the preview is an overlay inside the browser window (the bar and the paper above the page), so no second
// window ever opens. The printers come from Windows itself (its default, its reachability, its capabilities), the
// per-printer options live in the profile store, and Ctrl+P goes through Windows' dialog only when the settings say so.
const hintViews=createHintViews({WebContentsView,path,uiDir:path.join(__dirname,'..','ui')});
const sidePeekViews=createSidePeekViews({WebContentsView,path,uiDir:path.join(__dirname,'..','ui'),liveContents});
const menuSurfaces=createMenuSurfaces({WebContentsView,uiDir:path.join(__dirname,'..','ui')});
const printPreview=createPrintPreview({WebContentsView,BrowserWindow,screen,ipcMain,app,fs,path,dialog:nativeDialog,nativeTheme:require('electron').nativeTheme,
 execFile:nativeExecFile,nativeText,icon:path.join(__dirname,'../assets/brand/icon-256.png'),
 direction:()=>store.language==='en'?'ltr':'rtl',
 cornerScale:()=>({sharp:.5,round:1.35})[THEME_PREFS.saved(store.uiPreferences).look.radius]||1,
 themeLook:owner=>require('./shell-look.js').shellLook(owner?.p?.ui?.webContents||owner?.win?.webContents),
 printers:createPrintersWin({execFile:nativeExecFile}),
 prefs:{read:()=>store.printerOptions||{},write:(device,patch)=>{
  store.printerOptions={...(store.printerOptions||{}),[device]:{...(store.printerOptions?.[device]||{}),...patch}};
  try{persistSoon()}catch{}
 }},
 contract:printContract,webContentsApi:require('electron').webContents});
const openPrintPreview=(p,wc,options=null)=>printPreview.show({win:p.win,p},wc,options);
// The print button inside Chromium's PDF viewer goes around window.print (pdf-viewer-print.js): a tab's viewer is
// routed to the same preview; «استخدم مربع طباعة ويندوز» keeps the viewer's own print.
const pdfViewerPrint=require('./pdf/pdf-viewer-print.js').createPdfViewerPrint({webFrameMain:require('electron').webFrameMain,
 webContentsApi:require('electron').webContents,app,fs,path,pathToFileURL:require('node:url').pathToFileURL,
 findPageOwner:(...a)=>findPageOwner(...a),getStore:()=>store,openPrintPreview,sessionFetch,
 removeFile:require('./print-preview.js').removeFile,nativeText,
 // A tab that is a PDF in Chromium's viewer: the address it shows, so the shell offers «افتح في المحرّر» (pdf-editor.js openFromTab).
 onViewer:(wc,url)=>{const owner=findPageOwner(wc);if(owner&&/^(https?|file):/i.test(url)){owner.tab.pdfViewerUrl=url;notify(owner.p)}}});
app.on('web-contents-created',(_event,wc)=>pdfViewerPrint.attach(wc));
app.on('before-quit',()=>printPreview.close());
const HOME = 'kinan://home';
const BOOKMARKS = 'kinan://bookmarks';
const SETTINGS = 'kinan://settings';
// A new tab, a new window and the "search engine" startup page open the engine the user chose,
// not Google. Read on every use: the choice can change while the browser is running.
const {searchHome:engineHome}=require('./floating/floating-search.js');
const searchHome=()=>engineHome(store.searchEngine);
const localPage=url=>url===HOME||url===BOOKMARKS||url===SETTINGS;
const appIconCache=new Map();
const {systemAppIcon,refreshMissingAppIcons}=createAppIcons({getStore:()=>store,app,shell,appIconCache,notify,persist,profiles});

let persistenceErrorNotified=false,persistTimer=null,persistTimerDue=0,saveSequence=0,backgroundSave=null,backgroundFailures=0,durableSave=Promise.resolve(true),durablePending=0;
// persist() hands a change to the background writer (debounced, atomic: temp file + fsync + rename), so no reply
// waits on the disk; an abrupt exit loses at most the debounce. persistNow() is the durable encrypted write, kept
// for quit, Windows session end, relaunch/update install, a crash, and replacing the profile (backup restore, import).
function persistSoon(delay=1500){
  if(SAFE_MODE)return;
  const due=performance.now()+delay;
  if(persistTimer){
    if(persistTimerDue<=due)return; // keep the first deadline unless this save really must run sooner
    clearTimeout(persistTimer);
  }
  persistTimerDue=due;
  persistTimer=setTimeout(()=>{persistTimer=null;persistTimerDue=0;persistInBackground()},delay);
}
function persistInBackground(){
  if(!profileReady||SAFE_MODE)return;
  if(backgroundSave||durablePending){persistSoon(300);return} // the same disk lane serves durable and background writes
  const sequence=++saveSequence;
  backgroundSave=saveProfileStoreAsync(storePath,store,undefined,()=>sequence===saveSequence,{safeStorage})
    .then(saved=>{if(saved!==false){persistenceErrorNotified=false;backgroundFailures=0}},error=>{
      saveFailed(error);
      // The changes are still only in memory: try again (5 s, doubling to a minute), and quitting writes them.
      backgroundFailures++;persistSoon(Math.min(60000,5000*2**(backgroundFailures-1)));
    }).finally(()=>{backgroundSave=null});
}
async function flushPersist(){if(SAFE_MODE)return true;if(persistTimer||backgroundSave||backgroundFailures)return persistNow();if(durablePending)return durableSave;return true}
function saveFailed(error){
  console.error('KINAN profile save failed; existing files preserved:',fileErrorCode(error));
  if(!persistenceErrorNotified){
    persistenceErrorNotified=true;
    for(const profile of profiles.values()){
      if(!profile.win.isDestroyed()&&!profile.win.webContents.isDestroyed())
        profile.win.webContents.send('kinan:persistence-error');
    }
  }
}
function persist(){
  if(!profileReady)return false; // the profile was never read: never write the default store over it
  if(SAFE_MODE)return true;
  persistSoon(300);return true; // a failed background write is reported (saveFailed) and retried, and quitting writes it
}
function persistNow({stillCurrent=()=>true}={}){
  if(!profileReady)return false; // the profile was never read: never write the default store over it
  if(SAFE_MODE)return true; // session-safe: the real profile is read but nothing is written back from safe mode
  const pending=!!persistTimer||!!backgroundSave||backgroundFailures>0; // changes a background write was still due to save
  if(persistTimer){clearTimeout(persistTimer);persistTimer=null;persistTimerDue=0}
  saveSequence++; // a background write still on its way must not replace this newer state
  durablePending++;
  const run=async()=>{
    try{
      if(backgroundSave)await backgroundSave.catch(()=>{});
      if(!stillCurrent())return false;
      const saved=await saveProfileStoreAsync(storePath,store,undefined,stillCurrent,{safeStorage});
      if(!saved){persistenceErrorNotified=false;backgroundFailures=0;return false}
      persistenceErrorNotified=false;backgroundFailures=0;
      return true;
    }catch(error){
      saveFailed(error);
      if(pending)persistSoon(); // this failed write cancelled them: keep trying in the background
      return false;
    }finally{durablePending--}
  };
  durableSave=durableSave.catch(()=>false).then(run);
  return durableSave;
}
// The first uncaught exception: the in-memory profile is checked (an object whose core lists are still lists) and
// saved at once only if sound, so a damaged state never replaces the good file; then a restart is suggested, once.
// KINAN never relaunches by itself, so a recurring error cannot become a restart loop.
function recoverFromUncaught(){
  if(!profileReady||SAFE_MODE)return;
  const sound=!!store&&typeof store==='object'&&['bookmarks','history','downloads','apps'].every(key=>Array.isArray(store[key]));
  if(sound)void persistNow();else errorLog.write('uncaught-profile-not-saved','invalid-profile');
  const target=[...profiles.values()].find(p=>!p.win.isDestroyed());if(!target)return;
  void dialog.showMessageBox(target.win,{type:'warning',title:nativeText('appName'),message:nativeText('uncaughtTitle'),detail:nativeText('uncaughtDetail'),
    buttons:[nativeText('shellRestart'),nativeText('close')],defaultId:0,cancelId:1,noLink:true})
   .then(({response})=>{if(response===0){app.relaunch();app.quit()}}).catch(error=>errorLog.write('uncaught-recovery',fileErrorCode(error)));
}
// Every user change to the saved profile goes through here: change, save, then tell (see store-writer.js).
const storeWriter=createStoreWriter({getStore:()=>store,persist,persistSoon,events:internalEvents});
// Encrypted DNS: created here so the channels below can use it. It reads the store lazily and only touches
// the resolver after the profile loads (apply() in whenReady) or when the setting changes (dns-set).
const dnsPrivacy=DNS_PRIVACY.createDnsPrivacy({app,net,getStore:()=>store,getBrowserVpn:()=>browserVpn,getFreeWarp:()=>freeWarp,getKinanVpn:()=>kinanVpn,getWindowsVpn:()=>windowsVpn,onStateChange:()=>{for(const profile of profiles.values())notify(profile)}});
function parseTarget(raw) {
  const value = String(raw || '').trim().slice(0, 2048);
  if (!value || value === HOME) return HOME;
  if(value===BOOKMARKS||value===SETTINGS)return value;
  if(PDF_EDITOR.isEditorURL(value)){const token=PDF_EDITOR.tokenOf(value);return PDF_EDITOR.TAB_URL+(token?'?doc='+token:'')}
  if (/^https?:\/\//i.test(value)) {
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; }
    catch { return null; }
  }
  // A file on the computer (a launch with a file, a restored tab, a typed file:/// address), as Chrome opens it.
  if (/^file:/i.test(value)) {
    try { const url = new URL(value); return url.protocol === 'file:' ? url.href : null; }
    catch { return null; }
  }
  // localhost, IPs and real or local domains open; «3.14» or «file.pdf» are searched (ui/address-input.js, shared with the command bar).
  const address=require('../ui/address-input.js').addressTarget(value);
  if (address) return address;
  // The engines' results addresses live in ui/address-input.js (the address bar's «ابحث عن …» row uses the same table).
  return require('../ui/address-input.js').searchURL(value,store.searchEngine);
}
function safeWebURL(url) {
  try { const parsed = new URL(url); return ['http:', 'https:'].includes(parsed.protocol); }
  catch { return false; }
}
function findProfile(sender) {
  for (const p of profiles.values()) if (p.win.webContents === sender && !p.win.isDestroyed()) return p;
  throw new Error('Unauthorized UI sender');
}
// Block report (see block-report.js): per-page counts sent to the shell in
// small batches, a monthly total, and sites where the user turned blocking off.
function pageUrlOf(owner){
  let url=owner?.tab?.url||'';
  try{const wc=owner?.tab?.view?.webContents;if(wc&&!wc.isDestroyed())url=wc.getURL()||url}catch{}
  return url;
}
function blockingOffForPage(webContentsId,documentUrl,ses){
  const owner=pageOwners.get(webContentsId)||floatingBrowser?.pageOwner(floatingBrowser.contents().find(wc=>wc.id===webContentsId));
  const privateState=PRIVATE_BLOCK.state(ses||owner?.p?.networkSession);
  if(privateState?!privateState.enabled:store.adBlockEnabled===false)return true;
  const sites=privateState?privateState.sites:store.adBlockAllowedSites;
  if(!owner||!Array.isArray(sites)||!sites.length)return false;
  if(BLOCK_REPORT.siteAllowed(sites,pageUrlOf(owner)))return true;
  return typeof documentUrl==='string'&&BLOCK_REPORT.siteAllowed(sites,documentUrl);
}
const blockCounts=createBlockCounts({getStore:()=>store,blockReport,pageOwners,persistSoon,floatingPage:id=>!!floatingBrowser?.contents().some(wc=>!wc.isDestroyed()&&wc.id===id)});
const {scheduleReaderCheck,enterReader,exitReader,applyReaderPrefs,readerDocument}=createReaderSleepController({getStore:()=>store,nativeText,notify,profiles,releasePage:(...args)=>releasePage(...args),safeWebURL,
 externallyBusy:p=>{try{return p.capturingVideo||screenShare.busy()||clipRecorder.busy(p)||activeDownloads.size>0}catch{return true}}});
function findPageOwner(sender){
  const owner=pageOwners.get(sender?.id);
  if(!owner||owner.p?.win?.isDestroyed()||owner.tab?.view?.webContents!==sender)return null;
  return owner;
}
// Site styles «مظهر الموقع» (site-styles.js): one saved rule per host, inserted as a
// inserted sheet on every load. The profile's value is normalized once per stored object, so a hand-edited or
// restored profile is checked before anything reaches a page. Private sheets read only their window's rules.
const SITE_STYLES=require('./site-styles.js');
const {createSiteStyleLayer}=require('./site-style-apply.js');
let siteStylesCache={source:null,value:{sites:{}}};
function siteStylesNow(){
 if(store.siteStyles!==siteStylesCache.source)siteStylesCache={source:store.siteStyles,value:SITE_STYLES.normalizeStyles(store.siteStyles)};
 return siteStylesCache.value;
}
const siteStyleLayer=createSiteStyleLayer({sheetFor:(url,wc)=>{
 const p=findPageOwner(wc)?.p;if(!p)return null;
 return SITE_STYLES.sheetFor(p.private?p.privateSiteStyles:siteStylesNow(),url);
}});
const {popupButtonSheet,buttonUrl}=require('./popup-button-style.js');
const buttonOwner=wc=>findPageOwner(wc)||floatingBrowser?.pageOwner(wc);
const popupButtons=createSiteStyleLayer({urlFor:buttonUrl,sheetFor:(url,wc)=>popupButtonSheet(url,buttonOwner(wc),store.uiPreferences)});
app.on('web-contents-created',(_event,wc)=>{
 const ownerOf=()=>findPageOwner(wc);
 siteStyleLayer.attach(wc,{ownerOf:()=>ownerOf()?.p,allowPrivate:true});
 popupButtons.attach(wc,{ownerOf:()=>!!buttonUrl(wc)});
});
internalEvents.on('theme.changed',()=>popupButtons.refreshAll());
// Page behavior settings, normalized once per stored object like the site styles above.
let pageBehaviorCache={source:null,value:{autoplay:'default',allowCopy:true,sites:{}}};
function pageBehaviorNow(){
 if(store.pageBehavior!==pageBehaviorCache.source)
  pageBehaviorCache={source:store.pageBehavior,value:PAGE_BEHAVIOR.normalize(store.pageBehavior)};
 return pageBehaviorCache.value;
}
// The vault is encrypted with the async safeStorage API (safe-crypto.js). Reads stay synchronous: main decrypts the
// stored vault before the first window, and a save in progress is read from vaultPending until it is written, so a
// change made right after another never starts from the older entries.
function vaultEntries(strict=false){
  if(vaultPending)return structuredClone(vaultPending);
  const result=VAULT.read(store.vault,safeStorage);
  if(strict&&!result.ok)throw Error(result.error);
  return result.entries;
}
let vaultCountSource,vaultCountValue=0;
function vaultEntryCount(){
  if(vaultCountSource!==store.vault){vaultCountValue=vaultEntries().length;vaultCountSource=store.vault}
  return vaultCountValue;
}
// Async: resolves to whether the entries were saved. Saves are written one after another, in the order asked.
let vaultPending=null,vaultQueue=Promise.resolve(false);
function saveVault(entries){
  // Never turn an unreadable encrypted vault into an empty one on the next save.
  if(!vaultPending&&!VAULT.read(store.vault,safeStorage).ok)return Promise.resolve(false);
  // A snapshot built from pending edits depends on their successful write. Reject it if that
  // predecessor failed; otherwise it could silently bring back a failed addition or removal.
  const dependsOnPending=!!vaultPending,next=VAULT.normalizeEntries(entries);
  vaultPending=next;
  const run=vaultQueue.then(async previousSaved=>{
    if(dependsOnPending&&!previousSaved)return false;
    const previous=store.vault;
    try{
      const encoded=await VAULT.encode(next,safeStorage);
      if(encoded.method==='unavailable')return false;
      store.vault=encoded;
      // Only confirm an explicit vault change after the profile write succeeds.
      if(!SAFE_MODE&&await persistNow())return true;
    }catch(error){console.warn('Vault save failed:',fileErrorCode(error))}
    store.vault=previous;
    return false;
  }).finally(()=>{if(vaultPending===next)vaultPending=null});
  vaultQueue=run.catch(()=>false);
  return run;
}
function matchingVault(origin,category='password'){
  const entries=vaultEntries().filter(x=>x.category===category);
  if(category!=='password')return entries;
  let parsed;try{parsed=new URL(origin)}catch{return[]}
  return entries.filter(x=>x.origin&&AUTOFILL.sameSite(x.origin,parsed.origin));
}
// A tab's icon for the shell: the data: URL read through the tab's own session, else (outside private windows) the
// site's cached icon. The shell never receives a site address to load (ui/index.html img-src has no http/https).
function shellIcon(p,remote,page){
  const data=remote&&p.iconData?.get(remote);if(data)return data;
  if(p.private)return '';
  const site=normalizeSite(page),icon=site&&siteIconService?.cache[site.host];
  return typeof icon==='string'&&icon.startsWith('data:image/png;base64,')?icon:'';
}
// The address bar's site-app button (owner 2026-12-11): «install» on an http(s) page, «open in app» when the page's origin
// is installed. None where an app cannot be made from the tab: private windows, safe mode, popup windows, KINAN's own
// pages and the PDF editor, and tabs signed in with a separate site account (installing asks for the main account).
function siteAppOffer(p,t){
  if(SAFE_MODE||p.private||p.popupWindow||t.pdfEditor||t.accountId)return null;
  const url=t.reader?.url||t.url;if(!safeWebURL(url))return null;
  const id=siteApps.appForUrl(url);return id?{state:'open',id}:{state:'install'};
}
function state(p) {
  // Bound work before applying the same retention window as history-query.
  const history = p.private ? [] : store.history.slice(0, 100);
  const retention = !p.private && store.historyRetention;
  const historyRetentionMs = retention ? HISTORY_RETENTION.MS[HISTORY_RETENTION.normalize(retention)] || 0 : 0;
  return {
    safeMode:SAFE_MODE,
    popupWindow:!!p.popupWindow,
    shortcuts:SHORTCUTS.bindings(store.shortcuts),private: p.private, activeId: p.activeId,splitIds:p.split?.ids.includes(p.activeId)?[...p.split.ids]:null,split:p.split&&p.split.ids.every(id=>p.tabs.some(t=>t.id===id))?{ids:[...p.split.ids],rtl:!!p.split.rtl}:null,groups:p.groups.map(g=>({...g})),canRestoreTab:p.closedTabs.length>0,closedTabs:p.closedTabs.slice(0,10).map((c,index)=>c.members?{index,group:true,title:c.group?.name||'',count:c.members.length,url:c.members[0]?.url||''}:{index,title:c.title||'',url:c.url||''}),
    tabs: p.tabs.map(t => ({ id:t.id, title:t.title, url:t.url, loading:t.loading, translated:pageTranslation.isTranslated(liveContents(t)), loadFailed:!!t.showingError, favicon:shellIcon(p,t.favicon,t.url),
      pdfEditor:!!t.pdfEditor,pdfDirty:!!t.pdfDirty,pdfSource:t.pdfEditor?String(t.pdfSource||''):'',pdfViewer:!t.pdfEditor&&!!t.pdfViewerUrl&&t.pdfViewerUrl===t.url,
      pinned:!!t.pinned, groupId:t.groupId||null, accountId:t.accountId||null, siteGroup:t.siteGroup||null, siteName:t.siteGroup?t.siteName||'':'', siteFavicon:t.siteGroup?shellIcon(p,t.siteFavicon,t.url):'', readerable:!!t.readerable, reader:!!t.reader, sleeping:!!t.sleeping,canvasKey:t.canvasKey||'',audible:!!t.audible,lastActiveAt:t.lastActiveAt||0,
      privateThirdParty:p.private&&require('./private-cookies.js').allowed(p.networkSession,t.url),
      hasNote:!p.private&&!!store.siteNotes&&NOTES.hasNote(store.siteNotes,t.reader?.url||t.url),
      siteApp:siteAppOffer(p,t),
      // The site-dark state the address-bar menu shows; it is computed from the live page, not stored on the tab.
      siteDark:siteDark.describe(liveContents(t),t.reader?.url||t.url,!!p.private),
      pageBehavior:PAGE_BEHAVIOR.resolve(pageBehaviorNow(),t.reader?.url||t.url,{private:!!p.private,normalized:true}),
      blocked:t.blocked?{count:t.blocked.count,items:t.blocked.items.map(item=>({kind:item.kind,host:(()=>{try{return new URL(item.url).hostname}catch{return ''}})()}))}:null,
      ...pageState(t) })),
    bookmarks: store.bookmarks,bookmarkFolders:store.bookmarkFolders, apps: store.apps,
    siteIconRevision,
    accounts:p.private?[]:ACC.publicList(store.accounts),
    downloads: downloadList(p),
    downloadAskLocation:!!store.downloadAskLocation,windowsPrintDialog:!!store.windowsPrintDialog,
    httpsFirst:store.httpsFirst!==false,downloadScan:store.downloadScan!==false,fastDownloadEnabled:store.uiPreferences?.fastDownloadEnabled!==false,linkPrefetchEnabled:store.uiPreferences?.linkPrefetchEnabled!==false,stripTracking:store.stripTracking!==false,pipKeepPlaying:store.pipKeepPlaying!==false,quickPeekNoHistory:store.quickPeekNoHistory!==false,
    downloadFolder:p.private?'':(typeof store.downloadFolder==='string'&&store.downloadFolder?store.downloadFolder:app.getPath('downloads')),
    multiDownloadAllowed:p.private?[]:(Array.isArray(store.multiDownloadAllowed)?store.multiDownloadAllowed.slice(-500):[]),
    adBlockEnabled:p.private?PRIVATE_BLOCK.state(p.networkSession)?.enabled===true:store.adBlockEnabled!==false,
    pageBehavior:{autoplay:pageBehaviorNow().autoplay,allowCopy:pageBehaviorNow().allowCopy!==false},
    adBlockReady:!!adBlocker?.status().ready,
    searchEngine:store.searchEngine||'google',startupMode:store.startupMode||'restore',newTabMode:store.newTabMode||'google',
    localProfile:{name:typeof store.localProfile?.name==='string'?store.localProfile.name:''},
    restoreTabLimit:[10,20,35].includes(store.restoreTabLimit)?store.restoreTabLimit:35,
    tabSleepMinutes:TAB_SLEEP.normalizeMinutes(store.tabSleepMinutes),tabSleepNever:TAB_SLEEP.normalizeHosts(store.tabSleepNever),
    hardwareAcceleration:{saved:store.hardwareAcceleration!==false,running:HARDWARE_ACCELERATION,autoOff:store.hardwareAccelerationAutoOff===true},
    vaultCount:vaultEntryCount(),
    // The real state (secure-vault.js protectionState): 'os' (DPAPI / keychain), 'weak' (Linux basic text key),
    // 'plain' (a development build off Windows without a keyring) or 'unavailable' (Windows without protection).
    vaultProtection:VAULT.protectionState(safeStorage),
    vaultProtectionAvailable:VAULT.protectionState(safeStorage)==='os',
    restoreLoginSessions:store.restoreLoginSessions!==false,
    autofillEnabled:store.autofillEnabled!==false,
    autoSavePasswords:store.autoSavePasswords!==false,
    autofillOnLoad:store.autofillOnLoad===true,
    fieldHistoryEnabled:store.fieldHistoryEnabled!==false,
    historyRetentionMs,
    historySelectionRevision:p.historySelectionRevision||0,
    history: historyRetentionMs ? HISTORY_RETENTION.keep(history, retention) : history
  };
}
function saveSessionWindows(){
  if(SAFE_MODE||!lifecycle.sessionReady||lifecycle.isQuitting||!storePath)return;
  const windows=Array.from(profiles.values()).filter(p=>!p.private&&!p.popupWindow&&!p.win.isDestroyed()&&p.tabs.length);
  if(!windows.length)return; // never erase the prior session on the final window close
  const tabLimit=[10,20,35].includes(store.restoreTabLimit)?store.restoreTabLimit:35;
  const snapshot=windows.slice(0,5).map(p=>{const kept=SAVED_SESSIONS.tabsToSave(p.tabs,p.activeId,tabLimit);return {
    // The active tab is always among the saved ones, and activeIndex points at it (saved-sessions.js tabsToSave).
    activeIndex:kept.activeIndex,
    groups:p.groups.slice(0,25).map(g=>({id:g.id,name:String(g.name||'').slice(0,32),
      color:g.color,collapsed:!!g.collapsed})),
    tabs:kept.tabs.map(t=>({
      url:t.url,pinned:!!t.pinned,groupId:t.groupId||null,...SAVED_SESSIONS.siteFields(t),
      // Title and icon let a restored tab show its name before it is loaded (only the active tab loads at startup).
      title:typeof t.title==='string'?t.title.slice(0,200):'',favicon:safeWebURL(t.favicon)?t.favicon:'',canvasKey:t.canvasKey||''
    }))
  }});
  const serialized=JSON.stringify(snapshot);
  if(JSON.stringify(store.sessionWindows)===serialized)return;
  store.sessionWindows=snapshot;persistSoon();
}
// Debounced, with a hard deadline: frequent notifications (downloads, page
// titles) must not postpone saving open tabs indefinitely.
let sessionSaveDue=0;
function scheduleSessionSave(){
  if(SAFE_MODE||!lifecycle.sessionReady||lifecycle.isQuitting)return;
  const now=Date.now();
  if(lifecycle.sessionSaveTimer)clearTimeout(lifecycle.sessionSaveTimer);else sessionSaveDue=now+2500;
  lifecycle.sessionSaveTimer=setTimeout(()=>{lifecycle.sessionSaveTimer=null;saveSessionWindows()},Math.max(0,Math.min(1200,sessionSaveDue-now)));
}
function notify(p) {
  // The window's backing is measured again once it settles (window-backing.js, owner 2026-12-12 minimise flash).
  p.scheduleBacking?.();
  // While a saved window is being rebuilt tab by tab a group is still incomplete, so it is arranged once the window is whole.
  if(!p.restoring)p.tabs=SITES.arrange(p.tabs);
  arrangeGroups(p);
  if(!p.restoring)p.groups=p.groups.filter(g=>p.tabs.some(t=>t.groupId===g.id));
  scheduleSessionSave();
  // One final snapshot per turn, instead of repeated decryption/serialization
  // and toolbar layout for each title/navigation/favicon event in a burst.
  if(p.notificationQueued)return;
  p.notificationQueued=true;
  setImmediate(()=>{
    p.notificationQueued=false;
    if(p.win.isDestroyed()||p.win.webContents.isDestroyed())return;
    // A snapshot that matches the last one sent word for word would only make the window repaint its
    // bars again (iframes and favicons fire many events with nothing new to show). Sent again once the
    // window's own page reloads, since that page starts with no state.
    const snapshot=state(p),shell=p.win.webContents;
    // A loading shell may not listen yet, so send without comparing and resend once ready.
    if(p.lastStateShell!==shell){
      p.lastStateShell=shell;p.lastStateKey=null;
      shell.on?.('did-start-loading',()=>{if(p.lastStateShell===shell)p.lastStateKey=null});
    }
    if(typeof shell.isLoading!=='function'||shell.isLoading()){p.lastStateKey=null;shell.send('kinan:state',snapshot);return}
    const key=windowStateKey(snapshot);
    if(key===p.lastStateKey)return;
    shell.send('kinan:state',snapshot);p.lastStateKey=key;
  });
}
const {resizeView,endFullscreenTransition,releasePage,showTab,rememberHistory,updateHistoryTitle,setWebsiteFullscreen}=createViewLayout({getQuickPeek:()=>quickPeek,getStore:()=>store,getVideoSkipService:()=>videoSkipService,attachView:(...a)=>attachView(...a),harkCardReady:(...a)=>harkCardReady(...a),localPage,notify,pageOwners,persistSoon,safeWebURL,onPrintLayout:p=>printPreview.onLayout(p),onHintLayout:p=>{sidePeekViews.onLayout(p);menuSurfaces.onLayout(p);hintViews.onLayout(p);p.scheduleBacking?.()},onPageShown:wc=>browserVpn?.pageShown?.(wc)});
const {showRendererFailure,askAboutHungPage,showNetworkFailure,showHttpStatusPage,reloadWebsiteTab,saveMedia,saveTracks,mediaSaveRefusal,openViewSource,inspectElementAt,toggleDevTools,recoverForcedDownload,copyPageText}=createPageActions({getStore:()=>store,BrowserWindow,app,clipboard,dialog,errorLog,forcedImageDownloads,mediaCatalog,nativeText,navigate:(...args)=>navigate(...args),notify,safeWebURL,sessionFetch,trackDownload:(...a)=>trackDownload(...a),securityPage:failure=>securityGate.page(failure),securityBack:url=>securityGate.backLink(url),profiles,events:internalEvents});
// On-device page translation: the engine worker starts on first use (local-translate.js).
// When it cannot run (component missing or damaged, engine error) the user is offered Google Translate in a new tab,
// unless Settings turned Google off: every Google address then comes back empty (translation-settings.js).
const GOOGLE_TRANSLATE=googleTranslate(()=>store?.translation);
const translateInto=()=>translationTarget(store?.translation,store?.language);
const offerGoogleTranslate=(p,{address,lang})=>{
  if(!p?.win||p.win.isDestroyed())return;
  void dialog.showMessageBox(p.win,{type:'question',title:nativeText('ctxTranslatePage'),message:nativeText('translateLocalFailed'),
    detail:nativeText('translateGoogleNote'),buttons:[nativeText('translateOpenGoogle'),nativeText('close')],defaultId:0,cancelId:1,noLink:true})
   .then(({response})=>{const url=response===0&&GOOGLE_TRANSLATE.pageUrl(address,lang);if(url&&!p.win.isDestroyed())newTab(p,url)}).catch(()=>{});
};
// Other languages: a pack downloaded from Mozilla when the user agrees (language-packs.js); the installer is unchanged.
const languagePacks=createLanguagePacks({dir:path.join(app.getPath('userData'),'translation-packs')});
const translationModels=createTranslationModels({languagePacks,builtInRoot:translationRoot({app})});
const languageName=(code,ui)=>{try{return new Intl.DisplayNames([ui],{type:'language'}).of(code)||code}catch{return code}};
// offerLanguagePack: true when the dialog was shown (the page is then translated or Google opened, as chosen).
// One offer per window at a time: pressing Translate again while it is open stacked a second identical box (stress 0.9.119).
const packOfferOpen=new WeakSet();
const offerLanguagePack=async(p,args)=>{
  if(!p?.win||p.win.isDestroyed())return false;
  if(packOfferOpen.has(p.win))return true;
  packOfferOpen.add(p.win);
  try{return await offerLanguagePackNow(p,args)}finally{packOfferOpen.delete(p.win)}
};
const offerLanguagePackNow=async(p,{lang,address,uiLang})=>{
  if(!p?.win||p.win.isDestroyed())return false;
  let found=null;try{found=await languagePacks.offer(lang)}catch{}
  if(!found)return false;
  const mb=Math.max(1,Math.round(found.size/1048576)),name=languageName(lang,store.language==='en'?'en':'ar');
  const google=GOOGLE_TRANSLATE.pageUrl(address,uiLang);
  const buttons=[nativeText('translatePackDownload'),...(google?[nativeText('translateOpenGoogle')]:[]),nativeText('close')];
  let site='';try{site=/^https?:/i.test(String(address||''))?new URL(address).host:''}catch{}
  const {response}=await dialog.showMessageBox(p.win,{type:'question',title:nativeText('ctxTranslatePage'),site,icon:'language-pack',
    message:nativeText('translatePackOffer').replace('{l}',name).replace('{n}',String(mb)),detail:nativeText('translatePackNote'),
    buttons,defaultId:0,cancelId:buttons.length-1,noLink:true});
  if(google&&response===1){if(!p.win.isDestroyed())newTab(p,google);return true}
  if(response!==0)return true;
  try{await languagePacks.install(lang);const tab=p.tabs.find(x=>x.id===p.activeId);if(tab)await pageTranslation.toggle(p,tab,uiLang)}
  catch(error){errorLog.write('translation-pack',fileErrorCode(error));
    if(!p.win.isDestroyed())void dialog.showMessageBox(p.win,{type:'warning',title:nativeText('ctxTranslatePage'),message:nativeText('translatePackFailed'),buttons:[nativeText('close')],noLink:true}).catch(()=>{})}
  return true;
};
// On-device «أبرز الجمل» for reader mode (local-summarize.js; extractive, no download): its own worker thread,
// started on the first summary and stopped when idle, apart from the translation engine.
const localSummarizer=(()=>{const LS=require('./local-summarize.js');return LS.createLocalSummarizer({root:LS.componentRoot({app})})})();
// One on-device translator (one worker) for page translation and the video subtitles.
const localTranslator=createLocalTranslator({lanes:require('node:os').availableParallelism()>=6&&require('node:os').totalmem()>=12e9?2:1,root:translationRoot({app}),extraPairs:()=>languagePacks.installed()});
// The translation engine (~330 MB per worker) is unloaded when the PC sleeps or locks: it restarts on the next translation.
app.once('ready',()=>{const {powerMonitor}=require('electron');powerMonitor.on('suspend',()=>localTranslator.trim());powerMonitor.on('lock-screen',()=>localTranslator.trim())});
// and so is the «أبرز الجمل» engine (it restarts on the next press)
app.once('ready',()=>{const {powerMonitor}=require('electron');powerMonitor.on('suspend',()=>localSummarizer.trim());powerMonitor.on('lock-screen',()=>localSummarizer.trim())});
const pageTranslation=createPageTranslation({translator:localTranslator,fallbackUrl:GOOGLE_TRANSLATE.pageUrl,openTab:(...args)=>newTab(...args),safeWebURL,offerFallback:offerGoogleTranslate,offerPack:offerLanguagePack});
const translateHint=createTranslateHint({pageTranslation,languagePacks,languageName,getStore:()=>store,persistSoon:(...a)=>persistSoon(...a),errorLog});
// «Copy image» for an image under an overlay (V13): read the image the page helper found, with the tab's session,
// and put it on the clipboard. Formats nativeImage cannot read (SVG, AVIF on some systems) answer false, and the
// menu falls back to Chromium's copy at the pointer.
const MAX_COPY_IMAGE_BYTES=25*1024*1024;
const MAX_COPY_IMAGE_DATA_URL=Math.ceil(MAX_COPY_IMAGE_BYTES/3)*4+1024;
const {imageDimensions:copyImageDimensions,pictureFits:copyPictureFits}=require('./capture/image-dimensions.js');
async function copyImageFrom(wc,url,limits=null){
  try{
    if(!wc||wc.isDestroyed()||typeof url!=='string')return false;
    let image=null,fits=size=>copyPictureFits(size,limits||undefined);
    if(/^data:image\//i.test(url)){
      // Allow a base64 representation of the same byte budget, plus a small header.
      if(url.length>MAX_COPY_IMAGE_DATA_URL)return false;
      const m=/^data:image\/[\w.+-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(url);
      if(m){
        const bytes=Buffer.from(m[1],'base64'),size=copyImageDimensions(bytes);
        if(bytes.length>MAX_COPY_IMAGE_BYTES||(size&&!fits(size)))return false;
      }
      image=nativeImage.createFromDataURL(url);
    }else if(safeWebURL(url)){
      const r=await sessionFetch(wc.session,url,{headers:{Referer:wc.getURL()}});
      const body=r.body;
      if(!r.ok||Number(r.headers?.get('content-length'))>MAX_COPY_IMAGE_BYTES){
        await body?.cancel();return false;
      }
      if(typeof body?.getReader!=='function')return false;
      const reader=body.getReader(),chunks=[];
      let size=0;
      try{
        for(;;){
          const {value,done}=await reader.read();
          if(done)break;
          if(value.byteLength>MAX_COPY_IMAGE_BYTES-size){await reader.cancel();return false}
          size+=value.byteLength;chunks.push(Buffer.from(value));
        }
      }finally{reader.releaseLock()}
      if(!size||wc.isDestroyed())return false;
      const bytes=Buffer.concat(chunks,size),header=copyImageDimensions(bytes);
      if(header&&!fits(header))return false;
      image=nativeImage.createFromBuffer(bytes);
    }
    if(!image||image.isEmpty())return false;
    if(typeof clipboard.writeImage==='function')clipboard.writeImage(image);else clipboard.write({image});
    return true;
  }catch{return false}
}
const {popupNativeMenu,popupThemedMenu,pickThemedMenu,showPageContextMenu,runCommand,showUiContextMenu,showTabStripMenu}=createContextMenus({getQuickPeek:()=>quickPeek,openFloatingBrowser:()=>floatingBrowser?.open()||false,installSiteApp:(...args)=>installCurrentSiteApp(...args),getStore:()=>store,isPageTranslated:wc=>pageTranslation.isTranslated(wc),translateText:text=>pageTranslation.translateText(text,translateInto()),googleTranslate:GOOGLE_TRANSLATE,translateSelectionOn:()=>store?.translation?.selection!==false,translateInto,dialog,Menu,BOOKMARKS,searchHome,HOME,SETTINGS,accountMenuItems,activateRelativeTab:(...args)=>activateRelativeTab(...args),closeTab:(...args)=>closeTab(...args),copyPageText,createWindow:(...args)=>createWindow(...args),forcedImageDownloads,forcedPositions,inspectElementAt,mediaCatalog,copyImageFrom,nativeText,navigate:(...args)=>navigate(...args),newTab:(...args)=>newTab(...args),notify,openPrintPreview,openViewSource,parseTarget,reloadWebsiteTab,restoreClosedTab:(...args)=>restoreClosedTab(...args),safeWebURL,saveMedia,saveTracks,saveWebsitePage:(...args)=>saveWebsitePage(...args),showTab,toggleDevTools});
const {ROUTE_STATUS,routeAndAttach,routeAfterNavigation,noteDownloadRoute,addAccountToTab,rememberSiteFavicon,detachSiteTab,closeSiteGroup}=createLinkRouting({getStore:()=>store,accountSession,attachView:(...args)=>attachView(...args),closeTab:(...args)=>closeTab(...args),newTab:(...args)=>newTab(...args),notify,pageOwners,persistSoon,releasePage,safeWebURL,showTab});
// Addresses for other programs (TeamViewer, Zoom, mail...): one question per tab naming the program and the site,
// with "Always allow" kept in the site's permissions (external-links.js). Navigations and windows ask from the tabs
// controller; server redirects and iframes reach Electron's 'openExternal' permission (downloads-controller.js).
const EXTERNAL=require('./external-links.js');
const externalLinks=EXTERNAL.createExternalLinks({dialog,nativeText,appNameFor:EXTERNAL.systemAppName(app),openExternal:EXTERNAL.systemOpener(),
  openStoreProductPage:(p,t,url)=>newTab(p,url,false,t.accountId),
  onRefused:(reason,scheme,context)=>{
    if(scheme==='ms-windows-store'&&context?.storeClick&&(reason==='no-handler'||reason==='blocked'||reason==='launch-failed'||reason==='origin-not-supported')){
      context.window.webContents.send('kinan:external-store-refused');
    }
  },
  permissionFor:(origin,key)=>store.sitePermissions?.[origin]?.[key],
  savePermission:(origin,key)=>storeWriter.update({apply:s=>{
    if(!s.sitePermissions||typeof s.sitePermissions!=='object')s.sitePermissions={};
    if(!s.sitePermissionTimes||typeof s.sitePermissionTimes!=='object')s.sitePermissionTimes={};
    s.sitePermissions[origin]={...(s.sitePermissions[origin]||{}),[key]:'allow'};
    s.sitePermissionTimes[origin]={...(s.sitePermissionTimes[origin]||{}),[key]:Date.now()};
  }})});
const permissionPrompt=require('./site-permission-prompt.js').createPermissionPrompt({dialog,nativeText,getStore:()=>store,
  resolvePage:wc=>pageOwners.get(wc?.id)||null,isPersistent:ses=>persistentSession(ses),
  remember:(origin,permission,value)=>storeWriter.update({apply:s=>{
    if(!s.sitePermissions||typeof s.sitePermissions!=='object')s.sitePermissions={};
    if(!s.sitePermissionTimes||typeof s.sitePermissionTimes!=='object')s.sitePermissionTimes={};
    s.sitePermissions[origin]={...(s.sitePermissions[origin]||{}),[permission]:value};
    s.sitePermissionTimes[origin]={...(s.sitePermissionTimes[origin]||{}),[permission]:Date.now()};
  }})});
// A site's own sign-in (HTTP Basic/Digest): asked in KINAN's box for tabs (http-auth.js); the VPN proxy's is its own.
const httpAuth=require('./http-auth.js').createHttpAuth({dialog,nativeText,resolvePage:wc=>pageOwners.get(wc?.id)||null,
  vpnHandles:authInfo=>!!authInfo?.isProxy&&!!browserVpn?.credentialsFor?.(authInfo)});
app.on('login',(...args)=>httpAuth.onLogin(...args));
// A link from the floating browser that a tab would open in a tab (Ctrl/middle click, "Open link in new tab"): a real tab
// in a normal main window (the focused one, else the first), routed like a tab's link; a background tab stays behind.
// No normal window open: a new one. "Open link in private window": a private window, as from a tab.
function openTabFromFloating(url,{background=false,private:isPrivate=false}={}){
  if(!safeWebURL(url))return false;
  if(isPrivate){createWindow(true,url);return true}
  const list=[...profiles.values()].filter(p=>!p.private&&p.win&&!p.win.isDestroyed()&&!p.popupWindow);
  const focused=BrowserWindow.getFocusedWindow(),p=list.find(x=>x.win===focused)||list[0];
  if(!p){createWindow(false,url);return true}
  newTab(p,url,false,null,{route:true,background});
  if(!background){if(p.win.isMinimized())p.win.restore();p.win.show()}
  return true;
}
// The floating bar's address-field indicators (2026-12-16) take the main browser's own logic for the floating page:
// reader mode's article check (reader-mode.js, the same isolated world as reader-sleep-controller.js), the translation
// offer (translate-hint.js: never-translate languages and "don't ask" sites included) and the page translation
// (page-translation.js). The floating page is handed in as a one-tab stand-in profile; it has no window of its own, so
// the dialogs those modules may show (a pack offer, the Google fallback question) are skipped, and the translation falls
// back to Google Translate in a main window tab as the hint does when no pack is here. Reader mode (owner report
// 2026-12-16) stays in the floating window: readerDocument builds the same article page a tab shows, and the floating
// page loads it (floating-browser.js toggleReader). Floating zoom has its own session level.
const floatingStandIn=wc=>{const tab={id:'floating',url:wc.getURL(),view:{webContents:wc}};return{tab,profile:{win:null,tabs:[tab],activeId:'floating',private:false}}};
let floatingZoom=1;
function applyFloatingZoom(wc){
  if(!wc||wc.isDestroyed())return;
  // Keep the original session. Isolate Chromium's layout viewport as well as the
  // rendered scale, including when adopting an existing guest WebContents.
  if(wc.getZoomMode()!=='isolated')wc.setZoomMode('isolated');
  if(Math.abs(wc.getZoomFactor()-floatingZoom)>1e-6)wc.setZoomFactor(floatingZoom);
}
const floatingPageTools=Object.freeze({
  async readerable(wc){
    if(!wc||wc.isDestroyed())return false;
    const url=wc.getURL();if(!safeWebURL(url))return false;
    const stillCurrent=()=>!wc.isDestroyed()&&wc.getURL()===url;
    try{
      const code=await READER.readerableScript();
      if(!stillCurrent())return false;
      const result=await wc.executeJavaScriptInIsolatedWorld(1999,[{code}]);
      return stillCurrent()&&result===true;
    }catch{return false}
  },
  translateOffer:async wc=>{if(!wc||wc.isDestroyed()||!safeWebURL(wc.getURL()))return null;try{return await translateHint.info(floatingStandIn(wc).profile)}catch{return null}},
  isTranslated:wc=>!!wc&&!wc.isDestroyed()&&pageTranslation.isTranslated(wc),
  async translate(wc){
    if(!wc||wc.isDestroyed()||!safeWebURL(wc.getURL()))return false;
    if(pageTranslation.isTranslated(wc)){await pageTranslation.restore(wc);return true}
    const offer=await floatingPageTools.translateOffer(wc);
    if(offer?.installed){const {profile,tab}=floatingStandIn(wc);try{if(await pageTranslation.toggle(profile,tab,offer.to||translateInto())==='translated')return true}catch{}}
    const url=GOOGLE_TRANSLATE.pageUrl(wc.getURL(),offer?.to||translateInto());return url?openTabFromFloating(url):false;
  },
  readerDocument:wc=>readerDocument(wc),
  zoomLevel:()=>floatingZoom,
  applyZoom:applyFloatingZoom,
  zoom:direction=>{
    floatingZoom=direction===0?1:ZOOM.next(floatingZoom,direction);
    for(const wc of floatingBrowser?.contents()||[])applyFloatingZoom(wc);
    return floatingZoom;
  }
});
// Main-window actions of the main toolbar's icons the floating bar shows (private window, settings, bookmarks): a
// private window, or the page in a tab of the normal main window used last (none open: a new one).
// Audit 2026-12-16 #10: getFocusedWindow() was always the floating bar or its card, so the first main window was picked
// instead of the last one used; and with no main window open a Settings section opened plain Settings.
let lastMainWindowId=0;
app.on('browser-window-focus',(_event,win)=>{const p=profiles.get(win?.id);if(p&&!p.private&&!p.popupWindow)lastMainWindowId=win.id});
function lastMainProfile(){
  const list=[...profiles.values()].filter(p=>!p.private&&p.win&&!p.win.isDestroyed()&&!p.popupWindow);
  return list.find(x=>x.win.id===lastMainWindowId)||list[list.length-1]||null;
}
function openMainFromFloating(what){
  if(what==='private'){createWindow(true);return true}
  // One Settings section (settings:vpn, settings:privacy, settings:extensions): the shell opens it (ui/app-boot.js).
  const section=/^settings:(vpn|privacy|extensions)$/.exec(String(what||''))?.[0];
  if(section){
    let p=lastMainProfile();
    if(!p){
      // A new window opens the section once its shell is ready to take it.
      p=createWindow(false,HOME);const shell=p?.win?.webContents;
      if(shell)shell.once('did-finish-load',()=>setTimeout(()=>{if(!shell.isDestroyed())shell.send('kinan:floating-action',section)},250));
      return !!p;
    }
    if(p.win.isMinimized())p.win.restore();p.win.show();p.win.focus();p.win.webContents.send('kinan:floating-action',section);return true;
  }
  const target={settings:SETTINGS,bookmarks:BOOKMARKS}[what];if(!target)return false;
  const p=lastMainProfile();
  if(!p){createWindow(false,target);return true}
  newTab(p,target);if(p.win.isMinimized())p.win.restore();p.win.show();p.win.focus();return true;
}
function externalFromPermission(wc,details){
  // The floating browser's own pages take the same question (floating-browser.js).
  if(!pageOwners.get(wc?.id)&&details?.externalURL&&floatingBrowser?.externalFromPermission(wc,details))return;
  const owner=pageOwners.get(wc?.id);if(!owner||!details?.externalURL)return;
  const top=(()=>{try{return wc.getURL()}catch{return ''}})();
  // A link opened a tab whose first address is a redirect to another program's: Chromium may put the question on the
  // opener, so it goes to that new tab (it holds the click), and the tab that never showed a page is closed.
  const blank=x=>{try{const u=x.view?.webContents.getURL();return !u||u==='about:blank'}catch{return false}};
  const fresh=x=>x.fromLink&&Date.now()-(x.createdAt||0)<15000&&blank(x);
  const tab=owner.p.tabs.find(x=>x!==owner.tab&&x.nativePopup&&x.openerContentsId===wc.id&&fresh(x))||owner.tab;
  // An iframe's own address for another program: it needs a click inside that frame.
  const sub=tab.subframeExternal,fromFrame=!!sub&&sub.href===details.externalURL&&Date.now()-sub.at<3000;
  externalLinks.request(owner.p,tab,details.externalURL,/^https?:/i.test(top)?top:tab.documentOrigin||details.requestingUrl,
    {isMainFrame:!fromFrame&&details.isMainFrame!==false,frameUrl:(fromFrame&&sub.frameUrl)||details.requestingUrl||''});
  if(fresh(tab)){
    const back=owner.p.tabs.find(x=>x.id===tab.openerTabId);
    closeTab(owner.p,tab.id,false);
    if(back&&owner.p.tabs.includes(back)){owner.p.activeId=back.id;showTab(owner.p)}
  }
}
// Site dark mode (site-dark.js): one engine for every page, decided per site from the KINAN theme, the general mode
// and the site's own choice. The library is read once from vendor/; a private window reads the shared settings and
// never writes them (site-dark-ipc handlers below).
const siteDark=createSiteDark({
 getStore:()=>store,persistSoon,sessionFetch,
 notifyAll:()=>{for(const profile of profiles.values())notify(profile)},
 // A page's own decision (dark on its own, or the library applied) is what the address-bar menu shows, so the shell
 // hears about it once per page decision — not per frame.
 onChange:()=>{for(const profile of profiles.values())notify(profile)},
 themeDark:()=>!!THEME_PREFS.resolve(THEME_PREFS.saved(store.uiPreferences).theme,!!nativeTheme.shouldUseDarkColors).dark,
});
internalEvents.on('theme.changed',()=>siteDark.reapplyAll());
// Site apps (electron/site-apps.js): an installed site opens in its own window, without a full address
// bar, and a Windows desktop shortcut starts KINAN with --kinan-site-app=<id>. The id is resolved only
// through the saved list, never as an address from the command line. The window shares the default
// session on purpose, so sign-in, permissions, ad blocking, VPN routing, downloads and site-dark keep
// behaving as in a tab; it is not an isolated profile and not a full Chrome-style web app.
function currentSiteAppTarget(p, chosenTab = null) {
  if (!p || p.private) return null;
  const active = chosenTab || p.tabs.find(tab => tab.id === p.activeId);
  const candidates = [active, ...[...p.tabs].sort((a, b) => (b.lastActiveAt || 0) - (a.lastActiveAt || 0))];
  const tab = candidates.find(item => item && safeWebURL(item.reader?.url || item.url));
  if (!tab) return null;
  if (tab.accountId) return { error: 'account-tab' };
  const url = tab.reader?.url || tab.url;
  return { url, name: tab.title || '', icon: shellIcon(p, tab.favicon, url) };
}
async function installCurrentSiteApp(p, chosenTab = null) {
  if (!p || p.private) return false;
  const target = currentSiteAppTarget(p, chosenTab);
  const result = target?.error
    ? { ok: false, error: target.error }
    : target ? await siteApps.install(target) : { ok: false, error: 'no-site' };
  if (result.ok && result.existing) siteApps.open(result.app.id);
  const key = result.ok
    ? (result.existing ? 'siteAppsAlreadyInstalled' : 'siteAppsInstalled')
    : {
        'account-tab': 'siteAppsAccountTab',
        'no-site': 'siteAppsNoCurrentSite',
        limit: 'siteAppsLimit',
        'shortcut-failed': 'siteAppsShortcutFailed',
        'save-failed': 'siteAppsSaveFailed',
        'safe-mode': 'siteAppsSafeMode',
      }[result.error] || 'kxOperationFailed';
  if (!p.win.isDestroyed()) {
    void dialog.showMessageBox(p.win, {
      type: result.ok ? 'info' : 'warning',
      title: nativeText('siteAppsTitle'),
      message: nativeText(key),
      buttons: [nativeText('kxConfirmOk')],
      noLink: true,
    }).catch(() => {});
  }
  return result.ok;
}
const siteApps = createSiteApps({
  BrowserWindow, Menu, clipboard, session, shell, app, fs, nativeImage,
  getStore: () => store,
  storeWriter,
  getIcon: url => siteIconService?.getIcon(url) || '',
  launcherPath,
  fallbackIconPath: path.join(__dirname, '../assets/brand/icon-256.png'),
  prepareContents: wc => {
    browserVpn?.applyContents?.(wc);
    siteDark.attach(wc, { isPrivate: false });
  },
  openInKinan: url => openTabFromFloating(url),
  externalRequest: (win, wc, url, source) => externalLinks.request(
    { win, private: false, activeId: wc.id },
    { id: wc.id, controlClickAt: 0, controlClick: null, externalQuiet: null, externalLastAt: 0, subframeExternal: null },
    url,
    source,
    { isMainFrame: true, frameUrl: source },
  ),
  clearSiteData: async origin => {
    const cleared = await session.defaultSession.clearStorageData({
      origin,
      storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage', 'shadercache', 'filesystem'],
    });
    return cleared !== false;
  },
  checkpointSiteData: () => loginSessions?.checkpoint?.(),
  nativeText,
  userAgent: browserUserAgent,
  safeMode: SAFE_MODE,
  // Installed or uninstalled: every window's address bar switches between «install» and «open in app».
  onChange: () => { for (const profile of profiles.values()) notify(profile); },
});

// The page card's corner follows the look's radius (view-layout.js pageFrame).
internalEvents.on('theme.changed',()=>{for(const profile of profiles.values())try{resizeView(profile)}catch{}});
const {attachView,saveWebsitePage,activateRelativeTab,newTab,navigate,closeTab,restoreClosedTab,updateGroup}=createTabsController(controllerContext('tabs',{
 session:{getStore:()=>store,BOOKMARKS,HOME,ROUTE_STATUS,SETTINGS,browserUserAgent,errorLog,localPage,pageOwners,parseTarget,rememberHistory,rememberSiteFavicon,routeAfterNavigation,routeAndAttach,safeWebURL,tabSession,updateHistoryTitle},
 ui:{WebContentsView,app,dialog,askAboutHungPage,nativeText,notify,releasePage,runCommand,setWebsiteFullscreen,showHttpStatusPage,showNetworkFailure,showPageContextMenu,showRendererFailure,showTab,toggleDevTools,toggleHark:(...a)=>toggleHark(...a),createWindow:(...a)=>createWindow(...a)},
 services:{getAdBlocker:()=>adBlocker,getBrowserVpn:()=>browserVpn,pagesReady:()=>pageGate.wait(),getSiteIconService:()=>siteIconService,adBlockOn,externalLinks,applyReaderPrefs,blockCounts,blockReport,blockingOffForPage,mediaCatalog,scheduleReaderCheck,sessionFetch,videoSkipChannels,videoSkipStates,siteDark:()=>siteDark,getPdfEditor:()=>getPdfEditor()}}));
// The PDF editor, made the first time a PDF tab or one of its channels needs it (electron/pdf/pdf-editor.js).
let pdfEditor=null;
function getPdfEditor(){
  if(pdfEditor)return pdfEditor;
  const {createPdfFonts}=require('./pdf/pdf-fonts.js');
  pdfEditor=PDF_EDITOR.createPdfEditor({session,protocol:require('electron').protocol,WebContentsView,dialog,shell,clipboard,app,ipcMain,getStore:()=>store,
    newTab:(...a)=>newTab(...a),closeTab:(...a)=>closeTab(...a),showTab,notify,nativeText,profiles,sessionFetch,runCommand:(...a)=>runCommand(...a),
    toggleHark:(...a)=>toggleHark(...a),isHarkShortcut:input=>HARK.isHarkShortcut(input),matchShortcut:input=>SHORTCUTS.match(store.shortcuts,input),
    openPrintPreview,webContentsApi:require('electron').webContents,pathToFileURL:require('node:url').pathToFileURL,removeFile:require('./print-preview.js').removeFile,
    pdfFonts:createPdfFonts(),translate:text=>pageTranslation.translateText(text,translateInto()),googleTextUrl:text=>GOOGLE_TRANSLATE.textUrl(text,translateInto()||store.language)||''});
  pdfEditor.closeTabNow=(p,id)=>closeTab(p,id);
  return pdfEditor;
}
internalEvents.on('theme.changed',()=>{void applyReaderPrefs()});
internalEvents.on('theme.changed',()=>{if(pdfEditor)pdfEditor.pushTheme()});
const screenShare=require('./screen-share.js').createScreenShare({desktopCapturer:require('electron').desktopCapturer,BrowserWindow,webContents:require('electron').webContents,dialog,get screen(){return require('electron').screen},
  // KINAN's own pages and Hark are never offered the screen.
  isRefusedPage:wc=>{try{const url=new URL(wc.getURL());return url.protocol==='file:'||url.hostname==='app.hark.com'}catch{return true}},
  shellContents:()=>{for(const view of profiles.values())if(view.ui&&!view.ui.webContents.isDestroyed())return view.ui.webContents;return null},
  nativeText,language:()=>store.language,resolvePage:wc=>pageOwners.get(wc?.id)||null});
const {activeDownloads,trackDownload,downloadList,releasePrivateDownloads,confirmCloseWithDownloads,keepUnfinishedDownloads,retryConfirmedClose,setupDownloads,permissionState,stopFastDownloads,beginInstallGate,releaseInstallGate,isInstallGate,reserveDownloadRetry,isRetryReserved}=createDownloadsController({getStore:()=>store,app,dialog,onOpenExternal:externalFromPermission,permissionPrompt,screenShare,forcedImageDownloads,forcedPositions,mediaCatalog,nativeText,noteDownloadRoute:(...args)=>noteDownloadRoute(...args),notify,persist,persistentSession:(...a)=>persistentSession(...a),profiles,recoverForcedDownload,safeWebURL});
// Accounts: each one is a persistent session of its own (see electron/accounts.js). A session is prepared
// exactly once, with the same identity, ad blocking, VPN and download handling as the main session.
const accountSessions=new Map(),accountLogins=new Map();
const persistentSession=ses=>ses===session.defaultSession||ses===session.fromPartition(HARK.HARK_PARTITION)||[...accountSessions.values()].includes(ses);
function accountSession(id){
  if(!ACC.find(store.accounts,id))return null;
  let ses=accountSessions.get(id);
  if(!ses){
    ses=session.fromPartition(ACC.partitionFor(id));
    accountSessions.set(id,ses);
    ses.setUserAgent(browserUserAgent);
    normalizeClientHints(ses,process.versions.chrome);
    setupDownloads(ses);
    adblock?.attach(ses);
    // Sign-ins that end with the browser session (cookies without an expiry) are kept encrypted between runs, as for the main session.
    accountLogins.set(id,createLoginSessionStore({session:ses,safeStorage,file:path.join(app.getPath('userData'),'kinan-login-session-'+id+'.json'),
      enabled:()=>store.restoreLoginSessions!==false&&!!ACC.find(store.accounts,id)}));
  }
  return ses;
}
// The session a tab's page runs in: its account's, or the window's own. An account that no longer exists
// cannot be reached from a tab, so such a tab falls back to the window session.
function tabSession(p,t){
  if(!t.accountId||p.private)return p.networkSession;
  const ses=accountSession(t.accountId);
  if(!ses)t.accountId=null;
  return ses||p.networkSession;
}
// "Open in account" entries for a link or a page: every other account, and the main one when the tab is in an account.
function accountMenuItems(p,t,url){
  if(p.private||!safeWebURL(url))return [];
  const list=ACC.normalizeAccounts(store.accounts);
  if(!list.length)return [];
  const items=[];
  if(t?.accountId)items.push({label:nativeText('accountsMain'),click:()=>newTab(p,url)});
  for(const account of list)if(account.id!==t?.accountId)items.push({label:account.name,click:()=>newTab(p,url,false,account.id)});
  return items;
}
const {harkServices,harkCardReady,toggleHark,harkContents,disposeEvents:disposeHarkEvents}=createHarkController({onPage:(name,fn)=>ipcMain.on(name,fn),getStore:()=>store,getAdblock:()=>adblock,getBrowserVpn:()=>browserVpn,BrowserWindow,WebContentsView,nativeTheme,screen,session,browserUserAgent,newTab,profiles,resizeView,services,setupDownloads,events:internalEvents});
// Do not dispatch app.quit or close the last window before consent and a safe checkpoint.
// Other before-quit listeners start tearing down services even when closing is canceled.
function confirmLastWindowClose(win,retry){
 if(lifecycle.updateLaunchPending)return false;
 const pending=lifecycle.fastDownloadQuitCheckpoint;
 if(pending){if(pending.expired)pending.notify();return false}
 if(![...activeDownloads.values()].some(x=>x.item.fast))return confirmCloseWithDownloads(win,retry);
 const stillLast=()=>!win.isDestroyed()&&profiles.size===1&&!floatingBrowser?.hasIndependentWindows()&&!lifecycle.isQuitting;
 const proceed=()=>{
  if(!stillLast()||lifecycle.fastDownloadQuitCheckpoint)return;
  checkpointFastDownloads(()=>{if(stillLast())retry()});
 };
 if(confirmCloseWithDownloads(win,proceed))proceed();
 return false;
}
// The deadline cancels only the close request. Never abandon an in-flight writer
// or allow a late completion to close a window after the user resumes work.
function checkpointFastDownloads(retry){
 const original=new Set(activeDownloads.values());
 const attempt={expired:false,showing:false,notify(key='downloadsQuitPending'){
   if(this.showing)return;
   this.showing=true;
   void Promise.resolve().then(()=>nativeDialog.showMessageBox({
     type:'warning',title:nativeText('downloadsQuitTitle'),message:nativeText(key),
     buttons:[nativeText('close')],defaultId:0,cancelId:0,noLink:true
   })).catch(()=>console.warn('Download checkpoint notice unavailable.')).finally(()=>{this.showing=false});
 }};
 lifecycle.fastDownloadQuitCheckpoint=attempt;
 const notice=setTimeout(()=>{
   if(lifecycle.fastDownloadQuitCheckpoint!==attempt)return;
   // A verified installer has already started only after the download ingress
   // gate was acquired. Never turn its required exit into a canceled request.
   if(lifecycle.relaunching){attempt.notify('downloadsQuitInstallerPending');return}
   attempt.expired=true;attempt.notify();
 },10000);
 notice.unref?.();
 const settled=ok=>{
   clearTimeout(notice);
   if(lifecycle.fastDownloadQuitCheckpoint!==attempt)return;
   lifecycle.fastDownloadQuitCheckpoint=null;
   if(!ok){attempt.notify('downloadsQuitSaveFailed');return}
   if(attempt.expired||[...activeDownloads.values()].some(x=>!original.has(x)))return;
   retryConfirmedClose(retry);
 };
 void Promise.resolve().then(()=>stopFastDownloads([...original])).then(ok=>settled(ok!==false),error=>{
   console.warn('Fast downloads could not be stopped:',fileErrorCode(error));settled(false);
 });
}
// Taskbar jump list: New window and Private window, and no "Recent" list. Windows fills "Recent" with
const {refreshTaskbarShortcuts,updateJumpList,createWindow,disposeEvents:disposeWindowEvents}=createWindowController(controllerContext('window',{
 session:{getStore:()=>store,session,BOOKMARKS,HOME,SETTINGS,browserUserAgent,errorLog,lifecycle,newTab,profiles,safeWebURL,saveSessionWindows,scheduleSessionSave,events:internalEvents},
 ui:{nativeTheme,BrowserWindow,WebContentsView,app,dialog:nativeDialog,shell,applyShellZoom,confirmCloseWithDownloads:confirmLastWindowClose,hasIndependentWindows:()=>floatingBrowser?.hasIndependentWindows()===true,nativeText,notify,releasePage,resizeView,endFullscreenTransition,setWebsiteFullscreen,showTab,showTabStripMenu,toggleHark,windowTitle,printEscape:p=>printPreview.closeIfOpen({win:p.win,p})},
 services:{getAdblock:()=>adblock,harkServices,services,setupDownloads,releasePrivateDownloads}}));
const {setupBrowserVpn}=createBrowserVpnSetup({getStore:()=>store,persist,persistAccountReset:profile=>!SAFE_MODE&&persistNow({stillCurrent:()=>store===profile&&!Object.prototype.hasOwnProperty.call(profile,'browserVpnAccount')}),safeStorage,BrowserWindow,dialog,shell,app,session,net,profiles,pageOwners,accountSessions,harkContents,floatingContents:()=>floatingBrowser?.contents()||[],nativeText,notify,serviceFetch,onVpnChange:()=>{void dnsPrivacy.refreshVpnPause()}});
// Local timings of each start step (electron/startup/timing.js): <userData>/logs/startup-timing.jsonl, never sent.
const {createStartupTiming,watchFirstStartupPage}=require('./startup/timing.js');
const startupTiming=createStartupTiming({file:path.join(app.getPath('userData'),'logs','startup-timing.jsonl'),version:APPLICATION_VERSION,log:message=>console.log(message),onFinish:()=>stopStartupPageWatch()});
app.once('ready',()=>startupTiming.mark('ready'));
// Record an incomplete start even if a later asynchronous startup gate never settles.
app.once('ready',()=>startupTiming.finishLater());
// Finish after the first normal window is visible, its first page has loaded and startup has released its launches.
const finishStartupTiming=()=>startupTiming.finishWhenMarked(['first-window-shown','first-page-loaded','launches']);
const stopStartupPageWatch=watchFirstStartupPage(app,findPageOwner,()=>{startupTiming.mark('first-page-loaded');finishStartupTiming()});
app.whenReady().then(async()=>{
  if(!SAFE_MODE){
    try{upgradeSnapshot=require('./upgrade-snapshot.js').createUpgradeSnapshot({directory:app.getPath('userData'),version:APPLICATION_VERSION,migration:'profile-protection-v1'})}
    catch(error){console.error('Pre-upgrade recovery point failed:',fileErrorCode(error));dialog.showErrorBox(nativeText('profileRecoveryTitle'),nativeText('profileSnapshotBlocked'));app.quit();return}
  }
  storePath=path.join(app.getPath('userData'),'kinan-data.json');
  // B15: the async safeStorage check (Electron 45) starts now; the VPNs below wait for its answer.
  const encryptionReady=prepareEncryption(safeStorage);
  startupTiming.mark('upgrade-snapshot');
  // Widevine (protected video) installs in the background; it is awaited, capped, just before the first window.
  const widevineReady=require('./widevine.js').waitForWidevine({components:require('electron').components,timeoutMs:5000,log:message=>{console.log(message);errorLog.write('widevine',message)}});
  // Tasks and their desktop reminders were removed: an agent an earlier version registered is retired in the
  // background (the task data stays on disk, unread).
  if(!SAFE_MODE)void require('./legacy-reminder-cleanup.js').retire({userData:app.getPath('userData')}).catch(()=>{});
  // The AI background removal was removed (owner 2026-12-14): its downloaded model is deleted in the background.
  void require('./legacy-bg-model-cleanup.js').retire({userData:app.getPath('userData')}).catch(()=>{});
  await encryptionReady;
  if(!SAFE_MODE)clipRecoveryJournal=require('./orphan-recovery-key.js').openProtectedRecoveryJournal({profileDir:app.getPath('userData'),safeStorage,helperPath:app.isPackaged?path.join(process.resourcesPath,'recovery-key','KINAN Recovery Key.exe'):undefined}).catch(()=>null);
  startupTiming.mark('encryption-ready');
  kinanVpn=createKinanVpnBridge({userDataPath:app.getPath('userData'),resourcesPath:process.resourcesPath,safeStorageModule:safeStorage});
  ({browserTunnel,browserVpn}=setupBrowserVpn());
  // One owner for the VPNs' lifetime (application lifecycle): health checks while running, emergencyStop on quit.
  registerVpn(services,{getBrowserVpn:()=>browserVpn,getBrowserTunnel:()=>browserTunnel,getKinanVpn:()=>kinanVpn});
  if(!SAFE_MODE)void services.start('kinan.vpn');
  startupTiming.mark('vpn');
  let wasRecovered=false;
  try{
    const loaded=await loadProfileStoreAsync(storePath,{safeStorage,sanitize:!SAFE_MODE,
      confirmOlderRecovery:SAFE_MODE?null:async()=>{const answer=await nativeDialog.showMessageBox({
        type:'warning',title:nativeText('profileRecoveryTitle'),message:nativeText('profileRecoveryOlder'),
        detail:nativeText('profileRecoveryOlderDetail'),buttons:[nativeText('cancel'),nativeText('profileRecoveryOlderAccept')],
        defaultId:0,cancelId:0,noLink:true});return answer.response===1}});
    if(loaded.value){
      store={...store,...loaded.value};
      // Keep recovery sources intact. The active history is cleaned in memory before the first window;
      // the ordinary atomic profile writer will persist it when saving the profile.
      if(!SAFE_MODE)store.history=require('./browsing-history.js').sanitizeLoadedHistory(store.history);
    }
    firstRun=loaded.status==='new'&&app.isPackaged; // a brand-new installed profile, never automation runs
    store.accounts=ACC.normalizeAccounts(store.accounts);
    store.accountRoutes=ACC.normalizeRoutes(store.accountRoutes);
    wasRecovered=loaded.status==='recovered';
    profileRecovered=wasRecovered;
    if(wasRecovered)console.warn('KINAN profile restored from a verified .bak; damaged primary preserved until next save.');
  }catch(error){
    if(error.code==='KINAN_PROFILE_RECOVERY_CANCELLED'){app.quit();return}
    console.error('Profile cannot be read safely; no user data was changed:',fileErrorCode(error));
    dialog.showErrorBox(nativeText('profileRecoveryTitle'),
      nativeText('profileRecoveryBlocked')+'\n'+storePath);
    app.quit();
    return;
  }
  profileReady=true;startupTiming.mark('profile'); // from here on the in-memory store is the user's real profile and may be saved
  clipboardManager.syncRecording();
  {const installation=require('./installation-preferences.js');if(app.isPackaged){const choice=installation.readInstallationPreferences();if(choice)store.installationPreferences=choice;}installation.forgetUsageConsent(store);}
  if(!Array.isArray(store.bookmarks))store.bookmarks=[];
  // DownloadItem objects do not survive process restarts. Stored records are
  // terminal history, not active transfers which the UI can resume.
  store.downloads=Array.isArray(store.downloads)?
    store.downloads.map(normalizeFinishedDownload).filter(Boolean).slice(0,200):[];
  if(!Array.isArray(store.bookmarkFolders))store.bookmarkFolders=[];
  if(!Array.isArray(store.apps))store.apps=[];
  store.siteApps=normalizeSiteApps(store.siteApps);
  // A profile saved by 0.9.78 or older (no settingsVersion) whose colors or icon sides this version migrates gets a
  // one-time notice; remembered in the profile (uiPreferences.upgradeNoticeSeen).
  {const raw=store.uiPreferences,layout=raw?.dashboardLayout;
   upgradeNoticeDue=!!raw&&typeof raw==='object'&&raw.upgradeNoticeSeen!==true&&!(layout?.settingsVersion>=2)&&
    (Object.hasOwn(THEME_PREFS.LEGACY_ACCENT,String(layout?.look?.accent))||Object.values(layout?.toolbarSides||{}).some(side=>side==='right'||side==='left'));}
  store.uiPreferences=sanitizeUiPreferences(store.uiPreferences)||null;
  ZOOM.restore(); // the browser's one zoom level, saved in this profile (browser-zoom.js); before the first window
  // Claimed by the first normal window only (once per session). The seen version is read after sanitizing keeps it.
  setupPending=setupDue({packaged:app.isPackaged,safeMode:SAFE_MODE,preview:SETUP_PREVIEW,newProfile:firstRun,mode:SETUP_SHOWS,seen:store.uiPreferences?.setupSeenVersion,version:APPLICATION_VERSION});
  if(typeof store.floatingBrowserEnabled!=='boolean')store.floatingBrowserEnabled=false;
  if(!Array.isArray(store.floatingHistory))store.floatingHistory=[];
  floatingBrowser=createFloatingFeature({services,getStore:()=>store,storeWriter,BrowserWindow,WebContentsView,screen,session,getBrowserVpn:()=>browserVpn,getAdblock:()=>adBlocker,setupDownloads,profiles,createWindow,HOME,events:internalEvents,controls:floatingControls,downloadList,downloadDrag:(contents,id)=>downloadIpc.dragOut(contents,id),notifyAll:()=>{for(const p of profiles.values())notify(p)},getVideoSkipService:()=>videoSkipService,getSiteIconService:()=>siteIconService,sessionFetch,Menu,clipboard,nativeText,userAgent:browserUserAgent,persistSoon,onContentsDisposed:id=>{mediaCatalog.clear(id);blockReport.reset(id)},siteDark:()=>siteDark,
    externalLinks,openTab:openTabFromFloating,pageTools:floatingPageTools,
    openMain:openMainFromFloating,dialog,
    reducedMotion:()=>store.uiPreferences?.dashboardLayout?.reducedMotion===true||require('electron').systemPreferences?.getAnimationSettings?.()?.prefersReducedMotion===true,
    // Floating tabs: an account tab's page runs in that account's session (prepared here once, as for a main-window tab).
    accountSession,
    // The tabs' warning pages (HTTPS-first, certificate, harmful site) for a failed floating page (audit 2026-12-16 #2).
    securityPage:failure=>securityGate.page({...failure,lang:store.language,translate:I18N.t}),
    // The floating bar shows the main toolbar's add-on tools in its order (toolbarItems, saved with the shell's layout).
    getToolbarItems:()=>store.uiPreferences?.dashboardLayout?.toolbarItems,
    // The floating tabs follow the main strip's hover card and tab search settings (no colours: the floating look is its own).
    getTabPreferences:()=>store.uiPreferences?.dashboardLayout||{},
    // The floating windows' corners follow the main browser's corner setting (Customize › Corners), live (floating-corners.js).
    getCorners:()=>THEME_PREFS.saved(store.uiPreferences).look.radius,
    onToolbarItemsChange:fn=>internalEvents.on('theme.changed',({changedKeys}={})=>{if(!changedKeys||changedKeys.includes('uiPreferences'))fn()})});
  // Legacy third-party extension digests are kept in user data for recovery,
  // but no longer restored or executed. Internal add-ons have their own schema.
  store.videoSkip=VIDEO_SKIP.normalize(store.videoSkip);
  store.videoSubtitles=VIDEO_SUBTITLES.normalizeSettings(store.videoSubtitles);
  store.priceWatch=normalizePriceWatch(store.priceWatch);
  store.coupons=normalizeCoupons(store.coupons);
  if(typeof store.adBlockEnabled!=='boolean')store.adBlockEnabled=true;
  if(typeof store.wallpaperFolder!=='string')store.wallpaperFolder='';
  store.clearOnExit=BROWSING_DATA.normalizeExit(store.clearOnExit);
  store.dns=DNS_PRIVACY.normalizeDnsSettings(store.dns);
  // Encrypted DNS: the resolver is configured now that the profile is real, and the VPN state is checked
  // once so a VPN left connected pauses DoH from the start. Not awaited: the first window does not wait
  // on the WARP/Windows VPN status reads.
  void dnsPrivacy.refreshVpnPause().then(()=>dnsPrivacy.apply(),()=>dnsPrivacy.apply());
  if(typeof store.autofillEnabled!=='boolean')store.autofillEnabled=true;
  if(typeof store.autoSavePasswords!=='boolean')store.autoSavePasswords=true;
  store.autofillNeverSites=AUTOFILL.normalizeNeverSites(store.autofillNeverSites);
  // Everything kept with safeStorage is decrypted now, before the first window (the async API; synchronous readers then
  // answer from safe-crypto.js). A blob that cannot be decrypted stays as it is and reads as unreadable, never as empty.
  await SAFE.warm(safeStorage,[store.vault?.method==='safeStorage'&&store.vault.data,store.fieldHistory?.data,store.browserVpnAccount,
    store.kinanVpn?.data,VIDEO_SUBTITLES.normalizeSettings(store.videoSubtitles).secrets]);
  startupTiming.mark('secrets-warmed');
  fieldMemory.reload();
  startupTiming.mark('field-memory-ready');
  // Migrate any legacy/plain vault data into the current encrypted container
  // as soon as the Electron safe-storage service is available.
  if(store.vault&&typeof store.vault==='object'){
    const entries=VAULT.decode(store.vault,safeStorage);
    if(entries.length&&store.vault.method!=='safeStorage'){
      try{const migrated=await VAULT.encode(entries,safeStorage);if(migrated.method==='safeStorage')store.vault=migrated}
      catch(error){console.warn('Vault migration failed:',fileErrorCode(error))}
    }
  }
  if(store.siteIconVersion!==2||!store.siteIcons||typeof store.siteIcons!=='object'||Array.isArray(store.siteIcons)){store.siteIcons={};store.siteIconVersion=2;persist()}
  const iconSession=session.fromPartition('kinan-site-icons');
  siteIconService=createWebsiteIconService(require('electron').nativeImage,store.siteIcons,()=>{
    siteIconRevision++;
    // Save multiple finished icons in one batch to protect typing performance.
    if(siteIconSaveTimer)clearTimeout(siteIconSaveTimer);
    siteIconSaveTimer=setTimeout(()=>{siteIconSaveTimer=null;persistSoon(0)},900);
  },async(url,options)=>{await browserVpn?.applySession(iconSession);return sessionFetch(iconSession,url,{...options,credentials:'omit'})},createIconDecoder(BrowserWindow));
  if(store.language!=='ar'&&store.language!=='en')store.language='ar';
  Menu.setApplicationMenu(null);
  setupDownloads(session.defaultSession);
  store.adBlockAllowedSites=BLOCK_REPORT.normalizeSites(store.adBlockAllowedSites);
  store.translateHintNever=normalizeTranslateNever(store.translateHintNever);
  store.translation=normalizeTranslation(store.translation);
  store.multiDownloadAllowed=[...new Set((Array.isArray(store.multiDownloadAllowed)?store.multiDownloadAllowed:[]).filter(x=>typeof x==='string'&&/^https?:\/\/[^/\s]{1,260}$/.test(x)))].slice(-500);
  startupTiming.mark('profile-prepared');
  adblock=registerAdBlock(services,{
    createEngine:()=>createAdBlocker({cachePath:path.join(app.getPath('userData'),'adblock-hosts.txt'),fetchImpl:serviceFetch,
      pageAllowed:(details,ses)=>blockingOffForPage(details.webContentsId,undefined,ses),onBlocked:blockCounts.recordBlocked,mainFrameGate:details=>securityGate.gate(details)||trackingGate(details),
      pagesBusy:()=>require('electron').webContents.getAllWebContents().some(wc=>!wc.isDestroyed()&&wc.isLoadingMainFrame())}),
    getSettings:()=>({enabled:store.adBlockEnabled!==false}),
    saveSettings:patch=>{const previous=store.adBlockEnabled;store.adBlockEnabled=patch.enabled;if(persist())return true;store.adBlockEnabled=previous;return false},
    getCookieBlocking:()=>store.adBlockCookies,defaultSession:session.defaultSession,onEngine:engine=>{adBlocker=engine}
  });
  // Not awaited: the listener is attached at once and holds early requests while the lists load (ad-blocker.js).
  const adblockReady=services.start('kinan.adblock');
  void adblockReady.then(()=>startupTiming.mark('adblock-ready'),()=>startupTiming.mark('adblock-ready'));
  videoSkipService=registerSponsorBlock(services,{
    fetcher:serviceFetch,getSettings:videoSkipSettings,
    saveSettings:next=>{const previous=store.videoSkip;store.videoSkip=next;if(persist())return true;store.videoSkip=previous;return false},
    findOwner:wc=>findPageOwner(wc)||floatingBrowser?.pageOwner(wc),publish:publishVideoSkip,settingsChanged:publishVideoSkipConfig,
    states:videoSkipStates,channels:videoSkipChannels,
    onContentsDisposed:id=>{for(const key of videoSkipReports)if(key.startsWith(id+':'))videoSkipReports.delete(key)}
  });
  // Optional video processing does not belong to the privacy gate.
  void services.start('kinan.video-skip').then(()=>startupTiming.mark('video-skip'),
    error=>errorLog.write('video-skip-start',fileErrorCode(error)));
  startVideoSubtitles();
  let loginsReady=Promise.resolve();
  if(!SAFE_MODE){
    loginSessions=createLoginSessionStore({session:session.defaultSession,safeStorage,
      file:path.join(app.getPath('userData'),'kinan-login-session.json'),enabled:()=>store.restoreLoginSessions!==false});
    // Every account's session is made now, before any window; its saved sign-ins and the main session's are restored
    // in parallel, and website pages wait for all of them (pageGate). The window itself does not wait.
    const accountStores=ACC.normalizeAccounts(store.accounts).map(account=>(accountSession(account.id),accountLogins.get(account.id))).filter(Boolean);
    loginsReady=restoreLoginsAtMost(signal=>Promise.all([loginSessions,...accountStores].map(item=>item.restore({signal}))));
  }
  void loginsReady.then(()=>startupTiming.mark('logins-restored'),()=>startupTiming.mark('logins-restored'));
  void widevineReady.then(()=>startupTiming.mark('widevine'));
  pageGate.open(Promise.all([loginsReady,waitAtMost(adblockReady,ADBLOCK.EARLY_HOLD_MS),widevineReady])).then(()=>startupTiming.mark('pages-released'));
  // Safe mode keeps its order: everything above is ready before its window opens.
  if(SAFE_MODE)await pageGate.wait();
  // Safe mode never replays a saved session: a crash in one restored page must not repeat on every start,
  // and the new empty window must not replace the good saved session.
  const previous=!SAFE_MODE&&(store.startupMode==='restore'||!store.startupMode)?
    (Array.isArray(store.sessionWindows)?store.sessionWindows.slice(0,5):[]):[];
  const valid=previous.filter(w=>w&&Array.isArray(w.tabs)&&w.tabs.length);
  // A link or a file KINAN was started with opens in the first window, instead of the saved session (as a link did before).
  const coldSiteAppId=SAFE_MODE?'':parseSiteAppArg(process.argv);
  const coldTargets=launchTargetsOf(process.argv,process.cwd());
  if(coldSiteAppId||process.argv.includes('--kinan-floating-window')){lifecycle.sessionReady=true;deferredSession=valid.length?valid:null}
  else if(coldTargets.length){
    lifecycle.sessionReady=true;
    const {editors,rest}=splitEditorTargets(coldTargets);
    const first=rest.length?createWindow(false,rest[0],null,null,{moreTabs:rest.slice(1)}):createWindow(false,HOME);
    if(editors.length)void openInEditors(first,editors);
  }
  else if(valid.length){
    lifecycle.remainingRestores=valid.length;
    for(const windowState of valid)createWindow(false,HOME,windowState,null,{startupRestore:true});
  }else{
    lifecycle.sessionReady=true;createWindow(false,store.startupMode==='google'?searchHome():HOME);
  }
  startupTiming.mark('first-window');
  {const first=[...profiles.values()][0]?.win;if(first&&!first.isDestroyed()){
    const shown=()=>{startupTiming.mark('first-window-shown');finishStartupTiming()};
    if(first.isVisible())shown();else first.once('show',shown);
  }}
  // Started from the jump list's "Private window": the saved session opens as usual, plus a private window.
  if(process.argv.includes('--kinan-private-window'))createWindow(true,HOME);
  updateJumpList();
  refreshTaskbarShortcuts();
  app.on('before-quit',event=>{
    // Safe mode writes nothing: no session, no profile flush, no sign-in checkpoint. Only the optional
    // services that were registered (and never started) are disposed before the process leaves.
    if(SAFE_MODE){
      if(lifecycle.storageFlushedForQuit)return;
      event.preventDefault();
      if(lifecycle.isQuitting)return;
      disposeHarkEvents();disposeWindowEvents();
      lifecycle.isQuitting=true;
      // Safe mode has no profile, session or sign-in writes to wait for. A
      // stuck optional disposer must not keep this read-only session open.
      let continued=false;
      const finish=()=>{
        if(continued)return;
        continued=true;clearTimeout(timeout);
        lifecycle.storageFlushedForQuit=true;
        app.quit();
      };
      const timeout=setTimeout(()=>{console.warn('Safe-mode optional service disposal timed out.');finish()},QUIT_FLUSH_MS);
      void Promise.resolve().then(()=>services.disposeAll())
        .catch(error=>console.warn('Safe-mode service disposal failed:',fileErrorCode(error)))
        .finally(finish);
      return;
    }
    if(lifecycle.updateLaunchPending){event.preventDefault();return}
    const pending=lifecycle.fastDownloadQuitCheckpoint;
    if(pending){event.preventDefault();if(pending.expired)pending.notify();return}
    if(!lifecycle.isQuitting&&!confirmCloseWithDownloads(BrowserWindow.getFocusedWindow(),()=>app.quit())){event.preventDefault();return}
    if([...activeDownloads.values()].some(x=>x.item.fast)){
      event.preventDefault();checkpointFastDownloads(()=>app.quit());return;
    }
    if(!lifecycle.isQuitting){keepUnfinishedDownloads();if(lifecycle.sessionReady)saveSessionWindows()}
    // The quit is decided here (the downloads confirmation and the fast-download checkpoint above can
    // still cancel or defer it): only now may "clear on close" wipe the clipboard history.
    if(!lifecycle.isQuitting)clipboardManager.clearForQuit();
    // "Clear on exit": what the person ticked is cleared once, before the profile is written for the last time.
    // A restart to install an update is not the person closing KINAN, so it keeps everything (like Chrome's relaunch).
    const exitTypes=lifecycle.relaunching?[]:BROWSING_DATA.exitTypes(store.clearOnExit);
    if(exitTypes.length&&!lifecycle.exitClearing){
      BROWSING_DATA.clearStore(store,exitTypes,0);
      // Not read from the open windows: closing the last one removes it before this runs. Normal windows all use the default session.
      const normal={private:false,networkSession:session.defaultSession};
      lifecycle.exitClearing=Promise.all([exitTypes.includes('cache')?clearCacheFor(normal):null,exitTypes.includes('cookies')?clearCookiesFor(normal):null])
        .catch(error=>console.warn('Clear on exit failed:',fileErrorCode(error)));
    }
    if(services.has('kinan.vpn'))void services.emergencyStop('kinan.vpn');else{kinanVpn?.close();void browserTunnel?.stop().catch(error=>console.warn('VPN tunnel stop failed:',fileErrorCode(error)))}
    if(!lifecycle.storageFlushedForQuit){
      void flushPersist(); // waiting background changes reach the disk now, even if the hard exit below has to cut quitting short
      event.preventDefault();
      if(lifecycle.isQuitting)return;
      disposeHarkEvents();disposeWindowEvents();
      lifecycle.isQuitting=true;
      // A sign-in flush that never settles must not keep KINAN running without a window (the installer then
      // cannot replace its files): after 3 s quitting goes on, and after 8 s the process ends regardless.
      let quitContinued=false;
      const continueQuit=()=>{
        if(quitContinued)return;
        quitContinued=true;clearTimeout(flushWatchdog);lifecycle.storageFlushedForQuit=true;app.quit();
      };
      const flushWatchdog=setTimeout(()=>{if(!quitContinued){console.warn('Quit flush took too long; quitting anyway.');continueQuit()}},QUIT_FLUSH_MS);
      flushWatchdog.unref?.();
      setTimeout(()=>app.exit(0),QUIT_HARD_MS).unref?.();
      // One failed writer must not cut short the time still available to the other writers.
      const jobs=[
        ['services',()=>services.disposeAll()],
        ['shell-preferences',async()=>{
          const shellUrl=require('node:url').pathToFileURL(path.join(__dirname,'../ui/index.html')).href;
          const eligible=[];
          for(const p of profiles.values()){
            if(p.private||p.popupWindow||p.win.isDestroyed())continue;
            const wc=p.ui?.webContents;
            if(wc&&!wc.isDestroyed()&&wc===p.win.webContents&&wc.getURL()===shellUrl&&wc.mainFrame.url===shellUrl)eligible.push({p,wc});
            if(eligible.length>=10)break;
          }
          const snapshots=[];
          await waitAtMost(Promise.allSettled(eligible.map(async({p,wc})=>{
            const layout=await wc.executeJavaScript('typeof uiPreferencesRestored === "boolean" && uiPreferencesRestored && typeof layoutPreferences === "function" ? layoutPreferences() : null');
            if(layout)snapshots.push({p,wc,layout});
          })),250);
          for(const {p,wc,layout} of snapshots){
            if(!p.win.isDestroyed()&&profiles.get(p.win.id)===p&&!wc.isDestroyed()&&wc===p.ui.webContents&&wc.getURL()===shellUrl&&wc.mainFrame.url===shellUrl)
              settingsIpc.saveUiPreferences(p,layout);
          }
          await flushPersist();
        }],
        ['fields',async()=>{await fieldMemory.flush();await flushPersist()}],
        ['vault',async()=>{await vaultQueue;await flushPersist()}],
        ['sign-ins',async()=>{
          await lifecycle.exitClearing;
          const sessions=[loginSessions,...accountLogins.values()];
          const results=await Promise.allSettled(sessions.map(item=>Promise.resolve().then(()=>item.flush())));
          if(results.some(result=>result.status==='rejected'))throw Error('sign-in checkpoint incomplete');
        }]
      ];
      void Promise.allSettled(jobs.map(([,job])=>Promise.resolve().then(job))).then(results=>{
        const failed=results.flatMap((result,i)=>result.status==='rejected'?[jobs[i][0]]:[]);
        if(failed.length)console.warn('Quit flush incomplete:',failed.join(', '));
      }).finally(continueQuit);
    }
    if(lifecycle.sessionSaveTimer){clearTimeout(lifecycle.sessionSaveTimer);lifecycle.sessionSaveTimer=null}
    if(lifecycle.sessionReady)saveSessionWindows();
    lifecycle.isQuitting=true;
    if(siteIconSaveTimer){clearTimeout(siteIconSaveTimer);siteIconSaveTimer=null;void persistNow()}
    blockCounts.flushPending();
    void fieldMemory.flush();
    void flushPersist();
  });
  // Start the encrypted checkpoint at the earlier Windows shutdown query. Do not veto shutdown:
  // Windows can end the process before an asynchronous writer completes; the previous checkpoint remains usable.
  let sessionEndCheckpoint=null,sessionEnded=false;
  const prepareSessionEnd=()=>{
    if(SAFE_MODE||sessionEndCheckpoint)return;
    const deadline=performance.now()+QUIT_FLUSH_MS;
    try{if(lifecycle.sessionReady)saveSessionWindows()}catch(error){errorLog.write("session-end","tabs",fileErrorCode(error))}
    if(siteIconSaveTimer){clearTimeout(siteIconSaveTimer);siteIconSaveTimer=null}
    try{blockCounts.flushPending()}catch(error){errorLog.write("session-end","counts",fileErrorCode(error))}
    const checkpoint=persistNow({stillCurrent:()=>performance.now()<deadline});
    sessionEndCheckpoint=checkpoint;
    // A shutdown cancelled elsewhere must not permanently latch this preparation.
    const completed=saved=>{
      if(!sessionEnded&&sessionEndCheckpoint===checkpoint){
        sessionEndCheckpoint=null;
        // Windows cancelled the shutdown elsewhere. A missed deadline cancelled the pending
        // debounce, so retry its unsaved changes normally without extending the shutdown budget.
        if(saved===false)persistSoon(300);
      }
    };
    void Promise.resolve(checkpoint).then(completed,()=>completed(false));
  };
  const finishSessionEnd=()=>{
    if(SAFE_MODE||sessionEnded)return;
    sessionEnded=true;prepareSessionEnd();
    try{void session.defaultSession.cookies.flushStore().catch(()=>{});void loginSessions.flush().catch(()=>{});for(const item of accountLogins.values())void item.flush().catch(()=>{})}catch(error){errorLog.write("session-end","flush",fileErrorCode(error))}
  };
  const registerSessionEnd=win=>{win.on("query-session-end",prepareSessionEnd);win.on("session-end",finishSessionEnd)};
  for(const win of BrowserWindow.getAllWindows())registerSessionEnd(win);
  app.on("browser-window-created",(_event,win)=>registerSessionEnd(win));
  // The floating browser's pages and launches that arrived while starting wait for the page gate too.
  await pageGate.wait();
  if(!SAFE_MODE&&coldSiteAppId){
    if(!siteApps.open(coldSiteAppId).ok&&!restoreDeferredSession())createWindow(false,HOME);
  }else if(!SAFE_MODE){if(process.argv.includes('--kinan-floating-window'))await floatingBrowser.open();else await floatingBrowser.start();}
  startupTiming.mark('floating');
  // Launches that arrived while starting (a jump-list click right after the first one) run now.
  launchesReady=true;
  launchQueue.drain(handleSecondInstance);
  startupTiming.mark('launches');
  finishStartupTiming();
  if(upgradeNoticeDue&&!SAFE_MODE)showUpgradeNotice();
  if(wasRecovered){
    // Inform the user only after the normal window has become usable.
    setTimeout(()=>dialog.showMessageBox({
      type:'warning',title:nativeText('profileRecoveryTitle'),
      message:nativeText('profileRecoveryRestored'),
      detail:storePath,buttons:[nativeText('close')],noLink:true
    }).catch(error=>console.warn('Recovery notification unavailable:',fileErrorCode(error))),1200);
  }
  // Backfill icons for programs added by older KINAN versions.
  refreshMissingAppIcons().catch(error=>console.warn('Application icon refresh failed:',fileErrorCode(error)));
}).catch(error=>{
  // A start that fails before the profile is read must not leave a window-less KINAN holding the single-instance
  // lock: the next launch would open a window on an empty profile and save it over the real one and its .bak.
  console.error('KINAN could not start:',fileErrorCode(error));
  if(!profileReady){try{dialog.showErrorBox(nativeText('profileRecoveryTitle'),nativeText('startupFailed')+'\n'+String(error?.message||error))}catch{}app.exit(1)}
});
app.on('window-all-closed',()=>{app.quit();});
// Renderer beforeunload can deliver its last preferences after the first before-quit flush.
// Drain that last checkpoint after all windows have closed, without defeating the hard quit cap.
let finalProfileFlush=false,finalProfileFlushed=false;
app.on('will-quit',event=>{
 if(SAFE_MODE||!profileReady||finalProfileFlushed||(!persistTimer&&!backgroundSave&&!durablePending&&!backgroundFailures))return;
 event.preventDefault();
 if(finalProfileFlush)return;
 finalProfileFlush=true;
 const finish=()=>{if(finalProfileFlushed)return;finalProfileFlushed=true;clearTimeout(timer);app.quit()};
 const timer=setTimeout(finish,QUIT_FLUSH_MS);
 void Promise.resolve().then(()=>flushPersist()).catch(error=>console.warn('Final profile checkpoint failed:',fileErrorCode(error))).finally(finish);
});
// GPU, network and utility processes: Chromium restarts them; the log keeps a trace of why they ended.
const gpuFailed=GPU.createGpuFailureGuard({turnOff:()=>{
  if(!SAFE_MODE)storeWriter.update({apply:s=>{s.hardwareAcceleration=false;s.hardwareAccelerationAutoOff=true},notify:()=>{for(const p of profiles.values())notify(p)}});
}});
// Media errors from web pages (page-preload.js): logged; repeated decode failures with hardware decoding on switch it
// off for the next start.
const mediaDecodeFailed=GPU.createMediaDecodeGuard({turnOff:()=>{
  if(!SAFE_MODE)storeWriter.update({apply:s=>{s.hardwareVideoDecode=false;s.hardwareVideoDecodeAutoOff=true},notify:()=>{for(const p of profiles.values())notify(p)}});
}});
let mediaErrorsLogged=0;
ipcMain.on('kinan:page-media-error',(event,payload)=>{
  // Only the page's top frame reports: an iframe (ad, embed) cannot fill the log or turn hardware decoding off.
  if(!event.senderFrame||event.senderFrame!==event.sender.mainFrame)return;
  const owner=findPageOwner(event.sender)||floatingBrowser?.pageOwner(event.sender);
  if(!owner||!payload||typeof payload!=='object'||!Number.isInteger(payload.code)||payload.code<1||payload.code>4)return;
  const error={code:payload.code,message:String(payload.message||'').slice(0,200)};
  // Keep the message only for the decode guard.
  if(mediaErrorsLogged<50){mediaErrorsLogged++;errorLog.write('media-error',error.code,HARDWARE_VIDEO_DECODE?'hw-decode':'sw-decode')}
  if(HARDWARE_VIDEO_DECODE&&mediaDecodeFailed(error))errorLog.write('hardware-video-decode-off','media-decode-failed-'+GPU.MEDIA_DECODE_FAILURES_BEFORE_OFF+'-times');
});
app.on('child-process-gone',(_event,details)=>{
  if(details?.reason==='clean-exit')return;
  errorLog.write('child-process-gone',details?.type,details?.reason,details?.exitCode);
  if(gpuFailed(details))errorLog.write('hardware-acceleration-off','gpu-process-failed-'+GPU.GPU_FAILURES_BEFORE_OFF+'-times');
});

const fieldMemory=createFieldMemory({getStore:()=>store,persist:()=>!SAFE_MODE&&persistNow(),persistSoon:()=>persistSoon(0),safeStorage});
// window.close() from a tab's page (page-preload.js asks instead of letting Electron destroy the page): Chrome's rule
// (script-close.js) — a window a script opened, or a tab with one history entry, closes like the shell's X; any other
// tab ignores the call and stays (hark.com's «You're signed in» page calls it after every sign-in). Top frame only.
const {mayScriptClose}=require('./script-close.js');
ipcMain.on('kinan:page-close-request',event=>{
 const owner=findPageOwner(event.sender);
 if(event.sender.isDestroyed()||event.senderFrame!==event.sender.mainFrame)return;
 if(!owner){try{event.sender.send('kinan:close-native')}catch{}return}
 let historyLength=Infinity;try{historyLength=event.sender.navigationHistory.length()}catch{}
 if(!mayScriptClose({openedByScript:!!owner.tab.nativePopup,historyLength}))return;
 const {p,tab}=owner;
 setImmediate(()=>{if(!p.win.isDestroyed()&&p.tabs.includes(tab))closeTab(p,tab.id,!tab.nativePopup)});
});
ipcMain.on('kinan:page-share-ended',event=>{const owner=findPageOwner(event.sender)||floatingBrowser?.pageOwner(event.sender);if(owner)screenShare.pageEnded(event.sender)});
// A page printing itself (a site's Print button, a report page that calls window.print on load — now in every frame):
// the same KINAN preview as Ctrl+P and the page menu. An iframe (a receipt, a label, or a hidden script-written one)
// prints the frame's own document: a copy of its HTML without any script, laid out at the same address. A page with no
// tab of its own (a peek, a card) is told to keep the native dialog, and so is everything while the settings say
// «use Windows' print dialog».
ipcMain.on('kinan:page-print-request',(event,payload)=>{
 const owner=findPageOwner(event.sender);
 const fallback=()=>{try{event.sender.send('kinan:print-native')}catch{}};
 if(!owner){fallback();return}
 if(store.windowsPrintDialog){try{event.sender.print({silent:false})}catch{fallback()}return}
 if(event.sender.isDestroyed())return;
 if(payload?.tooLarge===true){fallback();return}
 // a window the page handed over (a written about:blank or srcdoc frame, a popup its opener writes): its own HTML
 if(payload&&typeof payload.html==='string'&&payload.html){
  void (async()=>{
   try{
    const snapshot=await htmlSnapshot(payload.html,/^https?:/i.test(payload.url)?payload.url:payload.base);
    if(!snapshot){fallback();return}
    let title='';try{title=event.sender.getTitle()||''}catch{}
    await openPrintPreview(owner.p,snapshot,{title:(title?title+' — ':'')+nativeText('kxPpFrameTitle'),owns:true});
   }catch(error){console.warn('Print preview written-window snapshot failed:',error?.message||error);fallback()}
  })();
  return;
 }
 const frame=event.senderFrame&&!event.senderFrame.destroyed?event.senderFrame:null;
 if(frame&&frame!==event.sender.mainFrame){
  void (async()=>{
   try{
    const snapshot=await frameSnapshot(frame);
    if(!snapshot){fallback();return}
    let title='';try{title=event.sender.getTitle()||''}catch{}
    const label=nativeText('kxPpFrameTitle');
    await openPrintPreview(owner.p,snapshot,{title:(title?title+' — ':'')+(frame.name||label),owns:true});
   }catch(error){console.warn('Print preview frame snapshot failed:',error?.message||error);fallback()}
  })();
  return;
 }
 if(!event.sender.isDestroyed())void openPrintPreview(owner.p,event.sender);
});
// The frame's own document: its HTML with no script, at the frame's address (so its images and styles resolve), in a
// hidden sandboxed webContents the preview owns and closes with it.
const MAX_PRINT_HTML=1000000,MAX_PRINT_DATA_URL=2000000,PRINT_SNAPSHOT_WAIT=4000;
async function snapshotBefore(task,wait=PRINT_SNAPSHOT_WAIT){
 let timer;
 try{
  return await Promise.race([Promise.resolve().then(task),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),wait)})]);
 }catch{return null}
 finally{clearTimeout(timer)}
}
async function frameSnapshot(frame){
 const html=await snapshotBefore(()=>frame.executeJavaScript(
  '(()=>{const html=document.documentElement.outerHTML;return html.length<='+MAX_PRINT_HTML+'?html:null})()',false));
 if(!html)return null;
 let url='';try{url=String(frame.url||'')}catch{}
 return htmlSnapshot(html,url);
}
async function htmlSnapshot(html,url){
 if(typeof html!=='string'||!html||html.length>MAX_PRINT_HTML)return null;
 let base='';
 try{
  if(typeof url==='string'&&url.length<=4096){
   const u=new URL(url);
   if(u.protocol==='https:'||u.protocol==='http:')base='<base href="'+u.href.replaceAll('&','&amp;').replaceAll('"','&quot;')+'">';
  }
 }catch{}
 const doc=/<!doctype/i.test(html)?html.replace(/<head([^>]*)>/i,m=>m+base):'<!doctype html><html><head><meta charset="utf-8">'+base+'</head><body>'+html+'</body></html>';
 const prefix='data:text/html;charset=utf-8;base64,';
 if(prefix.length+Math.ceil(Buffer.byteLength(doc,'utf8')/3)*4>MAX_PRINT_DATA_URL)return null;
 const data=prefix+Buffer.from(doc,'utf8').toString('base64');
 const {webContents}=require('electron');
 let snapshot,loaded=false;
 try{
  snapshot=webContents.create({sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:false,plugins:true});
  snapshot.setWindowOpenHandler(()=>({action:'deny'}));snapshot.setAudioMuted(true);
  snapshot.on('will-navigate',event=>event.preventDefault());
  loaded=await snapshotBefore(async()=>{await snapshot.loadURL(data);return !snapshot.isDestroyed()});
  return loaded?snapshot:null;
 }catch{return null}
 finally{if(!loaded&&snapshot)try{if(!snapshot.isDestroyed())snapshot.close({waitForBeforeUnload:false})}catch{}}
}
// Link prefetch on hover (feature 100, link-prefetch.js): the page helper reports the pointer resting on a link
// (top frame only); the document is warmed through that tab's own session, so cookies, the ad blocker and the VPN
// proxy routing are exactly the click's. Never in a private window, never for an ad-blocked host or a harmful
// site, and the setting turns it off. Leaving the link cancels the request.
const linkPrefetch=createLinkPrefetch({fetchImpl:sessionFetch});
const linkPrefetchWatched=new WeakSet();
ipcMain.on('kinan:page-link-hover',(event,payload)=>{
 const wc=event.sender;
 if(!wc||wc.isDestroyed()||event.senderFrame!==wc.mainFrame)return;
 if(!payload||typeof payload!=='object'||typeof payload.url!=='string'||payload.url.length>4096)return;
 if(payload.phase==='leave'){linkPrefetch.leave(wc.id,payload.url);return}
 const owner=findPageOwner(wc);
 if(!owner||owner.p.private||store.uiPreferences?.linkPrefetchEnabled===false)return;
 if(adBlockOn()&&!blockingOffForPage(wc.id)&&adBlocker?.isBlocked?.(payload.url))return;
 try{if(securityGate.isFlagged(payload.url))return}catch{}
 if(!linkPrefetchWatched.has(wc)){linkPrefetchWatched.add(wc);wc.once('destroyed',()=>linkPrefetch.cancelKey(wc.id))}
 linkPrefetch.hover(wc.id,wc.session,payload.url,
  {currentUrl:wc.getURL(),download:payload.download===true,type:String(payload.type||'').slice(0,80)});
});
registerPageChannelsIpc({isDark:()=>nativeTheme.shouldUseDarkColors,getQuickPeek:()=>quickPeek,floatingPeek:(wc,url)=>floatingBrowser?.peek(wc,url)===true,permissionState,onPage:(name,fn)=>ipcMain.on(name,fn),setWebsiteFullscreen,getStore:()=>store,getAdBlocker:()=>adBlocker,adBlockOn,blockingOffForPage,fieldMemory,findPageOwner,findBrowserPageOwner:wc=>findPageOwner(wc)||floatingBrowser?.pageOwner(wc),matchingVault,nativeText,safeWebURL,saveVault,securityFlagged:url=>securityGate.isFlagged(url),showPageContextMenu,vaultEntries});
// Private-window policy for every channel (channel-policy.js): a 'deny' channel never runs for a private window.
// Quick Peek «نظرة سريعة» (quick-peek.js): a link in a card over the page.
const {createQuickPeek}=require('./quick-peek.js');
const quickPeek=createQuickPeek({WebContentsView,liveContents,applyContents:wc=>browserVpn?.applyContents(wc),newTab:(...a)=>newTab(...a),showTab,resizeView,notify,rememberHistory,getStore:()=>store,safeWebURL,showContextMenu:(...a)=>showPageContextMenu(...a),
 siteDark:()=>siteDark,
 iconFor:(p,wc,page,source)=>{const service=siteIconService;if(!service||wc.isDestroyed())return '';const fetcher=(url,options)=>sessionFetch(wc.session,url,{...options,credentials:'include'});
  return (p.private?Promise.resolve(''):service.remember(page,source,fetcher)).then(data=>data||service.download(source,fetcher,true)).catch(()=>'')}});
const handle=guardChannels((name,fn)=>ipcMain.handle('kinan:'+name,(e,...args)=>{if(!fromTopFrame(e))throw Error('untrusted-frame');return fn(floatingSender(floatingBrowser,name,e)||findProfile(e.sender),...args)}),{mode:'enforce'});
handle('quick-peek-action',(p,name,value)=>quickPeek.action(p,String(name||''),value===true));
// PDF editor channels: the editor page of a PDF tab is answered for that tab only ({editor,p,private}); the shell as
// for every channel. Both go through the private-window policy (channel-policy.js).
{
  const pdfHandle=PDF_EDITOR.pdfChannelHandle({ipcMain,guardChannels,editorOf:sender=>pdfEditor?.editorOf(sender)||null,findProfile});
  require('./pdf/pdf-editor-ipc.js').registerPdfEditorIpc({handle:pdfHandle,getPdfEditor,newTab:(...a)=>newTab(...a),notify});
}
registerFloatingBrowserIpc({handle,getFeature:()=>floatingBrowser});
registerAutofillIpc({handle,getStore:()=>store,notify,persist,profiles,saveVault,vaultEntries});
handle('field-history-sites',p=>FIELD_HISTORY.summary(fieldMemory.memory));
handle('field-history-clear',async(p,site)=>{
  if(!fieldMemory.readable)return false;
  const next=site==null?{}:typeof site==='string'?FIELD_HISTORY.clearSite(fieldMemory.memory,site):null;
  if(!next)return false;
  const previous=fieldMemory.memory;fieldMemory.memory=next;
  if(await fieldMemory.save(true))return true;
  fieldMemory.memory=previous;return false;
});
handle('state',p=>state(p));
registerVaultIpc({handle,vaultEntries,saveVault,profiles,notify,nativeText,dialog,clipboard});
registerChromeImportIpc({handle,getStore:()=>store,notify,persist:persistNow,profiles,getFileIcon:(file,options)=>app.getFileIcon(file,options)});
registerBrowsingDataIpc({handle,getStore:()=>store,storeWriter,clearCacheFor,clearCookiesFor,notify,profiles,
  renewRecovery:async(p,owner)=>{
    const generation=saveSequence;
    const current=()=>profileReady&&!SAFE_MODE&&store===owner&&!p.win.isDestroyed()&&
      !backgroundSave&&!durablePending&&generation===saveSequence&&!store.history?.length&&!store.floatingHistory?.length;
    return require('./history-recovery.js').renewHistoryRecovery({file:storePath,safeStorage,current,
      confirm:async count=>{
        const answer=await dialog.showMessageBox(p.win,{type:'warning',title:nativeText('appName'),
          message:nativeText('historyRecoveryConfirm').replace('{n}',String(count)),detail:nativeText('historyRecoveryScope'),
          buttons:[nativeText('cancel'),nativeText('historyRecoveryRemove')],defaultId:0,cancelId:0,noLink:true});
        return answer.response===1;
      }});
  },
  canWrite:()=>profileReady&&!SAFE_MODE,
  persist:current=>!SAFE_MODE&&persistNow({stillCurrent:()=>store===current})
});
registerAccountsIpc({handle,getStore:()=>store,storeWriter,persistSoon,notifyLive:()=>{for(const profile of profiles.values())if(!profile.win.isDestroyed())notify(profile)},windows:()=>profiles.values(),closeTab,accountSession,accountSessions,accountLogins});
registerAccountTabsIpc({handle,getStore:()=>store,searchHome,HOME,addAccountToTab,closeSiteGroup,closeTab,detachSiteTab,nativeText,newTab,popupNativeMenu,safeWebURL,popupThemedMenu});
registerCookiesIpc({handle:floatingControls.wrap(handle),getStore:()=>store,persist,accountSession,accountLogins,getLoginSessions:()=>loginSessions,safeWebURL});
const settingsIpc=registerSettingsIpc({handle,getStore:()=>store,storeWriter,getLoginSessions:()=>loginSessions,accountLogins,applyShellZoom,notify,profiles,runCommand,claimSetup:()=>{if(!setupPending)return false;setupPending=false;return true},version:APPLICATION_VERSION});
registerThemePackIpc({handle,dialog,app,fs,path,nativeText});
// "Interface size" scales the whole shell. The page views are placed from the shell's own measurements
// (resizeView reads the shell's zoom factor), so zooming the shell moves them with it, in the same turn. The shell's factor is that size
// times the browser's one zoom level, shared with every tab and the Hark panel (browser-zoom.js).
ZOOM.configure({profiles,getStore:()=>store,persist,relayout:p=>resizeView(p)});
function applyShellZoom(p,scale){ZOOM.applyShell(p,scale)}
handle('group-action',(p,id,action)=>{
  const group=p.groups.find(g=>g.id===id);if(!group)return false;
  if(action==='ungroup'){for(const tab of p.tabs)if(tab.groupId===id)tab.groupId=null;notify(p);return true}
  if(action==='close'){
    const members=p.tabs.filter(t=>t.groupId===id).map(t=>({url:t.url,accountId:t.accountId||null}));
    if(!p.private){p.closedTabs.unshift({members,group:{...group}});p.closedTabs=p.closedTabs.slice(0,20)}
    for(const tab of [...p.tabs])if(tab.groupId===id)closeTab(p,tab.id,false);return true;
  }
  // Chrome's group menu: a new tab inside the group, the whole group in a window of its own, and delete (close without keeping it).
  if(action==='new-tab'){
    const last=[...p.tabs].reverse().find(t=>t.groupId===id);
    newTab(p,store.newTabMode==='kinan'?HOME:searchHome());const item=p.tabs.pop();item.groupId=id;group.collapsed=false;
    p.tabs.splice(last?p.tabs.indexOf(last)+1:p.tabs.length,0,item);showTab(p);return true;
  }
  if(action==='window'){
    const members=p.tabs.filter(t=>t.groupId===id);if(!members.length)return false;
    return moveToWindow(p,members,null,group);
  }
  if(action==='delete'){for(const tab of [...p.tabs])if(tab.groupId===id)closeTab(p,tab.id,false);p.groups=p.groups.filter(g=>g.id!==id);notify(p);return true}
  return false;
});
const mutateProfile=require("./profile-mutation.js").createProfileMutation({getStore:()=>store,persist:()=>!SAFE_MODE&&persistNow()});
const {sessionUrlAllowed}=registerSessionsNotesIpc({handle,getStore:()=>store,mutate:mutateProfile,notifyAll:()=>{for(const view of profiles.values())notify(view)},safeWebURL,openWindow:(home,restore)=>createWindow(false,home,restore),HOME,BOOKMARKS,SETTINGS,dialog,nativeText,app});
// Site styles channels (site-style-ipc.js): the dialog in the address bar, the settings list, and the picker's two
// page messages. The page layer is the one created above, so a save reaches the open tab without a reload.
registerSiteStyleIpc({handle,onPage:(name,fn)=>ipcMain.on(name,fn),getStore:()=>store,persist,
 notifyAll:()=>{for(const view of profiles.values())notify(view)},findPageOwner,safeWebURL,layer:siteStyleLayer,
 dialog,fs,path,app,nativeText});
// Backup (see backup.js): export to one file; restore only adds what is missing, after confirmation.
const backupValidators={webUrl:url=>!!safeWebURL(url),cleanName:(v,max)=>sanitizeBookmarkName(v,max),
  sessions:list=>SAVED_SESSIONS.normalizeSessions(list,sessionUrlAllowed),notes:NOTES.normalizeNotes,sites:BLOCK_REPORT.normalizeSites,styles:SITE_STYLES.normalizeStyles,
  readerPrefs:READER.normalizePrefs,shortcuts:SHORTCUTS.bindings,canvas:require('./canvas-store.js').normalize};
registerBackupIpc({handle,getStore:()=>store,mutate:mutateProfile,backupValidators,profiles,notify,services,getAdBlocker:()=>adBlocker,nativeText,dialog,app,fs,path,APPLICATION_VERSION,events:internalEvents});
registerPageToolsIpc({handle,getStore:()=>store,pageTranslation,translateHint,translationModels,translateInto,openPacksFolder:()=>{fs.mkdirSync(languagePacks.dir,{recursive:true});return shell.openPath(languagePacks.dir).then(error=>!error,()=>false)},APPLICATION_VERSION,appIconCache,applyReaderPrefs,enterReader,exitReader,persistSoon,refreshMissingAppIcons,
 summarizer:localSummarizer,nativeText,liveContents});
registerAdblockIpc({handle:floatingControls.wrap(handle),getStore:()=>store,storeWriter,notifyAll:()=>{for(const profile of profiles.values())notify(profile)},getAdBlocker:()=>adBlocker,getAdblockService:()=>adblock,getUnsavedBlocked:blockCounts.unsavedBlocked,services,pageOwners,blockReport,adBlockOn,pageUrlOf});
// A KINAN tip that lies over a website is drawn in the window's tip view, not by raising the shell (electron/hint-view.js).
handle('hint-view',(p,data)=>data?hintViews.show(p,data):hintViews.hide(p));
// «الشريط الجانبي» revealed over a website is drawn in the window's side-peek view, never by raising the shell
// (electron/side-peek-view.js: raising and lowering the shell shook the favourites bar on Windows).
handle('side-peek',(p,data)=>data?sidePeekViews.show(p,data):sidePeekViews.hide(p,true));
handle('menu-surface',(p,data)=>data?menuSurfaces.show(p,data):menuSurfaces.hide(p));
handle('show-ui-context-menu',(p,flags)=>showUiContextMenu(p,flags));
// UI audit B3: the row picked in a themed page/address-bar menu (null: closed with none). seq ties it to that menu.
handle('themed-menu-pick',(p,seq,id)=>pickThemedMenu(p,seq,id===null||id===undefined?null:String(id)));
const vpnIpc=registerVpnIpc({handle:floatingControls.wrap(handle),getStore:()=>store,storeWriter,getBrowserTunnel:()=>browserTunnel,getBrowserVpn:()=>browserVpn,getKinanVpn:()=>kinanVpn,dialog,shell,freeWarp,nativeText,notify,persist,profiles,windowsVpn,onVpnChange:()=>{void dnsPrivacy.refreshVpnPause()}});
registerDnsIpc({handle:floatingControls.wrap(handle),getStore:()=>store,storeWriter,dnsPrivacy});
// Only KINAN-signed, built-in add-ons are supported. No CRX/MV3 install path.
const videoSkipSettings=()=>VIDEO_SKIP.normalize(store.videoSkip);
// Arabic subtitles for any video (video-subtitles.js): the site's own captions first, translated on this device, a file
// from the subtitle sites only for a video without captions. Normal windows only: a private window's tabs are never
// handed to the service. Its keys are kept encrypted (safeStorage) and used here only.
const videoSubtitleSecrets=VIDEO_SUBTITLES.createSecretStore({safeStorage,getBlob:()=>VIDEO_SUBTITLES.normalizeSettings(store.videoSubtitles).secrets,
  setBlob:blob=>{const previous=store.videoSubtitles;store.videoSubtitles={...VIDEO_SUBTITLES.normalizeSettings(previous),secrets:blob};if(persist())return true;store.videoSubtitles=previous;return false}});
const saveVideoSubtitles=next=>{const previous=store.videoSubtitles;store.videoSubtitles={...next,secrets:VIDEO_SUBTITLES.normalizeSettings(previous).secrets};if(persist())return true;store.videoSubtitles=previous;return false};
let videoSubtitles=null,videoSubtitlesTimer=null;
const VIDEO_SUBTITLE_LABELS=['vsubTitle','vsubStNative','vsubStNativeTr','vsubStSearching','vsubStProviderAr','vsubStProviderTr','vsubStNotFound','vsubStNotFoundPartial','vsubStUnreachable','vsubStNoKey','vsubStUnidentified','vsubStError','vsubStQuota','vsubStTranslating','vsubNoTranslator','vsubStIdle','vsubSyncVerified','vsubSyncNot','vsubOff','vsubEarlier','vsubLater','vsubTurnOff','vsubTurnOn','vsubSiteToggle'];
function startVideoSubtitles(){
  videoSubtitles=VIDEO_SUBTITLES.createVideoSubtitlesService({getSettings:()=>store.videoSubtitles,saveSettings:saveVideoSubtitles,secrets:videoSubtitleSecrets,
    fetcher:serviceFetch,translator:localTranslator,cacheDir:path.join(app.getPath('userData'),'subtitle-cache'),userAgent:'KINAN Browser v'+APPLICATION_VERSION,
    labels:()=>({__lang:store.language==='en'?'en':'ar',...Object.fromEntries(VIDEO_SUBTITLE_LABELS.map(key=>[key,nativeText(key)]))})});
  // Every 2 s: the normal-window tabs whose media is playing (media-started-playing, or sound); nothing is injected
  // into a page that plays nothing.
  videoSubtitlesTimer=setInterval(()=>{
    if(!VIDEO_SUBTITLES.normalizeSettings(store.videoSubtitles).enabled)return;
    const list=[];
    for(const p of profiles.values()){
      if(p.private||p.win.isDestroyed())continue;
      for(const tab of p.tabs){const wc=liveContents(tab);if(wc&&!wc.isDestroyed()&&(tab.mediaPlaying||wc.isCurrentlyAudible()))list.push(wc)}
    }
    void videoSubtitles.scan(list);
  },2000);
  videoSubtitlesTimer.unref?.();
}
app.on('before-quit',()=>{clearInterval(videoSubtitlesTimer);videoSubtitles?.stop()});
registerVideoSubtitlesIpc({handle,getSettings:()=>store.videoSubtitles,saveSettings:saveVideoSubtitles,secrets:videoSubtitleSecrets,getService:()=>videoSubtitles,liveContents});
registerVideoSkipIpc({handle:floatingControls.wrap(handle),services,videoSkipSettings,liveContents,videoSkipStates,videoSkipChannels,requestVideoSkip,getVideoSkipService:()=>videoSkipService});
function publishVideoSkipConfig(){
  floatingBrowser?.configureVideo();
  for(const owner of profiles.values()){
    for(const tab of owner.tabs){
      const wc=tab.view?.webContents;
      if(wc&&!wc.isDestroyed()&&VIDEO_SKIP.youtubeVideoId(wc.getURL())){
        wc.send('kinan:video-skip-config',{settings:owner.private?VIDEO_SKIP.normalize({enabled:false}):videoSkipSettings(),language:store.language});
      }
    }
    if(!owner.win.isDestroyed()){notify(owner);owner.win.webContents.send('kinan:video-skip-state',{tabId:owner.activeId})}
  }
}
const videoSkipCategoryKeys=['videoSkipSponsor','videoSkipIntro','videoSkipOutro','videoSkipSelfpromo','videoSkipInteraction','videoSkipPreview','videoSkipHook','videoSkipFiller','videoSkipMusic','videoSkipHighlight'];
function publishVideoSkip(wc,entry){
  const owner=findPageOwner(wc)||floatingBrowser?.pageOwner(wc);
  if(!owner||videoSkipStates.get(wc.id)!==entry||VIDEO_SKIP.youtubeVideoId(wc.getURL())!==entry.videoId)return;
  const settings=videoSkipSettings();
  const paused=settings.disabledVideos.includes(entry.videoId),excluded=settings.excludedChannels.includes(videoSkipChannels.get(wc.id));
  const segments=settings.enabled&&!paused&&!excluded?VIDEO_SKIP.visibleSegments(entry.videoId,settings,entry.remote):[];
  wc.send('kinan:video-skip-data',{videoId:entry.videoId,requestToken:entry.requestToken,settings,segments,status:entry.status,
    error:entry.status==='error'?'network':'',paused,excluded,language:store.language,
    labels:Object.fromEntries(VIDEO_SKIP.CATEGORIES.map((category,i)=>[category,nativeText(videoSkipCategoryKeys[i])]))});
  if(!owner.p.win.webContents.isDestroyed())owner.p.win.webContents.send('kinan:video-skip-state',{tabId:owner.tab.id,videoId:entry.videoId,status:entry.status});
}
function requestVideoSkip(wc,payload={}){
  // No automatic third-party segment lookups or shared cache access in private.
  const owner=findPageOwner(wc);
  if(owner?.p?.private){
    if(!wc.isDestroyed())wc.send('kinan:video-skip-config',{settings:VIDEO_SKIP.normalize({enabled:false}),language:store.language});
    return;
  }
  return videoSkipService?.request(wc,payload);
}
const videoSkipReports=new Set();
ipcMain.on('kinan:page-video-request',(event,payload)=>{
  if(!payload||typeof payload!=='object')return;
  void requestVideoSkip(event.sender,payload);
});
ipcMain.on('kinan:page-video-skipped',(event,payload)=>{
  const owner=findPageOwner(event.sender)||floatingBrowser?.pageOwner(event.sender),videoId=VIDEO_SKIP.youtubeVideoId(event.sender.getURL());
  if(!owner||owner.p.private||!videoSkipSettings().enabled||!videoId||payload?.videoId!==videoId)return;
  if(typeof payload.key!=='string'||payload.key.length>128||!Number.isFinite(payload.seconds)||payload.seconds<=0||payload.seconds>3600)return;
  const key=event.sender.id+':'+videoId+':'+payload.key;
  if(videoSkipReports.has(key))return;
  if(videoSkipReports.size>2000)videoSkipReports.clear();
  videoSkipReports.add(key);
  const next=VIDEO_SKIP.normalize(store.videoSkip);
  next.stats.segments=Math.min(100000000,next.stats.segments+1);
  next.stats.seconds=Math.min(1000000000,next.stats.seconds+Math.round(payload.seconds));
  store.videoSkip=next;persistSoon(1200);
});
registerHomeDataIpc({storeWriter,notifyAll:()=>{for(const view of profiles.values())notify(view)},handle,league,weatherService,deviceLocation,prayerSchedule,serviceFetch,uiLanguage:()=>store.language,crestDir:path.join(app.getPath('userData'),'crest-cache')});
registerAppPreferencesIpc({handle,getStore:()=>store,storeWriter,app,dialog,shell,APPLICATION_VERSION,searchHome,HOME,nativeText,newTab,notify,profiles,services});
registerWallpaperFolderIpc({handle,getStore:()=>store,storeWriter,dialog,nativeImage});
registerWallpaperOnlineIpc({handle,serviceFetch,nativeImage});
registerUpdateFeedIpc({handle,app,dialog,profiles,nativeText,fetchImpl:serviceFetch,
  userData:app.getPath('userData'),publicKeyFile:path.join(__dirname,'../assets/update-public-key.pem'),
  currentVersion:APPLICATION_VERSION,safeMode:SAFE_MODE,
  channel:['stable','beta','dev'].includes(process.env.KINAN_UPDATE_CHANNEL)?process.env.KINAN_UPDATE_CHANNEL:'stable',
  getFeedUrl:()=>process.env.KINAN_UPDATE_FEED_URL||store.updateFeedUrl||'',
  allowFile:process.env.KINAN_UPDATE_ALLOW_FILE==='1',allowLocal:process.env.KINAN_UPDATE_ALLOW_LOCAL==='1',
  autoCheck:store.updateAutoCheck!==false&&process.env.KINAN_UPDATE_NO_AUTO!=='1',
  getAutoUpdate:()=>store.uiPreferences?.autoUpdate!==false,NotificationImpl:require('electron').Notification,powerMonitor:require('electron').powerMonitor,
  prepareRelaunch:()=>{
    if(lifecycle.fastDownloadQuitCheckpoint||lifecycle.isQuitting||lifecycle.relaunching||lifecycle.updateLaunchPending||!beginInstallGate()){
      void nativeDialog.showMessageBox({type:'warning',title:nativeText('downloadsQuitTitle'),message:nativeText('downloadsQuitInstallerBlocked'),buttons:[nativeText('close')],defaultId:0,cancelId:0,noLink:true}).catch(()=>{});
      return false;
    }
    lifecycle.updateLaunchPending=true;return true;
  },
  releaseRelaunch:()=>{lifecycle.updateLaunchPending=false;releaseInstallGate()},
  onRelaunch:()=>{lifecycle.updateLaunchPending=false;lifecycle.relaunching=true;flushPersist()}});
registerDiagnosticsIpc({handle,dialog,app,errorLog,services,getStore:()=>store,
  getProfileInfo:()=>({status:profileReady?'ready':'starting',safeMode:SAFE_MODE,recovered:profileRecovered,upgradeSnapshot}),
  version:APPLICATION_VERSION,profiles,nativeText,shell,sessionFetch,
  vpnState:p=>vpnIpc.encryptedState(p,{verify:false})});
const snapLayouts=registerSnapLayoutsIpc({handle,screen,nativeSnap:require('./snap-assist.js').createNativeSnap()});
const {moveToWindow}=registerWindowTabsIpc({handle,getStore:()=>store,searchHome,HOME,activateRelativeTab,closeTab,createWindow,localPage,navigate,newTab,notify,openPrintPreview,reloadWebsiteTab,resizeView,restoreClosedTab,saveWebsitePage,showTab,toggleHark,updateGroup,restoreSnapped:snapLayouts.restoreSnapped});
registerCommandBarIpc({handle,getStore:()=>store,storeWriter,profiles,moveToWindow,newTab,closeTab,showTab,notify});
// Site dark mode (site-dark-ipc.js). A private window reads the shared state; its changes are refused by the channel
// policy before they reach here, and the engine refuses them again on its own.
registerSiteDarkIpc({handle,siteDark});
registerStickyNotesIpc({handle,getStore:()=>store,storeWriter});
const clipboardManager=registerClipboardIpc({handle,clipboard,getStore:()=>store,storeWriter,app,persistNow,safeStorage,profileWritable:()=>profileReady&&!SAFE_MODE,
 getVaultSecrets:()=>vaultEntries(true).flatMap(e=>[e.password,e.cardNumber,e.passportNumber]).filter(s=>typeof s==='string'&&s.length>0),
 isPrivateFocused:win=>profiles.get(win?.id)?.private===true||[...profiles.values()].some(p=>p.private&&p.win&&!p.win.isDestroyed()&&p.win.isFocused())});
registerCanvasIpc({handle,getStore:()=>store,storeWriter,showTab,notify,dialog,app,fs,path,nativeText,newTab,closeTab,getStorePath:()=>storePath,allGroupIds:()=>[...profiles.values()].flatMap(p=>(p.groups||[]).map(g=>g.id))});
// Price compare: store searches go out on the user's connection; a store that refuses plain requests is read in a hidden
// compare window (its own partition, at most two at a time, made on demand and destroyed after).
const priceComparePool=createComparePool({BrowserWindow,session});
const priceWatchFetch=(url,init)=>serviceFetch(url,init);
registerPriceWatchIpc({handle,getStore:()=>store,storeWriter,nativeText,
  fetch:(url,init)=>serviceFetch(url,init),
  readPage:require('./price-watch-page.js').createPageReader({BrowserWindow,extract:PRICE_WATCH_EXTRACT,userAgent:browserUserAgent,
   getSession:async()=>{const ses=session.fromPartition('kinan-price-reader');await browserVpn?.applySession(ses);return ses}}),
  NotificationImpl:require('electron').Notification,
  comparer:createComparer({fetch:priceWatchFetch,page:priceComparePool.page,product:url=>priceComparePool.product(url,PRICE_WATCH_EXTRACT),priceFromHtml}),
  readCompareProduct:url=>priceComparePool.product(url,PRICE_WATCH_EXTRACT),
  // Country and city of the weather card: where the device is (device-location.js).
  place:weatherPlace});
// Discount coupons at checkout (coupons.js): integrated with the price watcher above; the signed code list is
// fetched through the same service fetch (VPN-aware) and verified with the update public key.
registerCouponsIpc({handle,getStore:()=>store,storeWriter,fetch:serviceFetch,
  publicKeyFile:path.join(__dirname,'../assets/update-public-key.pem'),
  getFeedUrl:()=>process.env.KINAN_UPDATE_FEED_URL||store.updateFeedUrl||'',
  sourcesFile:path.join(app.getPath('userData'),'coupon-sources.json')});
registerBookmarkIpc({handle,getStore:()=>store,persist,notifyAll:()=>{for(const profile of profiles.values())notify(profile)},safeWebURL,clipboard,dialog,nativeText,app});
registerAppsIpc({handle,getStore:()=>store,getSiteIconService:()=>siteIconService,dialog,shell,nativeImage,nativeText,notify,persist,profiles,safeWebURL,systemAppIcon});
registerSiteAppsIpc({handle,siteApps,currentSite:p=>currentSiteAppTarget(p)});
const downloadIpc=registerDownloadIpc({handle:floatingControls.wrap(handle),getStore:()=>store,storeWriter,notifyAll:()=>{for(const profile of profiles.values())notify(profile)},activeDownloads,downloadPreview,resumeAvailable,state,openTab:newTab,safeWebURL,shell,nativeImage,app,dialog,nativeText,imageEditorReady:shellReady,isInstallGate,reserveDownloadRetry,isRetryReserved});
registerCaptureIpc({dialog:nativeDialog,handle:floatingControls.wrap(handle),getStore:()=>store,clipboard,ClipboardItem,Blob,webpEncoder:createWebpEncoder({BrowserWindow}),storeWriter,notifyAll:()=>{for(const profile of profiles.values())notify(profile)},app,shell,nativeImage,resizeView,BrowserWindow,closeLabel:()=>nativeText('close')});
const clipRecorder=require('./capture/media-clip-recorder.js').createClipRecorder({BrowserWindow,dialog:nativeDialog,app,nativeText,shell,getRecoveryJournal:async()=>clipRecoveryJournal});
registerMediaPanelIpc({handle,mediaCatalog,saveMedia,mediaSaveRefusal,clipRecorder,sessionFetch,nativeImage,imageDecoder:require('./image-decoder.js').createImageDecoder(BrowserWindow),dialog:nativeDialog,app});
// Dragging a finished download out of a list (download-drag, and the floating downloads window) lives in download-ipc.js.
// A closing window hands over its last interface preferences synchronously (ui/app.js flushUiPreferences), so a
// change made just before closing is in the profile even when the debounced copy had not been sent yet.
ipcMain.on('kinan:ui-preferences-flush',(event,raw)=>{
  let owner=null;try{if(fromTopFrame(event))owner=findProfile(event.sender)}catch{}
  try{event.returnValue=!!owner&&settingsIpc.saveUiPreferences(owner,raw)}catch(error){console.warn('Interface preferences flush failed:',fileErrorCode(error));event.returnValue=false}
});
// History displays only already cached icons; opening it never sends the
// user's browsing history to favicon providers or starts hundreds of fetches.
registerHistoryPermissionsIpc({handle:floatingControls.wrap(handle),getStore:()=>store,storeWriter,safeWebURL,
  notifyAll:()=>{for(const profile of profiles.values())notify(profile)},
  notifySelection:()=>{
    for(const profile of profiles.values()){
      if(profile.private||profile.popupWindow||profile.win.isDestroyed())continue;
      // A selection can be outside the 100 recent visits. Ensure the snapshot
      // still reaches an open history search, without broadcasting deleted URLs.
      profile.historySelectionRevision=(profile.historySelectionRevision||0)+1;
      notify(profile);
    }
  }
});
// Page behavior (page-behavior.js): the global autoplay choice and this site's autoplay/copy choices,
// beside the site permissions in the address-bar popover. A private window saves none of it (channel
// policy refuses first; this refuses again), and a site choice always names the tab in front, never an
// address the shell hands over. The page layer asks synchronously at document start (page-preload.js),
// before the page's own scripts; a page with no tab of its own (a peek, a card) gets only the global
// autoplay choice, and a private tab never reads the saved per-site choices.
handle('page-behavior-set',(p,kind,value)=>{
 if(p.private)return{ok:false,error:'private'};
 let next=null;
 if(kind==='global-autoplay')next=PAGE_BEHAVIOR.setGlobal(pageBehaviorNow(),value);
 else if(kind==='global-copy')next=PAGE_BEHAVIOR.setGlobalCopy(pageBehaviorNow(),value);
 else if(kind==='site-autoplay'||kind==='site-copy'){
  const tab=p.tabs.find(t=>t.id===p.activeId);
  const url=tab?.reader?.url||tab?.url||'';
  if(kind==='site-copy'&&typeof value!=='boolean')next=null;
  else next=PAGE_BEHAVIOR.setSite(pageBehaviorNow(),url,kind==='site-autoplay'?{autoplay:value}:{allowCopy:value});
 }
 if(!next)return{ok:false,error:'invalid'};
 const saved=storeWriter.update({apply:s=>{s.pageBehavior=next},source:'page-behavior-set',
  notify:()=>{for(const profile of profiles.values())notify(profile)}});
 return saved.ok?{ok:true,pageBehavior:{autoplay:next.autoplay,allowCopy:next.allowCopy!==false}}:{ok:false,error:'saveFailed'};
});
ipcMain.on('kinan:page-behavior',event=>{
 const owner=findPageOwner(event.sender)||floatingBrowser?.pageOwner(event.sender);
 if(!owner){event.returnValue={autoplay:pageBehaviorNow().autoplay,allowCopy:pageBehaviorNow().allowCopy!==false};return}
 const url=owner.tab?.reader?.url||owner.tab?.url||event.sender.getURL();
 const resolved=PAGE_BEHAVIOR.resolve(pageBehaviorNow(),url,{private:!!owner.p?.private,normalized:true});
 event.returnValue={autoplay:resolved.autoplay,allowCopy:resolved.allowCopy};
});
async function clearCacheFor(p){await p.networkSession.clearCache();if(!p.private)for(const ses of accountSessions.values())await ses.clearCache();return true}
// Every saved site account has cookies and saved sign-ins of its own, whether or not one of its tabs is open.
async function clearCookiesFor(p){
  const targets=[[p.networkSession,p.private?null:loginSessions]];
  if(!p.private)for(const {id} of ACC.normalizeAccounts(store.accounts)){const ses=accountSession(id);if(ses)targets.push([ses,accountLogins.get(id)])}
  const pending=[];
  for(const [ses,logins] of targets){
    logins?.purge();
    pending.push(ses.clearStorageData({storages:['cookies']}).then(()=>logins?.checkpoint()));
    if(p.private)continue;
    const storages=['indexdb','serviceworkers','cachestorage'];
    // The shell shares the main partition. Preserve its file: localStorage even
    // after the last window closes. Never clear it unfiltered on this partition.
    if(ses===p.networkSession){
      if(ses.clearData)pending.push(ses.clearData({dataTypes:['localStorage'],excludeOrigins:['file:///'],originMatchingMode:'origin-in-all-contexts'}));
    }else storages.push('localstorage');
    pending.push(ses.clearStorageData({storages}));
  }
  // On quit, wait for the other partitions even if one of the operations failed.
  const failed=(await Promise.allSettled(pending)).find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
  return true;
}
