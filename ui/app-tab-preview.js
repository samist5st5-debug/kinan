'use strict';
// Tab hover preview, like Chrome's hover card (Settings › Appearance: «Tab preview on hover», off by default, and
// «Show the page picture in the preview», on by default): resting the pointer on another tab for a moment shows a
// card under it with the page title and its site and, under them, a picture of the page. The picture is the one the
// main process took while that page was last on screen (electron/tab-snapshots.js: on leaving the tab, and for the
// tab in front when the pointer enters the strip), held in memory only. With pictures off, or before a page was ever
// pictured, the card shows the title and site alone. The card is KINAN's own, in the theme's colors; while previews
// are on, the tab's native tooltip is held back so Windows never draws its own box over it.
let tabPreviewFor='',tabPreviewGeneration=0,tabPicturesAsked=false,tabPreviewRaisedAt=0,tabPreviewLeaveCheck=null;
// Showing the card draws the shell above the page (a passive overlay). On Windows that change of the window's views
// can itself send the strip a pointerleave and the window a blur although the pointer has not moved; those arrive just
// after the raise. Within this window a leave is only believed once the pointer actually moves off the strip, and a
// blur is ignored.
const TAB_PREVIEW_SETTLE_MS=400;
// One timing and glide with every tip (KinanMotion.tips): the first card waits --t-card-delay; within --t-tip-warm of the
// last one the next opens at once and glides from tab to tab (jumps under reduced motion).
const tabPreviewTiming=KinanMotion.tips({wait:'--t-card-delay'});
const tabPreviewSettling=()=>performance.now()-tabPreviewRaisedAt<TAB_PREVIEW_SETTLE_MS;
const tabPreviewOn=()=>pref?.tabHoverPreview===true;
const tabPicturesOn=()=>tabPreviewOn()&&pref?.tabPreviewImages!==false&&typeof api.tabPreview==='function';
// The window takes pictures only once a card asked for one; turning pictures off tells it to drop them and stop.
function syncTabPictures(){
  if(tabPicturesOn()){tabPicturesAsked=true;api.tabPreview(browser.activeId).catch(()=>{});return}
  if(tabPicturesAsked&&typeof api.tabPreview==='function'){tabPicturesAsked=false;api.tabPreview(null).catch(()=>{})}
}
function tabPreviewCard(){
  let card=$('tabPreview');
  if(!card){card=document.createElement('div');card.id='tabPreview';card.className='tab-preview';card.setAttribute('role','tooltip');card.hidden=true;document.body.append(card)}
  return card;
}
function hideTabPreview(){
  tabPreviewTiming.gone();tabPreviewFor='';tabPreviewGeneration++;dropTabPreviewLeaveCheck();
  const card=$('tabPreview');if(card&&!card.hidden){card.hidden=true;card.replaceChildren();overlay(hasOpenOverlay())}
}
// As in Firefox, the card starts at the tab's own edge: under a tab of the top strip, from the tab's start edge; beside
// a row of the vertical list (open or folded to icons), from the row's top, just past the list. Kept inside the window.
function placeTabPreview(card,node){
  const box=node.getBoundingClientRect(),edge=8,w=card.offsetWidth,h=card.offsetHeight,ltr=document.documentElement.dir==='ltr';
  const rail=node.closest('#verticalTabs')?.getBoundingClientRect();
  let left,top;
  if(rail){left=ltr?rail.right+6:rail.left-w-6;top=Math.min(box.top,window.innerHeight-h-edge)}
  else{left=ltr?box.left:box.right-w;top=box.bottom+6}
  left=Math.max(edge,Math.min(left,window.innerWidth-w-edge));
  tabPreviewTiming.place(card,Math.round(left),Math.round(Math.max(edge,top)));
}
// The tab a hovered node stands for: a tab tile (data-activate) or a tab's face in a folded group's folder tile.
const previewTabId=node=>node?.dataset?.activate||node?.dataset?.previewTab||'';
function showTabPreview(node){
  const id=previewTabId(node),tab=browser.tabs.find(x=>String(x.id)===String(id));
  if(node.dataset.previewTab)node=node.closest('.tab-group-heading')||node; // the card starts at the folder tile's edge
  if(!tab||tab.id===browser.activeId){hideTabPreview();return}
  const card=tabPreviewCard(),generation=++tabPreviewGeneration;tabPreviewFor=String(tab.id);
  let host='';try{host=new URL(tab.url).hostname.replace(/^www\./,'')}catch{}
  const icon=iconData(tab.favicon)?'<img alt="" src="'+esc(tab.favicon)+'">':KinanIcons.svg(kinanPageIcon(tab.url)||'globe');
  const group=browser.groups?.find(item=>item.id===tab.groupId);
  const account=browser.accounts?.find(item=>item.id===tab.accountId);
  const context=[account?.name,group?.name,tab.sleeping?t('cvAsleep'):''].filter(Boolean);
  card.innerHTML='<div class="tab-preview-head"><div class="tab-preview-icon" aria-hidden="true">'+icon+'</div>'+
    '<div class="tab-preview-copy"><strong dir="auto">'+esc(displayTab(tab))+'</strong>'+
    (host?'<span dir="ltr">'+esc(host)+'</span>':'')+'</div></div>'+
    '<div class="tab-preview-shot" hidden></div>'+
    (context.length?'<div class="tab-preview-context">'+context.map(value=>'<bdi>'+esc(value)+'</bdi>').join(' · ')+'</div>':'');
  if(card.hidden)tabPreviewRaisedAt=performance.now();
  card.hidden=false;placeTabPreview(card,node);overlay(true);
  if(!tabPicturesOn()||!/^https?:/i.test(tab.url||''))return;
  api.tabPreview(tab.id).then(src=>{
    if(generation!==tabPreviewGeneration||!tabPicturesOn()||!src||!/^data:image\/(png|jpeg);base64,/.test(src))return;
    const shot=card.querySelector('.tab-preview-shot');if(!shot)return;
    const img=new Image();img.alt='';
    img.onload=()=>{
      if(generation!==tabPreviewGeneration||!tabPicturesOn())return;
      if(!node.isConnected||browser.activeId===tab.id){hideTabPreview();return}
      shot.replaceChildren(img);shot.hidden=false;placeTabPreview(card,node);
    };
    img.src=src;
  }).catch(()=>{});
}
// The hover card never shows while any other card, menu or popover is open, and waits ~1s after the last one closed.
// A tile with several accounts opens in place instead (app-account-tabs.js), and while one is open no card shows.
const PREVIEW_QUIET_MS=1000,PREVIEW_PANELS=['menu','tabContext','bookmarkBarMenu','toolbarMoreMenu','tabOverflowMenu','homeAddMenu','downloadsPopover','siteInfoPopover','adBlockPopover','videoSkipPopover','screenshotPopover','priceWatchPopover','readerPopover','notePopover','groupPopover','addonsLauncher','translateHint','addressSuggest'];
let panelWasOpen=false,previewQuietUntil=0;
function previewBlocked(){
  const open=!!activeModal||!!document.querySelector('#tabs .tab.accounts-open')||PREVIEW_PANELS.some(id=>{const p=$(id);return p&&!p.hidden});
  if(open){panelWasOpen=true;return true}
  if(panelWasOpen){panelWasOpen=false;previewQuietUntil=performance.now()+PREVIEW_QUIET_MS}
  return performance.now()<previewQuietUntil;
}
// Watch the panels' hidden flags so the quiet time starts when one closes, not at the next pointer event.
new MutationObserver(()=>{if(previewBlocked())hideTabPreview()}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden']});
$('tabs').addEventListener('pointerover',event=>{
  if(!tabPreviewOn())return;
  const node=event.target.closest?.('[data-preview-tab],[data-activate]');if(!node||!$('tabs').contains(node)){hideTabPreview();return}
  if(node.classList.contains('site-group')||previewBlocked()){hideTabPreview();return}
  const name=node.querySelector('.tabname[title]');if(name){name.dataset.title=name.title;name.removeAttribute('title')}
  if(tabPreviewFor===previewTabId(node))return;
  tabPreviewTiming.later(()=>showTabPreview(node),()=>tabPreviewOn()&&node.isConnected&&node.matches(':hover')&&!previewBlocked());
});
// Entering the strip is the moment before a click on another tab: the page in front is pictured now.
$('tabs').addEventListener('pointerenter',()=>{if(tabPreviewOn()||tabPicturesAsked)syncTabPictures()});
function dropTabPreviewLeaveCheck(){if(tabPreviewLeaveCheck){document.removeEventListener('pointermove',tabPreviewLeaveCheck,true);tabPreviewLeaveCheck=null}}
$('tabs').addEventListener('pointerleave',()=>{
  if($('tabPreview')?.hidden===false&&tabPreviewSettling()){
    // Possibly the raise itself: keep the card until the pointer really moves somewhere off the strip.
    dropTabPreviewLeaveCheck();
    tabPreviewLeaveCheck=event=>{if(!$('tabs').contains(event.target)){hideTabPreview()}else dropTabPreviewLeaveCheck()};
    document.addEventListener('pointermove',tabPreviewLeaveCheck,true);
    return;
  }
  hideTabPreview();
});
$('tabs').addEventListener('pointerdown',hideTabPreview,true);
window.addEventListener('blur',()=>{if(!tabPreviewSettling())hideTabPreview()});
