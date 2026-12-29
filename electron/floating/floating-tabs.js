'use strict';
// Floating tabs (2026-12-16): the floating window's tab row is the main window's horizontal tab strip. The tiles are made
// by the main strip's own code (ui/features/tab-tile.js tabTileMaker, ui/tab-strip.js layout, ui/tab-sites.js fold) and
// drawn with its own CSS (floating-tabs.css, copied from the shell's stylesheets by scripts/build-floating-tabs-css.js),
// coloured for the grey glass by floating-tabs-theme.css. The floating window has no vertical strip.
// Presses go to main (floating.action): a tab opens, its × closes it (after the main strip's 400ms guard), its speaker
// mutes it, a middle click closes it, a right click opens the tab menu, «+» opens a tab (a right click: in an account), the
// chevron lists every tab; resting on a tab shows the main window's hover card (when Settings › Appearance has it on).
// Keys as in the main window: Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PageDown/PageUp, Ctrl+1..8, Ctrl+9.
let tabLanguage='ar',browser={tabs:[],activeId:0,groups:[],accounts:[],split:null},tabPrefs={},stripSignature='',activeSince=0,lastActive=0,cardFor=0,stripPointerDown=false,stripPending=null;
const selectedTabs=new Set();
let selectionAnchor=null;
function clearPicked(){
 selectionAnchor=null;
 if(selectedTabs.size){selectedTabs.clear();paintStrip()}
}
function pickTab(id,event){
 if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey){
  clearPicked();void act('tab-activate',{id});return;
 }
 event.preventDefault();
 const order=[...tabsEl.querySelectorAll('[data-activate]')].map(n=>Number(n.dataset.activate));
 if(event.shiftKey&&!event.ctrlKey&&!event.metaKey){
  const from=order.includes(selectionAnchor)?selectionAnchor:browser.activeId;
  const a=order.indexOf(from),b=order.indexOf(id);if(a<0||b<0)return;
  selectionAnchor=from;selectedTabs.clear();
  for(const key of order.slice(Math.min(a,b),Math.max(a,b)+1))selectedTabs.add(key);
 }else{
  if(!selectedTabs.size)selectedTabs.add(browser.activeId);
  if(selectedTabs.has(id))selectedTabs.delete(id);else selectedTabs.add(id);
  selectionAnchor=id;
 }
 if(selectedTabs.size<2)selectedTabs.clear();
 paintStrip();
}
function menuPoint(node){
 const box=node.getBoundingClientRect();return{x:box.left+box.width/2};
}
// The page helpers tab-tile.js reads (the shell has its own): text, escaping, a tab's name and the × shortcut.
function t(key){return KINAN_I18N.t(tabLanguage,key)}
function esc(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function shortcutText(id){return({closeTab:'Ctrl+W',newTab:'Ctrl+T',nextTab:'Ctrl+Tab',previousTab:'Ctrl+Shift+Tab'})[id]||''}
function displayTab(tab){
 if(!tab)return t('newTab');
 const title=String(tab.title||'').trim();if(title)return title;
 if(tab.loading)return t('tabBusy');
 try{const u=new URL(String(tab.url||''));if(/^https?:$/.test(u.protocol))return u.hostname.replace(/^www\./,'')}catch{}
 return t('newTab');
}
const tabsEl=document.getElementById('tabs'),stripEl=document.querySelector('#browserChrome .tabstrip');
const pinsEl=tabsEl.querySelector('.tabs-pins'),scrollEl=tabsEl.querySelector('.tabs-scroll');
const dragSpacer=stripEl.querySelector('.window-drag-spacer');
const newTabButton=document.getElementById('newtab'),listButton=document.getElementById('tabSearchButton');
function act(name,data){return window.floating.action(name,data).catch(()=>false)}
// The main strip's model (ui/app-toolbar.js renderBrowser): a split is one tile carrying its two pages; the hidden tabs of a
// collapsed group keep their place but take no room.
function model(){
 const splitTabs=(browser.split?.ids||[]).map(id=>browser.tabs.find(x=>x.id===id)),splitPair=splitTabs.length===2&&splitTabs.every(Boolean)?splitTabs:null;
 const folded=window.KINAN_TAB_SITES.fold(splitPair?browser.tabs.filter(x=>!splitPair.includes(x)):browser.tabs,browser.activeId);
 if(splitPair){
  const lead=splitPair.find(x=>x.id===browser.activeId)||splitPair[0],from=browser.tabs.indexOf(splitPair[0]),at=folded.reps.findIndex(r=>browser.tabs.indexOf(folded.members.get(r.id)[0])>from);
  folded.reps.splice(at<0?folded.reps.length:at,0,{...lead,splitPair});folded.members.set(lead.id,splitPair);
 }
 return folded;
}
// The tiles are the main strip's own markup (tab-tile.js builds it as text, every value escaped); it is parsed inertly (no
// script runs in a parsed document) and its nodes moved in.
function fill(node,html){node.replaceChildren(...new DOMParser().parseFromString('<body>'+html,'text/html').body.childNodes)}
let keptTab=0;
function markTabsEnd(){
 tabsEl.classList.toggle('at-end',scrollEl.scrollWidth-scrollEl.clientWidth-Math.abs(scrollEl.scrollLeft)<1);
}
function fitTabScroll(){
 if(scrollEl.scrollWidth>scrollEl.clientWidth+1||pinsEl.scrollWidth>pinsEl.clientWidth+1)tabsEl.classList.add('is-scrolling');
 markTabsEnd();
}
function paintStrip(){
 const width=stripEl.clientWidth;if(width<=0)return;
 const style=getComputedStyle(stripEl),gap=parseFloat(getComputedStyle(tabsEl).columnGap),actions=[listButton,newTabButton].filter(x=>!x.hidden);
 const stripWidth=Math.max(0,width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-actions.reduce((sum,x)=>{const c=getComputedStyle(x);return sum+x.getBoundingClientRect().width+(parseFloat(c.marginLeft)||0)+(parseFloat(c.marginRight)||0)},0)-(actions.length+1)*parseFloat(style.columnGap||5)-parseFloat(getComputedStyle(dragSpacer).minWidth));
 const folded=model(),collapsedGroups=new Set((browser.groups||[]).filter(g=>g.collapsed).map(g=>g.id));
 const layout=window.KINAN_TAB_STRIP.layout(folded.reps.map(rep=>{const n=folded.members.get(rep.id).length,out=n>1?{...rep,siteCount:n}:rep;
  return collapsedGroups.has(rep.groupId)&&rep.id!==browser.activeId&&!rep.pinned?{...out,folded:true}:out}),stripWidth,Number.isFinite(gap)?gap:3,
  {island:true,activeId:browser.activeId,tile:parseFloat(getComputedStyle(tabsEl).getPropertyValue('--tab-tile'))||undefined});
 tabsEl.style.maxWidth=stripWidth+'px';tabsEl.style.setProperty('--tab-width',layout.tabWidth+'px');tabsEl.dataset.density=layout.density;
 tabsEl.classList.toggle('is-scrolling',layout.scroll);
 listButton.classList.toggle('has-overflow',!!layout.overflow.length);listButton.dataset.count=String(layout.overflow.length);
 const signature=JSON.stringify([[...selectedTabs],tabLanguage,Math.round(stripWidth),layout.visible.map(x=>x.id),browser,tabPrefs.searchButton]);
 if(signature===stripSignature){fitTabScroll();keepCurrentTabVisible();return}
 // A press on a tile must reach its release on the same element: a repaint in between (a title or icon arriving) waits.
 if(stripPointerDown){stripPending=true;return}
 stripSignature=signature;
 const tileOf=tabTileMaker({browser,folded,vertical:false,groupsSeen:new Set(),selectedTabs});
 const shown=layout.visible;
 fill(pinsEl,'<div class="pin-zone" data-pin-zone aria-hidden="true">'+KinanIcons.svg('pin')+'</div>'+shown.filter(x=>x.pinned).map(tileOf).join(''));
 fill(scrollEl,shown.filter(x=>!x.pinned).map(tileOf).join(''));
 fitTabScroll();
 keepCurrentTabVisible();
}
function keepCurrentTabVisible(){
 const current=tabsEl.querySelector('.tab.current');
 if(current&&keptTab!==browser.activeId){
  current.scrollIntoView({block:'nearest',inline:'nearest',container:'nearest'});
  keptTab=browser.activeId;
 }
}
window.KINAN_FLOAT_TABS={render(state){
 if(!state||!Array.isArray(state.tabs))return;
 tabLanguage=state.locale==='en'?'en':'ar';tabPrefs=state.tabPrefs||{};
 browser={tabs:state.tabs,activeId:state.activeId,groups:state.groups||[],accounts:state.accounts||[],split:state.split||null};
 for(const id of selectedTabs)if(!browser.tabs.some(x=>x.id===id))selectedTabs.delete(id);
 if(selectedTabs.size<2)selectedTabs.clear();
 if(state.activeId!==lastActive){selectedTabs.clear();selectionAnchor=null;lastActive=state.activeId;activeSince=performance.now()}
 listButton.hidden=tabPrefs.searchButton===false;
 for(const [node,key,id] of [[newTabButton,'newTab','newTab'],[listButton,'tabSearchTitle','']]){const label=t(key)+(shortcutText(id)?' ('+shortcutText(id)+')':'');node.setAttribute('aria-label',t(key));node.dataset.kTip=label}
 tabsEl.setAttribute('aria-label',t('tabs'));
 paintStrip();
}};
new ResizeObserver(()=>{keptTab=0;paintStrip()}).observe(stripEl);
scrollEl.addEventListener('scroll',markTabsEnd,{passive:true});
tabsEl.addEventListener('transitionend',event=>{
 if(/^(width|max-width|flex-basis)$/.test(event.propertyName)&&event.target.classList.contains('tab'))paintStrip();
});
tabsEl.addEventListener('wheel',event=>{
 if(event.ctrlKey||!tabsEl.classList.contains('is-scrolling'))return;
 const scroller=pinsEl.contains(event.target)&&pinsEl.scrollWidth>pinsEl.clientWidth+1?pinsEl:scrollEl;
 if(scroller.scrollWidth<=scroller.clientWidth+1)return;
 event.preventDefault();
 const delta=Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY;
 const unit=event.deltaMode===1?16:event.deltaMode===2?scroller.clientWidth:1;
 scroller.scrollLeft+=(tabLanguage==='ar'?-1:1)*delta*unit;
},{passive:false});
// ---- presses ----
const CLOSE_GUARD_MS=400; // the main strip's guard (app-toolbar.js KINAN_CLOSE_GUARD): a × that just appeared ignores a press
let pressAt=null;
tabsEl.addEventListener('pointerdown',event=>{
 hideCard();stripPointerDown=true;
 const close=event.target.closest('[data-close]');pressAt=close?{id:close.dataset.close,early:performance.now()-activeSince<CLOSE_GUARD_MS}:null;
},true);
document.addEventListener('pointerup',()=>{if(!stripPointerDown)return;stripPointerDown=false;if(stripPending){stripPending=null;setTimeout(paintStrip,0)}},true);
tabsEl.addEventListener('click',event=>{
 const close=event.target.closest('[data-close]');
 if(close){event.stopPropagation();const early=pressAt?.id===close.dataset.close&&pressAt.early;pressAt=null;if(!early)void act('tab-close',{id:Number(close.dataset.close)});return}
 const audio=event.target.closest('[data-tab-audio]');
 if(audio){event.stopPropagation();void act('tab-mute',{id:Number(audio.dataset.tabAudio),muted:audio.dataset.muted!=='true'});return}
 const end=event.target.closest('[data-end-split]');if(end){void act('split-end');return}
 const member=event.target.closest('[data-activate-member]');if(member){pickTab(Number(member.dataset.activateMember),event);return}
 const toggle=event.target.closest('[data-group-toggle]');if(toggle){void act('group-toggle',{groupId:toggle.dataset.groupToggle});return}
 const edit=event.target.closest('[data-group-edit]');if(edit){void act('group-menu',{...menuPoint(edit),groupId:edit.dataset.groupEdit});return}
 const tile=event.target.closest('[data-activate]');if(tile)pickTab(Number(tile.dataset.activate),event);
});
// The middle button closes a tab, as in the main strip.
tabsEl.addEventListener('auxclick',event=>{if(event.button!==1)return;const tile=event.target.closest('[data-activate]');if(tile){event.preventDefault();void act('tab-close',{id:Number(tile.dataset.activate)})}});
tabsEl.addEventListener('mousedown',event=>{if(event.button===1)event.preventDefault()}); // no autoscroll
tabsEl.addEventListener('contextmenu',event=>{
 event.preventDefault();hideCard();
 const heading=event.target.closest('[data-group-id]');if(heading&&!event.target.closest('[data-activate]')){void act('group-menu',{x:event.clientX,groupId:heading.dataset.groupId});return}
 const tile=event.target.closest('[data-activate]');if(tile){
  const id=Number(tile.dataset.activate);
  if(!selectedTabs.has(id))clearPicked();
  void act('tab-menu',{id,x:event.clientX,selected:[...selectedTabs]});
 }
});
tabsEl.addEventListener('keydown',event=>{
 const tile=event.target.closest?.('[data-activate]');if(!tile)return;
 if(event.key==='Enter'||event.key===' '){event.preventDefault();pickTab(Number(tile.dataset.activate),event)}
 else if(event.key==='Delete'){event.preventDefault();void act('tab-close',{id:Number(tile.dataset.activate)})}
});
newTabButton.addEventListener('click',()=>void act('tab-new'));
newTabButton.addEventListener('contextmenu',event=>{event.preventDefault();void act('new-tab-menu',menuPoint(newTabButton))});
listButton.addEventListener('click',()=>void act('tab-list',menuPoint(listButton)));
// Tab keys in the bar (the page window takes the same keys in main: floating-browser.js keyInput).
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&selectedTabs.size){event.preventDefault();event.stopImmediatePropagation();clearPicked();return}
 if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
 const key=event.key;let name='',data={};
 if(/^t$/i.test(key)&&!event.shiftKey)name='tab-new';
 else if(/^w$/i.test(key)&&!event.shiftKey){name='tab-close';data={id:browser.activeId}}
 else if(key==='Tab')name=event.shiftKey?'tab-previous':'tab-next';
 else if(key==='PageDown'&&!event.shiftKey)name='tab-next';
 else if(key==='PageUp'&&!event.shiftKey)name='tab-previous';
 else if(/^[1-9]$/.test(key)&&!event.shiftKey){name='tab-index';data={index:Number(key)}}
 if(!name)return;event.preventDefault();event.stopPropagation();void act(name,data);
},true);
// ---- the hover card (main: tab-card shows the card window under the tab) ----
// One timing with every tip and the main strip's card (KinanMotion.tips): the first card waits --t-card-delay, a card
// shown within --t-tip-warm follows the pointer at once.
const cardTiming=KinanMotion.tips({wait:'--t-card-delay'});
function hideCard(){cardTiming.gone();if(cardFor){cardFor=0;void act('tab-card-hide')}}
tabsEl.addEventListener('pointerover',event=>{
 if(tabPrefs.hoverPreview!==true)return;
 const node=event.target.closest?.('[data-preview-tab],[data-activate]');if(!node||!tabsEl.contains(node)){hideCard();return}
 const id=Number(node.dataset.previewTab||node.dataset.activate),split=node.classList.contains('split-group');
 if(!id||(id===browser.activeId&&!split)){hideCard();return}
 const name=node.querySelector('.tabname[title]');if(name){name.dataset.title=name.title;name.removeAttribute('title')}
 if(cardFor===id)return;
 const show=()=>{if(!node.isConnected)return;const box=(node.dataset.previewTab?node.closest('.tab-group-heading')||node:node).getBoundingClientRect();cardFor=id;cardTiming.shown();
  void act('tab-card',{id,anchor:{x:Math.round(box.left),width:Math.round(box.width),bottom:Math.round(box.bottom)}})};
 cardTiming.later(show,()=>node.matches(':hover'));
});
tabsEl.addEventListener('pointerleave',hideCard);
window.addEventListener('blur',hideCard);
