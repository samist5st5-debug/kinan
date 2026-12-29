'use strict';
const {isAbortedNavigation}=require('./log-filter.js');
const {liveStore}=require('./live-store.js');
const {fileErrorCode}=require('./error-log.js');
const {followPage,showWhenPainted}=require('./window-backing.js');
// Page actions (the stopped-page and not-responding pages, the network failure page, reloading a tab, saving media, view source, developer tools, recovering a refused forced download, copying page text), moved out of main.js with the code unchanged.
const AUTOFILL=require('./vault/autofill-policy.js');
const {HLSDownload,DASHDownload,DirectDownload,web:mediaWebURL}=require('./media-download.js');
const {JoinedDownload}=require('./mp4-merge.js');
const I18N = require('../ui/i18n.js');
const {liveContents,ownsPage}=require('./page-state.js');
const path = require('node:path');
const {renderNetworkErrorPage,pageLook,HTTP_PAGE_STATUS,safeErrorCode}=require('./network-error-page.js');
const {safeDownloadFilename,cleanPageTitle}=require('./download-state.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createPageActions({getStore,BrowserWindow,app,clipboard,dialog,errorLog,forcedImageDownloads,mediaCatalog,nativeText,navigate,notify,safeWebURL,sessionFetch,trackDownload,securityPage=()=>null,securityBack=()=>'',profiles=new Map(),events=null}){
 const store=liveStore(getStore);
// The failure pages are KINAN's own, so they follow the interface: light or dark as the shell draws it, the chosen
// accent, and the shell's fabric and soft button (the accent leaning toward the colour's first and last points). A private window is dark with no gradient, and high contrast has
// none either. Read per page, because Settings can change while a window is open.
const shellLook=(isPrivate=false)=>{try{const THEME=require('../ui/theme-preferences.js'),systemDark=require('electron').nativeTheme.shouldUseDarkColors;
  const {look}=THEME.saved(store.uiPreferences),dark=isPrivate||THEME.savedMode(store.uiPreferences,systemDark).dark,vars={};
  if(!isPrivate&&!THEME.highContrast(store.uiPreferences)){
   vars['--page']=THEME.pageColor(look,dark);vars['--wash-stops']=THEME.washColors(look,dark).join(',');
   if(look.accentGradient){const points=THEME.uiColors(look).points;vars['--hue-a']=points[0];vars['--hue-b']=points[points.length-1]}
  }
  return {dark,accent:THEME.fixContrast(THEME.colorsOf(look).accent,3,dark?'#404040':'#ffffff'),vars}}catch{return {dark:isPrivate,accent:'',vars:{}}}};
// The failure page each tab's contents were last given, by its exact data: address.
const failurePages=new WeakMap();
const loadFailurePage=(wc,markup,failedTarget=null)=>{
 const address='data:text/html;charset=utf-8,'+encodeURIComponent(markup);failurePages.set(wc,address);
 if(!failedTarget)return wc.loadURL(address);
 // Successful commit still removes the failed previous history entry. A rejected
 // replacement never commits: retire its own once listener instead of retaining it
 // through later retries on the same WebContents. Other listeners are untouched.
 const drop=()=>dropFailedEntry(wc,failedTarget);
 const detach=()=>{try{wc.removeListener('did-navigate',drop)}catch{}};
 wc.once('did-navigate',drop);
 try{return Promise.resolve(wc.loadURL(address)).catch(error=>{detach();throw error})}
 catch(error){detach();throw error}
};

// A page whose renderer process ended (crash, out of memory, killed) or that KINAN reloads after a hang: the tab
// shows KINAN's own "this page stopped" page with a button to load it again, instead of staying blank.
function showRendererFailure(p,t,wc,reason){
  if(!ownsPage(p,t,wc)||!safeWebURL(t.url))return;
  t.showingError=false;t.loading=false;
  const kind=reason==='oom'?'oom':'crash';
  try{
    const look=shellLook(p.private);
    const markup=renderNetworkErrorPage({url:t.url,kind,errorDescription:'ERR_RENDERER_'+String(reason||'gone').toUpperCase().replace(/[^A-Z]/g,'_'),lang:store.language,translate:I18N.t,
      dark:look.dark,accent:look.accent,vars:look.vars,back:securityBack?.(t.url)||''});
    t.showingError=true;t.title=nativeText('pageStoppedTitle');t.favicon='';notify(p);
    loadFailurePage(wc,markup).catch(error=>{if(!isAbortedNavigation(error))console.warn('Stopped-page notice could not be shown:',safeErrorCode(error?.code))});
  }catch(error){console.warn('Stopped-page notice failed:',error.message)}
}
// A page not responding: ask like Chrome, Wait or Reload; the question goes away by itself if the page recovers.
function askAboutHungPage(p,t,wc){
  if(t.hangPrompt||!ownsPage(p,t,wc)||p.win.isDestroyed())return;
  errorLog.write('tab-unresponsive',p.private?'[private]':t.url);
  const prompt=new AbortController();t.hangPrompt=prompt;
  let host='';try{host=new URL(t.url).hostname}catch{}
  dialog.showMessageBox(p.win,{type:'warning',title:nativeText('appName'),message:nativeText('pageHangTitle'),detail:host,
    buttons:[nativeText('pageHangWait'),nativeText('pageHangReload')],defaultId:0,cancelId:0,noLink:true,signal:prompt.signal})
   .then(({response})=>{
     if(t.hangPrompt===prompt)t.hangPrompt=null;
     if(response!==1||!ownsPage(p,t,wc))return;
     t.expectedRendererExit=true; // the reload, not a crash: no "page stopped" notice
     try{wc.forcefullyCrashRenderer()}catch{}
     try{wc.reload()}catch(error){console.warn('Hung page reload failed:',error.message)}
   }).catch(()=>{if(t.hangPrompt===prompt)t.hangPrompt=null});
}
function showNetworkFailure(p,t,wc,code,description,failedUrl){
  const aborted=code===-3||code==='ERR_ABORTED';
  if(!ownsPage(p,t,wc)||t.showingError)return;
  const target=safeWebURL(failedUrl)?failedUrl:t.url;
  if(!safeWebURL(target))return;
  // A harmful site, a certificate, an http-only site or a provider-style block gets its own warning page.
  let security=null;try{security=securityPage({url:failedUrl||target,code,description,lang:store.language,translate:I18N.t,session:wc.session})}catch{}
  // A cancelled navigation is normal (a click that starts a download, a second click): it gets no page, unless the
  // request was cancelled because the site is harmful. Then the tab must not stay on the old page without a word.
  if(aborted&&security?.kind!=='badware')return;
  t.url=target;t.favicon='';t.loading=false;t.showingError=true;
  // The tab names what stands in for the site: a security warning, not the plain "could not open" of a network error.
  let title=nativeText('pageFailed');
  if(security?.kind==='badware'||security?.kind==='cert'){
    let host='';try{host=new URL(failedUrl||target).hostname}catch{}
    if(host)title=I18N.t(store.language,'secTabTitle').replace(/{host}|{الموقع}/g,host);
  }
  t.title=title;
  notify(p);
  try{
    const look=shellLook(p.private);
    const markup=security?.markup||renderNetworkErrorPage({
      url:target,errorCode:code,errorDescription:description,
      lang:store.language,translate:I18N.t,
      dark:look.dark,accent:look.accent,vars:look.vars,back:securityBack?.(target)||''
    });
    if(security?.kind==='http'){try{const shown=new URL(failedUrl||target);shown.protocol='http:';t.url=shown.href}catch{}}
    // loadURL resolves before Chromium has committed the new entry, so the cleanup waits for the
    // navigation itself.
    loadFailurePage(wc,markup,target)
      .catch(error=>{if(!isAbortedNavigation(error))console.warn('Offline error page could not be shown:',safeErrorCode(error?.code))});
  }catch(error){console.warn('Offline error page build failed:',error.message)}
}
// A server that answers "not found", "forbidden" or "busy" with its own bare page: the browser has nothing to add,
// so the tab showed a white line of Times New Roman at the top of the screen. When the document carries no design
// and almost no words, KINAN's page stands in for it with the status, the address and a retry. A page that says the
// same thing in its own words (a shop with "this product is not available", a search box, a logo) is never replaced.
const BARE_PAGE_SCRIPT=`(()=>{try{
 const b=document.body;if(!b)return false;
 const text=(b.innerText||b.textContent||'').replace(/\\s+/g,' ').trim();
 if(!text||text.length>600)return false;
 if(document.querySelector('img,video,iframe,canvas,form,input,textarea,select,svg,table,script,link[rel=\"stylesheet\"]'))return false;
 return b.querySelectorAll('a[href]').length<=2;
}catch{return false}})()`;
async function showHttpStatusPage(p,t,wc,status,address){
  const code=Number(status);
  if(!HTTP_PAGE_STATUS.includes(code)||!ownsPage(p,t,wc)||t.showingError||t.route)return;
  if(!safeWebURL(address)||!safeWebURL(t.url)||t.url!==address)return;
  // did-navigate reports the answer at commit, when the document may not have a body yet: wait for its DOM.
  if(wc.isLoading())await new Promise(resolve=>{const timer=setTimeout(resolve,5000);wc.once('dom-ready',()=>{clearTimeout(timer);resolve()})});
  let bare=false;
  try{bare=await wc.executeJavaScript(BARE_PAGE_SCRIPT,false)===true}catch{return}
  // The person may have gone elsewhere, reloaded or been shown another page while the check ran.
  if(!bare||!ownsPage(p,t,wc)||t.showingError||t.route||t.url!==address)return;
  const look=shellLook(p.private);
  let markup='';
  try{markup=renderNetworkErrorPage({url:address,kind:'http',status:code,lang:store.language,translate:I18N.t,
    dark:look.dark,accent:look.accent,vars:look.vars,back:securityBack?.(address)||''})}catch(error){console.warn('Status page build failed:',error.message);return}
  t.showingError=true;t.loading=false;t.title=nativeText('pageFailed');t.favicon='';notify(p);
  // The real address stays in the tab and in the history: the same address can start working again. The bare page
  // itself leaves the history, so Back goes to where the person came from instead of loading it again.
  loadFailurePage(wc,markup,address)
    .catch(error=>{if(!isAbortedNavigation(error))console.warn('Status page could not be shown:',safeErrorCode(error?.code))});
}
// A site that cannot be reached (no VPN, no network) leaves Chromium's own failed entry in the history,
// and the error page KINAN loads lands on top of it as a second entry. One page the person never saw
// then cost two Back presses, and the first press only reloaded the same failure. The error page stands
// in the failed address's place instead, so Back returns to the page they came from on the first press.
function dropFailedEntry(wc,target){
  if(!wc||wc.isDestroyed())return;
  try{
    const history=wc.navigationHistory,index=history.getActiveIndex()-1;
    if(index<0||history.getEntryAtIndex(index)?.url!==target)return;
    history.removeEntryAtIndex(index);
  }catch(error){console.warn('Failed navigation entry could not be dropped:',error.message)}
}
function reloadWebsiteTab(p,tab){
  if(!tab?.view)return false;
  if(tab.showingError&&safeWebURL(tab.url))navigate(p,tab.id,tab.url);
  else tab.view.webContents.reload();
  return true;
}
// Errors the user can act on get their own words: protected (DRM / encrypted) streams are never saved.
// A live stream (HLS without #EXT-X-ENDLIST, a dynamic DASH manifest) has no end to save: say so (V10).
const mediaErrorKey=error=>error?.message==='media-encrypted'?'mediaSaveDrm':error?.message==='media-live-or-incomplete'?'mediaSaveLive':
 error?.message==='media-clip-unsupported'||error?.message==='mp4-not-fragmented'||error?.message==='mp4-tracks'||error?.message==='mp4-base-offset'?'mediaClipUnsupported':
 error?.message==='media-clip-empty'?'mediaClipEmpty':'mediaSaveFailed';
const tellShell=(p,key,extra)=>{if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-save-error',key,...(extra?[extra]:[]))};
// A video with no file to save (media-panel.js STREAM_BLOB, youTubeMedia): the reason, said instead of a download that
// can only fail; the shell offers «حفظ جزء من الفيديو» with it (owner 2026-12-12, batch B item 3). '' = go on saving.
const {youTubePage,youTubeMedia,STREAM_BLOB}=require('./media-panel.js');
async function mediaSaveRefusal(wc,url){
 url=String(url||'');if(!wc||wc.isDestroyed())return '';
 if(youTubeMedia(url))return 'mediaSaveYoutube';
 if(!url.startsWith('blob:'))return '';
 let stream=false;try{stream=await wc.executeJavaScript(STREAM_BLOB+'('+JSON.stringify(url)+')',true)===true}catch{}
 return stream?(youTubePage(wc.getURL())?'mediaSaveYoutube':'mediaSaveStreamOnly'):'';
}
// HLS and DASH are fetched segment by segment in the main process with the page's session (cookies) and joined
// into one file per track: .ts or fMP4 for HLS, fMP4/WebM for DASH. A separate audio track (HLS audio rendition,
// DASH audio AdaptationSet) in fMP4 is joined into the video file (mp4-merge.js, no re-encoding); otherwise (.ts,
// WebM, or a file that cannot be joined) it is saved next to the video as "<name>.audio.<ext>".
const joinable=(a,b)=>/^(?:mp4|m4a)$/.test(a?.plan?.extension||'')&&/^(?:mp4|m4a)$/.test(b?.plan?.extension||'');
async function saveStream(p,t,wc,url,kind,clip=null){
 const fetchImpl=(address,options)=>sessionFetch(wc.session,address,options),filename=(cleanPageTitle(wc.getTitle())||'KINAN-video')+(clip?'-clip':'');
 const video=kind==='dash'?new DASHDownload({url,fetchImpl,filename,track:'video',clip}):new HLSDownload({url,fetchImpl,filename,clip});
 let audio=null;
 try{await video.prepare()}catch(error){if(kind!=='dash'||error.message!=='media-no-track')throw error;audio=video;audio.track='audio';await audio.prepare()} // audio-only DASH
 if(kind==='dash'&&audio!==video){const second=new DASHDownload({url,fetchImpl,filename,track:'audio',clip});second.tracks=video.tracks;try{await second.prepare();audio=second}catch{}}
 else if(video.audioURL){const second=new HLSDownload({url:video.audioURL,fetchImpl,filename:filename+'.audio',clip});try{await second.prepare();audio=second}catch{}}
 if(!ownsPage(p,t,wc))return false;
 const main=audio===video?audio:video;
 const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('ctxSaveVideoAs'),defaultPath:path.join(app.getPath('downloads'),main.getFilename()),filters:[{name:'Video',extensions:[main.plan.extension]}]});
 if(chosen.canceled||!chosen.filePath)return false;
 const start=(item,file)=>{if(trackDownload(wc.session,item,wc,file)===false){tellShell(p,'mediaSaveFailed');return false}item.once('done',(_e,state)=>{if(state==='interrupted')tellShell(p,item.error==='media-encrypted'?'mediaSaveDrm':'mediaSaveFailed');else if(item.joinFailed)tellShell(p,'mediaSaveTwoTracks')});void item.start();return true};
 if(audio&&audio!==main&&joinable(main,audio))return start(new JoinedDownload(main,audio),chosen.filePath);
 if(!start(main,chosen.filePath)){if(audio&&audio!==main)audio.cancel();return false}
 if(audio&&audio!==main){const file=chosen.filePath.replace(/(\.[a-z0-9]{2,5})?$/i,'')+'.audio.'+audio.plan.extension;start(audio,file);tellShell(p,'mediaSaveTwoTracks')}
 return true;
}
// A player that fetches its picture and its sound as two whole files (Instagram reels): both are fetched with the
// page's session and joined into one MP4 (JoinedDownload); either one alone, or files that cannot be joined, as before.
async function saveTracks(p,t,videoURL,audioURL){
 const wc=liveContents(t);if(!wc)return false;
 if(youTubeMedia(videoURL)||youTubeMedia(audioURL)){tellShell(p,'mediaSaveYoutube',{url:''});return false}
 if(!mediaWebURL(videoURL)||!mediaWebURL(audioURL))return saveMedia(p,t,videoURL);
 let video,audio,handedOff=false;
 try{
  const fetchImpl=(address,options)=>sessionFetch(wc.session,address,options),headers={Referer:wc.getURL()},filename=cleanPageTitle(wc.getTitle())||'KINAN-video';
  video=new DirectDownload({url:videoURL,fetchImpl,headers,filename});audio=new DirectDownload({url:audioURL,fetchImpl,headers,filename:filename+'.audio'});
  await video.prepare();await audio.prepare();
  if(!ownsPage(p,t,wc))return false;
  const joined=new JoinedDownload(video,audio);
  const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('ctxSaveVideoAs'),defaultPath:path.join(app.getPath('downloads'),video.getFilename().replace(/\.[a-z0-9]{2,5}$/i,'')+'.mp4'),filters:[{name:'Video',extensions:['mp4']}]});
  if(chosen.canceled||!chosen.filePath||!ownsPage(p,t,wc))return false;
  if(trackDownload(wc.session,joined,wc,chosen.filePath)===false){tellShell(p,'mediaSaveFailed');return false}
  joined.once('done',(_e,state)=>{if(state==='interrupted')tellShell(p,'mediaSaveFailed');else if(joined.joinFailed)tellShell(p,'mediaSaveTwoTracks')});
  handedOff=true;void joined.start();return true;
 }catch(error){console.warn('Media save failed:',fileErrorCode(error));tellShell(p,mediaErrorKey(error));return false}
 finally{if(!handedOff){video?.cancel();audio?.cancel()}}
}
async function saveMedia(p,t,url){
 const wc=liveContents(t);if(!wc)return false;
 try{
  const refusal=await mediaSaveRefusal(wc,url);
  if(refusal){tellShell(p,refusal,{url:String(url).startsWith('blob:')?String(url):''});return false}
  const known=(mediaCatalog.directList?.(wc.id)||[]).find(x=>x.url===url)||mediaCatalog.list(wc.id).find(x=>x.url===url);
  const kind=known&&(known.kind==='hls'||known.kind==='dash')?known.kind:/\.m3u8(?:$|[?#])/i.test(url)&&mediaWebURL(url)?'hls':/\.mpd(?:$|[?#])/i.test(url)&&mediaWebURL(url)?'dash':'';
  if(kind)return await saveStream(p,t,wc,url,kind);
  const allowed=mediaWebURL(url)||url.startsWith('blob:'+AUTOFILL.webOrigin(wc.getURL())+'/')||/^data:image\//i.test(url);if(!allowed)return false;
  const key=wc.id+':'+url;forcedImageDownloads.set(key,Date.now());try{wc.downloadURL(url,{headers:{Referer:wc.getURL()}})}catch{wc.downloadURL(url)}return true;
 }catch(error){console.warn('Media save failed:',fileErrorCode(error));tellShell(p,mediaErrorKey(error));return false}
}

// Page source is shown in its own small window (Chromium's view-source: viewer, same session as the page).
function openViewSource(p,wc){
  const url=wc?.getURL?.()||'';if(!safeWebURL(url))return false;
  // Owner 2026-12-12: shown once it has painted (never an empty white window first), its backing following the page.
  const win=new BrowserWindow({width:1100,height:780,show:false,parent:p.win&&!p.win.isDestroyed()?p.win:undefined,autoHideMenuBar:true,title:'view-source:'+url,
    icon:path.join(__dirname,'../assets/brand/icon-256.png'),webPreferences:{session:wc.session,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  showWhenPainted(win);followPage(win);
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(event,target)=>{if(!target.startsWith('view-source:'))event.preventDefault()});
  win.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&input.key==='Escape'){event.preventDefault();win.close()}});
  win.loadURL('view-source:'+url).catch(()=>{if(!win.isDestroyed())win.close()});
  return true;
}
function inspectElementAt(wc,x,y){
  if(!wc||wc.isDestroyed())return false;
  try{if(Number.isFinite(x)&&Number.isFinite(y))wc.inspectElement(Math.round(x),Math.round(y));else wc.openDevTools({mode:'detach'})}catch(error){console.warn('Inspect failed:',error.message);return false}
  return true;
}
function toggleDevTools(wc){
  if(!wc||wc.isDestroyed())return false;
  try{if(wc.isDevToolsOpened())wc.closeDevTools();else wc.openDevTools({mode:'detach'})}catch{return false}
  return true;
}
// A forced save (image, link, video) that the server refused: fetch it again the way the page would
// (page Referer and cookies), then from the page itself (its own fetch, or the drawn image).
const savedFromPage='(async(url,x,y)=>{const read=blob=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(blob)});try{const r=await fetch(url,{credentials:"include"});if(r.ok){const b=await r.blob();if(b.size&&!/html|json|text/.test(b.type))return await read(b)}}catch{}try{const el=document.elementFromPoint(x,y);const img=el&&el.tagName==="IMG"?el:[...document.images].find(i=>i.currentSrc===url||i.src===url);if(img&&img.naturalWidth){const c=document.createElement("canvas");c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext("2d").drawImage(img,0,0);return c.toDataURL("image/png")}}catch{}return null})';
function savedFileName(url,fallback='KINAN-file'){
  let name='';try{name=decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop()||'')}catch{}
  name=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').slice(0,120);
  return safeDownloadFilename(name||fallback);
}
async function recoverForcedDownload(p,wc,url,position={}){
  if(p.win.isDestroyed()||!wc||wc.isDestroyed())return false;
  try{
    let item=null;
    if(mediaWebURL(url)){
      try{item=new DirectDownload({url,fetchImpl:(address,options)=>sessionFetch(wc.session,address,options),headers:{Referer:wc.getURL(),Accept:'image/avif,image/webp,image/apng,image/*,video/*,*/*;q=0.8'},filename:savedFileName(url)});await item.prepare()}catch{item=null}
    }
    if(!item){
      const data=await wc.executeJavaScript(savedFromPage+'('+JSON.stringify(url)+','+(Number(position.x)||0)+','+(Number(position.y)||0)+')',true);
      const match=/^data:([^;,]+)[^,]*;base64,(.*)$/s.exec(String(data||''));
      if(!match)throw Error('nothing-to-save');
      const buffer=Buffer.from(match[2],'base64');if(!buffer.length||buffer.length>200*1024*1024)throw Error('save-size');
      item=new DirectDownload({url,buffer,mime:match[1],filename:savedFileName(url,'image')});
    }
    if(!ownsPage(p,{view:{webContents:wc}},wc))return false;
    const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('ctxSaveImageAs'),defaultPath:path.join(app.getPath('downloads'),item.getFilename())});
    if(chosen.canceled||!chosen.filePath){item.cancel();return true}
    if(trackDownload(wc.session,item,wc,chosen.filePath)===false){tellShell(p,'mediaSaveFailed');return false}
    item.once('done',(_event,state)=>{if(state==='interrupted'&&!p.win.isDestroyed())p.win.webContents.send('kinan:media-save-error')});
    void item.start();return true;
  }catch(error){
    console.warn('Save from page failed:',fileErrorCode(error));
    if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-save-error');
    return false;
  }
}
async function copyPageText(p,text){
  try{await clipboard.writeText(text);return true}
  catch{if(!p.win.isDestroyed())p.win.webContents.send('kinan:clipboard-error');return false}
}
// A saved colour reaches the failure pages that are open. Only a tab still showing KINAN's own page is touched, and the
// script checks that again inside the document, so a website never receives the colours.
// shortcut: going Back to an older failure entry shows the colours it was drawn with; repaint on did-navigate if asked.
if(events)events.on('theme.changed',()=>{
  for(const p of profiles.values())for(const t of p.tabs||[]){
    const wc=t.view?.webContents;
    if(!wc||wc.isDestroyed()||!failurePages.has(wc)||wc.getURL()!==failurePages.get(wc))continue;
    const {dark,accent,vars}=shellLook(p.private),look=pageLook({accent,vars});
    wc.executeJavaScript(`(()=>{if(location.protocol!=='data:'||!document.querySelector('main>.kx'))return;const h=document.documentElement;h.setAttribute('style',${JSON.stringify(look.style)});h.toggleAttribute('data-wash',${look.wash});h.toggleAttribute('data-grad',${look.grad});h.dataset.dark='${dark?1:0}'})()`,false).catch(()=>{});
  }
});
return {showRendererFailure,askAboutHungPage,showNetworkFailure,showHttpStatusPage,reloadWebsiteTab,saveMedia,saveTracks,mediaSaveRefusal,openViewSource,inspectElementAt,toggleDevTools,recoverForcedDownload,copyPageText};
}
module.exports={createPageActions};
