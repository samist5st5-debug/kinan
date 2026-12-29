'use strict';
const {performance}=require('node:perf_hooks');
const {fileErrorCode}=require('./error-log.js');
const {validGroupColor}=require('./group-colors.js');
// Whether a load cycle that is just starting belongs to the page itself (asked at did-start-loading only).
const isMainFrameLoading=wc=>typeof wc.isLoadingMainFrame!=='function'||wc.isLoadingMainFrame();
const {liveStore}=require('./live-store.js');
const {openContext}=require('./controller-contexts.js');
// Tabs controller (building a page view with all its events, saving a page, switching, opening, navigating, closing and restoring tabs, and tab groups), moved out of main.js with the code unchanged.
const ACC=require('./accounts.js');
const HARK=require('./hark-panel.js');
const SHORTCUTS=require('../ui/shortcuts.js');
const {allowPopup,popupBox,webOrigin,documentURLAllowed,siteOf}=require('./popup-policy.js');
const {isFileURL}=require('./launch-targets.js');
const withoutHash=url=>String(url||'').replace(/#.*$/,'');
const {arrange:arrangeGroups}=require('./tab-groups.js');
const {openedTabIndex}=require('./tab-order.js');
const {liveContents,ownsPage}=require('./page-state.js');
const SNAPSHOTS=require('./tab-snapshots.js');
const {rememberWindowIcon}=require('./site-icons.js');
const ZOOM=require('./browser-zoom.js');
const READER=require('./reader-mode.js');
const path = require('node:path');
const LOAD_TIMINGS=require('./load-timings.js');
const {notWeb}=require('./external-links.js');
const {attachHarkVisual}=require('./hark-visual-compatibility.js');

// context: built by controllerContext('tabs',{session,ui,services}) (controller-contexts.js); only the names in its contract can be read.
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createTabsController(context){
 const {getStore,getAdBlocker,getBrowserVpn,pagesReady,getSiteIconService,sessionFetch,WebContentsView,app,dialog,BOOKMARKS,HOME,ROUTE_STATUS,SETTINGS,adBlockOn,applyReaderPrefs,askAboutHungPage,blockCounts,blockReport,blockingOffForPage,browserUserAgent,errorLog,externalLinks,localPage,mediaCatalog,nativeText,notify,pageOwners,parseTarget,releasePage,rememberHistory,rememberSiteFavicon,routeAfterNavigation,routeAndAttach,runCommand,safeWebURL,scheduleReaderCheck,setWebsiteFullscreen,showHttpStatusPage,showNetworkFailure,showPageContextMenu,showRendererFailure,showTab,tabSession,toggleDevTools,toggleHark,updateHistoryTitle,videoSkipChannels,videoSkipStates,siteDark,createWindow,getPdfEditor}=openContext('tabs',context);
 const store=liveStore(getStore);
// A window or tab redirect to a known ad address: the hosts lists plus the popup-only rules (ad-blocker.js).
function popupAdBlocked(url,sourceURL){
  const engine=getAdBlocker();if(!engine)return false;
  try{return typeof engine.isPopupBlocked==='function'?engine.isPopupBlocked(url,sourceURL)===true:engine.isBlocked(url)===true}catch{return false}
}
// Blocked windows and redirects of the page in this tab, for the address bar notice (Allow once / Always allow).
// Kept until the tab shows another document; only the last few addresses, never in a private window's profile.
function noteBlocked(p,t,kind,url){
  if(!t)return;
  const entry=t.blocked||(t.blocked={count:0,items:[]});
  entry.count++;
  if(typeof url==='string'&&/^https?:/i.test(url)&&!entry.items.some(x=>x.url===url&&x.kind===kind)){entry.items.push({kind,url:url.slice(0,2048)});if(entry.items.length>5)entry.items.shift()}
  notify(p);
}
// An iframe (a video player, an embed) failed to load: the page shows a readable note over that frame instead of a
// black box (page-preload.js kinan:page-frame-failed), naming the reason. Frames KINAN itself blocked (ads) and
// navigations the page cancelled say nothing. The note is placed over the page's own iframe that holds the failed
// frame, found through the frame tree when the failure is deeper (a player inside a player).
const FRAME_REASONS={'-105':'frameFailedDns','-137':'frameFailedDns','-102':'frameFailedConnect','-104':'frameFailedConnect','-106':'frameFailedConnect',
 '-109':'frameFailedConnect','-118':'frameFailedConnect','-7':'frameFailedConnect','-101':'frameFailedConnect','-100':'frameFailedConnect','-27':'frameFailedRefused'};
function showFrameFailure(p,t,wc,{code,description,failedUrl,frameProcessId,frameRoutingId}){
  const num=Number(code);
  if(!Number.isFinite(num)||num===-3||num===-20||!/^https?:/i.test(String(failedUrl||''))||t.showingError)return;
  try{if(adBlockOn()&&!blockingOffForPage(wc.id)&&popupAdBlocked(failedUrl,wc.getURL()))return}catch{}
  let frameUrl='';
  try{
   const main=wc.mainFrame,frame=main.framesInSubtree.find(f=>f.processId===frameProcessId&&f.routingId===frameRoutingId);
   let top=frame;while(top?.parent&&top.parent!==main&&top.parent.parent)top=top.parent;
   if(top&&top!==frame&&/^https?:/i.test(String(top.url||'')))frameUrl=top.url;
  }catch{}
  let host='';try{host=new URL(failedUrl).hostname}catch{}
  const reason=FRAME_REASONS[String(num)]||'frameFailedGeneric';
  try{wc.send('kinan:page-frame-failed',{url:failedUrl,frameUrl,title:nativeText('frameFailedTitle'),
   detail:nativeText(reason).replace(/\{(?:host|الموقع)\}/g,host).replace(/\{(?:code|الرمز)\}/g,String(description||num).slice(0,80)),close:nativeText('frameFailedClose')})}catch{}
}
function attachView(p,t,url,nativeGuest=null) {
  // A PDF editor tab (kinan://pdf) gets the editor's own isolated view (pdf-editor.js), never a website view.
  if(!nativeGuest&&getPdfEditor()?.isEditorURL(url)){if(t.view)releasePage(p,t,{force:true});return getPdfEditor().attach(p,t,url)}
  if(t.view&&!liveContents(t))releasePage(p,t);
  if (!t.view) {
    // A Quick Peek handed over as a tab brings its own view (its webContents cannot join a second view).
    const view = nativeGuest?.view || new WebContentsView({ ...(nativeGuest?{webContents:nativeGuest.webContents}:{}),webPreferences: {
      session: tabSession(p,t), sandbox: true, contextIsolation: true, nodeIntegration:false,
      // The page helper also runs (sandboxed, isolated, no Node) in every iframe, only to tell real clicks there:
      // a _blank link or a window.open button inside a cross-origin player works as on the page itself.
      nodeIntegrationInSubFrames:true,
      webviewTag:false, spellcheck:true,
      // Chromium's built-in PDF viewer, so a PDF link opens in the tab instead of downloading.
      plugins:true,
      // As in Chrome: sound that starts by itself needs a click or key on the page first (muted video still plays).
      autoplayPolicy:'document-user-activation-required',
      preload:path.join(__dirname,'page-preload.js')
    }});
    t.view = view;
    view.setBackgroundColor('#ffffffff'); // the transparent shell above must never show the window through a page
    // A tab opened behind the current one is not in the window, so it would load at 0x0 and a responsive site (X) keeps
    // its phone layout once it is shown. Give it the size of the page in front; showTab places it exactly when it comes forward.
    const front=p.tabs.find(x=>x.id===p.activeId&&x!==t&&x.view);if(front){try{view.setBounds(front.view.getBounds())}catch{}}
    const wc = view.webContents;
    attachHarkVisual(view,p.harkPageColours||(p.harkPageColours=new Map()));
    wc.setUserAgent(browserUserAgent);
    if(t.muted)wc.setAudioMuted(true);
    getBrowserVpn()?.applyContents(wc);
    const on=(name,listener)=>wc.on(name,(...args)=>{if(ownsPage(p,t,wc))listener(...args)});
    // Site dark mode follows this page from its first navigation (site-dark.js): an early dark background, then the
    // library only if the site is a light one and the theme or the site's own choice asks for it.
    siteDark()?.attach(wc,{isPrivate:!!p.private});
    pageOwners.set(wc.id,{p,tab:t});
    wc.once('destroyed',()=>{
      pageOwners.delete(wc.id);videoSkipChannels.delete(wc.id);videoSkipStates.delete(wc.id);mediaCatalog.clear(wc.id);blockReport.reset(wc.id);
      // A page destroyed under its tab (window.close() from a frame that bypassed page-preload's guard, a popup's
      // window.close()) closes the tab like the shell's X; KINAN's own release clears t.view first, so it never gets here.
      if(t.view===view&&p.tabs.includes(t)&&!p.win.isDestroyed())closeTab(p,t.id,false);
    });
    on('close',()=>{if(t.nativePopup)closeTab(p,t.id,false)});
    // The «أبرز الجمل» chip of the reader page (reader-mode.js): its link is never loaded; the window runs the summary
    // (ui/app-panels.js summarizeReader, the same as the Aa button). Only a tab in reader mode asks.
    let lastReaderSummaryAt=-Infinity;
    const askReaderSummary=()=>{
      if(!t.reader||!ownsPage(p,t,wc)||p.win.isDestroyed())return;
      const now=performance.now();
      if(now-lastReaderSummaryAt<1000)return;
      lastReaderSummaryAt=now;
      try{p.win.webContents.send('kinan:reader-summary-request',{tabId:t.id})}catch{}
    };
    wc.setWindowOpenHandler(details => {
      if(!ownsPage(p,t,wc))return {action:'deny'};
      const clearOpeningIntent=()=>{t.controlClickAt=0;t.controlClick=null;t.popupIntent=null};
      if(details.url===READER.SUMMARY_URL){askReaderSummary();clearOpeningIntent();return {action:'deny'}}
      const denyOpening=()=>{clearOpeningIntent();return {action:'deny'}};
      // A saved page on the computer is its own source (it has no web origin): its links open the files next to it.
      const popup=details.url,sourceURL=webOrigin(wc.getURL())||isFileURL(wc.getURL())?wc.getURL():t.documentOrigin;
      // window.open('zoommtg:...'): only right after a click, asked for the frame that was clicked.
      if(notWeb(popup)){
        try{externalLinks.request(p,t,popup,sourceURL,{requireClick:true,isMainFrame:t.controlClick?.top!==false,frameUrl:t.controlClick?.frame||''})}
        finally{clearOpeningIntent()}
        return {action:'deny'};
      }
      if(!documentURLAllowed(popup,sourceURL))return denyOpening();
      const blocking=!blockingOffForPage(wc.id,sourceURL)&&adBlockOn();
      const policy=store.sitePermissions?.[webOrigin(sourceURL)]?.popups;
      // Known ad windows: the hosts lists and the lists' popup-only ($popup) rules. A site the person allowed
      // popups on ("Always allow on this site") is trusted with them.
      if(blocking&&policy!=='allow'&&popupAdBlocked(popup,sourceURL)){noteBlocked(p,t,'popup',popup);return denyOpening()}
      const intent=t.popupIntent,controlAt=t.controlClickAt,click=t.controlClick||null;
      clearOpeningIntent();
      if(!allowPopup({policy,blocking,intent,controlAt,click,target:popup,sourceURL})){noteBlocked(p,t,'popup',popup);return{action:'deny'}}
      const linked=!!intent&&Date.now()-intent.at>=0&&Date.now()-intent.at<1500&&intent.url===popup;
      // A window the click opened (Shift+click, a popup with features) is a window of its own; anywhere else a tab.
      const asWindow=details.disposition==='new-window'&&!p.private;
      // The click's permission goes with the new tab: an address for another program that tab is sent to (a redirect)
      // may be asked about although the click was on the page that opened it.
      const credit=child=>{if(child){child.controlClickAt=controlAt;child.controlClick=click}return child};
      // A link click opens its page in the account that can see it (link-routing.js), not in the opener's: the tab is
      // made by KINAN (the page was a plain link, not a window with an opener to keep).
      if(!asWindow&&linked&&intent.route&&!p.private&&!details.postBody&&ACC.normalizeAccounts(store.accounts).length){
        const id=newTab(p,popup,false,t.accountId,{route:true,opener:t,background:details.disposition==='background-tab'});
        credit(p.tabs.find(tab=>tab.id===id));
        return {action:'deny'};
      }
      // Adopt Chromium's actual guest, not a fresh GET to its address. This
      // preserves POST bodies, referrers, window.open's return value and opener.
      return {action:'allow',outlivesOpener:true,
        overrideBrowserWindowOptions:{webPreferences:{session:wc.session,sandbox:true,
          contextIsolation:true,nodeIntegration:false,nodeIntegrationInWorker:false,
          nodeIntegrationInSubFrames:true,webviewTag:false,spellcheck:true,autoplayPolicy:'document-user-activation-required',
          preload:path.join(__dirname,'page-preload.js')}},
        createWindow:options=>{
          const box=asWindow?popupBox(details.features):null;
          const target=asWindow?createWindow(false,null,null,t.accountId,{adopt:true,popup:box}):p;
          const id=newTab(target,popup,false,t.accountId,{nativeGuest:options,popupDocument:asWindow,documentOrigin:webOrigin(sourceURL),openerContentsId:wc.id,
            opener:asWindow?null:t,background:details.disposition==='background-tab'});
          return liveContents(credit(target.tabs.find(tab=>tab.id===id)));
        }};
    });
    const popupDestinationBlocked=dest=>{
      // A popup may start at about:blank (the only document a page can open without a
      // gesture) and then navigate to a blocked ad address. The open-time check alone
      // let that address bypass the blocker; check every later popup navigation too.
      if(!t.nativePopup)return false;
      const sourceURL=webOrigin(wc.getURL())?wc.getURL():t.documentOrigin;
      if(store.sitePermissions?.[webOrigin(sourceURL)]?.popups==='allow')return false;
      return !blockingOffForPage(wc.id,sourceURL)&&adBlockOn()&&popupAdBlocked(dest,sourceURL);
    };
    const scriptRedirectBlocked=(event,dest,sourceURL)=>{
      if(event?.isSameDocument||event?.isMainFrame===false||!/^https?:/i.test(String(dest)))return false;
      if(!adBlockOn()||blockingOffForPage(wc.id,sourceURL)||store.sitePermissions?.[webOrigin(sourceURL)]?.popups==='allow')return false;
      if(siteOf(dest)===siteOf(sourceURL))return false;
      const intent=t.navIntent,age=Date.now()-(intent?.at||0);
      if(intent&&age>=0&&age<3000&&withoutHash(intent.url)===withoutHash(dest))return false;
      return popupAdBlocked(dest,sourceURL);
    };
    // The popup was refused on its way to an ad: a window that never showed a page of its own (still about:blank)
    // is closed instead of being left as an empty tab, and the page that opened it shows the blocked notice.
    const refusePopupDestination=dest=>{
      const opener=p.tabs.find(tab=>tab!==t&&tab.view&&liveContents(tab)&&tab.view.webContents.id===t.openerContentsId);
      noteBlocked(p,opener||t,'popup',dest);
      let shown='';try{shown=wc.getURL()}catch{}
      if(!shown||shown.startsWith('about:blank'))setImmediate(()=>{if(p.tabs.includes(t)&&!p.win.isDestroyed())closeTab(p,t.id,false)});
    };
    on('will-navigate',(event,dest)=>{
      if(dest===READER.SUMMARY_URL){event.preventDefault();askReaderSummary();return}
      const sourceURL=webOrigin(wc.getURL())||isFileURL(wc.getURL())?wc.getURL():t.documentOrigin;
      if(notWeb(dest)){event.preventDefault();externalLinks.request(p,t,dest,sourceURL);return}
      if(!documentURLAllowed(dest,sourceURL)){event.preventDefault();return}
      if(popupDestinationBlocked(dest)){event.preventDefault();refusePopupDestination(dest);return}
      // A tab sent to a known ad or pop-under address by a script (a tab-under, a redirect from a player iframe)
      // without the person clicking a link to that very address stays where it is. Typed addresses, bookmarks and
      // history never pass here (they are not page navigations); a link the person clicked always goes.
      if(scriptRedirectBlocked(event,dest,sourceURL)){event.preventDefault();noteBlocked(p,t,'redirect',dest);return}
      if(t.showingError){
        t.showingError=false;t.loading=true;t.title=nativeText('loading');notify(p);
      }
    });
    // Server redirects do not emit will-navigate; without this a popup could open an
    // allowed address that redirects to a blocked one.
    on('will-redirect',(event,dest)=>{if(popupDestinationBlocked(dest)){event.preventDefault();refusePopupDestination(dest)}});
    // A page with unsaved work (a beforeunload handler) and the person leaves it: Electron cancelled the navigation
    // without a word unless this event is answered, so a link, Back or a typed address just did nothing. Chrome's
    // question instead ("Leave site?" Stay / Leave), drawn as KINAN's own box (UI audit B4): the event must be answered
    // at once, so the tab stays for now and Leave repeats what the person did (the link they clicked, the address,
    // Back/Forward, Reload) with the question already answered. KINAN learns that cause from the link click
    // (t.navIntent, page-preload.js) and from its own calls below; only an unknown cause (a script, a form being sent)
    // still asks in the system's box, which has to block. Both default to Stay, Leave is the red button at the end.
    // An answer belongs to one document and one attempted navigation in this view.
    let leaveDocument=0,approval=null,replaying=false;
    const noteLeaveCause=(target,name,kind)=>{const real=target?.[name];if(typeof real!=='function')return;
      target[name]=function(...args){
        if(!replaying)approval=null;
        t.leaveIntent={kind,name,args,at:Date.now()};
        return real.apply(this,args);
      }};
    for(const name of ['loadURL','reload','reloadIgnoringCache'])noteLeaveCause(wc,name,'contents');
    for(const name of ['goBack','goForward','goToIndex','goToOffset'])noteLeaveCause(wc.navigationHistory,name,'history');
    on('did-navigate',()=>{leaveDocument++;approval=null;t.leaveDocAt=Date.now()});
    const leaveOptions={buttons:[nativeText('leavePageStay'),nativeText('leavePageLeave')],defaultId:0,cancelId:0,noLink:true,
      title:nativeText('leavePageTitle'),message:nativeText('leavePageTitle'),detail:nativeText('leavePageDetail')};
    const leaveAgain=cause=>{
      const token={at:Date.now(),link:t.navIntent};
      approval=token;
      replaying=true;
      const revoke=()=>{if(approval===token)approval=null};
      try{const r=cause.kind==='link'?wc.loadURL(cause.url,{httpReferrer:wc.getURL()}):(cause.kind==='history'?wc.navigationHistory:wc)[cause.name](...cause.args);
        Promise.resolve(r).catch(revoke);
      }catch{revoke()}finally{replaying=false}
    };
    on('will-prevent-unload',event=>{
      if(p.win.isDestroyed())return;
      const token=approval;
      approval=null;
      if(token&&token.link===t.navIntent&&Date.now()-token.at<5000){event.preventDefault();return}
      // A cause counts when it is newer than the page that asks (the address that loaded this page is not one).
      const now=Date.now(),recent=x=>x&&now-x.at<1500&&x.at>(t.leaveDocAt||0)?x:null;
      const cause=[recent(t.navIntent)&&{kind:'link',url:t.navIntent.url,at:t.navIntent.at},recent(t.leaveIntent)].filter(Boolean).sort((a,b)=>b.at-a.at)[0];
      if(t.loading&&!wc.isLoading()){t.loading=false;notify(p)}
      if(cause){
        if(t.leaveAsking)return;t.leaveAsking=true;
        let site='';try{site=new URL(wc.getURL()).host}catch{}
        const documentAtAsk=leaveDocument,linkAtAsk=t.navIntent,intentAtAsk=t.leaveIntent;
        Promise.resolve(dialog.showMessageBox(p.win,{type:'warning',buttons:[nativeText('leavePageStay'),nativeText('leavePageLeave')],defaultId:0,cancelId:0,danger:true,
          noLink:true,site,icon:'exit',title:leaveOptions.title,message:leaveOptions.message,detail:leaveOptions.detail}))
          .then(answer=>{
            if(answer?.response!==1||p.win.isDestroyed()||wc.isDestroyed()||!ownsPage(p,t,wc))return;
            if(documentAtAsk===leaveDocument&&linkAtAsk===t.navIntent&&intentAtAsk===t.leaveIntent)leaveAgain(cause);
          },()=>{})
          .finally(()=>{t.leaveAsking=false});
        return;
      }
      let leave=false;
      try{leave=dialog.showMessageBoxSync(p.win,{type:'warning',buttons:[nativeText('leavePageStay'),nativeText('leavePageLeave')],defaultId:0,cancelId:0,noLink:true,
        title:leaveOptions.title,message:leaveOptions.message,detail:leaveOptions.detail})===1}catch{leave=false}
      if(leave)event.preventDefault();
    });
    on('context-menu',(_event,params)=>{if(Date.now()-(t.mediaContextAt||0)>150)showPageContextMenu(p,t,params)});
    on('enter-html-full-screen',()=>setWebsiteFullscreen(p,true,t.id));
    on('leave-html-full-screen',()=>{if(p.fullscreenTabId===t.id)setWebsiteFullscreen(p,false,t.id)});
    on('render-process-gone',(_event,details)=>{
      t.hangPrompt?.abort();t.hangPrompt=null;
      if(t.expectedRendererExit){t.expectedRendererExit=false;return}
      if(details?.reason==='clean-exit')return;
      errorLog.write('tab-renderer-gone',details?.reason,details?.exitCode,p.private?'[private]':t.url);
      showRendererFailure(p,t,wc,details?.reason);
    });
    on('unresponsive',()=>askAboutHungPage(p,t,wc));
    on('responsive',()=>{t.hangPrompt?.abort();t.hangPrompt=null});
    on('did-fail-load',(_event,code,description,failedUrl,isMainFrame,frameProcessId,frameRoutingId)=>{
      if(isMainFrame!==false)showNetworkFailure(p,t,wc,code,description,failedUrl);
      else showFrameFailure(p,t,wc,{code,description,failedUrl,frameProcessId,frameRoutingId});
    });
    on('did-start-navigation',(_event,_url,_sameDocument,isMainFrame)=>{
      if(isMainFrame&&!_sameDocument)t.autofillOffer?.cancel();
      // An address for another program starts here too, before will-navigate asks about it: keep the click for that question.
      if(isMainFrame===false&&notWeb(_url))t.subframeExternal={href:_url,at:Date.now(),frameUrl:String(_event?.frame?.url||'')};
      if(isMainFrame&&!_sameDocument&&!notWeb(_url)){t.controlClickAt=0;t.controlClick=null;t.popupIntent=null;t.loadStartedAt=Date.now()}
      if(isMainFrame&&!t.showingError){if(!_sameDocument)mediaCatalog.clear(wc.id);t.loading=true;notify(p)}
    });
    // A load cycle only an iframe started (ads, embeds, trackers refreshing) is not the page loading: the tab
    // shows no spinner for it and the bars are not repainted when it ends. Decided once, when the cycle starts;
    // a main-frame navigation during it (did-start-navigation above) still turns loading on and is finished normally.
    on('did-start-loading',()=>{
      if(t.showingError||t.loading)return;
      let mainFrame=true;try{mainFrame=isMainFrameLoading(wc)}catch{}
      if(!mainFrame){t.frameOnlyLoad=true;return}
      t.frameOnlyLoad=false;t.loading=true;notify(p);
    });
    const finishLoading=()=>{
      if(!ownsPage(p,t,wc))return;
      // The end of an iframe-only cycle: nothing on the tab changed. Nothing here re-checks whether the main
      // frame is still loading (see below); the flag was set when the cycle started.
      t.lastStopFrameOnly=!!t.frameOnlyLoad&&!t.loading&&!t.showingError;t.frameOnlyLoad=false;
      if(t.lastStopFrameOnly)return;
      if(t.loading)t.loading=false;
      if(t.loadStartedAt){if(!p.private)LOAD_TIMINGS.record(wc.getURL(),Date.now()-t.loadStartedAt,!t.showingError);t.loadStartedAt=0}
      if(t.showingError){notify(p);return}
      const title=wc.getTitle();
      if(title && t.title===nativeText('loading'))t.title=String(title).slice(0,110);
      if(!t.title || t.title===nativeText('loading')) {
        try{t.title=new URL(t.url).hostname}catch{t.title=nativeText('webPage')}
      }
      updateHistoryTitle(p,t);
      notify(p);
    };
    // Chromium's own loading lifecycle is authoritative. Never keep a tab
    // spinner alive by re-checking isLoadingMainFrame() inside did-stop-loading:
    // that check can still be true during event dispatch and leaves stale UI.
    wc.on('did-finish-load',finishLoading);
    wc.on('did-stop-loading',finishLoading);
    on('did-navigate',(_event,addr,httpResponseCode)=>{
      // Keep the real failed HTTPS/HTTP address while displaying a data: error page.
      // Internal diagnostic markup is not a browsable address or a history entry.
      // A file reached from a web tab (a typed file:/// address, a file opened with KINAN) is a file tab from now on.
      if(!isFileURL(addr)&&!documentURLAllowed(addr,t.documentOrigin||wc.getURL()))return;
      t.url=addr;t.showingError=false;
      if(safeWebURL(addr))t.documentOrigin=webOrigin(addr);else if(isFileURL(addr))t.documentOrigin='';
      const retrying=!!t.route&&ROUTE_STATUS.has(httpResponseCode)&&t.route.order[t.route.index+1]!==undefined;
      if(!retrying)t.historyVisit=rememberHistory(p,addr,wc.getTitle());
      notify(p);setImmediate(()=>{if(ownsPage(p,t,wc))notify(p)});
      routeAfterNavigation(p,t,httpResponseCode);
      // "404 Not Found" from a bare server page: the tab asked for a page and got a line of text. KINAN's own page
      // stands in for it (page-actions checks that the document is really that bare before it replaces anything).
      if(Number.isFinite(httpResponseCode))void showHttpStatusPage(p,t,wc,httpResponseCode,addr);
    });
    // Reader mode: is this page an article (checked after it loads, in an isolated world), and
    // leaving the reader page by any navigation to a website ends reader mode for the tab.
    on('did-start-navigation',(_event,_url,sameDocument,isMainFrame)=>{
      if(!isMainFrame||sameDocument)return;
      t.readerDocument=(t.readerDocument||0)+1;
      if(!t.reader&&t.readerable){t.readerable=false;notify(p)}
    });
    on('did-navigate',(_event,addr)=>{
      // Also retire any work started between navigation start and commit.
      t.readerDocument=(t.readerDocument||0)+1;
      if(t.reader&&safeWebURL(addr)){t.reader=null;t.readerable=false;t.readerCssKey=null;notify(p)}
      // Back/Forward onto the reader page this tab made: reader mode is on again (fresh look settings).
      else if(!t.reader&&t.readerLast&&addr===t.readerLast.dataUrl){t.reader={url:t.readerLast.url};t.readerCssKey=null;notify(p);void applyReaderPrefs()}
    });
    on('did-stop-loading',()=>{if(!t.lastStopFrameOnly)scheduleReaderCheck(p,t,wc)});
    // A new document committed: the block count starts again (a navigation that
    // becomes a download or is canceled leaves the current page's count alone).
    on('did-navigate',()=>{if(p.linkChain?.opener===t.id)p.linkChain=null;t.mediaPlaying=false;blockCounts.resetBlockCount(p,t,wc.id);if(t.blocked){t.blocked=null;notify(p)}});
    // Whether the page's media plays: the subtitle scan (main.js) looks only at such tabs.
    on('media-started-playing',()=>{t.mediaPlaying=true});on('media-paused',()=>{t.mediaPlaying=false});
    // Chrome's speaker on the tab: shown while the page makes sound, and while it is muted.
    on('audio-state-changed',event=>{const audible=!!event?.audible;if(t.audible!==audible){t.audible=audible;notify(p)}});
    on('did-navigate-in-page',(_event,addr,isMainFrame)=>{
      if(isMainFrame&&safeWebURL(addr)){t.url=addr;t.showingError=false;notify(p);setImmediate(()=>{if(ownsPage(p,t,wc))notify(p)})}
    });
    on('page-title-updated',(_event,title)=>{
      if(t.showingError)return;
      if(title && title.trim())t.title=String(title).slice(0,150);
      updateHistoryTitle(p,t);
      notify(p);
    });
    // The icon is read through the tab's own session (private window, account partition) and reaches the shell
    // only as a data: URL, so the shell never loads a site address; a private tab's icon is saved nowhere.
    on('page-favicon-updated',(_event,icons)=>{t.favicon=(icons||[]).find(safeWebURL)||'';rememberSiteFavicon(p,t);const source=t.favicon,service=getSiteIconService();
      if(source&&service){const fetcher=(url,options)=>sessionFetch(wc.session,url,{...options,credentials:'include'});
        void (p.private?Promise.resolve(''):service.remember(t.url,source,fetcher)).then(data=>data||service.download(source,fetcher,true)).catch(()=>'').then(data=>{
          if(data)rememberWindowIcon(p.iconData||(p.iconData=new Map()),source,data)
          if(ownsPage(p,t,wc))notify(p)})}
      notify(p);});
    // Chromium resets the zoom of a document that redirects or changes host;
    // the browser's one zoom level (browser-zoom.js) is applied again once it is ready, and a new or woken page takes it.
    const reapplyZoom=()=>{if(!wc.isDestroyed())ZOOM.applyPage(wc)};
    on('dom-ready',reapplyZoom);on('did-navigate',reapplyZoom);on('did-navigate-in-page',reapplyZoom);
    on('before-input-event',(event,input)=>{
      if(input.type!=='keyDown'||input.isAutoRepeat)return;
      if(HARK.isHarkShortcut(input)){event.preventDefault();toggleHark(p);return}
      // Ctrl+Shift+I always opens the developer tools too; F12 and Ctrl+U are ordinary commands you can rebind.
      if(input.control&&input.shift&&!input.alt&&/^i$/i.test(input.key)){event.preventDefault();toggleDevTools(wc);return}
      if(input.key==='Escape'&&p.websiteFullscreen){
        event.preventDefault();
        void wc.executeJavaScript('document.fullscreenElement ? document.exitFullscreen() : undefined',true).catch(()=>{});
        setWebsiteFullscreen(p,false);return;
      }
      // Esc leaves F11 full screen too, as the floating browser and site apps do (owner 2026-12-12). While a page's own
      // full screen (a video) is on, the branch above leaves only the video; F11 from before it stays for the next Esc.
      // Outside full screen the page keeps Esc for its own dialogs. Auto-repeat is ignored above, so holding Esc works
      // the same as one press and never goes further.
      if(input.key==='Escape'&&!input.control&&!input.alt&&!input.shift&&!input.meta&&p.manualFullscreen&&p.win.isFullScreen()){
        event.preventDefault();p.manualFullscreen=false;p.win.setFullScreen(false);return;
      }
      const command=SHORTCUTS.match(store.shortcuts,input);
      if(command){event.preventDefault();runCommand(p,command,t.id)}
    });
  }
  // Electron owns the first native guest navigation, including its POST body
  // and document-written about:blank. loadURL here would replace that request.
  if(nativeGuest)return;
  t.url=url;t.title=nativeText('loading');t.loading=true;t.showingError=false;t.favicon='';
  const navigation= t.navigationGeneration=(t.navigationGeneration||0)+1;
  const loadingContents=t.view.webContents;
  // A document that committed is on screen: a media file opened directly (.mp4, .webm) commits and plays,
  // yet Electron still rejects loadURL with ERR_FAILED because its media document stops loading without
  // did-finish-load. Only a navigation that never committed gets the failure page from the rejection.
  let committed=false;
  const markCommitted=()=>{committed=true};
  // At start-up the page waits for the gate (page-gate.js: saved sign-ins, ad blocker, Widevine); later it is open.
  Promise.all([getBrowserVpn()?.applySession(loadingContents.session),pagesReady()]).then(()=>{
    if(navigation!==t.navigationGeneration||!ownsPage(p,t,loadingContents))return;
    loadingContents.once('did-navigate',markCommitted);
    return loadingContents.loadURL(url).finally(()=>{if(!loadingContents.isDestroyed())loadingContents.removeListener('did-navigate',markCommitted)});
  }).catch(error=>{
    // did-fail-load handles most network failures, but Electron can reject
    // loadURL without the event on some malformed navigation transitions.
    if(committed||t.showingError||navigation!==t.navigationGeneration||error?.errno===-3||error?.code===-3||error?.code==='ERR_ABORTED'||!ownsPage(p,t,loadingContents))return;
    showNetworkFailure(p,t,loadingContents,error?.errno||error?.code||-2,
      error?.message||'ERR_FAILED',url);
  });
}
async function saveWebsitePage(p,tabId){
  // A Quick Peek's stand-in tab object is passed as is (its page is not one of p.tabs).
  const tab=tabId&&typeof tabId==='object'&&tabId.quickPeek?tabId:p.tabs.find(t=>t.id===tabId);
  if(!liveContents(tab)||!documentURLAllowed(tab.view.webContents.getURL(),tab.documentOrigin||tab.url))return{status:'unavailable'};
  const title=tab.title||tab.view.webContents.getTitle()||'webpage';
  const basename=title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,90)||'webpage';
  try{
    const output=await dialog.showSaveDialog(p.win,{
      title:nativeText('tabSavePage'),
      defaultPath:path.join(app.getPath('downloads'),basename+'.html'),
      filters:[{name:nativeText('tabSaveType'),extensions:['html']}],
      properties:['createDirectory','showOverwriteConfirmation']
    });
    if(output.canceled||!output.filePath)return{status:'cancelled'};
    await tab.view.webContents.savePage(output.filePath,'HTMLComplete');
    return{status:'saved'};
  }catch(error){console.warn('Saving website failed:',fileErrorCode(error));return{status:'failed'}}
}
function activateRelativeTab(p,direction){
  if(p.tabs.length<2)return;
  // Ctrl+Tab passes over the tabs folded inside a collapsed group, as in Chrome (it used to land on a hidden tab).
  const collapsed=new Set((p.groups||[]).filter(g=>g.collapsed).map(g=>g.id));
  const order=p.tabs.filter(tab=>tab.id===p.activeId||!collapsed.has(tab.groupId));if(order.length<2)return;
  const index=order.findIndex(tab=>tab.id===p.activeId);
  const next=(Math.max(0,index)+direction+order.length)%order.length;
  p.activeId=order[next].id;
  showTab(p);
}
function newTab(p,target=HOME,autoHome=false,accountId=null,options={}) {
  const url=options.nativeGuest||options.adopt?target:parseTarget(target);
  if(url===null) throw new Error('Invalid address');
  const t={id:++p.seq,title:nativeText(url===HOME?'home':url===BOOKMARKS?'bookmarkManager':url===SETTINGS?'settings':'newTab'),url,
    favicon:'',loading:false,showingError:false,pinned:false,groupId:null,autoHome:!!autoHome,view:null,
    // A tab opened in the background is never shown: without this stamp tab sleep could never pick it.
    lastActiveAt:Date.now(),
    accountId:!p.private&&ACC.find(store.accounts,accountId)?accountId:null,
    // Stable key for the spatial canvas: kept in the saved session, so a card keeps its place across restarts.
    canvasKey:'k'+(Math.random().toString(16).slice(2,8)+Math.random().toString(16).slice(2,8)).padEnd(12,'0')};
  // A tab a page opened (a link, window.open, «Open … in new tab», Quick Peek) names its opener and goes beside it.
  const opener=options.opener&&p.tabs.includes(options.opener)?options.opener:null;
  if(options.nativeGuest||options.route){t.openerTabId=opener?.id??p.activeId;t.createdAt=Date.now();t.fromLink=true}
  // Quick Peek «Open as tab»: the peek's own webContents becomes this tab's page (quick-peek.js), no new load.
  if(options.adopt){t.openerTabId=opener?.id??p.activeId;t.createdAt=Date.now();t.fromLink=true;t.title=String(options.title||'').slice(0,300)||t.title;t.favicon=options.favicon||'';t.loading=options.adopt.isLoading?.()||false}
  if(options.nativeGuest){t.nativePopup=true;t.popupDocument=!!options.popupDocument;t.documentOrigin=options.documentOrigin;t.openerContentsId=options.openerContentsId;t.loading=true}
  if(opener){
    if(!opener.pinned)t.groupId=opener.groupId||null;
    p.tabs.splice(openedTabIndex(p.tabs,opener,p.linkChain),0,t);
    if(p.linkChain?.opener!==opener.id)p.linkChain={opener:opener.id,ids:[]};
    p.linkChain.ids.push(t.id);
  }else p.tabs.push(t);
  if(!options.background)p.activeId=t.id;
  if(opener)p.linkChain.active=p.activeId;
  // A restored background tab stays asleep (no page view) until it is selected; showTab wakes it then.
  if(options.asleep&&!localPage(url)){
    t.sleeping=true;t.title=String(options.asleep.title||'').slice(0,200)||url.replace(/^https?:\/\/(www\.)?/i,'').split('/')[0];
    t.favicon=options.asleep.favicon||'';
  }else if(!localPage(url)){
    // A link that opens a tab goes to the account that can see it (see routeAndAttach); anything else loads at once.
    if(options.nativeGuest)attachView(p,t,url,options.nativeGuest);
    else if(options.adopt)attachView(p,t,url,{webContents:options.adopt,view:options.adoptView||null});
    else if(options.route&&!p.private&&safeWebURL(url)&&ACC.normalizeAccounts(store.accounts).length){t.loading=true;t.title=nativeText('loading');void routeAndAttach(p,t,url,t.accountId||'main')}
    else attachView(p,t,url);
  }
  showTab(p);
  return t.id;
}
function navigate(p,id,target) {
  const t=p.tabs.find(x=>x.id===id);
  if(!t)return false;
  const url=parseTarget(target);
  if(url===null)return false;
  // The opener goes elsewhere: the next tab it opens starts beside it again (newTab's chain).
  if(p.linkChain?.opener===t.id)p.linkChain=null;
  if(localPage(url)){
    // The shell draws the local page: the website stays above it until that is drawn (view-layout.js whenShellShows).
    releasePage(p,t,{holdFor:p.activeId===t.id?t.id:null});
    t.url=url;t.title=nativeText(url===HOME?'home':url===BOOKMARKS?'bookmarkManager':'settings');t.favicon='';t.loading=false;t.showingError=false;
    showTab(p);return true;
  }
  attachView(p,t,url);showTab(p);return true;
}
function closeTab(p,id,remember=true) {
  const idx=p.tabs.findIndex(t=>t.id===id);if(idx===-1)return;
  // A PDF tab with unsaved changes asks first (Save, close without saving, or keep it open).
  if(p.tabs[idx].pdfEditor&&getPdfEditor()?.confirmClose(p,p.tabs[idx])===false)return;
  const [t]=p.tabs.splice(idx,1);
  // The other pane of a split, when one pane closes.
  const pane=p.split?.ids.includes(id)&&p.tabs.find(x=>p.split.ids.includes(x.id));
  SNAPSHOTS.forget(p,t);
  if(remember&&!p.private){
    p.closedTabs.unshift({id:t.id,url:t.url,accountId:t.accountId||null,title:t.title,index:idx,pinned:!!t.pinned,
      groupId:t.groupId||null,
      group:p.groups.find(g=>g.id===t.groupId)?{...p.groups.find(g=>g.id===t.groupId)}:null,
      site:t.siteGroup?{group:t.siteGroup,origin:t.siteOrigin||'',name:t.siteName||'',favicon:t.siteFavicon||'',mates:p.tabs.filter(x=>x.siteGroup===t.siteGroup).map(x=>x.id)}:null});
    p.closedTabs=p.closedTabs.slice(0,20);
  }
  releasePage(p,t,{force:true});
  // Closing a split's shown pane shows its other pane. Closing one account of a site tile shows that site's next account, else its previous one, as sami asked (2026-11-25).
  if(p.activeId===id){
    const mate=t.siteGroup&&(p.tabs.slice(idx).find(x=>x.siteGroup===t.siteGroup)||p.tabs.slice(0,idx).findLast(x=>x.siteGroup===t.siteGroup));
    // A tab a link opened in front and closed before the person switched away goes back to its opener, as in Chrome.
    const opener=p.linkChain?.active===id&&p.linkChain.ids.includes(id)&&p.tabs.find(x=>x.id===p.linkChain.opener);
    p.activeId=(pane||mate||opener||p.tabs[Math.min(idx,p.tabs.length-1)]||{}).id;
  }
  if(p.linkChain&&(p.linkChain.opener===id||p.linkChain.ids.includes(id)))p.linkChain=null;
  p.groups=p.groups.filter(g=>p.tabs.some(tab=>tab.groupId===g.id));
  // A popup window (window.open with features) ends with its last tab (window.close()), as in Chrome.
  if(!p.tabs.length&&p.popupWindow&&!p.win.isDestroyed())setImmediate(()=>{if(!p.win.isDestroyed()&&!p.tabs.length)p.win.close()});
  else if(!p.tabs.length)newTab(p,HOME,true);else showTab(p);
}
function restoreClosedTab(p){
  if(p.private)return false;
  const closed=p.closedTabs.shift();
  if(!closed)return false;
  // Tabs closed together come back together, each at its old place.
  if(closed.batch){let ok=false;for(const entry of [...closed.batch].sort((a,b)=>a.index-b.index)){p.closedTabs.unshift(entry);ok=restoreClosedTab(p)||ok}return ok}
  if(closed.members){
    const ids=[];
    for(const member of closed.members)ids.push(newTab(p,member.url,false,member.accountId));
    p.groups.push({...closed.group,collapsed:false});
    for(const tab of p.tabs)if(ids.includes(tab.id)){tab.groupId=closed.group.id;tab.pinned=false}
    arrangeGroups(p);showTab(p);return true;
  }

  // Closing the only real tab auto-created Home; replace that placeholder.
  if(p.tabs.length===1 && p.tabs[0].autoHome && !p.tabs[0].pinned){
    const placeholder=p.tabs.pop();
    if(placeholder.view && !placeholder.view.webContents.isDestroyed()){
      try{p.win.contentView.removeChildView(placeholder.view)}catch{}
      placeholder.view.webContents.close();
    }
  }
  const id=newTab(p,closed.url,false,closed.accountId);
  const tab=p.tabs.pop();
  // The restored tab has a new id: older entries of its site tile must look for that one.
  for(const entry of p.closedTabs)for(const e of entry.batch||[entry])if(e.site)e.site.mates=e.site.mates.map(m=>m===closed.id?id:m);
  tab.pinned=closed.pinned;
  if(closed.group && !p.groups.some(g=>g.id===closed.groupId)){
    p.groups.push({...closed.group,collapsed:false});
  }
  tab.groupId=p.groups.some(g=>g.id===closed.groupId)?closed.groupId:null;
  // An account closed from a site tile goes back into the tile while its other accounts are open (notify's arrange checks the rest).
  const mates=closed.site&&!tab.pinned?p.tabs.filter(x=>closed.site.mates.includes(x.id)&&!x.pinned&&(!x.siteGroup||x.siteGroup===closed.site.group)):[];
  if(mates.length)for(const x of [...mates,tab]){x.siteGroup=closed.site.group;x.siteOrigin=closed.site.origin;x.siteName=closed.site.name;x.siteFavicon=closed.site.favicon}
  const pinned=p.tabs.filter(t=>t.pinned).length;
  const slot=tab.pinned?Math.min(closed.index,pinned):Math.max(closed.index,pinned);
  p.tabs.splice(Math.min(slot,p.tabs.length),0,tab);
  p.activeId=id;showTab(p);
  return true;
}
function updateGroup(p,id,changes){
  const group=p.groups.find(g=>g.id===id);
  if(!group)return false;
  if(Object.hasOwn(changes,'name')){
    const name=String(changes.name||'').trim().slice(0,32);
    group.name=name;
  }
  if(Object.hasOwn(changes,'color') && validGroupColor(changes.color)){
    group.color=changes.color;
  }
  if(Object.hasOwn(changes,'collapsed')){
    group.collapsed=!!changes.collapsed;

  }
  showTab(p);return true;
}
return {attachView,saveWebsitePage,activateRelativeTab,newTab,navigate,closeTab,restoreClosedTab,updateGroup};
}
module.exports={createTabsController};
