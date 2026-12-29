/* Home cards board: free placement of the four cards (they start in four places), the card look (separate from the
   browser theme) and the wallpaper preview card. The places and centres are saved in pref.home (home-preferences.js). */
(function(root){
 'use strict';
 const H=root.KINAN_HOME;
 function create(ctx){
  // ctx: {getPref, save, render, t, api, notice, getLocale}
  const $=id=>document.getElementById(id);
  let drag=null,editing=false,swallowClick=false,resizeTimer=0,roomObserver=null,weatherFitTimer=0,weatherStackKey="";
  const home=()=>ctx.getPref().home;
  const main=()=>document.querySelector('#homeView .hb-main');
  const positions=()=>home().positions||{};
  const free=()=>Object.keys(positions()).length>0;
  function applyLook(){
   const view=$('homeView');if(!view)return;
   const c=home().cards;
   const v=Math.max(0,Math.min(60,Number(c.veil)||0))/100,fix=n=>n.toFixed(2);
   const look={dark:{fill:'rgba(9,12,16,'+fix(Math.max(v,.48))+')',ink:'#ffffff',muted:'rgba(255,255,255,.86)',line:'rgba(255,255,255,.14)',chip:'rgba(255,255,255,.09)',chipOn:'rgba(255,255,255,.18)'},
    light:{fill:'rgba(255,255,255,'+fix(Math.max(v,.34))+')',ink:'#12161b',muted:'rgba(18,22,27,.66)',line:'rgba(18,22,27,.12)',chip:'rgba(18,22,27,.06)',chipOn:'rgba(18,22,27,.12)'},
    solid:{fill:'var(--surface)',ink:'var(--text)',muted:'var(--muted)',line:'var(--border)',chip:'var(--state-hover)',chipOn:'var(--state-press)'},
    // Solid dark is the one look that ignores the brightness: a deep card with white ink in a light theme too.
    solidDark:{fill:'#14181c',ink:'#ffffff',muted:'rgba(255,255,255,.82)',line:'rgba(255,255,255,.12)',chip:'rgba(255,255,255,.08)',chipOn:'rgba(255,255,255,.16)'}}[c.style];
   const s=view.style;
   s.setProperty('--hb-bg',look.fill);
   // A faint white edge on every Home card (sami, 2026-11-23: back, but soft): 10% white, never the old bright frame.
   s.setProperty('--hb-rim','inset 0 0 0 1px rgb(255 255 255 / .1)');
   s.setProperty('--hb-shadow','var(--elev-2,0 10px 30px rgba(0,0,0,.18))');
   s.setProperty('--hb-ink',look.ink);s.setProperty('--hb-muted',look.muted);s.setProperty('--hb-line',look.line);
   s.setProperty('--hb-chip',look.chip);s.setProperty('--hb-chip-on',look.chipOn);
   view.dataset.hbStyle=c.style;
  }
  // Space decides the shape, not the place alone: below 920 the places become one column that scrolls (the search
  // block can no longer sit on top of a card), 560-920 gives the square cards (at 850 the wallpaper card covered the loaded weather card; visual audit 2026-12-28, item 16), under 560 the tall ones.
  const NARROW=920,SQUARE=560;
  const fitOf=w=>w<NARROW?w<SQUARE?'tall':'square':'wide';
  // Moves each card into its place, in order, and marks the size it is drawn at. In free mode the places stay the
  // cards' parents (so the markup and its selectors never change) but carry no geometry: the cards are placed by
  // their saved centres over the whole home area instead.
  function applyLayout(){
   const layout=home().layout,m=main(),w=m?.offsetWidth||0,stacked=!free()&&weatherStackKey===areaKey(),isNarrow=!!m&&w>0&&(w<NARROW||stacked),isFree=free()&&!isNarrow;
   if(m){m.classList.toggle('hb-narrow',isNarrow);m.dataset.hbFit=w?(stacked&&w>=NARROW?'square':fitOf(w)):'wide';(isFree?m.classList.add('hb-free'):m.classList.remove('hb-free'))}
   clearTopRoom();
   for(const slot of H.slots){
    const box=document.querySelector('.hb-slot[data-slot="'+slot+'"]');if(!box)continue;
    box.dataset.wide=H.wideSlots.includes(slot)?'1':'0';
    for(const id of layout[slot]){
     const card=document.querySelector('.hb-card[data-card="'+id+'"]');if(!card)continue;
     if(card.parentElement!==box||box.lastElementChild!==card)box.append(card);
     // In the one-column layout a card saved as «automatic» is drawn narrow (the tall shape), whatever place it sits
     // in: a wide place does not exist there.
     card.dataset.size=isNarrow&&(home().cards.size?.[id]||'auto')==='auto'?'compact':H.sizeIn(home(),id,slot); // day/weather: compact or full, never auto
     // An expanded weather card that covered another card in this window size stays compact until the size changes.
     if(id==='weather'&&card.dataset.size==='full'&&card.dataset.squeezed===areaKey())card.dataset.size='compact';
    }
   }
   if(isFree)placeCards();else clearPlacement();
   makeRoom();
   requestAnimationFrame(fitWeather);
   clearTimeout(weatherFitTimer);weatherFitTimer=setTimeout(fitWeather,240);
  }
  function apply(){applyLook();applyLayout()}
  // A wide (expanded) day or weather card may sit above the search. The search block then moves down only enough to clear it,
  // instead of pushing the card away; the saved shift is measured from the block's base top so renders and resizes
  // stay stable.
  // The expanded weather card is tall. In a top place of a small window it could cover the card under it (the wallpaper
  // preview in the bottom corner): then it is drawn compact for this window size, and expanded again once there is room.
  const areaKey=()=>{const m=main();return m?m.offsetWidth+'x'+m.offsetHeight+':'+JSON.stringify(home().layout)+':'+JSON.stringify(home().cards.size)+':'+Boolean(home().sections.weather)+':'+Boolean(home().sections.wallpaperPreview):''};
  function fitWeather(){
   const card=document.querySelector('#homeView .hb-card[data-card="weather"]'),m=main();
   if(!card||card.hidden||!m||m.classList.contains('hb-narrow')||m.classList.contains('hb-free'))return;
   if(!card.closest('.hb-slot[data-slot="topStart"],.hb-slot[data-slot="topEnd"]'))return;
   const c=card.getBoundingClientRect();if(!c.width||!c.height)return;
   const hit=[...document.querySelectorAll('#homeView .hb-card')].some(other=>{
    if(other===card||other.hidden)return false;const o=other.getBoundingClientRect();
    return o.width&&o.height&&o.left<c.right-1&&o.right>c.left+1&&o.top<c.bottom-1&&o.bottom>c.top+1;
   });
   if(!hit&&c.bottom<=m.getBoundingClientRect().bottom+1)return;
   if(card.dataset.size==='full'){card.dataset.squeezed=areaKey();card.dataset.size='compact';window.KINAN_RENDER_WEATHER?.();requestAnimationFrame(fitWeather);return}
   // A loaded compact forecast can still collide in a short window, even at desktop widths.
   // Reuse the existing scrolling column only for this slot layout and measured area.
   weatherStackKey=areaKey();applyLayout();window.KINAN_RENDER_WEATHER?.();
  }
  function clearTopRoom(){
   document.querySelector('#homeView .hb-top')?.style.removeProperty('--hb-top-yield');
  }
  function makeRoom(){
   const top=document.querySelector('#homeView .hb-top'),m=main();
   if(!top||!m)return;
   top.style.removeProperty('--hb-top-yield');
   if(m.classList.contains('hb-narrow')){m.style.removeProperty('--hb-beside');return} // the column layout stacks it, nothing to clear
   // The room on each side of the search, for an expanded weather card in a top place (home-brave.css).
   const mb=m.getBoundingClientRect(),sb=top.getBoundingClientRect(),gap=parseFloat(getComputedStyle(m).getPropertyValue('--hb-gap'))||22;
   if(sb.width)m.style.setProperty('--hb-beside',Math.max(0,Math.floor(Math.min(sb.left-mb.left,mb.right-sb.right)-gap*2))+'px');
   // Any expanded card above the search counts (the weather card as well since 0.9.151), the lowest one decides.
   const t=top.getBoundingClientRect(),blockTop=m.getBoundingClientRect().top+top.offsetTop;let need=0;
   if(!t.height)return;
   for(const card of document.querySelectorAll('#homeView .hb-card[data-card="daily"],#homeView .hb-card[data-card="weather"]')){
    if(card.hidden||card.dataset.size!=='full')continue;
    const c=card.getBoundingClientRect();
    if(!c.width||!c.height||c.right<=t.left+1||c.left>=t.right-1||c.top>=blockTop)continue;
    need=Math.max(need,Math.round(c.bottom+12-blockTop));
   }
   if(need>1)top.style.setProperty('--hb-top-yield',need+'px');
  }
  function clearPlacement(){
   for(const card of document.querySelectorAll('#homeView .hb-card')){card.style.left='';card.style.top='';card.classList.remove('hb-positioned')}
  }
  // The centre of every drawn card, relative to the home area, before the free layout takes over.
  function captureCentres(){
   const m=main();if(!m)return{};const box=m.getBoundingClientRect(),out={};
   if(!box.width||!box.height)return out;
   for(const card of m.querySelectorAll('.hb-card')){
    if(card.hidden||!card.offsetWidth)continue;
    const r=card.getBoundingClientRect();
    out[card.dataset.card]={x:Math.round((r.left+r.width/2-box.left)/box.width*10000)/10000,
     y:Math.round((r.top+r.height/2-box.top)/box.height*10000)/10000};
   }
   return out;
  }
  // Keeps a card fully inside the home area and out of the search/shortcuts block. Returns the top-left corner.
  // A drag measures once when it lifts the card (cardGeometry) and reuses that measurement on every move: reading the
  // area, the search and the card's size on each pointer event forces a layout each time and makes the card stutter.
  function cardGeometry(card){
   const m=main();if(!m)return null;
   const box=m.getBoundingClientRect(),topNode=document.querySelector('#homeView .hb-top');
   return{box,top:topNode&&box.width?topNode.getBoundingClientRect():null,w:card.offsetWidth||0,h:card.offsetHeight||0};
  }
  function clampedIn(geo,card,cx,cy){
   const box=geo.box,w=geo.w,h=geo.h,tr=geo.top,margin=14;
   let left=cx-box.left-w/2,top=cy-box.top-h/2;
   if(tr&&w&&h){
    const t={left:tr.left-box.left,top:tr.top-box.top,right:tr.right-box.left,bottom:tr.bottom-box.top};
    // A wide day card dropped above the search is allowed there; the search makes room below it instead.
    const clockAbove=card.dataset.card==='daily'&&card.dataset.size==='full'&&top<t.top;
    if(!clockAbove&&left<t.right+margin&&left+w>t.left-margin&&top<t.bottom+margin&&top+h>t.top-margin){
     // Put it above the block when there is more room there, otherwise just below it.
     top=(t.top>box.height-t.bottom)?t.top-h-margin:t.bottom+margin;
    }
   }
   left=Math.max(margin,Math.min(left,box.width-w-margin));
   top=Math.max(margin,Math.min(top,box.height-h-margin));
   return{left,top,width:w,height:h,box};
  }
  function clampedTopLeft(card,cx,cy){
   const geo=cardGeometry(card);
   return geo?clampedIn(geo,card,cx,cy):{left:0,top:0,width:0,height:0,box:null};
  }
  function placeCards(){
   const m=main();if(!m)return;
   const box=m.getBoundingClientRect();if(!box.width||!box.height)return;
   const pos=positions(),fill={};
   for(const card of m.querySelectorAll('.hb-card')){
    if(card.hidden)continue;
    const id=card.dataset.card;let p=pos[id];
    if(!p){
     // A card shown after the free layout was saved takes a corner near its logical place, once.
     const slot=card.parentElement?.dataset.slot||'bottomEnd';
     p={topStart:{x:.14,y:.22},topEnd:{x:.86,y:.22},bottomStart:{x:.16,y:.8},bottomEnd:{x:.84,y:.8}}[slot]||{x:.84,y:.8};
     fill[id]={x:p.x,y:p.y};
    }
    const t=clampedTopLeft(card,box.left+p.x*box.width,box.top+p.y*box.height);
    card.style.left=Math.round(t.left)+'px';card.style.top=Math.round(t.top)+'px';
    card.classList.add('hb-positioned');
   }
   if(Object.keys(fill).length){const pref=ctx.getPref();pref.home.positions={...positions(),...fill};ctx.save()}
  }
  function setEditing(on){
   editing=!!on;document.body.classList.toggle('hb-editing',editing);
   const bar=$('homeEditBar');if(bar)bar.hidden=!editing;
  }
  function resetLayout(){
   const p=ctx.getPref();p.home.layout=H.defaultLayout();p.home.positions={};ctx.save();ctx.render();ctx.notice('hbLayoutRestored');
  }
  // The first drag gives every drawn card its current centre, so only the dragged card moves; the rest stay put.
  // In the one-column layout the cards are stacked by definition, so a drag reorders that column instead.
  function beginFree(){
   if(free())return;
   const m=main();if(m&&m.classList.contains('hb-narrow'))return;
   const p=ctx.getPref(),captured=captureCentres();
   if(!Object.keys(captured).length||!m)return;
   p.home.positions=captured;ctx.save();
   // No re-parenting here: moving the dragged card in the DOM mid-gesture would lose the pointer's capture.
   m.classList.add('hb-free');placeCards();
  }
  // Moving the cards (2026-12-06): the pointer moves the card itself, the way a sticky note moves — no HTML5 drag image,
  // no dataTransfer and no drop target to miss. A press that travels GRAB pixels lifts the card and it follows the
  // pointer inside Home; in the one-column layout it takes the row under the pointer instead. The card is drawn with a
  // transform once per frame (pointer events can come many times between two paints), its sizes are measured once when
  // it lifts, and Escape puts it back where it was.
  // Owner O3/O4 (2026-12-06): the whole card body is a handle, the sports card's too. Its pages panel keeps its sideways
  // swipe: a press there that first travels sideways stays the swipe, one that travels up or down lifts the card.
  const GRAB=4,KEEP='input,select,textarea,[contenteditable]',SWIPE='#homeLeague #kcPanel';
  const column=()=>!!main()?.classList.contains('hb-narrow');
  function onCardDown(e){
   if(e.button!==0||drag)return;
   if(e.target.closest?.(KEEP))return;
   const card=e.target.closest?.('.hb-card'),board=main();
   if(!card||card.hidden||!board)return;
   swallowClick=false;
   drag={card,id:card.dataset.card,pointer:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,
    grabX:0,grabY:0,moved:false,column:column(),geo:null,baseX:0,baseY:0,atX:0,atY:0,frame:0,restore:null,
    home:null,wasEditing:editing,swipe:!!e.target.closest?.(SWIPE)};
   // No pointer capture on the press: a captured pointer makes Chromium send the click to the card instead of the
   // button under it, and no button in a card worked (owner O4). The card takes the pointer only once it lifts.
   window.addEventListener('pointermove',onCardMove);
   window.addEventListener('pointerup',onCardUp);
   window.addEventListener('pointercancel',onCardCancel);
  }
  // The card is lifted only once the press has travelled: a click on the card's own buttons stays a click.
  function liftCard(){
   const d=drag;if(!d)return;
   if(d.column)d.home={parent:d.card.parentElement,next:d.card.nextElementSibling};
   else{
    d.restore=free()?null:{...positions()}; // a first drag turns into free placement, so Escape can go back to the four places
    beginFree();
   }
   const r=d.card.getBoundingClientRect();
   d.grabX=d.lastX-r.left;d.grabY=d.lastY-r.top;
   d.baseX=parseFloat(d.card.style.left)||0;d.baseY=parseFloat(d.card.style.top)||0;
   d.geo=cardGeometry(d.card);
   d.card.classList.add('hb-dragging');d.card.style.zIndex='6';d.card.style.touchAction='none';
   document.body.classList.add('hb-dragging');
   try{d.card.setPointerCapture(d.pointer)}catch{}
   try{getSelection()?.removeAllRanges()}catch{} // no half-selected text left behind by the press
   setEditing(true);
  }
  function onCardMove(e){
   const d=drag;if(!d||e.pointerId!==d.pointer)return;
   d.lastX=e.clientX;d.lastY=e.clientY;
   if(!d.moved){
    if(Math.abs(e.clientX-d.x)<GRAB&&Math.abs(e.clientY-d.y)<GRAB)return;
    if(d.swipe&&Math.abs(e.clientX-d.x)>Math.abs(e.clientY-d.y)){finishDrag(false);return} // the league's page swipe
    d.moved=true;liftCard();
   }
   if(d.column){moveRow(e);return}
   if(!d.geo||!d.geo.box.width||!d.geo.box.height)return;
   // The grabbed point stays under the pointer; clampedIn keeps the whole card inside Home and out of the search.
   const t=clampedIn(d.geo,d.card,e.clientX-d.grabX+d.geo.w/2,e.clientY-d.grabY+d.geo.h/2);
   d.atX=t.left;d.atY=t.top;
   if(!d.frame)d.frame=requestAnimationFrame(paintDrag);
  }
  // One movement per frame, off the layout: the card keeps its saved left/top and is drawn by a transform until it drops.
  function paintDrag(){
   const d=drag;if(!d||!d.moved)return;
   d.frame=0;
   d.card.style.transform='translate3d('+Math.round(d.atX-d.baseX)+'px,'+Math.round(d.atY-d.baseY)+'px,0)';
  }
  // One column: the card takes the place of the row under the pointer, in that row's place.
  function moveRow(e){
   const d=drag,board=main();if(!d||!board)return;
   const over=[...board.querySelectorAll('.hb-card')].find(c=>{
    if(c===d.card||c.hidden||!c.offsetHeight)return false;
    const r=c.getBoundingClientRect();return e.clientY>=r.top&&e.clientY<=r.bottom});
   if(!over)return;
   const r=over.getBoundingClientRect(),before=e.clientY<r.top+r.height/2;
   if(before?d.card.nextElementSibling===over:over.nextElementSibling===d.card)return;
   over.parentElement.insertBefore(d.card,before?over:over.nextElementSibling);
  }
  function onCardUp(e){
   const d=drag;if(!d||(e.pointerId!==undefined&&e.pointerId!==d.pointer))return;
   finishDrag(true);
  }
  // A cancelled pointer (another window taking it, the OS interrupting it) puts the card back and saves nothing.
  function onCardCancel(e){
   const d=drag;if(!d||(e.pointerId!==undefined&&e.pointerId!==d.pointer))return;
   finishDrag(false);
  }
  function finishDrag(commit){
   const d=drag;if(!d)return;
   if(d.frame)cancelAnimationFrame(d.frame);
   window.removeEventListener('pointermove',onCardMove);
   try{if(d.card.hasPointerCapture?.(d.pointer))d.card.releasePointerCapture(d.pointer)}catch{}
   window.removeEventListener('pointerup',onCardUp);window.removeEventListener('pointercancel',onCardCancel);
   drag=null;
   if(d.moved){swallowClick=true;setTimeout(()=>{swallowClick=false},0)} // a move is not a click on «تم» or an arrow
   d.card.classList.remove('hb-dragging');
   d.card.style.zIndex='';d.card.style.touchAction='';d.card.style.transform='';
   document.body.classList.remove('hb-dragging');
   if(!d.moved)return; // a press that did not travel: its click stands
   if(d.column){
    if(commit)saveColumn();
    else if(d.home){ // the row goes back where it was; nothing was saved
     const{parent,next}=d.home;
     if(next&&next.parentElement===parent)parent.insertBefore(d.card,next);else parent.append(d.card);
    }
    return;
   }
   if(!commit){
    if(d.restore){const p=ctx.getPref();p.home.positions=d.restore;ctx.save()}
    setEditing(d.wasEditing);applyLayout();return;
   }
   if(!d.geo||!d.geo.box.width||!d.geo.box.height){applyLayout();return}
   const box=d.geo.box,round=v=>Math.round(v*10000)/10000;
   const t=clampedIn(d.geo,d.card,d.lastX-d.grabX+d.geo.w/2,d.lastY-d.grabY+d.geo.h/2);
   const p=ctx.getPref();
   p.home.positions={...positions(),[d.id]:{x:round((t.left+t.width/2)/box.width),y:round((t.top+t.height/2)/box.height)}};
   ctx.save();applyLayout();
  }
  // The column as drawn becomes the saved order of the places.
  function saveColumn(){
   const p=ctx.getPref(),layout=H.normalizeLayout(p.home.layout);
   for(const box of document.querySelectorAll('#homeView .hb-slot')){
    const slot=box.dataset.slot;if(!H.slots.includes(slot))continue;
    layout[slot]=[...box.children].filter(c=>c.dataset?.card).map(c=>c.dataset.card);
   }
   p.home.layout=H.normalizeLayout(layout);ctx.save();ctx.render();
  }
  function bind(){
   const board=main();if(!board||board.dataset.hbBound)return;board.dataset.hbBound='1';
   // Only cards move: the search and the shortcuts never do, and a card's own controls keep their clicks.
   board.addEventListener('pointerdown',onCardDown);
   // An image or a link inside a card keeps its own native drag otherwise and the gesture turns into a file or URL drag.
   board.addEventListener('dragstart',e=>{if(e.target.closest?.('.hb-card'))e.preventDefault()});
   // A move does not end as a click: «تم», the rail's buttons and the wallpaper arrows only take a press that stood still.
   document.addEventListener('click',e=>{if(swallowClick){e.preventDefault();e.stopPropagation();swallowClick=false}},true);
   board.addEventListener('click',e=>{
    if(e.target.closest('[data-home-layout-default]')){e.preventDefault();resetLayout();return}
    if(e.target.closest('[data-home-edit-done]')){e.preventDefault();setEditing(false);return}
    if(editing&&!e.target.closest('.hb-card,.hb-editbar'))setEditing(false);
   });
   document.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    if(drag&&drag.moved){e.preventDefault();finishDrag(false);return}
    if(editing)setEditing(false);
   });
   // Size changes of the home area shift the saved centres and the fit; re-place once they settle. The area, not the
   // window: the vertical tab list folding or opening, the side panel and its side resize Home with no window resize.
   const relayout=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(applyLayout,120)}; // applyLayout places free cards (never in the one-column layout) and makes room
   if(typeof ResizeObserver==='function')new ResizeObserver(relayout).observe(board);else window.addEventListener('resize',relayout);
   // The day card's content settles after the first render (date, prayer, the clock's own width); measure the
   // space it needs again whenever it changes size, so the search never lands under it.
   const dayCard=document.querySelector('#homeView .hb-card[data-card="daily"]');
   if(dayCard&&typeof ResizeObserver==='function'){
    roomObserver=new ResizeObserver(()=>makeRoom());roomObserver.observe(dayCard);
   }
   // The weather card's content arrives after the layout: check once it has its size.
   const weatherCard=document.querySelector('#homeView .hb-card[data-card="weather"]');
   if(weatherCard&&typeof ResizeObserver==='function')new ResizeObserver(()=>fitWeather()).observe(weatherCard);
   // The search lights up while it has the focus; the suggestions and typing are untouched.
   const search=$('quickSearch');
   search?.addEventListener('focusin',()=>document.body.classList.add('hb-search-focus'));
   search?.addEventListener('focusout',e=>{if(!search.contains(e.relatedTarget))document.body.classList.remove('hb-search-focus')});
  }
  // Wallpaper preview: the images of the folder chosen in Wallpaper, one a minute, on its own clock (the Home
  // wallpaper's own interval is separate). Arrows browse the folder; the picture sets KINAN's own background.
  const PREVIEW_MS=60000,WALL_TRIES=20;
  let wallOnline=false,wallIndex=-1,wallCount=0,wallTimer=0,wallBusy=false,wallQueued=0,wallChecked=0,wallRun=0,wallMissed=-1;
  // The card stays while the preview is switched on: with no folder or no readable picture it shows a way to choose one.
  function wallEmpty(card){wallIndex=-1;card.hidden=false;card.classList.add('hb-wall-empty');const image=card.querySelector('.hb-wall-image');if(image)image.style.backgroundImage=''}
  async function wallShow(step){
   const card=$('homeWallCard');if(!card)return;
   if(!home().sections.wallpaperPreview){card.hidden=true;return}
   step=Math.trunc(Number(step)||0);
   if(wallBusy){wallQueued+=step||1;return}
   wallBusy=true;
   const run=wallRun; // a restart (another source or folder) drops this answer
   try{
    // The card browses the chosen folder when Wallpaper is set to «folder»; otherwise it browses the online photo gallery.
    const useFolder=ctx.getPref().wallpaper?.mode==='folder';
    if(wallOnline===useFolder){wallOnline=!useFolder;wallIndex=-1;wallCount=0}
    if(!wallOnline&&(!wallCount||Date.now()-wallChecked>PREVIEW_MS)){
     const info=await ctx.api.wallpaperFolderState?.();if(run!==wallRun)return;wallChecked=Date.now();
     wallCount=info?.chosen?Number(info.count)||0:0;
    }
    if(!wallOnline&&!wallCount){wallEmpty(card);return}
    const current=wallOnline?0:Number(ctx.getPref().wallpaper?.folderIndex)||0;
    const direction=step<0?-1:1;
    const start=wallIndex>=0?wallIndex+step:wallMissed>=0?wallMissed+direction:current;
    // A corrupt or oversized folder picture gives nothing: pass over it the way we are going (a few per turn;
    // the next turn carries on from the last one tried).
    let result=null,at=start;
    for(let tries=wallOnline?1:Math.min(wallCount,WALL_TRIES);tries>0&&!result?.data;tries--,at+=direction){
     result=wallOnline?await ctx.api.wallpaperOnlinePhoto?.(at,'preview'):await ctx.api.wallpaperFolderImage?.(at,'preview');
     if(run!==wallRun)return;
    }
    if(!result?.data){wallMissed=wallOnline?-1:((at-direction)%wallCount+wallCount)%wallCount;wallEmpty(card);return}
    wallMissed=-1;wallIndex=result.index;card.hidden=false;card.classList.remove('hb-wall-empty');
    const image=card.querySelector('.hb-wall-image');
    if(image)image.style.backgroundImage='url("'+result.data+'")';
   }catch{if(run===wallRun)wallEmpty(card)}
   finally{
    if(run===wallRun){
     wallBusy=false;
     if(wallQueued){const step=wallQueued;wallQueued=0;void wallShow(step)}
    }
   }
  }
  function wallStart(){
   clearInterval(wallTimer);wallRun++;wallBusy=false;wallQueued=0;
   if(!home().sections.wallpaperPreview){const card=$('homeWallCard');if(card)card.hidden=true;return}
   wallIndex=-1;wallCount=0;wallChecked=0;wallMissed=-1;
   void wallShow();wallTimer=setInterval(()=>void wallShow(1),PREVIEW_MS);
  }
  // The wallpaper moved to or from the folder: the card changes its source at once, not on its one-minute clock.
  function wallSync(){if(wallTimer&&wallOnline===(ctx.getPref().wallpaper?.mode==='folder'))wallStart()}
  async function wallApply(){
   if(wallIndex<0&&!wallOnline){try{const info=await ctx.api.wallpaperFolderChoose?.();if(info?.chosen){wallStart();window.KINAN_WALLPAPER_FOLDER_CHANGED?.()}}catch{}return}
   if(wallOnline){try{ctx.notice(await window.KINAN_ONLINE_WALLPAPER_SET?.(wallIndex)?'hbWallSetDone':'hbWallSetFailed')}catch{ctx.notice('hbWallSetFailed')}return}
   try{
    const ok=await window.KINAN_FOLDER_WALLPAPER_SET?.(wallIndex);
    ctx.notice(ok?'hbWallSetDone':'hbWallSetFailed');
   }catch{ctx.notice('hbWallSetFailed')}
  }
  document.addEventListener('click',e=>{
   const step=e.target.closest?.('#homeWallCard [data-wall-step]');
   if(step){e.preventDefault();step.blur();void wallShow(Number(step.dataset.wallStep)||1);return}
   const picture=e.target.closest?.('#homeWallCard [data-wall-home]');
   if(picture){e.preventDefault();picture.blur();void wallApply()}
  });
  return{apply,applyLook,applyLayout,bind,resetLayout,setEditing,wallStart,wallShow,wallSync,isEditing:()=>editing};
 }
 root.KINAN_HOME_BOARD={create};
})(typeof window==='undefined'?globalThis:window);
