// Cascading submenus for KINAN's own menus, like Chrome's «Arrange split view ›» in the tab menu.
// A row made by row(label,items) shows the label and an arrow; hovering it (or Enter / the arrow key that points
// into it) opens its items in a panel beside the menu: to the left in Arabic, to the right in English, flipped
// when the screen has no room. The menu scrolls, which clips anything inside it, so the
// panel (#kxSubmenu) lives on <body>: its rows are copies, and pressing one presses the original hidden row, so
// the menu's own click handler runs as before. Closing or redrawing the menu closes the panel.
(function(root){
 'use strict';
 const OPEN_DELAY=150,SWITCH_DELAY=250,CLOSE_DELAY=400; // a slanted move across other rows toward the panel must not close it
 let panel=null,host=null,trigger=null,openTimer=0,closeTimer=0;
 const originalRows=new WeakMap();
 const rtl=()=>document.documentElement.dir!=='ltr';
 // The arrow key that points into the submenu and the one that leads back out, per reading direction.
 const keyIn=()=>rtl()?'ArrowLeft':'ArrowRight',keyOut=()=>rtl()?'ArrowRight':'ArrowLeft';
 function row(label,items){
  if(!items)return '';
  return '<div class="kx-cascade" role="none"><button type="button" class="kx-cascade-trigger" role="menuitem" aria-haspopup="menu" aria-expanded="false">'+
   '<span>'+label+'</span><span class="kx-cascade-arrow" aria-hidden="true">'+root.KinanIcons.svg('chevron-right')+'</span></button>'+
   '<div class="kx-cascade-items" hidden>'+items+'</div></div>';
 }
 function originalFor(copy){
  if(!copy||!trigger||!panel||panel.hidden||!panel.contains(copy))return null;
  const original=originalRows.get(copy),list=trigger.parentElement.querySelector('.kx-cascade-items');
  return original&&original.isConnected&&list?.contains(original)&&list.querySelectorAll('button')[+copy.dataset.kxSubIndex]===original?original:null;
 }
 function ensurePanel(){
  if(panel)return panel;
  panel=document.createElement('div');panel.id='kxSubmenu';panel.setAttribute('role','menu');panel.hidden=true;
  document.body.appendChild(panel);
  panel.addEventListener('pointerover',()=>{clearTimeout(closeTimer);clearTimeout(openTimer)});
  panel.addEventListener('click',e=>{
   const copy=e.target.closest('[data-kx-sub-index]');if(!copy||!trigger)return;
   const original=originalFor(copy);
   e.stopPropagation();
   if(typeof KinanMenuSurface!=='undefined'&&KinanMenuSurface.isActive()){KinanMenuSurface.forwardCascade(copy,original,close);return}
   close();original?.click();
  });
  panel.addEventListener('keydown',e=>{
   const items=[...panel.querySelectorAll('button')],at=items.indexOf(document.activeElement);
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();const step=e.key==='ArrowDown'?1:-1;items[(at+step+items.length)%items.length]?.focus();return}
   if(e.key==='Home'||e.key==='End'){e.preventDefault();e.stopPropagation();items[e.key==='Home'?0:items.length-1]?.focus();return}
   if(e.key===keyOut()||e.key==='Escape'){e.preventDefault();e.stopPropagation();const back=trigger;close();back?.focus()}
  });
  return panel;
 }
 function place(){
  if(!panel||!trigger||!host)return;
  const menu=host.getBoundingClientRect(),row=trigger.getBoundingClientRect(),margin=8;
  // Narrower rather than on the wrong side: when the reading side is a little short of room, the panel takes the room
  // there (down to its 200px minimum) instead of jumping across the menu (audit 2026-12-06).
  panel.style.maxWidth='';
  const room=Math.floor(rtl()?menu.left-2-margin:innerWidth-margin-menu.right-2);
  if(panel.offsetWidth>room&&room>=200)panel.style.maxWidth=room+'px';
  const height=panel.offsetHeight;
  const left=placeX({rtl:rtl(),menuLeft:menu.left,menuRight:menu.right,width:panel.offsetWidth,viewport:innerWidth});
  const padTop=parseFloat(getComputedStyle(panel).paddingTop)||0;
  const top=Math.max(margin,Math.min(innerHeight-height-margin,row.top-padTop));
  panel.style.left=Math.round(left)+'px';panel.style.top=Math.round(top)+'px';
  panel.dataset.side=left<menu.left?'left':'right';
  // The row's arrow points where the panel really opened (tab-management.css): in Arabic the main menu stands at the
  // window's left edge, so its submenu opens on the right and an arrow pointing left misled (audit 2026-12-06).
  trigger.dataset.kxSubSide=panel.dataset.side;
 }
 // The panel's left edge: beside the menu on the reading side's far end (left in Arabic, right in English),
 // on the other side when that one has no room, and kept inside the window.
 function placeX({rtl:isRtl,menuLeft,menuRight,width,viewport,gap=2,margin=8}){
  const leftSide=menuLeft-gap-width,rightSide=menuRight+gap;
  // A side a little short of room (up to a third of the panel, at most 64px) still counts: the panel then slides in
  // over the menu's far edge rather than jumping to the other side (audit 2026-12-06: Arabic submenus opened on the
  // right when the left was a few pixels short).
  const slack=Math.min(64,width/3),fitsLeft=leftSide>=margin-slack,fitsRight=rightSide+width<=viewport-margin+slack;
  const left=isRtl?(fitsLeft||!fitsRight?leftSide:rightSide):(fitsRight||!fitsLeft?rightSide:leftSide);
  return Math.max(margin,Math.min(viewport-width-margin,left));
 }
 function open(next,focusFirst=false){
  clearTimeout(openTimer);clearTimeout(closeTimer);
  if(trigger===next&&panel&&!panel.hidden){if(focusFirst)panel.querySelector('button')?.focus();return}
  // Switching rows keeps the panel on screen and swaps its items (hiding and showing it replayed the opening and read as a shake).
  const wasOpen=isOpen();
  if(wasOpen&&trigger&&trigger!==next){trigger.setAttribute('aria-expanded','false');delete trigger.dataset.kxSubSide}else if(!wasOpen)close();
  host=next.closest('[data-kx-submenus]');trigger=next;
  const p=ensurePanel();
  // The panel wears the menu's own classes, so it gets the same surface and row styles.
  p.className=(host.dataset.kxSubmenuClass||host.className)+' kx-submenu'; // the main menu names its own (its own class carries fixed placement)
  p.setAttribute('aria-label',next.textContent.trim());
  const originals=[...next.parentElement.querySelector('.kx-cascade-items').querySelectorAll('button')];
  p.innerHTML='';
  originals.forEach((button,i)=>{const copy=button.cloneNode(true);copy.removeAttribute('id');copy.dataset.kxSubIndex=i;originalRows.set(copy,button);p.appendChild(copy)});
  p.hidden=false;place();
  next.setAttribute('aria-expanded','true');
  if(focusFirst)p.querySelector('button')?.focus();
 }
 function close(){
  clearTimeout(openTimer);clearTimeout(closeTimer);
  if(trigger){trigger.setAttribute('aria-expanded','false');delete trigger.dataset.kxSubSide}
  // The panel wore its menu's classes while open; they go with it (audit 2026-12-06: the page menu's class stayed on).
  if(panel){panel.hidden=true;panel.innerHTML='';panel.className=''}
  trigger=null;host=null;
 }
 const isOpen=()=>!!panel&&!panel.hidden;
 // Site icons arrive in the hidden originals a moment after the panel opened: copy them into the visible rows.
 function syncIcons(){
  if(!isOpen()||!trigger)return;
  const originals=trigger.parentElement.querySelector('.kx-cascade-items')?.querySelectorAll('button')||[];
  originals.forEach((o,i)=>{const from=o.querySelector('.kx-menu-icon'),to=panel.children[i]?.querySelector('.kx-menu-icon');if(from&&to&&to.innerHTML!==from.innerHTML)to.innerHTML=from.innerHTML});
 }
 // Watches a menu once: hover, keys and clicks on its submenu rows, and closing with the menu.
 function attach(menu){
  if(!menu||menu.dataset.kxSubmenus!==undefined)return;
  menu.dataset.kxSubmenus='';
  menu.addEventListener('pointerover',e=>{
   const row=e.target.closest('.kx-cascade-trigger');
   if(row){clearTimeout(closeTimer);if(row===trigger&&isOpen())return;clearTimeout(openTimer);openTimer=setTimeout(()=>open(row),isOpen()?SWITCH_DELAY:OPEN_DELAY);return}
   // Another row: close after a short wait, so a slanted move toward the open panel does not close it.
   if(isOpen()&&e.target.closest('button,[role="menuitem"]')){clearTimeout(openTimer);clearTimeout(closeTimer);closeTimer=setTimeout(close,CLOSE_DELAY)}
  });
  menu.addEventListener('pointerout',e=>{if(e.target.closest('.kx-cascade-trigger')&&!e.relatedTarget?.closest?.('.kx-cascade-trigger'))clearTimeout(openTimer)});
  menu.addEventListener('click',e=>{const row=e.target.closest('.kx-cascade-trigger');if(row){e.stopPropagation();open(row)}});
  menu.addEventListener('keydown',e=>{
   const row=e.target.closest('.kx-cascade-trigger');
   if(row&&(e.key===keyIn()||e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopPropagation();open(row,true);return}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    const items=[...menu.querySelectorAll('button')].filter(b=>!b.closest('.kx-cascade-items'));const at=items.indexOf(document.activeElement);
    e.preventDefault();const step=e.key==='ArrowDown'?1:-1,from=at<0?(step>0?-1:items.length):at;
    items[(from+step+items.length)%items.length]?.focus();
   }
  });
  menu.addEventListener('scroll',close,{passive:true});
  // Hiding, emptying or redrawing the menu takes the panel with it.
  new MutationObserver(()=>{if(trigger&&host===menu&&(menu.hidden||!trigger.isConnected))close()})
   .observe(menu,{attributes:true,attributeFilter:['hidden'],childList:true});
 }
 if(typeof addEventListener==='function'){addEventListener('resize',close);addEventListener('blur',()=>{
  // Moving focus between the shell and its own bounded native menu is not
  // a departure from the browser window. Actual window blur is sent by main.
  if(typeof KinanMenuSurface==='undefined'||!KinanMenuSurface.isActive())close();
 })}
 const api=Object.freeze({row,attach,open,close,isOpen,originalFor,syncIcons,placeX,OPEN_DELAY,SWITCH_DELAY,CLOSE_DELAY});
 root.KINAN_SUBMENU=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
