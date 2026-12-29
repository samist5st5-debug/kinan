'use strict';
/* KINAN shell UI, part of app.js: resize handling, main-process subscriptions and startup.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// The shell view grows and shrinks vertically each time a panel opens or closes (main process):
// only a real width change dismisses panels.
let resizeWidth=innerWidth;
// The toolbar row also changes width without a window resize (vertical tabs on or off): fit it again then too.
if(typeof ResizeObserver==='function'){const row=document.querySelector('#browserChrome .navigation');let w=0;if(row)new ResizeObserver(()=>{if(row.clientWidth!==w){w=row.clientWidth;fitToolbar()}}).observe(row)}
window.addEventListener('resize',()=>{
  const widthChanged=innerWidth!==resizeWidth;resizeWidth=innerWidth;
  queueBounds();applyWallpaper();fitBookmarkBar();fitToolbar();
  if(!widthChanged)return;
  closeToolbarMore();closeTabOverflow();closeBookmarkBarMenu();closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeReaderSettings();closeNotePanel();closeVideoSkipPopover();if(!$('autofillSaveBubble').hidden)positionChromePopover($('autofillSaveBubble'),$('address'));if(!$('popupBlockedBubble').hidden)positionChromePopover($('popupBlockedBubble'),$('address'));lastTabPaintSignature=null;renderBrowser()
});
const chromeResizeObserver=new ResizeObserver(()=>{queueBounds();fitBookmarkBar()});
chromeResizeObserver.observe($('browserChrome'));chromeResizeObserver.observe($('quickSidebar'));
// Re-lay the tabs whenever the strip's width really changes or the window comes back (restore, unlock, wake),
// so tabs never stay folded into the tab-search menu after the window was away.
let tabStripWidth=-1;
// The open icon rail's width glide (vtabsPeekGlide) keeps the rows at their open width: no re-lay per frame of it (a rebuild
// in the middle of the glide cut the icons' own glide short, vtabs-peek-smooth).
const relayTabs=()=>{if(document.body.classList.contains('kx-vtabs-peek-glide'))return;const w=$('tabs').parentElement.clientWidth;if(w>0&&(w!==tabStripWidth||tabStripNeedsLayout)){tabStripWidth=w;lastTabPaintSignature=null;renderBrowser()}};
new ResizeObserver(relayTabs).observe($('tabs').parentElement);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)relayTabs()});window.addEventListener('focus',relayTabs);
let sidebarAnimation=0;
$('quickSidebar').addEventListener('transitionrun',event=>{
  if(event.target!==$('quickSidebar')||event.propertyName!=='transform')return;
  cancelAnimationFrame(sidebarAnimation);
  const until=performance.now()+220;
  const measure=()=>{sendBounds();if(performance.now()<until)sidebarAnimation=requestAnimationFrame(measure)};
  sidebarAnimation=requestAnimationFrame(measure);
});
$('quickSidebar').addEventListener('transitionend',sendBounds);
api.onCommand?.(receiveCommand);
api.onState(renderBrowser);
api.onKinanDialog(showKinanBox);
api.onKinanDialogCancel(id=>{if(kinanBox?.id===id){kinanBox=null;closeDialog()}});
api.onDownloads?.(list=>{
  if(Array.isArray(list))receiveDownloads(list);
});
api.onLanguageChanged(syncLanguage);
api.onWebsiteFullscreen?.(active=>{
  document.body.classList.toggle('website-fullscreen',active);
  if(active)closeAllPopups(true);
  else{applyToolbarItems();sendBounds()}
  requestAnimationFrame(sendBounds);
});
api.onQuickBookmark?.(tab=>quickBookmarkDialog(tab));
api.onSaveResult(saveResult);
api.onPersistenceError?.(()=>notice('profileSaveError'));
api.onExternalStoreRefused?.(()=>notice('externalStoreRefused'));
api.onAutofillCandidate?.(showAutofillCandidate);
api.onAutofillGeneratedSaved?.(data=>{if(data?.tabId===browser.activeId){notice('vaultGeneratedSaved');refresh()}});

api.onFocusAddress(()=>{$('address').focus();$('address').select()});
api.appVersion().then(version=>{if(typeof version==='string'&&/^\d+\.\d+\.\d+/.test(version)){applicationVersion=version;if(activeModal==='settings'&&settingSection==='about')settingsPanel('about')}}).catch(()=>{});
applyLocale();if(localeSaved)api.setLanguage(locale).catch(()=>{});refresh();loadJeddahPrayers();
uiPreferencesLoaded();
// The first frame hides Home and the tab list until the first tab state arrives; never longer than 1.5 s.
setTimeout(()=>document.body.classList.remove('kx-booting'),1500);
void restoreNativeUiPreferences();

document.addEventListener('click',e=>{
 if(e.target.closest('#historyDeleteSelected')){void deleteHistorySelection();return}
});

setInterval(()=>{if(homeActive())hydrateSiteIcons()},60000);
window.addEventListener('online',()=>{for(const [key,value] of siteIconRequests)if(!value.success)siteIconRequests.delete(key);if(homeActive())hydrateSiteIcons()});

// The same channel carries the Picture-in-Picture notice (page-channels-ipc.js: one PiP replaced another, bug 15).
// A video with no file to save (a stream in pieces, YouTube) says why and offers the recorder; the page menu's «record
// from the player» opens it directly (owner 2026-12-12, batch B item 3).
api.onMediaSaveError?.((key,extra)=>{
  const item={url:extra?.url||'',kind:'video',poster:'',duration:0};
  if(key==='openClip'){if(typeof openClipEditor==='function')void openClipEditor(item);return}
  if(key==='mediaSaveStreamOnly'||key==='mediaSaveYoutube'){notice(key,{label:'mediaSaveRecordInstead',ms:12000,run:()=>void openClipEditor(item)});return}
  notice(['mediaSaveDrm','mediaSaveTwoTracks','mediaSaveLive','pipReplaced'].includes(key)?key:'mediaSaveFailed');
});
api.onClipboardError?.(()=>notice('tabActionError'));
// The floating bar's tools that open one Settings section (VPN setup, the ad blocker's excluded sites, video skip's card).
api.onFloatingAction?.(action=>{if(typeof action==='string'&&/^settings:(vpn|privacy|extensions)$/.test(action))kex.openSettings(action.slice(9));else if(action==='extensions')kex.openSettings('extensions');else if(action==='pdfEditorSettings')kex.openSettings('pdfEditor');else if(action==='shortcuts')kex.openSettings('shortcuts');else if(action==='settings')kex.openSettings();else if(action==='downloads')downloadManager();else if(action==='history')historyManager();else if(action==='adblock')$('adblock')?.click();else if(action==='vpn')$('vpn')?.click()});

// Chrome-style update button (0.9.76): appears once a background download is verified, in every normal window.
// Pressing it asks once, then KINAN closes, the installer runs and KINAN opens again.
// Like Chrome, the button starts in the theme colour and turns orange after 4 days and red after 7 while the update
// waits. The first day a version was seen ready is kept per version in localStorage.
let lastUpdateState=null;
function updateReadySince(version){
 let saved=null;try{saved=JSON.parse(localStorage.getItem('kinan-update-ready')||'null')}catch{}
 if(saved&&saved.v===version&&Number.isFinite(saved.at))return saved.at;
 const at=Date.now();try{localStorage.setItem('kinan-update-ready',JSON.stringify({v:version,at}))}catch{}
 return at;
}
function syncUpdateToolbar(state){
 refreshUpdateDialog(state);
 const button=$('updateToolbar');if(!button)return;
 lastUpdateState=state||null;
 button.hidden=!!browser.private||!(state?.phase==='ready'&&state?.canInstall);
 const version=state?.available?.version||'';
 // The automatic download is seen too: the card opens by itself once per version.
 if(state?.phase==='downloading'&&version&&version!==updateCardAutoVersion&&!browser.private){updateCardAutoVersion=version;openUpdateDialog(true)}
 const days=button.hidden||!version?0:(Date.now()-updateReadySince(version))/864e5;
 if(days>=7)button.dataset.age='urgent';else if(days>=4)button.dataset.age='warn';else delete button.dataset.age;
 // The open update card already says it is ready; the bubble would say it twice.
 if(button.hidden)hideUpdateBubble();else if(!$('updateCard')||$('updateCard').hidden)showUpdateBubble(version);
}
setInterval(()=>{if(lastUpdateState)syncUpdateToolbar(lastUpdateState)},60*60*1000);
// In-KINAN update notice: once per ready version, a small card under the update button filled with the theme's accent
// (the user's own colour, or KINAN's default one). It lifts the shell passively, like the zoom bubble, so it shows over a site.
// The update card (hark/update-progress): a floating card in the window's end corner, opened when the user starts
// the download in Settings > System (or presses Show progress there). Browsing goes on under it. A progress ring with
// the percent, the version change and done of total; close keeps the download going in the background, Cancel stops
// it. Once the verified file is ready: "Install update" / "Later". The install still goes through the main process's
// confirmation (update-feed-install). States redraw it in place, so a focused button keeps its focus.
let updateDialogState=null,updateCardAutoVersion='',updateCardTimer=0;
function updateDialogMarkup(state){
 state=state||{};
 const available=state.available||{},version=String(available.version||''),current=String(state.current||'');
 const phase=String(state.phase||'idle'),fill=(text,v)=>text.replace(/\{[^{}]+\}/,v);
 const mb=bytes=>esc(fill(t('unitMB'),(Math.max(0,Number(bytes)||0)/1048576).toFixed(1)));
 const versions='<p class="kx-upd-versions" dir="ltr">'+esc(current)+'<span class="kx-upd-arrow" aria-hidden="true">'+KinanIcons.svg('arrow-right')+'</span><strong>'+esc(version)+'</strong></p>';
 const close='<button type="button" class="kx-upd-x" data-update-dialog="background" aria-label="'+esc(t('kxUpdateDialogBackground'))+'" title="'+esc(t('kxUpdateDialogBackground'))+'">'+KinanIcons.svg('close')+'</button>';
 const ring=(inner,attrs,kind)=>'<div class="kx-upd-ring"'+attrs+' data-state="'+kind+'"><svg viewBox="0 0 48 48" aria-hidden="true"><circle class="kx-upd-ring-track" cx="24" cy="24" r="20" pathLength="100"/><circle class="kx-upd-ring-fill" cx="24" cy="24" r="20" pathLength="100"/></svg><span class="kx-upd-ring-in">'+inner+'</span></div>';
 const text=(title,sub)=>'<div class="kx-upd-text"><strong class="kx-upd-title" aria-live="polite">'+title+'</strong>'+versions+(sub?'<span class="kx-upd-sub">'+sub+'</span>':'')+'</div>';
 if(phase==='ready')return '<div class="kx-upd-top">'+ring(KinanIcons.svg('check'),' style="--p:100"','ready')+text(esc(fill(t('kxUpdateDialogReady'),version)),esc(t('kxUpdateDialogReadyNote')))+close+'</div>'+
  '<div class="kx-upd-actions"><button type="button" data-update-dialog="later">'+esc(t('updateBubbleLater'))+'</button>'+
  '<button type="button" class="kx-upd-go" data-update-dialog="install">'+esc(t('kxUpdateInstall'))+'</button></div>';
 if(phase==='error')return '<div class="kx-upd-top">'+ring(KinanIcons.svg('close'),' style="--p:100"','error')+text(esc(t('kxUpdateError')),'')+close+'</div>';
 const pct=Math.max(0,Math.min(100,Math.round(Number(state.progress)||0))),size=Number(available.size)||0;
 const label=esc(fill(t('kxUpdateDialogDownloading'),version));
 return '<div class="kx-upd-top">'+ring(pct+'<small>%</small>',' role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct+'" aria-label="'+label+'" style="--p:'+pct+'"','downloading')+
  text(esc(t('kxUpdateDialogTitle')),size?esc(t('kxUpdateProgress')).replace(/\{[^{}]+\}/,mb(size*pct/100)).replace(/\{[^{}]+\}/,mb(size)):'')+close+'</div>'+
  '<div class="kx-upd-foot"><span class="kx-upd-note">'+KinanIcons.svg('lock')+esc(t('kxUpdateDialogVerify'))+'</span>'+
  '<button type="button" class="kx-upd-cancel" data-update-dialog="cancel">'+esc(t('kxUpdateCancel'))+'</button></div>';
}
function refreshUpdateDialog(state){
 if(state)updateDialogState=state;
 const card=$('updateCard');if(!card||card.hidden||!updateDialogState)return;
 const phase=updateDialogState.phase==='ready'||updateDialogState.phase==='error'?updateDialogState.phase:'downloading';
 const ring=card.querySelector('.kx-upd-ring[role="progressbar"]');
 if(card.dataset.phase===phase&&phase==='downloading'&&ring){
  // Same step: only the numbers move.
  const fresh=document.createElement('div');fresh.innerHTML=updateDialogMarkup(updateDialogState);
  const pct=fresh.querySelector('.kx-upd-ring').getAttribute('aria-valuenow');
  ring.setAttribute('aria-valuenow',pct);ring.style.setProperty('--p',pct);
  card.querySelector('.kx-upd-ring-in').innerHTML=fresh.querySelector('.kx-upd-ring-in').innerHTML;
  const sub=card.querySelector('.kx-upd-sub'),next=fresh.querySelector('.kx-upd-sub');if(sub&&next)sub.textContent=next.textContent;
  return;
 }
 card.dataset.phase=phase;card.innerHTML=updateDialogMarkup(updateDialogState);
}
function closeUpdateCard(){clearTimeout(updateCardTimer);const card=$('updateCard');if(card&&!card.hidden){card.hidden=true;card.classList.remove('is-in');overlay()}}
// Over a website the shell is raised while the card shows, and a raised shell takes the page's clicks: the card that
// opened by itself leaves by itself (unless the pointer is on it), and any card leaves on a press outside it.
document.addEventListener('pointerdown',e=>{if(!e.target.closest?.('#updateCard'))closeUpdateCard()},true);
function openUpdateDialog(auto=false){
 if(browser.private)return;
 let card=$('updateCard');
 if(!card){card=document.createElement('section');card.id='updateCard';card.className='kx-upd-card';card.setAttribute('role','region');card.setAttribute('aria-label',t('kxUpdateDialogTitle'));card.hidden=true;document.body.append(card)}
 card.dataset.phase='';card.hidden=false;overlay();
 clearTimeout(updateCardTimer);
 if(auto){updateCardTimer=setTimeout(closeUpdateCard,12000);card.onpointerenter=()=>clearTimeout(updateCardTimer)}else card.onpointerenter=null;
 refreshUpdateDialog(updateDialogState||lastUpdateState||{phase:'downloading'});
 requestAnimationFrame(()=>card.classList.add('is-in'));
 api.updateFeedState?.().then(refreshUpdateDialog).catch(()=>{});
}
document.addEventListener('click',e=>{
 const b=e.target.closest?.('[data-update-dialog]');if(!b)return;
 const action=b.dataset.updateDialog;
 if(action==='cancel')api.updateFeedCancel?.({userInitiated:true}).catch(()=>{});
 if(action==='install'){closeUpdateCard();api.updateFeedInstall({userInitiated:true,confirmed:true}).then(r=>{if(!r?.ok&&r?.error!=='update-feed-cancelled')notice('kxUpdateError');syncUpdateToolbar(r?.state)}).catch(()=>notice('kxUpdateError'));return}
 closeUpdateCard();
});
let updateBubbleTimer=0,updateBubbleShown='';
function hideUpdateBubble(){clearTimeout(updateBubbleTimer);const b=$('updateBubble');if(b&&!b.hidden){b.hidden=true;overlay()}}
function showUpdateBubble(version){
 const anchor=$('updateToolbar');
 if(!version||!anchor||anchor.hidden||browser.private||version===updateBubbleShown)return;
 updateBubbleShown=version;
 let seen='';try{seen=localStorage.getItem('kinan-update-bubble')||''}catch{}
 if(seen===version)return;
 try{localStorage.setItem('kinan-update-bubble',version)}catch{}
 let b=$('updateBubble');
 if(!b){
  b=document.createElement('div');b.id='updateBubble';b.className='update-bubble';b.setAttribute('role','status');b.hidden=true;
  document.body.append(b);
  b.addEventListener('click',e=>{const a=e.target.closest('[data-update-bubble]');if(!a)return;hideUpdateBubble();if(a.dataset.updateBubble==='install')$('updateToolbar')?.click()});
  b.addEventListener('pointerenter',()=>clearTimeout(updateBubbleTimer));
  b.addEventListener('pointerleave',()=>{clearTimeout(updateBubbleTimer);updateBubbleTimer=setTimeout(hideUpdateBubble,4000)});
 }
 b.innerHTML='<strong>'+esc(t('kxUpdateReadyTitle').replace('{v}',version))+'</strong><p>'+esc(t('kxUpdateReadyBody'))+'</p>'+
  '<div class="update-bubble-actions"><button type="button" data-update-bubble="later">'+esc(t('updateBubbleLater'))+'</button>'+
  '<button type="button" class="update-bubble-go" data-update-bubble="install">'+esc(t('updateBubbleNow'))+'</button></div>';
 b.hidden=false;positionChromePopover(b,anchor,300);overlay();
 clearTimeout(updateBubbleTimer);updateBubbleTimer=setTimeout(hideUpdateBubble,12000);
}
$('updateToolbar')?.addEventListener('click',()=>{
 if(browser.private)return;
 api.updateFeedInstall({userInitiated:true}).then(r=>{if(!r?.ok&&r?.error!=='update-feed-cancelled')notice('kxUpdateError');syncUpdateToolbar(r?.state)}).catch(()=>notice('kxUpdateError'));
});
api.onUpdateFeedState?.(syncUpdateToolbar);
api.updateFeedState?.().then(syncUpdateToolbar).catch(()=>{});
