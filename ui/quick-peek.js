// Quick Peek «نظرة سريعة» (electron/quick-peek.js). The main process places the peeked page (a native view) inside
// the card; this draws everything around it: the dimmed backdrop, the card frame growing from the link, and the
// header with the page's icon, title, final host, the stack switcher and the three buttons. Esc or a click on the
// backdrop closes the peek in front; the arrows switch between stacked peeks (mirrored with the reading direction).
// «أضف إلى اللوح» / Add to board shows only when the spatial canvas is in this build (window.KinanCanvas.addLink,
// feat/spatial-canvas): it closes the peek and puts the page on the board as a link card.
(function(){
'use strict';
if(typeof api==='undefined'||typeof api.onQuickPeek!=='function')return;
const tr=key=>typeof t==='function'?t(key):key;
const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let root=null,last={open:false};
function ownedMenuSeq(){const menu=document.getElementById('tabContext');return menu&&!menu.hidden&&menu.hasAttribute('data-peek-menu')&&menu.classList.contains('kx-themed-menu')?Number(themedMenuSeq)||0:0}
function ownedMenuOpen(){return ownedMenuSeq()!==0}
// Capture the entire outside press before app-events.js closes tabContext on pointerdown.
// Keep the shell over the preview until the matching click has been consumed.
let outsidePress=null;
function endOutsidePress(dismiss=true){
  const press=outsidePress;if(!press)return;
  outsidePress=null;clearTimeout(press.timer);
  try{if(press.target?.hasPointerCapture?.(press.id))press.target.releasePointerCapture(press.id)}catch{}
  // A newer menu can open while this press is still in flight. Consume
  // its paired event, but close only the menu that owned the press.
  if(dismiss&&!press.invalidated&&ownedMenuSeq()===press.seq)closeTabContext();
}
function stopOutside(e){e.preventDefault();e.stopImmediatePropagation()}
function matchesOutside(e,press,allowMouse=false){
  const id=typeof e.pointerId==='number'?e.pointerId:null;
  return (id===press.id||(allowMouse&&id===null))&&e.button===press.button;
}
function finishOutsideAfter(press,ms){
  clearTimeout(press.timer);press.timer=setTimeout(()=>{if(outsidePress===press)endOutsidePress()},ms);
}
function invalidateOutsidePress(){
  if(outsidePress){outsidePress.invalidated=true;if(outsidePress.up)finishOutsideAfter(outsidePress,80)}
}
function peekMenuOutsideDown(e){
  const seq=ownedMenuSeq();if(!seq||e.target.closest?.('#tabContext,#kxSubmenu'))return;
  if(outsidePress){
    if(outsidePress.id!==e.pointerId||outsidePress.button!==e.button){stopOutside(e);return}
    endOutsidePress(false);
  }
  const press=outsidePress={id:e.pointerId,button:e.button,seq,target:e.target,up:false,timer:null,invalidated:false};
  stopOutside(e);
  try{press.target.setPointerCapture?.(press.id)}catch{}
  // A missing pointerup cannot retain a stale token indefinitely.
  finishOutsideAfter(press,30000);
}
function peekMenuOutsideUp(e){
  const press=outsidePress;if(!press||!matchesOutside(e,press))return;
  press.up=true;stopOutside(e);finishOutsideAfter(press,80);
}
function peekMenuOutsideClick(e){
  const press=outsidePress;if(!press||!press.up||!matchesOutside(e,press,true))return;
  stopOutside(e);endOutsidePress();
}
document.addEventListener('pointerdown',peekMenuOutsideDown,true);
document.addEventListener('pointerup',peekMenuOutsideUp,true);
document.addEventListener('pointercancel',e=>{if(outsidePress?.id===e.pointerId){stopOutside(e);endOutsidePress()}},true);
for(const name of ['click','auxclick'])document.addEventListener(name,peekMenuOutsideClick,true);
document.addEventListener('contextmenu',e=>{if(outsidePress?.button===2&&matchesOutside(e,outsidePress,true))stopOutside(e)},true);
window.addEventListener('blur',()=>endOutsidePress());
function act(name,value){try{return api.quickPeekAction(name,value)}catch{return Promise.resolve(false)}}
const make=(tag,cls,attrs={})=>{const el=document.createElement(tag);if(cls)el.className=cls;for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el};
const iconEl=name=>typeof KinanIcons!=='undefined'&&KinanIcons.has?.(name)?KinanIcons.el(name):document.createTextNode('');
const canvasAdd=()=>typeof window.KinanCanvas?.addLink==='function'?window.KinanCanvas.addLink:null;
async function addToBoard(){
  const add=canvasAdd(),url=last.url,title=last.title||'';if(!add||!url)return false;
  await act('close',true);return !!(await add({url,title}).catch(()=>false));
}
function button(name){return make('button','quick-peek-button',{type:'button','data-peek':name})}
function build(){
  root=make('div','quick-peek',{id:'quickPeek'});root.hidden=true;
  const card=make('section','quick-peek-card',{role:'dialog','aria-modal':'true'}),head=make('header','quick-peek-head');
  const titles=make('span','quick-peek-titles'),stack=make('span','quick-peek-stack'),body=make('div','quick-peek-body');
  titles.append(make('strong','quick-peek-title',{dir:'auto'}),make('span','quick-peek-host',{dir:'rtl'}));
  stack.append(button('prev'),make('span','quick-peek-count'),button('next'));
  head.append(make('span','quick-peek-favicon',{'aria-hidden':'true'}),titles,stack,button('board'),button('pin'),button('tab'),button('close'));
  body.append(make('span','quick-peek-loading'));card.append(head,body);
  root.append(make('div','quick-peek-backdrop',{'data-peek':'backdrop'}),card);
  document.body.append(root);
  root.addEventListener('click',event=>{
    if(ownedMenuOpen()){event.preventDefault();event.stopPropagation();closeTabContext();return}
    const el=event.target.closest('[data-peek]');if(!el)return;
    const name=el.dataset.peek;
    if(name==='backdrop'||name==='close')void act('close');
    else if(name==='board')void addToBoard();
    else void act(name);
  });
  labels();
}
function labels(){
  if(!root)return;
  const set=(name,key,ico)=>{const b=root.querySelector('[data-peek="'+name+'"]');if(!b)return;b.title=tr(key);b.setAttribute('aria-label',tr(key));b.replaceChildren(iconEl(ico))};
  const rtl=document.documentElement.dir!=='ltr';
  set('prev','quickPeekPrev',rtl?'chevron-right':'chevron-left');set('next','quickPeekNext',rtl?'chevron-left':'chevron-right');
  set('board','quickPeekAddToBoard','grid');set('pin','quickPeekPin','split-view');set('tab','quickPeekOpenTab','open-external');set('close','quickPeekClose','close');
  root.querySelector('.quick-peek-card').setAttribute('aria-label',tr('quickPeekLabel'));
  root.querySelector('.quick-peek-loading').textContent=tr('quickPeekLoading');
}
function place(card,from,grow){
  const box=root.querySelector('.quick-peek-card');
  Object.assign(box.style,{left:card.x+'px',top:card.y+'px',width:card.width+'px',height:card.height+'px'});
  box.style.transition='none';
  if(grow&&from&&from.width>0&&!reduced()){
    const sx=Math.max(.05,from.width/card.width),sy=Math.max(.05,from.height/card.height);
    box.style.transformOrigin='0 0';
    box.style.transform='translate('+(from.x-card.x)+'px,'+(from.y-card.y)+'px) scale('+sx+','+sy+')';box.style.opacity='.4';
    void box.offsetWidth;
    box.style.transition='';box.style.transform='';box.style.opacity='';
    setTimeout(()=>void act('shown'),KinanMotion.ms('--t-med',220));
  }else if(grow&&!reduced()){
    box.style.transformOrigin='50% 50%';box.style.transform='scale(.92)';box.style.opacity='0';void box.offsetWidth;
    box.style.transition='';box.style.transform='';box.style.opacity='';setTimeout(()=>void act('shown'),KinanMotion.ms('--t-med',220));
  }else{box.style.transform='';box.style.opacity='';if(grow)void act('shown')}
}
// A KINAN dialog or question in the shell: it is drawn above the card, the page leaves the window while it is up, and
// Esc / the arrows are its own.
const dialogOpen=()=>['dialogRoot','customizeModal','confirmRoot'].some(id=>!!document.getElementById(id)?.firstChild);
let covered=false,watcher=null;
function syncCover(){
  if(!last.open)return;
  const now=dialogOpen();if(now!==covered){covered=now;void act('cover',now)}
}
function watchDialogs(){
  if(typeof MutationObserver!=='function')return;
  watcher??=new MutationObserver(()=>{watchDialogs();syncCover()});
  watcher.observe(document.body,{childList:true}); // #confirmRoot is made on first use
  for(const id of ['dialogRoot','customizeModal','confirmRoot']){const el=document.getElementById(id);if(el)watcher.observe(el,{childList:true})}
}
function render(state){
  const was=last;last=state||{open:false};
  if(was.open&&(!last.open||was.index!==last.index||was.url!==last.url||!was.loading&&last.loading))invalidateOutsidePress();
  if(!last.open){covered=false;watcher?.disconnect();if(root){root.hidden=true;root.classList.remove('quick-peek-menu-expose');document.body.classList.remove('quick-peek-open')}return}
  if(!was.open)watchDialogs();
  if(!root)build();else labels();
  const grow=!was.open||last.count>was.count;
  root.hidden=false;document.body.classList.add('quick-peek-open');
  if(last.card)place(last.card,last.from,grow);
  const fav=root.querySelector('.quick-peek-favicon');
  if(/^data:image\//i.test(last.favicon||'')){const img=make('img','',{alt:''});img.src=last.favicon;fav.replaceChildren(img)}else fav.replaceChildren(iconEl('globe'));
  root.querySelector('.quick-peek-title').textContent=last.title||last.host||'';
  // An rtl box with the Latin host kept left to right: a long one is cut at its start, never at the registrable end.
  root.querySelector('.quick-peek-host').textContent=last.host?'\u200E'+last.host+'\u200E':'';
  root.querySelector('[data-peek="board"]').hidden=!canvasAdd();
  const many=last.count>1;root.querySelector('.quick-peek-stack').hidden=!many;
  root.querySelector('.quick-peek-count').textContent=tr('quickPeekStack').replace('{i}',String(last.index+1)).replace('{n}',String(last.count));
  root.querySelector('.quick-peek-loading').hidden=!last.loading;
  if(!was.open&&!dialogOpen())root.querySelector('[data-peek="close"]').focus({preventScroll:true});
  syncCover();
}
document.addEventListener('keydown',event=>{
  if(!last.open||dialogOpen()||ownedMenuOpen())return;
  const rtl=document.documentElement.dir!=='ltr';
  // Tab stays in the card; after its last button it goes into the page (Esc there comes back).
  if(event.key==='Tab'){
    const list=[...root.querySelectorAll('.quick-peek-button')].filter(b=>b.getClientRects().length),at=list.indexOf(document.activeElement);
    event.preventDefault();event.stopPropagation();
    if(!event.shiftKey&&at===list.length-1)void act('focus');
    else list[event.shiftKey?(at<=0?list.length-1:at-1):at+1]?.focus();
    return;
  }
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();void act('close');return}
  if(last.count>1&&(event.key==='ArrowLeft'||event.key==='ArrowRight')&&!event.altKey&&!event.ctrlKey){
    event.preventDefault();event.stopPropagation();
    void act((event.key==='ArrowLeft')===rtl?'next':'prev');
  }
},true);
window.addEventListener('resize',()=>{if(ownedMenuOpen())closeTabContext()});
api.onQuickPeek(render);
})();
