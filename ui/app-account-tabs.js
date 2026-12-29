// A split view's tab is built the same way (app-toolbar.js), its two pages as the mini tabs.
// A site tab with several accounts opens in place (sami): in the horizontal strip it widens, in the vertical list and the
// icon rail it grows downward, and its accounts show as mini tabs inside it (styles: the end of zen-sheet.css). One tab is
// open at a time and nothing is raised over the page. While the pointer keeps moving in the strip nothing folds or trades
// places; a tab that opens or stays under the pointer keeps its leading edge (a held gap takes the room the other one left).
// Loaded after app-managers.js; renderBrowser (app-toolbar.js) calls acctAfterPaint after it rebuilds the tiles.
const ACCT_OPEN_MS=220,ACCT_PEEK_MS=420,ACCT_FOLD_MS=320;
// The held gap closes itself (the 0.9.165 leak: it stayed until the pointer left the strip). After the fold the hold
// keeps the tile under the pointer still for ACCT_SETTLE_MS, then eases the margin away in ACCT_SETTLE_DUR, so the
// tile never jumps and the strip is whole again in well under a second (reduced motion: closed at once).
const ACCT_SETTLE_MS=120,ACCT_SETTLE_DUR=380;
let acctOpen='',acctPending='',acctOpenTimer=0,acctFoldTimer=0,acctHold=null,acctPointer=null,acctQuietFocus=false,acctMode='',acctSettleTimer=0,acctSettle=0;
const acctVertical=()=>document.body.classList.contains('kx-vertical-tabs');
const acctTile=group=>group?$('tabs').querySelector('.tab[data-site="'+CSS.escape(group)+'"]'):null;
const acctKeyOf=tile=>tile.dataset.site?'g:'+tile.dataset.site:'t:'+tile.dataset.activate;
// The edge a tile is read from: the top in a list, the reading start in the strip.
function acctEdge(el){const r=el.getBoundingClientRect();return acctVertical()?r.top:document.documentElement.dir==='rtl'?r.right:r.left}
function acctMark(){
  for(const tile of $('tabs').querySelectorAll('.tab')){
    tile.classList.toggle('accounts-open',!!acctOpen&&tile.dataset.site===acctOpen);
    const gap=acctHold&&acctHold.key===acctKeyOf(tile)?acctHold.px+'px':'';
    tile.style.marginInlineStart=acctVertical()?'':gap;tile.style.marginBlockStart=acctVertical()?gap:'';
  }
  if(typeof fitTabsWidth==='function')fitTabsWidth();
}
function acctSettleCancel(){clearTimeout(acctSettleTimer);acctSettleTimer=0;if(acctSettle){cancelAnimationFrame(acctSettle);acctSettle=0}}
function acctSettleSoon(){acctSettleCancel();if(!acctHold||acctOpen)return;acctSettleTimer=setTimeout(acctSettleGap,ACCT_SETTLE_MS)}
function acctSettleGap(){
 acctSettleTimer=0;if(!acctHold||acctOpen)return;
 const reduce=document.body.classList.contains('kx-reduced-motion')||matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(reduce){acctHold=null;acctMark();return}
 const tile=[...$('tabs').querySelectorAll('.tab')].find(t=>acctKeyOf(t)===acctHold.key);
 if(!tile){acctHold=null;acctMark();return}
 const from=acctHold.px,t0=performance.now();
 const step=now=>{
  acctSettle=0;
  if(!acctHold||acctOpen)return; // a new open re-holds with its own measure; the old run stops there
  const k=Math.min(1,(now-t0)/ACCT_SETTLE_DUR),eased=1-Math.pow(1-k,3);
  acctHold.px=Math.max(0,from*(1-eased));acctMark();
  if(k<1){acctSettle=requestAnimationFrame(step);return}
  acctHold=null;acctMark();
 };
 acctSettle=requestAnimationFrame(step);
}
// anchor: the tile that must not move (the one under the pointer or holding the keyboard).
function setAccountsOpen(group,anchor){
  clearTimeout(acctOpenTimer);acctPending='';clearTimeout(acctFoldTimer);acctFoldTimer=0;
  acctSettleCancel(); // an open or a fresh fold re-holds with its own measure
  const scroller=tabScroller(),sx=scroller.scrollLeft,sy=scroller.scrollTop;
  const key=anchor?.isConnected?acctKeyOf(anchor):'',before=key?acctEdge(anchor):0;
  previewBlocked();hideTabPreview();window.KINAN_HINT?.hide();
  if(group&&group!==acctOpen)window.KINAN_CLOSE_GUARD?.arm(); // its mini tabs' × have just appeared
  acctOpen=group;acctHold=null;acctMark();scroller.scrollLeft=sx;scroller.scrollTop=sy;
  if(key){
    const forward=acctVertical()||document.documentElement.dir!=='rtl'?1:-1,gap=(before-acctEdge(anchor))*forward;
    if(gap>.5){acctHold={key,px:gap};acctMark();scroller.scrollLeft=sx;scroller.scrollTop=sy}
  }
  acctSettleSoon(); // a fold keeps its hold a breath, then closes the gap softly; an open leaves it be
  previewBlocked(); // the hover card waits a moment after the tab folds, as after any panel
  if(acctVertical())return;
  const tile=acctTile(group);
  if(!tile){if(!$('tabs').classList.contains('is-scrolling'))scroller.scrollLeft=0;return}
  // A full strip scrolls just enough to show the mini tabs, never so far that the site icon leaves the pointer.
  const box=scroller.getBoundingClientRect(),r=tile.getBoundingClientRect(),rtl=document.documentElement.dir==='rtl';
  // The cap is what the tab grew by (its width less the resting tile): that much leaves the pointer on it; less clips its end.
  const rest=parseFloat(getComputedStyle($('tabs')).getPropertyValue('--tab-tile'))||40;
  const over=Math.min(rtl?box.left-r.left:r.right-box.right,r.width-rest);
  if(over>0)scroller.scrollLeft+=rtl?-over:over;
}
const acctKeyboardInside=()=>{const a=document.activeElement,tile=acctTile(acctOpen);return !!tile&&tile.contains(a)&&a.matches(':focus-visible')};
function acctFold(){
  acctFoldTimer=0;if(!acctOpen||acctKeyboardInside())return;
  // Resting on another tab of the strip: that one stays where it is.
  const under=acctPointer&&document.elementFromPoint(acctPointer.x,acctPointer.y)?.closest('#tabs .tab');
  setAccountsOpen('',under&&under.dataset.site!==acctOpen?under:null);
}
function acctFoldSoon(restart){if(restart){clearTimeout(acctFoldTimer);acctFoldTimer=0}if(acctOpen&&!acctFoldTimer)acctFoldTimer=setTimeout(acctFold,ACCT_FOLD_MS)}
function acctCancelOpen(){clearTimeout(acctOpenTimer);acctPending=''}
document.addEventListener('pointermove',e=>{
  acctPointer={x:e.clientX,y:e.clientY};
  if(e.buttons)return; // a press or a drag never moves tabs under itself
  const tile=e.target.closest?.('#tabs .tab.site-group'),inStrip=!!e.target.closest?.('#verticalTabs,#browserChrome .tabstrip');
  if(!inStrip&&acctHold&&!acctOpen){acctSettleCancel();acctHold=null;acctMark()}
  const group=tile?.dataset.site||'';
  if(group){
    clearTimeout(acctFoldTimer);acctFoldTimer=0;
    if(group===acctOpen){acctCancelOpen();return}
    // With one tab already open, another opens only once the pointer rests on it (each move restarts the wait).
    if(!acctOpen&&acctPending===group)return;
    acctCancelOpen();acctPending=group;
    // The icon rail that expands on hover opens first, then the tab inside it.
    const wait=pref.verticalTabsHoverExpand===true&&document.body.classList.contains('kx-vertical-icons')?ACCT_PEEK_MS:ACCT_OPEN_MS;
    acctOpenTimer=setTimeout(()=>{acctPending='';const now=acctTile(group);if(now)setAccountsOpen(group,now)},wait);
    return;
  }
  acctCancelOpen();
  if(acctOpen)acctFoldSoon(inStrip);
},true);
// The pointer left the shell (for the page or another window). A raise can report a leave although nothing moved.
document.addEventListener('pointerout',e=>{
  if(e.relatedTarget)return;
  acctCancelOpen();acctPointer=null;
  if(acctTile(acctOpen)?.matches(':hover'))return;
  if(acctOpen)acctFoldSoon(false);else if(acctHold){acctSettleCancel();acctHold=null;acctMark()}
},true);
window.addEventListener('blur',()=>{acctCancelOpen();if(acctOpen&&!acctTile(acctOpen)?.matches(':hover'))setAccountsOpen('')});
document.addEventListener('pointerdown',e=>{
  acctCancelOpen();
  if(acctOpen&&!e.target.closest?.('#tabs,#verticalTabs,#browserChrome .tabstrip,#tabContext,#kxSubmenu'))setAccountsOpen('');
},true);
// A drag takes the tab as it is; it folds once the drag has its picture.
$('tabs').addEventListener('dragstart',()=>{acctCancelOpen();if(acctOpen||acctHold)setTimeout(()=>setAccountsOpen(''),0)});
// Keyboard: focus on a site tab opens it, Tab walks the mini tabs, arrows move between them, Escape folds back to the tab.
$('tabs').addEventListener('focusin',e=>{
  const tile=e.target.closest('.tab.site-group');
  if(!tile||acctQuietFocus||tile.dataset.site===acctOpen||!e.target.matches(':focus-visible'))return;
  setAccountsOpen(tile.dataset.site,tile);
});
$('tabs').addEventListener('focusout',()=>setTimeout(()=>{
  const tile=acctTile(acctOpen);
  if(tile&&!tile.contains(document.activeElement)&&!tile.matches(':hover'))acctFoldSoon(false);
},0));
function acctFocusQuietly(el,visible){acctQuietFocus=true;el.focus({preventScroll:true,...(visible?{focusVisible:true}:{})});acctQuietFocus=false}
$('tabs').addEventListener('keydown',e=>{
  const tile=e.target.closest('.tab.site-group');if(!tile)return;
  const open=tile.dataset.site===acctOpen,mini=e.target.closest('.site-acc-cell')?.querySelector('.site-acc');
  if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();acctFocusQuietly(tile,true);setAccountsOpen('');return}
  if(e.target===tile){
    if(e.key==='ArrowDown'){e.preventDefault();if(!open)setAccountsOpen(tile.dataset.site,tile);(tile.querySelector('.site-acc.on')||tile.querySelector('.site-acc'))?.focus({focusVisible:true})}
    return;
  }
  if(!mini)return;
  const list=[...tile.querySelectorAll('.site-acc')],forward=acctVertical()?'ArrowDown':document.documentElement.dir==='rtl'?'ArrowLeft':'ArrowRight';
  const back=acctVertical()?'ArrowUp':forward==='ArrowLeft'?'ArrowRight':'ArrowLeft';
  if(e.key===forward||e.key===back){e.preventDefault();list[(list.indexOf(mini)+(e.key===forward?1:-1)+list.length)%list.length].focus({focusVisible:true})}
  else if(e.key==='Delete'){e.preventDefault();api.closeTab(+mini.dataset.activateMember)}
});
// What holds the keyboard inside the tiles, so that a rebuild can give it back.
function acctFocusKey(){
  const a=document.activeElement;if(!a||!$('tabs').contains(a))return null;
  const visible=a.matches(':focus-visible');
  for(const name of ['data-activate-member','data-close-member','data-detach-member','data-end-split'])if(a.hasAttribute(name))return{sel:'['+name+'="'+a.getAttribute(name)+'"]',site:a.closest('.tab').dataset.site,visible};
  return a.classList.contains('site-group')?{sel:'.tab[data-site="'+CSS.escape(a.dataset.site)+'"]',visible}:null;
}
function acctAfterPaint(focus){
  const mode=[acctVertical(),document.body.classList.contains('kx-vertical-icons'),document.documentElement.dir].join();
  if(mode!==acctMode){acctMode=mode;acctHold=null;acctSettleCancel()}
  if(acctOpen&&!acctTile(acctOpen)){acctOpen='';acctHold=null;acctSettleCancel()}
  acctMark();
  if(!focus)return;
  let el=$('tabs').querySelector(focus.sel);
  // The held mini tab is gone (closed or separated): the keyboard stays on the open site tab, else on the current tab.
  if(!el&&focus.visible&&focus.site)el=acctTile(focus.site)?.querySelector('.site-acc')||$('tabs').querySelector('.tab.current');
  if(el)acctFocusQuietly(el,focus.visible);
}
