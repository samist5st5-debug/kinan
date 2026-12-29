'use strict';
// The sidebar's «on hover» peek over a website (moved verbatim from ui/app-events.js; same global scope, loads right after it).
// «الشريط الجانبي» set to «عند المرور» over a website (owner, 2026-12-04). The page covers the window edge where the hidden
// sidebar's hover strip lies, so main watches the page's outer edge instead (view-layout.js sidebarEdge) and says when
// the pointer rests there. After a short rest the sidebar slides in (kx-sidebar-peek, the same slide as on Home) and the
// shell is raised passively over the page (app.js passiveOverlayOnly), like the expanded tab rail: the page keeps the
// keyboard and its wheel. It folds once the pointer is away from it. Nothing is reserved and nothing is raised while it
// is hidden, so the page edge keeps its clicks and wheel.
const SIDEBAR_PEEK_MS=140,SIDEBAR_FOLD_MS=260;let sidebarPeekTimer=0;
// Over a website the revealed bar is shown by main in the window's side-peek view (electron/side-peek-view.js), NOT by
// raising the shell (owner 2026-12-09: «the favourites bar shakes when the sidebar shows», back after earlier fixes).
// Raising and lowering the shell reorders the window's native views, and on Windows that repaints the bars for a frame.
// The shell lays its own bar out where it will show but under the page (kx-sidebar-ghost: unseen, nothing moves on
// screen), main pictures it from there and shows the pictures in the view; the view's pointer comes back here as
// kinan:side-peek-event (hover: its tip through the tip view; press: the real button; leave: fold). Only if main refuses
// (not a browser window) does the bar fall back to the raised shell. scripts/side-peek-steady-runtime.js.
let sidePeekAsk=0,sidePeekHover=false,sidePeekFallback=false;
const sidePeeked=()=>document.body.classList.contains('kx-sidebar-peek')||document.body.classList.contains('kx-sidebar-ghost');
function sidePeekData(){
  const bar=$('quickSidebar'),r=bar.getBoundingClientRect(),right=document.body.dataset.kxSide==='right';
  // The rounded joint beside the bar's top (zen-sheet.css 1b) is part of the picture: the page's radius and 1px.
  const joint=Math.ceil(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-frame-r'))||0),extra=joint?joint+1:0;
  const rect={x:right?r.left-extra:r.left,y:r.top,width:r.width+extra,height:r.height};
  const buttons=[...bar.querySelectorAll('[data-kx-sidebar]')].map(b=>{const q=b.getBoundingClientRect();return{key:b.dataset.kxSidebar,x:q.left-rect.x,y:q.top-rect.y,width:q.width,height:q.height}});
  return{rect,barWidth:r.width,corner:joint,side:right?'right':'left',buttons};
}
function sidePeekTip(key){
  const button=key?$('quickSidebar')?.querySelector('[data-kx-sidebar="'+CSS.escape(key)+'"]'):null;
  if(button)button.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));else window.KINAN_HINT?.hide?.(0);
}
// The hover picture (electron/side-peek-view.js) must be the buttons' REAL hover look, never a look written by hand
// (owner 2026-12-09: «no unwanted colours»): every stylesheet rule with :hover gets a twin with .kx-hover-shot in its
// place, inserted right after it (same specificity, same order), and the bar and its buttons take that class
// for the one frame main pictures (only those: they are under the page then, and the bars on screen never change). Sheets are read once each; a sheet that is
// replaced (a theme pack's <style>) is read again. scripts/side-peek-colors-runtime.js.
const sidePeekShotSheets=new WeakSet();
function sidePeekHoverTwins(list){
  for(let i=0;i<list.cssRules.length;i++){
    const rule=list.cssRules[i];
    if(rule.cssRules&&!(rule instanceof CSSStyleRule)){sidePeekHoverTwins(rule);continue}
    const sel=rule.selectorText;
    if(!sel||!sel.includes(':hover')||sel.includes('kx-hover-shot'))continue;
    try{list.insertRule(rule.cssText.replace(sel,sel.replace(/:hover\b/g,'.kx-hover-shot')),i+1);i++}catch{}
  }
}
function sidePeekHot(on){
  if(on)for(const sheet of document.styleSheets){if(sidePeekShotSheets.has(sheet))continue;try{sidePeekHoverTwins(sheet);sidePeekShotSheets.add(sheet)}catch{}}
  const bar=$('quickSidebar');
  document.body.classList.toggle('kx-sidebar-hot',on);
  bar?.classList.toggle('kx-hover-shot',on); // the bar and its buttons only: they lie under the page, so nothing on screen changes
  for(const b of bar?.querySelectorAll('[data-kx-sidebar]')||[])b.classList.toggle('kx-hover-shot',on);
  return true;
}
function setSidebarPeek(on){
  const b=document.body,bar=$('quickSidebar');
  if(on&&(!bar||bar.hidden||!b.classList.contains('kx-sidebar-auto')||b.classList.contains('website-fullscreen')))on=false;
  clearTimeout(sidebarPeekTimer);sidebarPeekTimer=0;
  if(!on&&b.classList.contains('kx-sidebar-ghost')){
    sidePeekAsk++;sidePeekHover=false;b.classList.remove('kx-sidebar-ghost');window.KINAN_HINT?.hide?.(0);
    api.sidePeek?.(null).catch(()=>{});
    return;
  }
  if(on&&!sidePeekFallback&&document.documentElement.classList.contains('page-framed')&&typeof api.sidePeek==='function'&&!b.classList.contains('kx-sidebar-peek')){
    if(b.classList.contains('kx-sidebar-ghost'))return;
    b.classList.add('kx-sidebar-ghost');sidePeekHover=false;
    const ask=++sidePeekAsk;
    const refused=()=>{if(ask!==sidePeekAsk)return;b.classList.remove('kx-sidebar-ghost');sidePeekFallback=true;try{setSidebarPeek(true)}finally{sidePeekFallback=false}};
    // Laid out where it will show (two frames), then pictured and shown by main.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(ask!==sidePeekAsk||!b.classList.contains('kx-sidebar-ghost'))return;
      api.sidePeek(sidePeekData()).then(ok=>{if(ok!==true&&ok!=='stale')refused()},refused);
    }));
    return;
  }
  if(b.classList.contains('kx-sidebar-peek')===on)return;
  b.classList.toggle('kx-sidebar-peek',on);
  if(on)document.addEventListener('pointermove',sidebarPeekAway,true);else document.removeEventListener('pointermove',sidebarPeekAway,true);
  overlay();
}
function sidebarPeekFold(){clearTimeout(sidebarPeekTimer);sidebarPeekTimer=setTimeout(()=>setSidebarPeek(false),SIDEBAR_FOLD_MS)}
// Over the raised shell the page hears nothing: the shell itself folds the sidebar when the pointer is clear of it.
function sidebarPeekAway(e){
  const bar=$('quickSidebar'),r=bar?.getBoundingClientRect();if(!r)return;
  const near=e.clientX>=r.left-8&&e.clientX<=r.right+8&&e.clientY>=r.top;
  if(near||bar.contains(document.activeElement)&&document.body.classList.contains('kx-keyboard-navigation')){clearTimeout(sidebarPeekTimer);sidebarPeekTimer=0}
  else if(!sidebarPeekTimer)sidebarPeekFold();
}
api.onSidebarEdge?.(on=>{
  if(on){if(sidePeeked()){clearTimeout(sidebarPeekTimer);sidebarPeekTimer=0;return}
    clearTimeout(sidebarPeekTimer);sidebarPeekTimer=setTimeout(()=>setSidebarPeek(true),SIDEBAR_PEEK_MS);return}
  if(!sidePeeked()){clearTimeout(sidebarPeekTimer);sidebarPeekTimer=0;return}
  if(document.body.classList.contains('kx-sidebar-ghost')?!sidePeekHover:!$('quickSidebar')?.matches(':hover'))sidebarPeekFold();
});
// The side-peek view's pointer (electron/side-peek-view.js).
api.onSidePeekEvent?.(e=>{
  if(!document.body.classList.contains('kx-sidebar-ghost'))return;
  if(e.type==='hover'){sidePeekHover=true;clearTimeout(sidebarPeekTimer);sidebarPeekTimer=0;sidePeekTip(e.key);return}
  if(e.type==='leave'){sidePeekHover=false;sidePeekTip('');sidebarPeekFold();return}
  if(e.type==='press'){const button=$('quickSidebar')?.querySelector('[data-kx-sidebar="'+CSS.escape(e.key)+'"]');setSidebarPeek(false);button?.click()}
});
$('quickSidebar')?.addEventListener('pointerenter',()=>{if(document.body.classList.contains('kx-sidebar-peek')){clearTimeout(sidebarPeekTimer);sidebarPeekTimer=0}});
$('quickSidebar')?.addEventListener('pointerleave',()=>{if(document.body.classList.contains('kx-sidebar-peek'))sidebarPeekFold()});
// A button press does its job and the sidebar slides away.
$('quickSidebar')?.addEventListener('click',e=>{if(e.target.closest('[data-kx-sidebar]')&&document.body.classList.contains('kx-sidebar-peek'))setSidebarPeek(false)});
