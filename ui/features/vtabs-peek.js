// The vertical tab list's expand-on-hover peek and the pinned list's glide (moved verbatim from ui/app-toolbar.js; same global scope, loads right after it; sloppy mode like its source, whose 'use strict' is not a directive).
// Expand on hover (Settings › Appearance): the icon list opens to its full width while the pointer is on it and folds
// back when it leaves. The page is moved over, not covered: the list is part of the shell, which sits under the page.
let vtabsPeekTimer=0;
// The rail changes width under the pointer, so the rows re-flow: keep the list on the tile it showed instead of revealing the
// current tab. That reveal (keepActiveTabVisible) used to yank the row away from the pointer the moment the rail opened.
// The anchor is the tile under the pointer when there is one (the rail opens under it), else the first one in view. When the
// rows sit higher than the tiles did and the list cannot scroll up far enough, a spacer at the top of the list (padding,
// dropped when the list folds) keeps that tile under the pointer: no jump of the rows as the list opens.
function vtabsPeekAnchor(){
  const sc=tabScroller();if(!sc)return null;
  const box=sc.getBoundingClientRect(),tiles=[...sc.querySelectorAll('.tab')],pt=typeof acctPointer!=='undefined'?acctPointer:null;
  const under=pt?tiles.find(t=>{const r=t.getBoundingClientRect();return pt.y>=r.top&&pt.y<=r.bottom}):null;
  const top=under||tiles.find(t=>t.getBoundingClientRect().top>=box.top-1)||tiles[0];
  return top?{sc,id:top.dataset.activate,site:top.dataset.site||'',y:top.getBoundingClientRect().top}:null;
}
function vtabsPeekRestore(anchor){
  if(!anchor||!anchor.sc.isConnected)return;
  const sc=anchor.sc,peek=document.body.classList.contains('kx-vtabs-peek');
  if(!peek)sc.style.paddingTop='';
  const tile=[...sc.querySelectorAll('.tab')].find(t=>t.dataset.activate===anchor.id&&(t.dataset.site||'')===anchor.site);
  if(!tile)return;
  const delta=tile.getBoundingClientRect().top-anchor.y;
  if(peek&&delta<0&&sc.scrollTop<-delta){const pad=Math.round(-delta-sc.scrollTop);sc.scrollTop=0;sc.style.paddingTop='calc('+(parseFloat(getComputedStyle(sc).paddingTop)||0)+'px + '+pad+'px)'}
  else sc.scrollTop+=delta;
}
// Owner 2026-12-09 (real Windows, hark.com, a dark heavy page: «black shows while the list expands and folds, and the
// motion is slow; it was good before those edits»). From 5cb182fc (2026-12-04) the expanded list floated over the page and
// the shell was raised above it (uiOverlay('passive') -> restack in electron/view-layout.js), raised before each reveal
// since 451c9858: reordering the window's native views makes a heavy page repaint black on Windows (the same cause as the
// favourites bar shake, AGENTS.md «أعطال تعود»). Now hover-expand NEVER raises or reorders the shell (kx-vtabs-peek is not
// in app.js hasOpenOverlay/passiveOverlayOnly): the page is pushed aside as before 5cb182fc, but smoothly: the rail's width
// glides once per frame and the page bounds are sent on that same frame (sendBounds reads the rail's width), as the pinned
// list does (vtabsMorph). During the glide the rows keep their open width and the rail clips them (kx-vtabs-morph,
// zen-sheet.css), and the page frame fills its hole (zen-sheet.css 1a), so the strip the page edge leaves before the
// shell's frame arrives shows the bars' wash, never the window background. Widening waits two frames for that frame.
// Re-entering while it folds glides back open from where it is (and leaving while it opens folds from there): no rebuild.
// The 300 / 250ms delays are unchanged. Reduced motion: no glide, the bounds change in the same frame.
// 2026-12-10 (owner, real Windows on 9f78a307: black still flashed on dark heavy pages): the page's bounds no longer follow
// the width per frame; a heavy page re-laid on every frame and Windows showed the page view's unpainted edge black. The page
// steps aside once to the open width (after the hold, once the frame fills its hole) and back once it has folded
// (vtabsPeekPageWidth); only the rail glides, and the strip beside it is painted in the rail's layers (zen-sheet.css 6).
// scripts/vtabs-peek-push-runtime.js.
// The rail's motion is the motion system's (ui/kinan-motion.css): opening --t-med on --ease-rail (owner 2026-12-10), folding one step
// shorter (--t-quick) on --ease-exit; reduced motion (KinanMotion.reduced) swaps at once.
const vtabsMs=open=>KinanMotion.ms(open?'--t-med':'--t-quick'),vtabsCurve=open=>open?'--ease-rail':'--ease-exit';
let vtabsPeekRun=null;
// The width the page leaves for the rail while the open list glides: the open width, from the glide's first frame to its last.
function vtabsPeekPageWidth(){const run=vtabsPeekRun;return run&&run.pageW>0?Math.round(run.pageW):0}
function setVtabsPeek(on){
  const b=document.body,run=vtabsPeekRun;
  if(run){if(run.open!==on)vtabsPeekGlide(on);return} // mid-glide: turn round from the current width
  if(vtabsPrepRaf){if(!on){cancelAnimationFrame(vtabsPrepRaf);vtabsPrepRaf=0;b.classList.remove('kx-vtabs-peek-prep')}return}
  if(b.classList.contains('kx-vtabs-peek')===on)return;
  if(KinanMotion.reduced()||!$('verticalTabs')){vtabsPeekSwap(on);return}
  if(on){vtabsPeekPrep();return}
  if(typeof setAccountsOpen==='function')setAccountsOpen(''); // the rail folds with the tab open in it
  vtabsPeekGlide(on);
}
// Opening: for two frames before anything moves, the strip the page will leave is painted under the page (invisible
// there, zen-sheet.css 6), so when the page steps aside on the swap's own frame no frame shows the window background
// in it; the page's one resize lands on the frame that re-lays the rail anyway, not in the middle of the icons' glide.
let vtabsPrepRaf=0;
// Owner 2026-12-11 (item 13, «still a bit of colour»): the hovered icon's tip (drawn in the window's tip view, opaque, over
// the page) stayed beside the rail while the list opened over its place, and the rows' name tips popped in while the list
// opened and folded. From the first frame of an opening and for a whole glide (open or fold) every tip is hidden and held;
// the motion itself is unchanged. scripts/vtabs-peek-tips-runtime.js.
function vtabsHoldTips(ms){try{window.KINAN_HINT?.hold(ms)}catch{}}
function vtabsPeekPrep(){
  const b=document.body;vtabsHoldTips(vtabsMs(true)+300);b.classList.add('kx-vtabs-peek-prep');
  vtabsPrepRaf=requestAnimationFrame(()=>{vtabsPrepRaf=requestAnimationFrame(()=>{
    vtabsPrepRaf=0;vtabsPeekSwap(true);vtabsPeekGlide(true);b.classList.remove('kx-vtabs-peek-prep');
  })});
}
function vtabsDecodeIcons(root,ms=60){
  const imgs=root?[...root.querySelectorAll('img')].filter(i=>i.src&&!i.hidden):[];
  return Promise.race([Promise.all(imgs.map(i=>i.decode().catch(()=>{}))),new Promise(r=>setTimeout(r,ms))]);
}
// One glide of the open list's width, from wherever the rail is now to the open (rows) or resting (tiles) width.
function vtabsPeekGlide(open){
  const b=document.body,rail=$('verticalTabs'),prev=vtabsPeekRun;
  if(prev){cancelAnimationFrame(prev.raf);vtabsPeekRun=null}
  if(!rail){vtabsPeekSwap(open);return}
  const rest=window.KINAN_VTABS_REST>0?window.KINAN_VTABS_REST:64;
  const fromW=rail.getBoundingClientRect().width;
  // The open width is the list's own CSS width: measured with no inline width (the rows are in place, nothing is drawn).
  let rowsW=prev?.rowsW||0;if(!(rowsW>0)){rail.style.removeProperty('width');rowsW=rail.getBoundingClientRect().width}
  const cs=getComputedStyle(rail),pad=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0);
  const toW=open?rowsW:rest;
  b.style.setProperty('--vtabs-morph-w',Math.max(0,rowsW-pad)+'px');
  b.classList.add('kx-vtabs-morph','kx-vtabs-peek-glide');b.classList.toggle('kx-vtabs-folding',!open);
  const dur=Math.max(60,vtabsMs(open)*Math.min(1,Math.abs(toW-fromW)/Math.max(1,rowsW-rest))),ease=KinanMotion.easing(vtabsCurve(open));
  vtabsHoldTips(dur+(open?300:200)); // the favicon decode before an opening's first step counts in (at most ~60ms)
  let lastWidth;
  const set=w=>{
    const width=Math.round(w*100)/100;
    // Identical inline widths cannot move the rail. Resize/zoom observers
    // still request their own fresh bounds independently of this glide.
    if(width===lastWidth)return;
    lastWidth=width;
    rail.style.setProperty('width',width+'px','important');sendBounds();
  };
  const run=vtabsPeekRun={open,rowsW,raf:0,pageW:open||!prev?rowsW:prev.pageW}; // the page steps aside once to the open width and keeps it until folded
  set(fromW);
  const end=()=>{
    if(vtabsPeekRun!==run)return;vtabsPeekRun=null;
    rail.style.removeProperty('width');b.classList.remove('kx-vtabs-morph','kx-vtabs-peek-glide','kx-vtabs-folding');b.style.removeProperty('--vtabs-morph-w');
    if(open)sendBounds();else vtabsPeekSwap(false); // folded: the rows turn back into tiles (their icons glide, vtabsIconGlide)
  };
  // The reveal starts once the rows' favicons are decoded (an icon drawn blank and then filled in blinked); the strip the
  // page left is already painted (vtabsPeekPrep).
  let t0=0,held=0,ready=!(open&&!prev);
  if(!ready)vtabsDecodeIcons(rail).then(()=>{ready=true});
  const step=now=>{
    if(vtabsPeekRun!==run)return;
    if(!ready||held>0){if(ready)held--;run.raf=requestAnimationFrame(step);return}
    if(!t0)t0=now;const k=Math.min(1,Math.max(0,(now-t0)/dur));set(fromW+(toW-fromW)*ease(k));
    if(k<1)run.raf=requestAnimationFrame(step);else end();
  };
  run.raf=requestAnimationFrame(step);
}
// Owner 2026-12-09 («the expand is not smooth, and the return to the icons is not smooth»): a tile's favicon is 22px and
// a row's 28px, 3px further up and in, so at every swap (rows in, tiles back) each icon jumped and grew or shrank in one
// frame, inside the very strip the eye is on. Each tab's icon is measured before the swap and glides from there to its
// new place and size (transform only, one Web Animation per icon, no layout per frame) with the reveal or after
// the fold (vtabsMs/vtabsCurve). Reduced motion: no glide. scripts/vtabs-peek-smooth-runtime.js.
function vtabsIconKey(symbol){const tab=symbol.closest('.tab');return tab?(tab.dataset.activate||'')+'|'+(tab.dataset.site||''):''}
function vtabsIconMarks(){
  const marks=new Map();
  for(const symbol of document.querySelectorAll('#verticalTabs #tabs .tab .tab-symbol')){const key=vtabsIconKey(symbol);if(key&&!marks.has(key))marks.set(key,symbol.getBoundingClientRect())}
  return marks;
}
function vtabsIconGlide(marks,ms,easing){
  if(!marks.size||KinanMotion.reduced())return;
  const seen=new Set();
  for(const symbol of document.querySelectorAll('#verticalTabs #tabs .tab .tab-symbol')){
    const key=vtabsIconKey(symbol),from=marks.get(key);if(!from||seen.has(key))continue;seen.add(key);
    const to=symbol.getBoundingClientRect();if(!to.width||!from.width)continue;
    const dx=from.left+from.width/2-(to.left+to.width/2),dy=from.top+from.height/2-(to.top+to.height/2),k=from.width/to.width;
    if(Math.abs(dx)<.5&&Math.abs(dy)<.5&&Math.abs(k-1)<.01)continue;
    symbol.animate([{transform:'translate('+dx+'px,'+dy+'px) scale('+k+')'},{transform:'none'}],{duration:ms,easing});
  }
}
function vtabsPeekSwap(on){
  const b=document.body;if(b.classList.contains('kx-vtabs-peek')===on)return;
  const anchor=vtabsPeekAnchor(),marks=vtabsIconMarks(); // the icons as drawn before the swap (vtabsIconGlide)
  const rail=$('verticalTabs');
  if(on){const rest=rail?Math.round(rail.getBoundingClientRect().width):0;if(rest>0){window.KINAN_VTABS_REST=rest;b.style.setProperty('--vtabs-rest',rest+'px')}}
  window.KINAN_VTABS_PEEK_HOLD=performance.now()+700; // no current-tab reveal across this width change (app.js)
  vtabsHoldTips(on?vtabsMs(true)+300:260); // no tip across the swap (rows in, tiles back): vtabsHoldTips
  if(!on&&typeof setAccountsOpen==='function')setAccountsOpen(''); // the rail folds with the tab open in it
  if(on)window.KINAN_CLOSE_GUARD?.arm(); // the rows it reveals carry a ×
  // Opening, the rail keeps its resting width from this very frame (the glide widens it; vtabsPeekGlide): no frame at full width.
  if(on&&!KinanMotion.reduced()&&rail)rail.style.setProperty('width',(window.KINAN_VTABS_REST||rail.getBoundingClientRect().width)+'px','important');
  b.classList.toggle('kx-vtabs-peek',on);b.classList.toggle('kx-vertical-icons',!on&&pref.verticalTabs===true&&pref.verticalTabsIcons===true);
  lastTabPaintSignature=null;renderBrowser();vtabsPeekRestore(anchor);
  vtabsIconGlide(marks,vtabsMs(on),KinanMotion.token(vtabsCurve(on))); // the icons ride the rail's own duration and curve
  sendBounds(); // the shell is never raised for the open list: it pushes the page
}
// The pinned list (the collapse / expand button, Settings): it keeps reserving its width beside the page, and now glides
// between the icon rail and the list instead of jumping. Only the rail glides; the page reserves the wider width once
// after two painted frames on opening, and releases it after folding. The rows
// keep their final width meanwhile (--vtabs-morph-w; the rail clips them), so names never re-flow; names fade (opacity).
// Closing keeps the rows until the rail reaches its icon width, then draws the tiles. Timing and curves: vtabsMs/vtabsCurve.
// Reduced motion: no glide, the bounds change in the same frame. kex.appearance (kinan-experience.js) calls this when the
// icon/list class flips while the rail is pinned.
let vtabsMorphRun=null;
function vtabsMorphPageWidth(){return vtabsMorphRun?Math.round(vtabsMorphRun.pageW):0}
function vtabsMorph(fromW,toIcons){
  const b=document.body,rail=$('verticalTabs');
  const pageFrom=vtabsMorphPageWidth()||fromW;
  if(vtabsMorphRun)vtabsMorphRun.finish(true);
  lastTabPaintSignature=null;
  if(!rail||!(fromW>0)||KinanMotion.reduced()||b.classList.contains('kx-vtabs-peek')){queueMicrotask(()=>{renderBrowser();sendBounds()});return}
  // Both ends are CSS widths: measure them with the class each way (no render needed).
  b.classList.remove('kx-vertical-icons');rail.style.removeProperty('width');
  const rowsW=rail.getBoundingClientRect().width,cs=getComputedStyle(rail),pad=(parseFloat(cs.paddingLeft)||0)+(parseFloat(cs.paddingRight)||0);
  b.classList.add('kx-vertical-icons');const iconW=rail.getBoundingClientRect().width;
  if(!toIcons)b.classList.remove('kx-vertical-icons');
  const toW=toIcons?iconW:rowsW;
  if(Math.abs(toW-fromW)<1){queueMicrotask(()=>{renderBrowser();sendBounds()});return}
  if(toIcons)b.classList.remove('kx-vertical-icons'); // rows during the glide; the tiles come back at its end
  b.style.setProperty('--vtabs-morph-w',Math.max(0,rowsW-pad)+'px');
  b.classList.add('kx-vtabs-morph',toIcons?'kx-vtabs-morph-out':'kx-vtabs-morph-in');
  const dur=vtabsMs(!toIcons),ease=KinanMotion.easing(vtabsCurve(!toIcons));
  let lastWidth;
  const set=w=>{
    const width=Math.round(w*100)/100;
    // Identical inline widths cannot move the rail. Resize/zoom observers
    // still request their own fresh bounds independently of this glide.
    if(width===lastWidth)return;
    lastWidth=width;
    rail.style.setProperty('width',width+'px','important');sendBounds();
  };
  const run=vtabsMorphRun={raf:0,pageW:Math.max(fromW,pageFrom),finish(cut){
    cancelAnimationFrame(run.raf);if(vtabsMorphRun===run)vtabsMorphRun=null;
    rail.style.removeProperty('width');b.classList.remove('kx-vtabs-morph','kx-vtabs-morph-in','kx-vtabs-morph-out');b.style.removeProperty('--vtabs-morph-w');
    if(toIcons&&pref.verticalTabs===true&&pref.verticalTabsIcons===true&&!b.classList.contains('kx-vtabs-peek'))b.classList.add('kx-vertical-icons');
    if(toIcons){lastTabPaintSignature=null;if(!cut)renderBrowser()}
    if(!cut)sendBounds();
  }};
  set(fromW);queueMicrotask(()=>renderBrowser()); // the rows (expanding) are drawn before the first frame
  let t0=0; // the clock starts on the first frame that paints the rows, so a slow first frame does not skip the start
  // Widening: the native page moves only after the shell's first two frames paint the backing. The
  // glide waits two frames for the frame that fills the page frame's hole with the wash (zen-sheet.css 1a) to be on screen
  // first; the strip the page edge leaves then shows the wash, not the window. Narrowing starts at once, as before.
  let held=toIcons?0:2;
  const step=now=>{
    if(vtabsMorphRun!==run)return;
    if(held>0){held--;run.raf=requestAnimationFrame(step);return}
    if(!t0){t0=now;const pageW=Math.max(fromW,toW,pageFrom);if(pageW!==run.pageW){run.pageW=pageW;sendBounds()}}
    const k=Math.min(1,Math.max(0,(now-t0)/dur));
    // The final class/width and the native bounds are both set by finish().
    // Do not measure and report a transient inline endpoint in this same frame.
    if(k===1){run.finish(false);return}
    set(fromW+(toW-fromW)*ease(k));
    run.raf=requestAnimationFrame(step);
  };
  run.raf=requestAnimationFrame(step);
}
