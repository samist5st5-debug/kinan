/* «بحث في الصفحة»: Brave's small find window over the page, with the match count («3/12»),
 * next/previous and Escape to close. The page lives in its own WebContentsView, so the count
 * comes from the main process: electron/window-tabs-ipc.js forwards found-in-page events on
 * 'kinan:find-result'. Enter goes forward, Shift+Enter back, as in every browser. */
(function(root){
 'use strict';
 const api=root.kinan,i18n=root.KINAN_I18N;
 const {lang}=root.KINAN_TEXT;
 const t=key=>i18n?i18n.t(lang(),key):key;
 const icon=name=>{const lib=root.KinanIcons;return lib&&lib.svg?lib.svg(name):''};
 let bar=null,input=null,count=null,prev=null,next=null,open=false,timer=0,term='',matches=0,ordinal=0,tabId='',lastFocus=null;
 // The bar is built node by node: new files do not assign innerHTML (scripts/lint-innerhtml-qa.js keeps that
 // exception list exact), so the icon markup is parsed once per button instead of concatenated as HTML.
 function svgNode(name){
  let markup=icon(name);if(!markup)return null;
  // An XML parser only puts the root in the SVG namespace when xmlns says so; without it the imported node is an
  // unknown element and draws nothing.
  if(!/^<svg[^>]*\sxmlns=/.test(markup))markup=markup.replace('<svg','<svg xmlns="http://www.w3.org/2000/svg"');
  try{
   const node=new DOMParser().parseFromString(markup,'image/svg+xml').documentElement;
   return node&&node.nodeName.toLowerCase()==='svg'?document.importNode(node,true):null;
  }catch{return null}
 }
 function withIcon(node,name){const svg=svgNode(name);if(svg)node.append(svg);return node}
 // The words carry their dictionary keys (data-i18n-aria / -title / -placeholder): applyLocale() in app.js rewrites
 // them in place on every KINAN language change, so the bar follows the language without being rebuilt and the query,
 // the count, focus and selection stay as they are. Before, they were set once and kept the first language.
 function label(node,key,attributes){
  for(const attribute of attributes){
   if(attribute==='aria'){node.dataset.i18nAria=key;node.setAttribute('aria-label',t(key))}
   else if(attribute==='title'){node.dataset.i18nTitle=key;node.title=t(key)}
   else if(attribute==='placeholder'){node.dataset.i18nPlaceholder=key;node.placeholder=t(key)}
  }
  return node;
 }
 function button(action,key,iconName,className){
  const node=document.createElement('button');node.type='button';node.dataset.find=action;
  label(node,key,['aria','title']);
  if(className)node.className=className;
  return withIcon(node,iconName);
 }
 function build(){
  if(bar)return;
  bar=document.createElement('div');bar.className='find-bar';bar.id='kinanFindBar';bar.hidden=true;
  bar.setAttribute('role','search');
  const leading=document.createElement('span');leading.className='find-leading';leading.setAttribute('aria-hidden','true');
  withIcon(leading,'search');
  input=document.createElement('input');input.id='kinanFindInput';input.type='text';
  input.autocomplete='off';input.spellcheck=false;label(input,'kxFind',['aria','placeholder']);
  count=document.createElement('output');count.className='find-count';count.id='kinanFindCount';count.setAttribute('aria-live','polite');
  prev=button('prev','findPrevious','arrow-up');
  next=button('next','findNext','arrow-down');
  const closeButton=button('close','findClose','close','find-close');
  bar.append(leading,input,count,prev,next,closeButton);
  document.body.append(bar);
  input.addEventListener('input',()=>{clearTimeout(timer);term=input.value;
   if(!term){matches=ordinal=0;paint();api.pageFind?.('').catch(()=>{});return}
   count.textContent='…';bar.classList.remove('is-empty');
   timer=setTimeout(()=>{if(open)run(false,true)},140)});
  input.addEventListener('keydown',event=>{
   if(event.key==='Enter'){event.preventDefault();run(true,event.shiftKey?false:true);return}
   if(event.key==='Escape'){event.preventDefault();close()}
  });
  bar.addEventListener('click',event=>{
   const button=event.target.closest?.('[data-find]');if(!button)return;
   const action=button.dataset.find;
   if(action==='close')return close();
   if(action==='next')return run(true,true);
   if(action==='prev')return run(true,false);
  });
 }
 function paint(){
  if(!count)return;
  const noResults=!!term&&matches===0;
  count.textContent=term?(noResults?'0/0':ordinal+'/'+matches):'';
  bar.classList.toggle('is-empty',noResults);
  if(prev)prev.disabled=noResults||!term;
  if(next)next.disabled=noResults||!term;
 }
 function run(findNext,forward){
  if(!api?.pageFind)return;
  const value=input?input.value:'';
  term=value;
  if(!term){matches=ordinal=0;paint();api.pageFind('').catch(()=>{});return}
  if(!findNext){matches=0;ordinal=0;bar.classList.remove('is-empty')}
  api.pageFind(term,{findNext:!!findNext,forward:forward!==false}).catch(()=>{});
 }
 function openBar(){
  build();
  if(open){input.focus();input.select();return}
  open=true;lastFocus=document.activeElement;
  // The tab the search belongs to: the bar closes as soon as another tab becomes active.
 tabId=String(typeof browser!=='undefined'?browser.activeId||'':'');
 bar.hidden=false;
  // The page sits above the shell's web contents, so the shell must be raised (ui-overlay) for the bar to be seen
  // and typed into; app.js decides between the full and the passive raise from hasOpenOverlay().
  root.overlay?.();
  requestAnimationFrame(()=>{input.focus();if(input.value)input.select()});
  if(input.value)run(false,true);
  document.addEventListener('keydown',docKey,true);
 }
 function close(quiet){
  if(!open)return;
  open=false;clearTimeout(timer);term='';matches=ordinal=0;tabId='';
  document.removeEventListener('keydown',docKey,true);
  // A hidden input can remain active until layout. Release it before the shell
  // checks whether an editor still needs focus when lowering the overlay.
  if(document.activeElement===input)input.blur();
  if(bar){bar.hidden=true;bar.classList.remove('is-empty');if(count)count.textContent=''}
  root.overlay?.();
  api?.pageFind?.('').catch(()=>{});
  if(!quiet&&lastFocus&&lastFocus!==document.body&&lastFocus.isConnected)try{lastFocus.focus({preventScroll:true})}catch{}
  lastFocus=null;
 }
 function docKey(event){
  if(!open)return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return}
  if(event.ctrlKey&&(event.code==='KeyF'||event.key==='f'||event.key==='F')){event.preventDefault();event.stopPropagation();input.focus();input.select()}
 }
 if(api?.onFindResult)api.onFindResult(result=>{
  if(!open||!result)return;
  if(result.term&&String(result.term)!==term)return;
  matches=Number(result.matches)||0;ordinal=Number(result.active)||0;tabId=String(result.tabId||tabId);
  paint();
 });
 if(api?.onState)api.onState(state=>{if(open&&tabId&&state&&String(state.activeId)!==tabId)close(true)});
 document.addEventListener('DOMContentLoaded',()=>{new MutationObserver(()=>{if(document.body.classList.contains('kinan-canvas-open'))close(true)})
  .observe(document.body,{attributes:true,attributeFilter:['class']})});
 // F3 (shortcuts.js alternates): the next match of what is typed; with the bar closed or empty it opens, as in Chrome.
 function nextMatch(){if(open&&input?.value){run(true,true);return}openBar()}
 root.KINAN_FIND=Object.freeze({open:openBar,next:nextMatch,close:()=>close(true),toggle:()=>open?close():openBar(),isOpen:()=>open});
})(window);
