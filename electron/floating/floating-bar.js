'use strict';
// This document follows language only. It deliberately never subscribes to themes.
const q=document.getElementById('q'),status=document.getElementById('status');
let language='ar',engine='google',pageState={},operation=0,indicatorTimer=0;
// Audit 2026-12-16 #15: the field follows the page (a link, a redirect, the final address after Enter) unless the person
// is typing in it: Enter hands the address over and leaves the field, and an untouched focused field still updates.
let edited=false;
q.addEventListener('input',()=>{edited=true});
q.addEventListener('blur',()=>{if(!edited&&pageState.url)q.value=pageState.url});
window.floating.onFocusAddress(()=>{edited=false;q.focus();q.select()});
function navigationState(){
 for(const [id,disabled] of [['back',!pageState.canGoBack],['forward',!pageState.canGoForward],['collapse',!pageState.hasPage]])document.querySelector('[data-action="'+id+'"]').disabled=disabled;
}
const tr=key=>KINAN_I18N.t(language,key);
function localize(){
 document.documentElement.lang=language;document.documentElement.dir=KINAN_I18N.dir(language);
 for(const element of document.querySelectorAll('[data-label]')){
  const text=tr(element.dataset.label);element.removeAttribute('title');element.setAttribute('aria-label',text);
  if(element===q){element.placeholder=tr('kxFloatSearchWith').replace('{n}',tr('kxFloatEngine_'+engine));element.setAttribute('aria-label',element.placeholder);}
 }
}
// UI audit B13: a KINAN tip (the bar's own dark pill under the control) instead of the white system tooltip. It says the
// control's current name, and goes on a press, a key, leaving the bar or the window losing focus. Its timing and glide are
// every tip's (KinanMotion.tips): the first waits --t-tip-delay, the next within --t-tip-warm opens at once and glides
// from button to button (jumps under reduced motion).
const tip=document.createElement('div');tip.id='tip';tip.setAttribute('role','tooltip');tip.hidden=true;document.body.append(tip);
const tipTiming=KinanMotion.tips();
let tipFor=null;
function hideTip(){tipTiming.gone();tipFor=null;tip.hidden=true}
function showTip(control){
 const text=control.getAttribute('aria-label');if(!text||!control.isConnected)return hideTip();
 tip.textContent=text;tip.hidden=false;
 const r=control.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
 tipTiming.place(tip,Math.round(Math.max(4,Math.min(innerWidth-w-4,r.left+r.width/2-w/2))),Math.round(Math.max(0,r.bottom+h<=innerHeight?r.bottom:r.top-h)));
}
document.addEventListener('pointerover',event=>{
 const control=event.target.closest?.('button[aria-label]');if(control===tipFor)return;
 if(!control||control.disabled){hideTip();return}
 tipFor=control;tipTiming.later(()=>showTip(control),()=>control.matches(':hover'));
});
document.addEventListener('pointerdown',hideTip,true);document.addEventListener('keydown',hideTip,true);
document.documentElement.addEventListener('pointerleave',hideTip);window.addEventListener('blur',hideTip);
KinanIcons.mount(document);localize();
// The add-on tools follow the main toolbar (state.tools, read in main from the same toolbarItems list): the ones shown
// there, in its order, then downloads and history. Reserve the navigation and readable address first.
// Tools past the available width or MAX_TOOLS go into the menu at the outer edge.
const TOOL_ACTIONS=['adblock','video-skip','vpn','screenshot','private','settings','bookmarks'],MAX_TOOLS=6,FIXED=['downloads','history'];
const bar=document.getElementById('bar'),toolsNav=bar.querySelector('.tools'),moreButton=toolsNav.querySelector('.more');let toolList=[],overflowTools=[];
function applyTools(tools){
 if(!Array.isArray(tools))return;const next=tools.filter(id=>TOOL_ACTIONS.includes(id));
 if(next.join()===toolList.join())return;toolList=next;layoutTools();
}
function layoutTools(){
 const chrome=getComputedStyle(bar),toolsStyle=getComputedStyle(toolsNav);
 const gap=parseFloat(toolsStyle.columnGap),size=parseFloat(getComputedStyle(toolsNav.querySelector('[data-action="downloads"]')).width);
 const budget=bar.clientWidth-parseFloat(chrome.paddingLeft)-parseFloat(chrome.paddingRight)
  -parseFloat(chrome.getPropertyValue('--navigation-w'))-parseFloat(chrome.getPropertyValue('--address-min'))-2*parseFloat(chrome.columnGap);
 const room=Math.max(1,Math.floor((budget+gap)/(size+gap))),capped=toolList.slice(0,MAX_TOOLS);
 let shownTools=capped,shownFixed=FIXED;
 if(capped.length+FIXED.length>room||capped.length<toolList.length){
  const fit=Math.max(0,room-1); // one place for «…»
  shownFixed=FIXED.slice(0,fit);shownTools=capped.slice(0,Math.max(0,fit-shownFixed.length));
 }
 overflowTools=[...toolList.filter(id=>!shownTools.includes(id)),...FIXED.filter(id=>!shownFixed.includes(id))];
 for(const id of [...TOOL_ACTIONS,...FIXED]){const b=toolsNav.querySelector('[data-action="'+id+'"]');b.hidden=!shownTools.includes(id)&&!shownFixed.includes(id);if(b.hidden&&tipFor===b)hideTip()}
 moreButton.hidden=!overflowTools.length;if(moreButton.hidden&&tipFor===moreButton)hideTip();
 [...shownTools,...shownFixed].map(id=>toolsNav.querySelector('[data-action="'+id+'"]')).concat(moreButton).forEach((b,index)=>{if(toolsNav.children[index]!==b)toolsNav.insertBefore(b,toolsNav.children[index]||null)});
}
new ResizeObserver(()=>layoutTools()).observe(bar);
moreButton.addEventListener('click',()=>{
 const r=moreButton.getBoundingClientRect();moreButton.setAttribute('aria-expanded','true');
 void run(()=>window.floating.action('tools-menu',{ids:overflowTools,anchor:{x:r.left,width:r.width}}));
});
window.addEventListener('focus',()=>moreButton.setAttribute('aria-expanded','false'));
window.floating.onState(state=>{
 const moved=state.url!==pageState.url||state.phase!==pageState.phase;
 pageState=state;engine=state.searchEngine||'google';language=state.locale==='en'?'en':'ar';localize();paintIndicators();applyTools(state.tools);navigationState();
 window.KINAN_FLOAT_TABS?.render(state); // the tab row (floating-tabs.js)
 if(moved){clearTimeout(indicatorTimer);indicatorTimer=setTimeout(()=>void refreshControls(),900)}
 document.querySelector('[data-action="fullscreen"]').setAttribute('aria-pressed',String(state.fullscreen===true));
 document.getElementById('search').setAttribute('aria-busy',String(state.phase==='loading'));
 document.querySelector('[data-action="collapse"]').setAttribute('aria-expanded',String(state.expanded===true));
 if(state.url&&q.value!==state.url&&(document.activeElement!==q||!edited)){
  // An untouched focused field keeps its whole-address selection (Ctrl+L) when the address moves on.
  const all=document.activeElement===q&&q.selectionStart===0&&q.selectionEnd===q.value.length&&q.value.length>0;q.value=state.url;if(all)q.select();
 }
 schedulePoll();
});
async function run(action){
 const token=++operation;try{const ok=await action();if(token===operation)status.textContent=ok?'':tr('kxFloatingFailed')}catch{if(token===operation)status.textContent=tr('kxFloatingFailed')}
}
document.getElementById('search').addEventListener('submit',event=>{event.preventDefault();const value=q.value;edited=false;q.blur();void run(()=>window.floating.navigate(value))});
// Every button tells main where it is (x and width in the bar), so a tool that opens a glass panel (bookmarks, site
// settings, the ad blocker's report, video skip, screenshot) places it under the button that was pressed.
const anchorOf=button=>{const r=button.getBoundingClientRect();return{x:Math.round(r.left),width:Math.round(r.width),action:button.dataset.action||''}};
for(const button of document.querySelectorAll('[data-action]'))button.addEventListener('click',()=>void run(async()=>{button.disabled=true;try{const ok=await window.floating.action(button.dataset.action,{anchor:anchorOf(button)});void refreshControls();
 return ok}finally{button.disabled=false;navigationState()}}));
// A short message from main (a screenshot copied or saved, the encrypted connection needing its setup): the status line
// shows it for a moment, as the main browser's notice does.
let toastTimer=0;
window.floating.onToast?.(key=>{if(typeof key!=='string'||!key)return;const token=++operation;status.textContent=tr(key);clearTimeout(toastTimer);toastTimer=setTimeout(()=>{if(token===operation)status.textContent=''},2600)});
document.addEventListener('keydown',event=>{
 if(event.key==='F11'){event.preventDefault();void run(()=>window.floating.action('fullscreen'))}
 if(event.key==='Escape'){event.preventDefault();void window.floating.close()}
 if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='l'){event.preventDefault();q.focus();q.select()}
});
// The address field's per-site icons, as main works them out for the floating page with the main browser's logic
// (status.page): site information (its warning glyph without a secure connection), reader mode on an article, and
// translate where the page is in another language (pressed while translated: «show original»).
let pageIndicators=null;const siteInfo=document.getElementById('siteInfo');
function paintIndicators(){
 const page=pageIndicators||{},reader=document.querySelector('[data-action="reader"]'),translate=document.querySelector('[data-action="translate"]');
 siteInfo.hidden=typeof page.secure!=='boolean';const icon=page.secure===false?'alert':'site-info';
 if(siteInfo.dataset.icon!==icon){siteInfo.dataset.icon=icon;siteInfo.innerHTML=KinanIcons.svg(icon)}siteInfo.setAttribute('aria-label',tr(page.secure===false?'siteInfoInsecure':'siteInfoButton'));siteInfo.classList.toggle('insecure',page.secure===false);
 reader.hidden=!page.readerable&&!page.reader;reader.setAttribute('aria-pressed',String(page.reader===true));reader.setAttribute('aria-label',tr(page.reader?'readerExit':'readerEnter'));
 translate.hidden=!page.translate||page.reader===true;translate.setAttribute('aria-pressed',String(page.translated===true));
 translate.setAttribute('aria-label',tr(page.translated?'tpShowOriginal':'tpButton'));
 for(const b of [reader,translate])if(b.hidden&&tipFor===b)hideTip();
}
// Refresh real service state; never infer a VPN connection from its saved enable flag.
let polling=false;
async function refreshControls(){
 if(polling)return;polling=true;
 try{
  const state=await window.floating.action('status');if(!state)return;
  for(const [name,on] of [['adblock',state.adblock?.enabled===true],['video-skip',state.video?.enabled===true],['vpn',state.vpn?.status==='connected'&&state.vpn?.verified===true],['bookmark',state.bookmarked===true]]){
   const button=document.querySelector('[data-action="'+name+'"]');button.setAttribute('aria-pressed',String(on));
   if(name==='vpn'&&!state.vpn){button.setAttribute('aria-label',tr('encryptedConnection'));continue}
   if(name==='vpn'){const key=({connecting:'encryptedConnectionConnecting',disconnecting:'encryptedConnectionDisconnecting',disconnected:'encryptedConnectionOff'})[state.vpn?.status]||(on?'encryptedConnectionOn':'encryptedConnectionUnverified');button.setAttribute('aria-label',tr(key));if(tipFor===button)showTip(button)}
   if(name==='bookmark')button.innerHTML=KinanIcons.svg(on?'star-filled':'star');
  }
  pageIndicators=state.page||null;paintIndicators();
 }catch{}finally{polling=false}
}
// Audit 2026-12-16 #4: the pressed states are read every 3 s only while the page is shown and the bar is visible; a
// collapsed bar reads them when the pointer comes to it, when it gets focus and after each press (main shares one read
// of the services for every bar, see floating-browser-feature.js serviceStatus).
let pollTimer=0;
function schedulePoll(){
 const wanted=pageState.expanded===true&&document.visibilityState==='visible';
 if(wanted&&!pollTimer)pollTimer=setInterval(()=>{if(pageState.expanded===true&&document.visibilityState==='visible')void refreshControls();else{clearInterval(pollTimer);pollTimer=0}},3000);
 else if(!wanted&&pollTimer){clearInterval(pollTimer);pollTimer=0}
}
let hoverRead=0;
document.documentElement.addEventListener('pointerenter',()=>{if(Date.now()-hoverRead>2000){hoverRead=Date.now();void refreshControls()}});
window.addEventListener('focus',()=>void refreshControls());
document.addEventListener('visibilitychange',schedulePoll);
void refreshControls();
window.addEventListener('unload',()=>clearInterval(pollTimer),{once:true});
