'use strict';
/* KINAN shell UI, part of app.js: the address bar notice for windows and redirects the blocker refused on the
   current page (tabs-controller.js noteBlocked). A small icon only, as in Chrome; pressing it shows how many were
   blocked and where they wanted to go, with "Allow once" (opens them now) and "Always allow on this site" (saves
   the site's pop-up permission, then opens them). Nothing pops up on its own. */
function blockedForActiveTab(){
  const tab=browser.tabs.find(item=>item.id===browser.activeId);
  return tab&&tab.blocked&&tab.blocked.count>0&&/^https?:/i.test(tab.url||'')?{tab,blocked:tab.blocked}:null;
}
function syncPopupBlocked(){
  const key=$('popupBlockedKey'),panel=$('popupBlockedBubble');if(!key||!panel)return;
  const current=blockedForActiveTab();
  key.hidden=!current;
  if(current){
    const label=t('popupBlockedTitle');key.title=label;key.setAttribute('aria-label',label);
    key.dataset.count=String(Math.min(99,current.blocked.count));
  }
  if(!current&&!panel.hidden)closePopupBlockedBubble();
  else if(current&&!panel.hidden&&panel.dataset.tabId!==String(current.tab.id))closePopupBlockedBubble();
}
function renderPopupBlockedBubble(){
  const current=blockedForActiveTab(),panel=$('popupBlockedBubble');if(!current||!panel)return;
  const {tab,blocked}=current,items=Array.isArray(blocked.items)?blocked.items:[];
  const count=KINAN_TEXT.msg('popupBlockedCount',{n:blocked.count});
  panel.dataset.tabId=String(tab.id);
  // Dialog v3 card (app-toolbar.js kd3Head): the page's site as the chip, the blocked addresses in one detail well, the
  // main action last («Done» a quiet text button, so with three they stack: Allow once, Always allow, Done).
  let site='';try{site=new URL(tab.url).host}catch{}
  panel.classList.add('kd3');
  panel.innerHTML=kd3Head({icon:'popup-blocked',title:t('popupBlockedTitle'),site,
      close:'<button type="button" class="dialog-close kd3-x" data-popup-blocked="close" title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button>'})+
    '<p class="kd3-body popup-blocked-summary">'+count+'</p>'+
    (items.length?'<ul class="kd3-list popup-blocked-list">'+items.slice(-5).map(item=>'<li><bdi dir="ltr">'+esc(item.host||'')+'</bdi><span>'+esc(t(item.kind==='redirect'?'popupBlockedRedirect':'popupBlockedWindow'))+'</span></li>').join('')+'</ul>':'')+
    '<div class="chrome-popover-actions">'+
    '<button type="button" class="kd3-quiet" data-popup-blocked="close">'+esc(t('popupBlockedDone'))+'</button>'+
    (browser.private?'':'<button type="button" data-popup-blocked="always">'+esc(t('popupBlockedAlwaysAllow'))+'</button>')+
    (items.length?'<button type="button" class="primary" data-popup-blocked="once">'+esc(t('popupBlockedAllowOnce'))+'</button>':'')+'</div>';
  closeDownloadsPopover();panel.hidden=false;$('popupBlockedKey').setAttribute('aria-expanded','true');
  positionChromePopover(panel,$('address'),360);overlay(true);kd3FitActions(panel);
}
function closePopupBlockedBubble(){
  const panel=$('popupBlockedBubble');if(!panel||panel.hidden)return;
  panel.hidden=true;$('popupBlockedKey')?.setAttribute('aria-expanded','false');overlay(!!activeModal||!$('menu').hidden);
}
$('popupBlockedKey').onclick=()=>{if($('popupBlockedBubble').hidden)renderPopupBlockedBubble();else closePopupBlockedBubble()};
$('popupBlockedBubble').onclick=async event=>{
  const action=event.target.closest('[data-popup-blocked]')?.dataset.popupBlocked;if(!action)return;
  const current=blockedForActiveTab();closePopupBlockedBubble();
  if(action==='close'||!current)return;
  if(action==='always'){
    const ok=await api.sitePermissionSet(current.tab.url,'popups','allow').catch(()=>false);
    notice(ok?'popupBlockedAllowedSaved':'kxOperationFailed');
  }
  await api.popupAllowOnce(current.tab.id).catch(()=>false);
};
