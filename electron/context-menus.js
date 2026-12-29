'use strict';
const {nextGroupColor}=require('./group-colors.js');
const {liveStore}=require('./live-store.js');
// Native menus (the popup helper, the page right-click menu, the keyboard commands and the shell's own context menu), moved out of main.js with the code unchanged.
const AUTOFILL=require('./vault/autofill-policy.js');
const SHORTCUTS=require('../ui/shortcuts.js');
const TRANSLATE=require('./page-translate.js');
const {liveContents}=require('./page-state.js');
const ZOOM=require('./browser-zoom.js');
const {web:mediaWebURL,rankMedia,wholeTrack}=require('./media-download.js');
const {REVERSE_ENGINES,reverseSearchUrl,youTubePage}=require('./media-panel.js');
const {traverse:traverseHistory}=require('./navigation.js');
const THEMED=require('./themed-menu.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createContextMenus({getQuickPeek=()=>null,openFloatingBrowser=()=>false,installSiteApp=()=>false,getStore,isPageTranslated=()=>false,translateText,googleTranslate=TRANSLATE,translateSelectionOn=()=>true,translateInto=()=>'',dialog,Menu,BOOKMARKS,searchHome,HOME,SETTINGS,accountMenuItems,activateRelativeTab,closeTab,copyPageText,createWindow,forcedImageDownloads,forcedPositions,inspectElementAt,mediaCatalog,copyImageFrom=null,nativeText,navigate,newTab,notify,openPrintPreview=()=>Promise.resolve(false),openViewSource,parseTarget,reloadWebsiteTab,restoreClosedTab,safeWebURL,saveMedia,saveTracks=(p,t,url)=>saveMedia(p,t,url),saveWebsitePage,showTab,toggleDevTools}){
 const store=liveStore(getStore);
async function popupNativeMenu(p,items,position=null,owner=null,isCurrent=()=>true){
  // A draggable region from a layered WebContentsView can interfere with
  // native menu hit testing on Windows. Suspend it for the menu's lifetime.
  const wc=p.win.webContents,activeId=p.activeId;
  const peekOwner=!!owner&&getQuickPeek()?.ownerOf(owner)?.p===p;
  const overlayAtStart=p.overlayFocusGeneration;
  const returnFocus=owner||(wc.isFocused()?wc:liveContents(p.tabs.find(t=>t.id===activeId)));
  const generation=p.nativeMenuGeneration=(p.nativeMenuGeneration||0)+1;
  try{await wc.executeJavaScript('document.documentElement.classList.add("kinan-native-menu-open")')}catch{}
  if(p.win.isDestroyed()||wc.isDestroyed()||p.nativeMenuGeneration!==generation||!isCurrent()||
     (peekOwner&&p.overlayFocusGeneration!==overlayAtStart&&p.overlayOpen&&!p.overlayPassive)){
    if(!wc.isDestroyed()&&p.nativeMenuGeneration===generation)void wc.executeJavaScript('document.documentElement.classList.remove("kinan-native-menu-open")').catch(()=>{});
    return;
  }
  let nativeRecord=null;const overlayAtPopup=p.overlayFocusGeneration;
  const done=()=>{
    if(nativeRecord&&p.peekNativeMenu===nativeRecord)p.peekNativeMenu=null;
    if(!wc.isDestroyed()&&p.nativeMenuGeneration===generation)
      void wc.executeJavaScript('document.documentElement.classList.remove("kinan-native-menu-open")').catch(()=>{});
    if(p.win.isDestroyed()||p.nativeMenuGeneration!==generation||!isCurrent())return;
    if(peekOwner&&(getQuickPeek()?.ownerOf(owner)?.p!==p||p.overlayFocusGeneration!==overlayAtPopup||p.overlayOpen&&!p.overlayPassive))return;
    const target=peekOwner?owner:(p.activeId===activeId?returnFocus:liveContents(p.tabs.find(t=>t.id===p.activeId)));
    if(target&&!target.isDestroyed()&&(!p.overlayOpen||p.overlayPassive||target===wc||peekOwner))target.focus();
  };
  const guardList=list=>list.map(item=>({...item,...(Array.isArray(item.submenu)?{submenu:guardList(item.submenu)}:{}),...(typeof item.click==='function'?{click:(...args)=>{if(isCurrent())return item.click(...args)}}:{})}));
  try{
    const menu=Menu.buildFromTemplate(peekOwner?guardList(items):items);
    if(peekOwner)p.peekNativeMenu=nativeRecord={owner,menu};
    menu.popup({window:p.win,...(position||{}),callback:done});
  }catch{done()}
}
// UI audit B3: the page and address-bar menus are drawn by the shell (ui/app-managers.js showThemedContext) in the
// theme's colours, at the pointer, with KINAN's submenus, like the tab menu. A pick (or a close with none) comes back on
// kinan:themed-menu-pick; the page or field the menu was for gets the keyboard back first. With no shell ready to draw
// (it is loading or gone), or if drawing fails, the native menu opens as before.
let themedSeq=0;
async function popupThemedMenu(p,items,at=null,owner=null,peekView=null){
  const wc=p.win?.webContents,seq=++themedSeq;
  p.themedMenuEpoch=seq;
  p.peekMenuFocus=null;p.peekLifecycleFocus=null;
  if(p.peekNativeMenu){const old=p.peekNativeMenu;p.peekNativeMenu=null;try{old.menu.closePopup?.(p.win)}catch{}}
  const ownerAtOpen=peekView?getQuickPeek()?.ownerOf(owner):null,ownerRevision=ownerAtOpen?.peek?.menuRevision||0;
  const currentRequest=()=>{
    if(p.themedMenuEpoch!==seq)return false;
    if(!peekView)return true;
    const now=getQuickPeek()?.ownerOf(owner);return now?.p===p&&now.peek===ownerAtOpen?.peek&&(now.peek.menuRevision||0)===ownerRevision;
  };
  const fallback=async()=>{
    if(!currentRequest())return;
    const old=p.themedMenu;
    if(old){
      p.themedMenu=null;
      if(old.peekView)getQuickPeek()?.syncMenuLayer(p);
      if(wc&&!wc.isDestroyed())try{await wc.executeJavaScript('if(typeof themedMenuSeq!=="undefined"&&themedMenuSeq==='+old.seq+'&&typeof closeTabContext==="function")closeTabContext();if(typeof clearPeekMenuMask==="function")clearPeekMenuMask('+old.seq+')')}catch{}
    }
    if(currentRequest())return popupNativeMenu(p,items,at?.fallback||null,owner,currentRequest);
  };
  if(!currentRequest())return;
  if(!wc||wc.isDestroyed()||(typeof wc.isLoading==='function'&&wc.isLoading()))return fallback();
  // A menu the shell asked for (a field's Cut/Copy/Paste) acts on the shell, whether or not the OS reports it focused at
  // this instant (Windows test item 3: Copy went to the page under it).
  const activeId=p.activeId,returnFocus=owner||(wc.isFocused()?wc:liveContents(p.tabs.find(t=>t.id===activeId)));
  const {list,actions}=THEMED.serializeMenu(items);
  if(!list.length)return;
  // The preview remains attached; only the shell/menu moves above it.
  let peekRect=null;
  if(peekView){
    // Home and split may contain opaque shell surfaces; use the existing native fallback until those layouts have pixel acceptance.
    const origin=p.tabs.find(t=>t.id===p.peekOrigin);
    if(!safeWebURL(origin?.url)||p.split?.ids?.includes(p.activeId))return fallback();
    try{const r=peekView.getBounds(),z=wc.getZoomFactor()||1;peekRect={x:r.x/z,y:r.y/z,width:r.width/z,height:r.height/z}}catch{}
    if(!peekRect||!Object.values(peekRect).every(Number.isFinite)||peekRect.width<=0||peekRect.height<=0)return fallback();
  }
  const previousPeek=p.themedMenu?.peekView?p.themedMenu:null;
  const menu=p.themedMenu={seq,actions,returnFocus,activeId,peekView,peekShown:false};
  let x=0,y=0;
  try{const {screen}=require('electron');const cursor=screen.getCursorScreenPoint(),area=p.win.getContentBounds(),zoom=wc.getZoomFactor()||1;
   x=Math.round((cursor.x-area.x)/zoom);y=Math.round((cursor.y-area.y)/zoom)}catch{}
  // A menu the shell asked for opens where its event happened (in the shell's CSS pixels), not where the OS cursor is.
  if(at&&Number.isFinite(at.x)&&Number.isFinite(at.y)){x=Math.round(at.x);y=Math.round(at.y)}
  // at.anchor: a box the menu opens beside instead of at a point (the site information window's account row).
  const anchor=at?.anchor||null;
  let shown=false;
  try{shown=await wc.executeJavaScript('typeof showThemedContext==="function"&&showThemedContext('+JSON.stringify({seq,x,y,items:list,anchor,peekRect})+')',true)}catch{}
  if(shown==='cancelled'||p.themedMenu!==menu||!currentRequest()){
    if(p.themedMenu===menu){p.themedMenu=null;if(peekView||previousPeek)getQuickPeek()?.syncMenuLayer(p)}
    if(peekView)void wc.executeJavaScript('typeof clearPeekMenuMask==="function"&&clearPeekMenuMask('+seq+')').catch(()=>{});
    return;
  }
  if(shown===true&&p.themedMenu===menu){
    if(peekView){menu.peekShown=true;p.peekMenuFocus={seq,peek:ownerAtOpen.peek,revision:ownerRevision}}
    if(peekView||previousPeek)getQuickPeek()?.syncMenuLayer(p);
    if(peekView&&!wc.isDestroyed())wc.focus();
    if(previousPeek)void wc.executeJavaScript('typeof clearPeekMenuMask==="function"&&clearPeekMenuMask('+previousPeek.seq+')').catch(()=>{});
    return;
  }
  if(previousPeek)void wc.executeJavaScript('typeof clearPeekMenuMask==="function"&&clearPeekMenuMask('+previousPeek.seq+')').catch(()=>{});
  return fallback();
}
function pickThemedMenu(p,seq,id){
  const menu=p.themedMenu;
  if(!menu||menu.seq!==Number(seq))return false;
  p.themedMenu=null;
  if(p.win.isDestroyed())return false;
  if(menu.peekView){
    getQuickPeek()?.syncMenuLayer(p);
    const shell=p.win.webContents;
    if(!shell.isDestroyed())void shell.executeJavaScript('typeof clearPeekMenuMask==="function"&&clearPeekMenuMask('+menu.seq+')').catch(()=>{});
    if(getQuickPeek()?.ownerOf(menu.returnFocus)?.p!==p)return false;
  }
  const target=menu.peekView?menu.returnFocus:(p.activeId===menu.activeId?menu.returnFocus:liveContents(p.tabs.find(t=>t.id===p.activeId)));
  if(target&&!target.isDestroyed()&&target!==p.win.webContents){try{target.focus()}catch{}}
  return THEMED.runPick(menu.actions,id,target,p.win);
}
// Arabic or English selected text is translated on this device and shown in a native message box with Copy; text in
// any other language opens in Google Translate in a new tab, unless Settings turned Google off (googleTranslate then
// gives no address): the box then says there is no model on the device for it. Settings can hide the item itself.
async function showSelectionTranslation(p,selected){
  const result=await translateText(selected);
  if(p.win.isDestroyed())return;
  if(result.status==='unsupported'){const url=googleTranslate.textUrl(selected,translateInto()||store.language);if(url){newTab(p,url);return}}
  // The on-device translation could not run: offer Google Translate instead of a dead end.
  if(result.status!=='translated'){
    const url=googleTranslate.textUrl(selected,translateInto()||store.language);
    const {response}=await dialog.showMessageBox(p.win,{type:'info',title:nativeText('ctxTranslateSelection'),
      message:nativeText(result.status==='unsupported'?'translateNoModel':'translateLocalFailed'),detail:url?nativeText('translateGoogleTextNote'):'',
      buttons:url?[nativeText('translateOpenGoogle'),nativeText('close')]:[nativeText('close')],defaultId:0,cancelId:url?1:0,noLink:true});
    if(url&&response===0&&!p.win.isDestroyed())newTab(p,url);
    return;
  }
  const {response}=await dialog.showMessageBox(p.win,{type:'none',title:nativeText('ctxTranslateSelection'),message:result.text,
    buttons:[nativeText('close'),nativeText('ctxCopy')],defaultId:0,cancelId:0,noLink:true});
  if(response===1)copyPageText(p,result.text);
}
const MEDIA_KIND={hls:'HLS',dash:'DASH',video:'Video',audio:'Audio'};
const mediaSize=n=>n>=1048576?(n/1048576).toFixed(n>=104857600?0:1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
// At most five of the ranked streams (rankMedia: one manifest per site, files by size, audio last, tiny clips dropped), the
// first marked «Most likely» unless «Save this video» already stands above; every captured address stays under «Show all».
function mediaSourceItems(p,t,sources,mark=true){
  const item=(x,best)=>{let host='';try{host=new URL(x.url).hostname.replace(/^www\./,'')}catch{}
    const sub=String(x.mime||'').split('/')[1],format=x.kind==='hls'||x.kind==='dash'||!sub?'':' '+sub.toUpperCase();
    return {label:(best?'★ '+nativeText('ctxMediaBest')+' · ':'')+(MEDIA_KIND[x.kind]||'Video')+format+(x.size?' · '+mediaSize(x.size):'')+' — '+host,click:()=>saveMedia(p,t,x.url)}};
  const ranked=rankMedia(sources).slice(0,5);if(!ranked.length)return sources.slice(0,30).map(x=>item(x));
  const items=ranked.map((x,i)=>item(x,mark&&i===0));
  if(sources.length>ranked.length)items.push({type:'separator'},{label:nativeText('ctxMediaShowAll').replace('{n}',sources.length),submenu:sources.slice(0,30).map(x=>item(x))});
  return items;
}
// «Save this video»: first the clicked player itself. page-preload.js notes which address filled each of its buffers
// (__kinanMediaTracks), so only the video under the pointer (or its exact reported URL under an overlay) gives its own
// video and audio addresses, whatever the feed preloads around it (X, Instagram reels). A segment address stands for
// the captured manifest that shares its path (X keeps segments and playlists in sibling folders).
// Only the video exactly under the pointer (or that exact reported media URL when covered by an overlay) supplies tracks.
const PLAYER_TRACKS=(x,y,source)=>'(()=>{const src='+JSON.stringify(source)+';const videos=[...document.querySelectorAll("video")];'+
  'const match=videos.find(m=>src&&(m.currentSrc===src||m.src===src));const at=document.elementsFromPoint('+x+','+y+').find(e=>e instanceof HTMLVideoElement);const v=src?match:at;'+
  'return v&&window.__kinanMediaTracks?window.__kinanMediaTracks(v):[]})()';
const SEGMENT=/\.(?:ts|m4s|m4f|cmf[va]|aac)(?:$|[?#])/i;
function manifestFor(name,own){
  let u;try{u=new URL(name)}catch{return null}
  // Shared with all but at most the manifest's last folder (X: /ext/<id>/pu/pl/ beside /ext/<id>/pu/vid/...).
  const parts=u.pathname.split('/').slice(1,-1);let best=null,shared=0;
  for(const x of own){if(x.kind!=='hls'&&x.kind!=='dash')continue;let m;try{m=new URL(x.url)}catch{continue}if(m.origin!==u.origin)continue;
    const mine=m.pathname.split('/').slice(1,-1);let n=0;while(n<parts.length&&n<mine.length&&parts[n]===mine[n])n++;if(n>=1&&n>=mine.length-1&&n>shared){shared=n;best=x}}
  return best;
}
async function playingStream(wc,params,own){
  if(params.frame?.isDestroyed?.())return null;
  const frame=params.frame||wc.mainFrame;
  const zoom=(()=>{try{return wc.getZoomFactor()||1}catch{return 1}})(),inMain=frame===wc.mainFrame;
  if(!inMain&&!params.pageCoordinates&&!params.srcURL)return null;
  let tracks=[];
  const scale=params.pageCoordinates?1:1/zoom;
  const x=inMain||params.pageCoordinates?Math.round(params.x*scale):-1,y=inMain||params.pageCoordinates?Math.round(params.y*scale):-1;
  try{tracks=await frame.executeJavaScript(PLAYER_TRACKS(x,y,params.srcURL||''))}catch{}
  if(!Array.isArray(tracks)||!tracks.length)return null;
  const valid=tracks.filter(t=>t&&typeof t.url==='string'&&mediaWebURL(t.url)).slice(0,4);
  const segment=valid.find(t=>SEGMENT.test(t.url)),manifest=segment&&manifestFor(segment.url,own);
  if(manifest)return {url:manifest.url};
  const video=valid.find(t=>/^video\//i.test(t.mime)),audio=valid.find(t=>/^audio\//i.test(t.mime));
  // One file feeding both buffers (TikTok's MP4, remuxed in the page) already holds the sound: saved as it is.
  if(video&&!SEGMENT.test(video.url))return {url:wholeTrack(video.url),audio:audio&&!SEGMENT.test(audio.url)&&wholeTrack(audio.url)!==wholeTrack(video.url)?wholeTrack(audio.url):''};
  return null;
}
// Picture in picture by keyboard (Alt+P): first any frame already showing one ends it, else the frame with a video asks.
const PIP_EXIT="(()=>{if(!document.pictureInPictureElement)return false;void document.exitPictureInPicture().catch(()=>{});return true})()";
const PIP_ENTER="(()=>{if(document.pictureInPictureEnabled===false)return false;const area=v=>{const r=v.getBoundingClientRect();return r.width*r.height};"+
  "const list=[...document.querySelectorAll('video')].filter(v=>!v.disablePictureInPicture&&v.readyState>0&&area(v)>0);"+
  "const v=list.find(v=>!v.paused&&!v.ended)||list.sort((a,b)=>area(b)-area(a))[0];if(!v)return false;void v.requestPictureInPicture().catch(()=>{});return true})()";
async function togglePictureInPicture(wc){
  const frames=()=>{try{return [wc.mainFrame,...wc.mainFrame.framesInSubtree.filter(f=>f!==wc.mainFrame)]}catch{return []}};
  for(const code of [PIP_EXIT,PIP_ENTER])for(const frame of frames()){
    if(frame.isDestroyed?.())continue;
    if(await frame.executeJavaScript(code,true).catch(()=>false)===true)return true;
  }
  return false;
}
// Loop / Show controls / Picture in picture on the player that was clicked (found by its place, or by its address in a frame).
async function mediaCommand(wc,params,cmd){
  const frame=params.frame||wc.mainFrame;if(frame.isDestroyed?.())return false;
  const zoom=(()=>{try{return wc.getZoomFactor()||1}catch{return 1}})(),inMain=frame===wc.mainFrame,scale=params.pageCoordinates?1:1/zoom;
  const x=inMain||params.pageCoordinates?Math.round(params.x*scale):-1,y=inMain||params.pageCoordinates?Math.round(params.y*scale):-1;
  // A player under an overlay (Instagram, TikTok): the first video or audio in the stack under the pointer.
  return frame.executeJavaScript(`((x,y,src,cmd)=>{let v=x>=0?document.elementsFromPoint(x,y).slice(0,24).map(e=>e.closest?.('video,audio')).find(Boolean):null;
    const all=[...document.querySelectorAll('video,audio')];if(!v)v=all.find(m=>src&&(m.currentSrc===src||m.src===src))||(all.length===1?all[0]:null);
    if(!v)return false;if(cmd==='loop')v.loop=!v.loop;else if(cmd==='controls')v.controls=!v.controls;
    else if(cmd==='pip'){if(document.pictureInPictureElement===v)void document.exitPictureInPicture();else void v.requestPictureInPicture()}
    return true})(${x},${y},${JSON.stringify(params.srcURL||'')},${JSON.stringify(cmd)})`,true);
}
async function savePlayingStream(p,t,wc,params,own){
  const stream=await playingStream(wc,params,own);
  // No track known for this player yet (bug 13): open the captured sources so the video can be picked from them,
  // instead of ending on a bare error; the error stays only when nothing was captured at all.
  if(!stream){
    const found=mediaCatalog.list(wc.id).filter(x=>x.url!==params?.srcURL&&x.kind!==(params?.mediaType==='audio'?'video':'audio'));
    if(found.length){void popupNativeMenu(p,[{label:nativeText('ctxMediaChooseVideo'),enabled:false},{type:'separator'},...mediaSourceItems(p,t,found,true)]);return false}
    // Nothing the page fetched is this player's file: it is streamed in pieces, so say that and offer to record it.
    if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-save-error','mediaSaveStreamOnly',{url:String(params?.srcURL||'')});return false}
  return stream.audio?saveTracks(p,t,stream.url,stream.audio):saveMedia(p,t,stream.url);
}
// The editing and selection group of the page menu, in its original order: spelling suggestions and the
// dictionary first, then undo/redo and cut/copy/paste/select-all; a plain selection gets copy, search and
// translation. Extracted unchanged from showPageContextMenu (audit B-ش4).
function editableSelectionItems(p,wc,params,selected){
  const items=[];
  if(params?.isEditable){
    // A misspelled word: the spellchecker's suggestions first, then adding the word to the dictionary.
    const misspelled=String(params.misspelledWord||'').slice(0,100);
    if(misspelled){
      const suggestions=(Array.isArray(params.dictionarySuggestions)?params.dictionarySuggestions:[]).slice(0,5);
      for(const word of suggestions)items.push({label:String(word),click:()=>wc.replaceMisspelling(word)});
      if(!suggestions.length)items.push({label:nativeText('ctxNoSpelling'),enabled:false});
      items.push({label:nativeText('ctxAddToDictionary'),click:()=>{try{wc.session.addWordToSpellCheckerDictionary(misspelled)}catch{}}});
      addMenuSeparator(items);
    }
    items.push({label:nativeText('ctxUndo'),accelerator:'Ctrl+Z',registerAccelerator:false,enabled:!!params.editFlags?.canUndo,click:()=>wc.undo()});
    items.push({label:nativeText('ctxRedo'),accelerator:'Ctrl+Shift+Z',registerAccelerator:false,enabled:!!params.editFlags?.canRedo,click:()=>wc.redo()});
    addMenuSeparator(items);
    items.push({label:nativeText('ctxCut'),accelerator:'Ctrl+X',registerAccelerator:false,enabled:!!params.editFlags?.canCut,click:()=>wc.cut()});
    items.push({label:nativeText('ctxCopy'),accelerator:'Ctrl+C',registerAccelerator:false,enabled:!!params.editFlags?.canCopy,click:()=>wc.copy()});
    items.push({label:nativeText('ctxPaste'),accelerator:'Ctrl+V',registerAccelerator:false,enabled:!!params.editFlags?.canPaste,click:()=>wc.paste()});
    items.push({label:nativeText('ctxSelectAll'),accelerator:'Ctrl+A',registerAccelerator:false,enabled:!!params.editFlags?.canSelectAll,click:()=>wc.selectAll()});
  }else if(selected){
    items.push({label:nativeText('ctxCopy'),accelerator:'Ctrl+C',registerAccelerator:false,click:()=>wc.copy()});
    items.push({label:nativeText('ctxSearchSelection'),click:()=>newTab(p,parseTarget(selected.slice(0,500)))});
    if(translateSelectionOn())items.push({label:nativeText('ctxTranslateSelection'),click:()=>showSelectionTranslation(p,selected)});
  }
  return items;
}
function addMenuSeparator(items){if(items.length&&items.at(-1)?.type!=='separator')items.push({type:'separator'})}
function showPageContextMenu(p,t,params){
  const wc=t?.view?.webContents;
  if(!wc||wc.isDestroyed())return;
  const items=[];
  const link=safeWebURL(params?.linkURL)?params.linkURL:'';
  const selected=String(params?.selectionText||'').trim();
  if(link){
    // Windows test item 5 (owner 2026-12-11): the menu is grouped by what it acts on, a separator between groups: link,
    // image, (media), selection or editing, navigation, page, site, developer (download-actions-qa pins the order).
    items.push({label:nativeText('ctxOpenLinkNewTab'),click:()=>newTab(p,link,false,t.accountId,{route:true,opener:t})});
    items.push({label:nativeText('ctxOpenLinkPrivate'),click:()=>createWindow(true,link)});
    const linkAccounts=accountMenuItems(p,t,link);
    if(linkAccounts.length)items.push({label:nativeText('ctxOpenLinkAccount'),submenu:linkAccounts});
    const peeks=typeof getQuickPeek==='function'?getQuickPeek():null;
    if(peeks)items.push({label:nativeText('ctxQuickPeek'),click:()=>peeks.open(p,t,link)});
    items.push({label:nativeText('ctxCopyLink'),click:()=>copyPageText(p,link)});
    items.push({label:nativeText('ctxSaveLinkAs'),click:()=>{
      const key=wc.id+':'+link;
      forcedImageDownloads.set(key,Date.now());
      try{wc.downloadURL(link,{headers:{Referer:wc.getURL()}})}catch{try{wc.downloadURL(link)}catch{forcedImageDownloads.delete(key)}}
    }});
    addMenuSeparator(items);
  }
  const source=String(params?.srcURL||'');
  const image=params?.mediaType==='image'&&(safeWebURL(source)||/^data:image\/(?:png|jpeg|webp|gif|avif|bmp|svg\+xml)[;,]/i.test(source)||source.startsWith('blob:'+AUTOFILL.webOrigin(wc.getURL())+'/'))?source:'';
  if(image){
    if(safeWebURL(image))items.push({label:nativeText('ctxOpenImageNewTab'),click:()=>newTab(p,image,false,t.accountId,{opener:t})});
    items.push({label:nativeText('ctxSaveImageAs'),click:()=>{
      const key=wc.id+':'+image;
      forcedImageDownloads.set(key,Date.now());
      forcedPositions.set(key,{x:params.x,y:params.y});
      try{wc.downloadURL(image,{headers:{Referer:wc.getURL()}})}catch{try{wc.downloadURL(image)}catch{forcedImageDownloads.delete(key)}}
    }});
    // Chromium copies what is under the pointer, which is the overlay when the page covers its image (Instagram): a
    // menu the page helper built (pageCoordinates) copies the image it found by its address instead (V13).
    if(params.pageCoordinates&&typeof copyImageFrom==='function')items.push({label:nativeText('ctxCopyImage'),click:()=>void Promise.resolve(copyImageFrom(wc,image)).then(ok=>{if(!ok&&typeof wc.copyImageAt==='function')wc.copyImageAt(params.x,params.y)}).catch(()=>{})});
    else if(typeof wc.copyImageAt==='function')items.push({label:nativeText('ctxCopyImage'),click:()=>wc.copyImageAt(params.x,params.y)});
    items.push({label:nativeText('ctxCopyImageAddress'),click:()=>copyPageText(p,image)});
    // Reverse image search: only the image address goes, and only to the engine picked here, in a
    // new tab of this window (a private window's search stays private). Engines that take the
    // address as a parameter only (media-panel.js); a data:/blob: picture has no address to send.
    if(safeWebURL(image))items.push({label:nativeText('ctxReverseImageSearch'),submenu:REVERSE_ENGINES.map(engine=>({
      label:engine.name,click:()=>{const target=reverseSearchUrl(engine.id,image);if(target)newTab(p,target,false,t.accountId)}}))});
    // QR decoding happens in the shell (ui/media-panel.js, on-device): the menu only hands it the picture.
    items.push({label:nativeText('ctxDecodeQr'),click:()=>{
      if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-panel-qr',{url:image})}});
    addMenuSeparator(items);
  }
  if(params?.mediaType==='video'||params?.mediaType==='audio'){
    // Chrome's player entries: Loop and Show controls (checked), Picture in picture, Open video in new tab.
    const flags=params.mediaFlags||{},run=cmd=>void mediaCommand(wc,params,cmd).catch(()=>{});
    items.push({label:nativeText('ctxMediaLoop'),type:'checkbox',checked:!!flags.isLooping,enabled:flags.canLoop!==false,click:()=>run('loop')});
    items.push({label:nativeText('ctxMediaControls'),type:'checkbox',checked:!!flags.isControlsVisible,enabled:flags.canToggleControls!==false,click:()=>run('controls')});
    if(params.mediaType==='video'&&flags.canShowPictureInPicture!==false)items.push({label:nativeText('ctxMediaPip'),type:'checkbox',checked:!!flags.isShowingPictureInPicture,click:()=>run('pip')});
    if(params.mediaType==='video'&&mediaWebURL(source))items.push({label:nativeText('ctxOpenVideoNewTab'),click:()=>newTab(p,source,false,t.accountId,{opener:t})});
    addMenuSeparator(items);
    // Protected (EME/Widevine) media is never saved: say so instead of offering stream addresses.
    if(params?.mediaFlags?.drm){items.push({label:nativeText('mediaSaveDrm'),enabled:false});addMenuSeparator(items)}
    // YouTube (owner 2026-12-12, batch B item 3): its player is fed in pieces through the page (blob:), the pieces are no
    // file, its track addresses refuse a whole download and its terms do not allow one. Instead of «Save this video» and
    // a list of googlevideo addresses that all fail: record a part from the player, and one line saying why.
    else if(params.mediaType==='video'&&youTubePage(wc.getURL())){
     items.push({label:nativeText('ctxRecordFromPlayer'),click:()=>{if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-save-error','openClip',{url:String(source||'')})}});
     items.push({label:nativeText('ctxYoutubeNoFile'),enabled:false});addMenuSeparator(items);
    }
    else{
    const sources=mediaCatalog.list(wc.id);const video=mediaWebURL(source)||source.startsWith('blob:'+AUTOFILL.webOrigin(wc.getURL())+'/')?source:'';
    const label=nativeText(params.mediaType==='audio'?'ctxSaveAudioAs':'ctxSaveVideoAs');
    if(video&&!video.startsWith('blob:'))items.push({label,click:()=>saveMedia(p,t,video)});
    else if(video&&params?.mediaFlags?.canSave)items.push({label,click:()=>saveMedia(p,t,video)});
    // A blob:/MSE player: «Save this video» finds, when pressed, the stream the clicked player's own frame is loading
    // (playingStream); every stream the page fetched (ads, previews, other qualities and tracks) is listed under it.
    const alternatives=sources.filter(x=>x.url!==video);
    const own=alternatives.filter(x=>x.kind!==(params.mediaType==='audio'?'video':'audio'));
    const playing=!(video&&(!video.startsWith('blob:')||params?.mediaFlags?.canSave))&&own.length>0;
    if(playing)items.push({label:nativeText(params.mediaType==='audio'?'ctxSaveAudioAs':'ctxSaveThisVideo'),click:()=>void savePlayingStream(p,t,wc,params,own)});
    if(alternatives.length)items.push({label:nativeText(playing?'ctxOtherMedia':'ctxSaveStreamAs').replace('{n}',alternatives.length),submenu:mediaSourceItems(p,t,alternatives,!playing)});
    if(video&&!video.startsWith('blob:'))items.push({label:nativeText('ctxCopyVideoAddress'),click:()=>copyPageText(p,video)});
    // A player streamed in pieces with nothing captured (blob:, no file): not «unable to save, maybe encrypted», but why,
    // and the recorder that works on any player (owner 2026-12-12, batch B item 3).
    if(!(video&&(!video.startsWith('blob:')||params?.mediaFlags?.canSave))&&!alternatives.length){
     if(params.mediaType==='video'&&String(source||'').startsWith('blob:')){
      items.push({label:nativeText('ctxRecordFromPlayer'),click:()=>{if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-save-error','openClip',{url:String(source||'')})}});
      items.push({label:nativeText('ctxStreamNoFile'),enabled:false});
     }else items.push({label:nativeText('mediaSaveFailed'),enabled:false});
    }
    addMenuSeparator(items);
    }
  }
  items.push(...editableSelectionItems(p,wc,params,selected));
  // A player under a layer of its own (Instagram, X: the press lands on the overlay, not the video) still gets «Save
  // this video»: playingStream finds the video under the pointer, or the one playing in view.
  if(!['image','video','audio'].includes(params?.mediaType)){const found=mediaCatalog.list(wc.id);if(found.length){addMenuSeparator(items);
    const own=found.filter(x=>x.kind!=='audio');
    if(own.length)items.push({label:nativeText('ctxSaveThisVideo'),click:()=>void savePlayingStream(p,t,wc,params,own)});
    items.push({label:nativeText('ctxPageMedia'),submenu:mediaSourceItems(p,t,found,!own.length)})}}
  addMenuSeparator(items);
  const history=wc.navigationHistory;
  items.push({label:nativeText('back'),accelerator:shortcutHint('back'),registerAccelerator:false,enabled:!!history?.canGoBack(),click:()=>traverseHistory(wc,-1)});
  items.push({label:nativeText('forward'),accelerator:shortcutHint('forward'),registerAccelerator:false,enabled:!!history?.canGoForward(),click:()=>traverseHistory(wc,1)});
  items.push({label:nativeText('reload'),accelerator:shortcutHint('reload'),registerAccelerator:false,click:()=>reloadWebsiteTab(p,t)});
  addMenuSeparator(items);
  // Inside a Quick Peek `t` is the peek's stand-in ({id:'quick-peek',quickPeek:true,view}), not a tab in p.tabs: pass it whole.
  items.push({label:nativeText('kxSavePage'),accelerator:shortcutHint('save'),registerAccelerator:false,click:()=>saveWebsitePage(p,t.quickPeek?t:t.id)});
  items.push({label:nativeText('kxPrint'),accelerator:shortcutHint('print'),registerAccelerator:false,click:()=>void openPrintPreview(p,wc)});
  // Translate works on the tab in front (the shell's translate command), so a peek does not offer it.
  {const pageAddress=t.reader?.url||wc.getURL();if(!t.quickPeek&&safeWebURL(pageAddress))items.push({label:nativeText(isPageTranslated(wc)?'ctxShowOriginal':'ctxTranslatePage'),click:()=>{if(!p.win.isDestroyed()){p.win.webContents.send('kinan:command','translate');p.win.webContents.focus()}}})}
  items.push({label:nativeText('ctxCopyPageAddress'),click:()=>copyPageText(p,wc.getURL())});
  addMenuSeparator(items);
  if(!p.private&&safeWebURL(t.reader?.url||wc.getURL()))items.push({label:nativeText('siteAppsInstallCurrent'),click:()=>void installSiteApp(p,t)});
  const pageAccounts=accountMenuItems(p,t,t.reader?.url||wc.getURL());
  if(pageAccounts.length)items.push({label:nativeText('ctxOpenPageAccount'),submenu:pageAccounts});
  addMenuSeparator(items);
  if(safeWebURL(wc.getURL()))items.push({label:nativeText('ctxViewSource'),accelerator:shortcutHint('viewSource'),registerAccelerator:false,click:()=>openViewSource(p,wc)});
  items.push({label:nativeText('ctxInspect'),accelerator:shortcutHint('devTools'),registerAccelerator:false,click:()=>inspectElementAt(wc,params?.x,params?.y)});
  void popupThemedMenu(p,items,null,t.quickPeek?wc:null,t.quickPeek?t.view:null);
}
function shortcutHint(id){return SHORTCUTS.bindings(store.shortcuts)[id]||undefined}
function runCommand(p,id,targetId=p.activeId){
  if(!SHORTCUTS.runnable(id))return false;
  const tab=p.tabs.find(t=>t.id===targetId),wc=tab?.view?.webContents;
  const ui=(command)=>{p.win.webContents.send('kinan:command',command);p.win.webContents.focus();return true};
  if(id==='newTab')return newTab(p,store.newTabMode==='kinan'?HOME:searchHome());
  if(id==='newAfter'){const made=newTab(p,store.newTabMode==='kinan'?HOME:searchHome());const item=p.tabs.pop();const index=p.tabs.findIndex(t=>t.id===targetId);item.groupId=tab?.groupId||null;p.tabs.splice(index+1,0,item);showTab(p);return made}
  if(id==='newWindow'||id==='privateWindow'){createWindow(id==='privateWindow');return true}
  // The floating browser is never offered in a private window (it runs on the normal profile).
  if(id==='floatingBrowser'){if(p.private)return false;void Promise.resolve(openFloatingBrowser()).catch(()=>{});return true}
  if(id==='siteAppsInstall'){if(p.private)return false;void Promise.resolve(installSiteApp(p,tab)).catch(()=>{});return true}
  // The keyboard's Quick Peek: the link focused in the page (Tab), as Alt+click is for the mouse.
  if(id==='quickPeek'){
    const none=()=>{if(!p.win.isDestroyed())ui('quickPeekNoLink')};
    if(!wc||wc.isDestroyed()){none();return false}
    void wc.executeJavaScript("document.activeElement?.closest?.('a[href]')?.href||''").then(url=>{if(typeof url!=='string'||!getQuickPeek?.()?.open(p,tab,url))none()}).catch(none);return true;
  }
  // Ctrl+W on the current tab goes through the shell, which alone knows the picked tabs; a named other tab closes at once.
  if(id==='closeTab'){if(targetId===p.activeId&&!p.win.isDestroyed()){p.win.webContents.send('kinan:command','closeTab');return true}closeTab(p,targetId);return true}
  if(id==='restoreTab')return restoreClosedTab(p);
  if(id==='nextTab'||id==='previousTab'){activateRelativeTab(p,id==='nextTab'?1:-1);return true}
  if(id==='bookmark'){if(!tab||!safeWebURL(tab.url))return false;p.win.webContents.send('kinan:quick-bookmark',{url:tab.url,title:tab.title});p.win.webContents.focus();return true}
  if(id==='address'){p.win.webContents.send('kinan:focus-address');p.win.webContents.focus();return true}
  if(id==='reload'){if(tab)reloadWebsiteTab(p,tab);return true}
  // Ctrl+Shift+R: the page again without its cached files (Chrome's hard reload); a failed page is loaded again as Ctrl+R does.
  if(id==='hardReload'){if(!tab?.view||tab.view.webContents.isDestroyed())return false;if(tab.showingError&&safeWebURL(tab.url))navigate(p,tab.id,tab.url);else tab.view.webContents.reloadIgnoringCache();return true}
  // Alt+P: picture in picture for the page's video (the one playing, else the largest), in the page or one of its frames,
  // the same request as the video's right-click item; pressed again it ends. A page with no video says so.
  if(id==='pictureInPicture'){
    if(!wc||wc.isDestroyed()||!safeWebURL(wc.getURL())){ui('pipNoVideo');return false}
    void togglePictureInPicture(wc).then(ok=>{if(!ok&&!p.win.isDestroyed())ui('pipNoVideo')}).catch(()=>{if(!p.win.isDestroyed())ui('pipNoVideo')});
    return true;
  }
  if(id==='back'||id==='forward')return traverseHistory(wc,id==='back'?-1:1)
  if(id==='home'){navigate(p,p.activeId,HOME);return true}
  if(id==='bookmarks'||id==='settings'){const url=id==='bookmarks'?BOOKMARKS:SETTINGS;const found=p.tabs.find(t=>t.url===url);if(found){p.activeId=found.id;showTab(p)}else newTab(p,url);return true}
  if(id==='save'){saveWebsitePage(p,targetId).then(result=>{if(!p.win.isDestroyed())p.win.webContents.send('kinan:save-result',result)});return true}
  // «استخدم مربع طباعة ويندوز» (Settings → Printing): even Ctrl+P keeps Windows' own dialog.
  if(id==='print'){if(!wc||wc.isDestroyed())return false;if(store.windowsPrintDialog){try{wc.print({silent:false})}catch{}}else void openPrintPreview(p,wc);return true}
  if(id==='printNative'){if(!wc||wc.isDestroyed())return false;try{wc.print({silent:false})}catch{}return true}
  if(id==='fullscreen'){p.manualFullscreen=!p.win.isFullScreen();p.win.setFullScreen(p.manualFullscreen);return true}
  if(id==='duplicate'&&tab){const made=newTab(p,tab.url,false,tab.accountId);const item=p.tabs.pop();item.groupId=tab.groupId;item.pinned=!!tab.pinned;const i=p.tabs.findIndex(t=>t.id===targetId);p.tabs.splice(i+1,0,item);showTab(p);return made}
  if(id==='pin'&&tab){const pinned=!tab.pinned;for(const t of p.tabs)if(t===tab||(p.split?.ids.includes(tab.id)&&p.split.ids.includes(t.id))){t.pinned=pinned;t.groupId=null}notify(p);return true}
  // A site group's tile has one speaker for its accounts: the menu mutes them together, as the tile's button does.
  if(id==='mute'&&wc){const targets=tab.siteGroup?p.tabs.filter(t=>t.siteGroup===tab.siteGroup):[tab],mute=!targets.every(t=>t.muted);for(const t of targets){t.muted=mute;t.view?.webContents?.setAudioMuted(mute)}notify(p);return true}
  if(id==='viewSource')return !!wc&&openViewSource(p,wc);
  if(id==='devTools')return !!wc&&toggleDevTools(wc);
  if(id==='group'&&tab){tab.pinned=false;const groupId=Date.now().toString(36)+Math.random().toString(36).slice(2,6);p.groups.push({id:groupId,name:'',color:nextGroupColor(p.groups.length),collapsed:false});tab.groupId=groupId;notify(p);return true}
  if(id==='closeWindow'){p.win.close();return true}
  // One zoom level for the interface, every tab and the Hark panel (browser-zoom.js), from any tab, Home and Settings
  // included; Ctrl+0 resets them all. The interface keeps its "interface size" on top of the level.
  if(id==='zoomIn'||id==='zoomOut'||id==='zoomReset'){
    if(id==='zoomReset')ZOOM.reset(p);else ZOOM.step(id==='zoomIn'?1:-1,p);
    return true;
  }
  if((id==='moveTabLeft'||id==='moveTabRight')&&tab){
    // Left and right as on screen: the strip reads right to left in Arabic, so there "left" is the next tab (it moved
    // the tab the other way). A pinned tab stays among the pinned ones, and at the edge of its group a tab leaves the
    // group, as in Chrome (it bounced back inside it).
    const step=(id==='moveTabLeft'?-1:1)*(store.language==='en'?1:-1);
    const from=p.tabs.indexOf(tab),to=from+step,neighbour=p.tabs[to];
    if(from<0||!neighbour||!!neighbour.pinned!==!!tab.pinned)return false;
    if(tab.groupId&&neighbour.groupId!==tab.groupId){tab.groupId=null;notify(p);return true}
    const rest=p.tabs.filter(t=>t!==tab),members=neighbour.groupId&&neighbour.groupId!==tab.groupId?rest.map((t,i)=>t.groupId===neighbour.groupId?i:-1).filter(i=>i>=0):null;
    // Next to another group the tab passes the whole group (it was put back on the same side).
    rest.splice(members?(step<0?members[0]:members.at(-1)+1):rest.indexOf(neighbour)+(step>0?1:0),0,tab);p.tabs=rest;notify(p);return true;
  }
  if(/^tab[1-9]$/.test(id)){const number=Number(id.slice(3));const target=p.tabs[number===9?p.tabs.length-1:number-1];if(target){p.activeId=target.id;showTab(p)}return true}
  return ui(id);
}
async function showUiContextMenu(p,flags){
  const editable=!!flags?.editable,hasSelection=!!flags?.selection;
  const items=[];
  if(editable){
    items.push({label:nativeText('ctxUndo'),accelerator:'Ctrl+Z',registerAccelerator:false,role:'undo'},{label:nativeText('ctxRedo'),accelerator:'Ctrl+Shift+Z',registerAccelerator:false,role:'redo'},{type:'separator'},
      {label:nativeText('ctxCut'),accelerator:'Ctrl+X',registerAccelerator:false,role:'cut'},{label:nativeText('ctxCopy'),accelerator:'Ctrl+C',registerAccelerator:false,role:'copy'},
      {label:nativeText('ctxPaste'),accelerator:'Ctrl+V',registerAccelerator:false,role:'paste'});
    // The address field: paste what was copied and open it (an address) or search it, in one step (Chrome's «Paste and go»).
    if(flags?.address){
      // This Electron's clipboard answers a Promise (electron/clipboard-ipc.js); read once, when the menu opens.
      const {clipboard}=require('electron');let text='';
      try{text=String(await clipboard.readText()||'').replace(/\s+/g,' ').trim().slice(0,2048)}catch{}
      items.push({label:nativeText('ctxPasteAndGo'),enabled:!!text,click:()=>{const wc=p.win?.webContents;
        if(text&&wc&&!wc.isDestroyed())void wc.executeJavaScript('typeof addressPasteAndGo==="function"&&addressPasteAndGo('+JSON.stringify(text)+')',true).catch(()=>{})}});
    }
    items.push({label:nativeText('ctxSelectAll'),accelerator:'Ctrl+A',registerAccelerator:false,role:'selectAll'});
  }else if(hasSelection){
    items.push({label:nativeText('ctxCopy'),accelerator:'Ctrl+C',registerAccelerator:false,role:'copy'},{label:nativeText('ctxSelectAll'),accelerator:'Ctrl+A',registerAccelerator:false,role:'selectAll'});
  }else return false;
  const at=Number.isFinite(flags?.x)&&Number.isFinite(flags?.y)?{x:Math.max(0,Math.min(flags.x,16384)),y:Math.max(0,Math.min(flags.y,16384))}:null;
  void popupThemedMenu(p,items,at,p.win.webContents);return true;
}
// Right-click on the empty tab strip (a drag region, where Windows would show its system menu): Chrome's tab strip menu.
// The shell draws it like the tab menu beside it, in the theme's colours (a native menu stayed white in dark themes).
// It opens where the pointer is: the cursor's screen point in the shell's own CSS pixels.
function showTabStripMenu(p){
  const {screen}=require('electron');
  const cursor=screen.getCursorScreenPoint(),area=p.win.getContentBounds(),zoom=p.win.webContents.getZoomFactor()||1;
  const x=Math.round((cursor.x-area.x)/zoom),y=Math.round((cursor.y-area.y)/zoom);
  void p.win.webContents.executeJavaScript('showTabStripContext('+x+','+y+')',true).catch(()=>{});
}
return {popupNativeMenu,popupThemedMenu,pickThemedMenu,showPageContextMenu,runCommand,showUiContextMenu,showTabStripMenu};
}
module.exports={createContextMenus};
