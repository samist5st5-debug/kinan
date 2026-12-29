'use strict';
/* KINAN shell UI, part of app.js: popups, bookmarks bar, toolbar buttons, browser state and Home rendering.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// Every popup, menu and dialog of the shell, closed together (navigation, Escape, a website taking focus).
// withAutofill also tucks the password offer away; navigation keeps it, so it can be saved on the next page.
function closeAllPopups(withAutofill){
  if(withAutofill)hideAutofillBubble();
  hideMenu();closeTabContext();closeBookmarkBarMenu();closeToolbarMore();closeTabOverflow();closeHomeAddMenu();closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeReaderSettings();closeNotePanel();closeVideoSkipPopover();closePriceWatchPopover();closeCouponsPopover();closeScreenshotPopover();if(typeof closeMediaPanel==='function')closeMediaPanel();closeAddonsLauncher();closePopupBlockedBubble();closeAddressSuggest();closeClipboardPanel();if(typeof closeSnapLayouts==='function')closeSnapLayouts();if(activeModal)closeDialog();
}
function closeTabOverflow(){
  const menu=$('tabOverflowMenu');if(!menu||menu.hidden)return;
  menu.hidden=true;$('tabSearchButton').setAttribute('aria-expanded','false');
  overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden);
  KinanFocus.closed(menu); // UI audit B6
}
// The name a tab search row shows (UX audit 2026-12-11, item 3): a split pair names both halves, once when they are the same
// («تعذّر فتح الصفحة | تعذّر فتح الصفحة» for two failed pages); a group of accounts names its site and how many.
function tabSearchName(tab){
  if(tab.splitPair){const names=tab.splitPair.map(displayTab);return names.every(n=>n===names[0])?names[0]:names.join(' | ')}
  return tab.siteCount>1&&tab.siteName?tab.siteName+' ('+tab.siteCount+')':displayTab(tab);
}
// Tab search, as in Chrome: a search field over every tab in the strip (the strip's own items, so the accounts of
// one site stay one entry). Typing filters by title, site and address; Enter opens the first match.
function openTabOverflow(){
  const menu=$('tabOverflowMenu');if(!menu.hidden){closeTabOverflow();return}
  // Last used first (the main process stamps lastActiveAt when a tab is shown); the current tab leads.
  const used=tab=>Math.max(tab.lastActiveAt||0,...browser.tabs.filter(x=>x.id===tab.id||(tab.siteGroup&&x.siteGroup===tab.siteGroup)).map(x=>x.lastActiveAt||0));
  const list=[...(tabStripItems.length?tabStripItems:tabOverflowItems.length?tabOverflowItems:browser.tabs)].sort((a,b)=>(b.id===browser.activeId)-(a.id===browser.activeId)||used(b)-used(a));
  const closed=browser.closedTabs||[];
  // A group of accounts is listed by its site (name and icon fixed, with how many accounts), as in the strip.
  const overflowName=tabSearchName;
  const overflowIcon=tab=>!tab.splitPair&&tab.siteCount>1&&tab.siteFavicon?tab.siteFavicon:tab.favicon;
  const haystack=tab=>[overflowName(tab),tab.title,tab.siteName,tab.url].filter(Boolean).join(' ').toLocaleLowerCase();
  menu.innerHTML='<label class="tab-search-field"><span aria-hidden="true">'+KinanIcons.svg('search')+'</span><input id="tabSearchInput" type="search" autocomplete="off" spellcheck="false" placeholder="'+esc(t('tabSearchPlaceholder'))+'" aria-label="'+esc(t('tabSearchTitle'))+'"></label>'+
   '<div class="tab-search-list">'+list.map(tab=>'<button type="button" role="menuitem" data-overflow-tab="'+tab.id+'" data-search="'+esc(haystack(tab))+'" class="'+(tab.id===browser.activeId?'selected':'')+'" title="'+esc(overflowName(tab)+(!tab.splitPair&&/^(https?|file):/i.test(tab.url||'')?'\n'+tab.url:''))+'">'+
   (kinanPageIcon(tab.url)?'<span aria-hidden="true">'+KinanIcons.svg(kinanPageIcon(tab.url))+'</span>':iconData(overflowIcon(tab))?'<img src="'+esc(overflowIcon(tab))+'" alt="">':("<span aria-hidden=\"true\">"+KinanIcons.svg("globe")+"</span>"))+'<span dir="auto">'+esc(overflowName(tab))+'</span></button>').join('')+
   (closed.length?'<div class="tab-search-section" role="presentation">'+esc(t('tabSearchClosed'))+'</div>'+closed.map(c=>{const name=c.group?(c.title||t('tabDefaultGroup'))+' ('+c.count+')':(c.title||c.url);
     return '<button type="button" role="menuitem" data-overflow-closed="'+c.index+'" data-search="'+esc([name,c.url].join(' ').toLocaleLowerCase())+'" title="'+esc(name+(c.url&&c.url!==name?'\n'+c.url:''))+'"><span aria-hidden="true">'+KinanIcons.svg('globe')+'</span><span dir="auto">'+esc(name)+'</span></button>'}).join(''):'')+'</div>'+
   (browser.tabs.some(x=>x.sleeping&&x.id!==browser.activeId)?'<p class="tab-search-sleeping">'+esc(t('tabsSleepingCount').replace('{n}',browser.tabs.filter(x=>x.sleeping&&x.id!==browser.activeId).length))+'</p>':'')+
   '<p class="tab-search-empty" hidden>'+esc(t('tabSearchEmpty'))+'</p>';
  placeTabMenu(menu,$('tabSearchButton'));
  $('tabSearchButton').setAttribute('aria-expanded','true');overlay(true);
  $('tabSearchInput').oninput=()=>filterTabSearch();
  if(!browser.private)void fillSavedGroups(menu);
  setActiveRow(menu.querySelector('.selected')||tabOverflowRows()[0],true);
  KinanFocus.opened(menu,{opener:$('tabSearchButton'),search:true}); // UI audit B6: a search surface starts in its field
}
// Saved tab groups (Save group in a group's menu): listed under the tabs; a click opens the group, × deletes it.
async function fillSavedGroups(menu){
  const box=menu.querySelector('.tab-search-list');
  if(!box)return;
  let list=[];try{list=(await api.sessionsList()||[]).filter(s=>s.savedGroup)}catch{return}
  // Both openers rebuild the list; ignore replies for a closed or replaced instance.
  if(menu.hidden||menu.querySelector('.tab-search-list')!==box||!list.length)return;
  box.insertAdjacentHTML('beforeend','<div class="tab-search-section" role="presentation">'+esc(t('tabSavedGroups'))+'</div>'+list.map(s=>
    '<div class="tab-saved-group" data-search="'+esc(String(s.name).toLocaleLowerCase())+'"><button type="button" role="menuitem" data-saved-group-open="'+esc(s.id)+'"><span class="tab-saved-dot tab-group-'+esc(s.color||'grey')+'" aria-hidden="true"></span><span class="tab-saved-name" dir="auto">'+esc(s.name||t('tabDefaultGroup'))+'</span><small class="tab-saved-count" dir="auto" title="'+esc(t('tabSavedGroupTabs').replace('{n}',s.tabs))+'">'+esc(t('tabSavedGroupTabs').replace('{n}',s.tabs))+'</small></button>'+
    '<button type="button" class="tab-saved-delete" data-saved-group-delete="'+esc(s.id)+'" aria-label="'+esc(t('tabSavedGroupDelete'))+'" title="'+esc(t('tabSavedGroupDelete'))+'">'+KinanIcons.svg('close')+'</button></div>').join(''));
  filterTabSearch(true);
}
// One «active row» for the pointer and the keyboard (as in Chrome's tab search): hovering moves it, the arrows move it, Enter opens it.
const tabOverflowRows=()=>[...$('tabOverflowMenu').querySelectorAll('[data-overflow-tab],[data-overflow-closed],[data-saved-group-open]')].filter(b=>!b.hidden&&!b.closest('[hidden]'));
function setActiveRow(row,scroll,fromPointer=false){
  for(const old of $('tabOverflowMenu').querySelectorAll('.is-active'))if(old!==row)old.classList.remove('is-active','is-pointer');
  if(!row)return;row.classList.add('is-active');row.classList.toggle('is-pointer',fromPointer);if(scroll)row.scrollIntoView({block:'nearest'});
}
function filterTabSearch(keep){
  const menu=$('tabOverflowMenu'),words=$('tabSearchInput').value.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  let shown=0;
  for(const button of menu.querySelectorAll('[data-overflow-tab],[data-overflow-closed],.tab-saved-group')){
    const hit=words.every(word=>button.dataset.search.includes(word));button.hidden=!hit;if(hit)shown++;
  }
  menu.querySelector('.tab-search-empty').hidden=shown>0;
  const rows=tabOverflowRows(),on=menu.querySelector('.is-active');
  if(!(keep===true&&on&&rows.includes(on)))setActiveRow(words.length?rows[0]:menu.querySelector('.selected')||rows[0],true);
}
// The field shows a readable form of the address (Arabic host names and paths); dataset.real keeps
// the address itself, which Enter, copy and drag use while the text is still the one shown.
function showAddress(address){
 const input=$('address'),shown=window.KinanAddressDisplay?.displayAddress(address)??address;
 if(input.value!==shown&&input.getAttribute('aria-describedby')==='kHintTip')window.KINAN_HINT?.hide(0);
 input.value=shown;
 if(shown!==address){input.dataset.real=address;input.dataset.shown=shown}else{delete input.dataset.real;delete input.dataset.shown}
}
// A PDF editor tab shows the file it edits (its path, or the address it came from), never its one-off token.
function tabAddress(tab){return tab?.pdfEditor?String(tab.pdfSource||''):String(tab?.url||'')}
// Only the displayed page can supply a host. Overflow of the path alone needs no hint.
function clippedAddressHost(input){
 if(input===document.activeElement||!input.clientWidth||input.scrollWidth<=input.clientWidth)return '';
 const raw=tabAddress(current()),display=window.KinanAddressDisplay;
 if(!display||input.value!==display.displayAddress(raw))return '';
 const prefix=/^https?:\/\/(?:[^/?#]*@)?/i.exec(input.value)?.[0];
 if(!prefix)return '';
 let host;
 try{host=display.displayHost(new URL(raw).hostname)}catch{return ''}
 if(!host||!input.value.startsWith(prefix+host))return '';
 const style=getComputedStyle(input),ctx=document.createElement('canvas').getContext('2d');
 ctx.font=style.font;
 const width=input.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
 return ctx.measureText(prefix).width<input.scrollLeft||ctx.measureText(prefix+host).width>input.scrollLeft+width?host:'';
}
function addressTarget(){
 const input=$('address');
 return input.dataset.real&&input.value===input.dataset.shown?input.dataset.real:input.value;
}
// A toolbar slot that keeps its room while it has nothing to offer: invisible, not focusable, not announced.
function setIdleSlot(button,idle){
 if(!button)return;
 if(button.hidden)button.hidden=false;
 if(button.classList.contains('is-idle-slot')===idle)return;
 button.classList.toggle('is-idle-slot',idle);button.disabled=idle;
 if(idle){button.setAttribute('aria-hidden','true');button.tabIndex=-1}else{button.removeAttribute('aria-hidden');button.removeAttribute('tabindex')}
}
function homeActive(){return !current()||current().url==='kinan://home'}
// Main keeps a website above the shell until the shell has drawn the page it switched to (electron/view-layout.js
// whenShellShows). Audit 2026-12-06: three frames after the switch was not enough for a heavy Home: this resolves once
// tab `want` is the active one and its view (Home, Settings, Bookmarks) is shown and sized, the fonts are loaded, no image
// in it is still loading and its layout stayed the same for three frames, then two more frames for it to reach the screen;
// false when `ms` passes first.
window.KINAN_SHELL_PAINTED=function(want,ms){
 const end=performance.now()+(Number(ms)||500);
 return new Promise(resolve=>{
  let still=0,last='';
  const viewOf=()=>{const url=browser.tabs.find(x=>x.id===want)?.url||'';return $(url==='kinan://settings'?'settingsView':url==='kinan://bookmarks'?'bookmarkExplorerView':'homeView')};
  const shape=()=>{
   const v=viewOf();if(!v||v.hidden)return '';const r=v.getBoundingClientRect();if(!(r.width>=1&&r.height>=1))return '';
   if([...v.querySelectorAll('img')].some(img=>!img.complete))return '';
   return [Math.round(r.width),Math.round(r.height),v.childElementCount,v.scrollHeight].join(',');
  };
  const frame=()=>{
   if(performance.now()>end)return resolve(false);
   const s=browser.activeId===want&&document.fonts.status==='loaded'?shape():'';
   still=s&&s===last?still+1:0;last=s;
   if(still>=2)return requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
   requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
 });
};
// Home beside Home (split view from Home with Settings › New tab on KINAN Home). Home is the shell itself, so it can be
// live in one half only: the active tab's half. The other half shows a copy of it (ids removed, inert, refreshed every
// second so the clock keeps time), and a press there makes that tab the active one, which moves the live Home under
// the pointer. Both halves look the same, as two new-tab pages do in Chrome.
let homeMirrorTimer=0;
function drawHomeMirror(){
  const mirror=document.querySelector('#homeView.home-mirror'),live=$('homeView');if(!mirror||!live||live.hidden)return;
  const box=live.getBoundingClientRect(),copy=live.cloneNode(true),side=mirror.dataset.side,tabId=mirror.dataset.tabId;
  // Home's styles are rooted at #homeView, so keep that root selector on the duplicate; descendant IDs become
  // classes so document lookups still resolve to the live half. The root activates the matching Home tab.
  for(const node of copy.querySelectorAll('[id]')){node.classList.add('home-mirror-'+node.id);node.removeAttribute('id')}
  copy.classList.add('home-mirror');copy.setAttribute('aria-hidden','true');copy.removeAttribute('hidden');copy.dataset.side=side;copy.dataset.tabId=tabId;
  for(const node of copy.querySelectorAll('*'))node.style.pointerEvents='none';
  for(const node of copy.querySelectorAll('button,input,select,textarea'))node.disabled=true;
  for(const node of copy.querySelectorAll('a,[tabindex]'))node.removeAttribute('tabindex');
  for(const node of copy.querySelectorAll('a'))node.removeAttribute('href');
  copy.addEventListener('pointerdown',()=>{const id=Number(copy.dataset.tabId);if(Number.isFinite(id)&&id!==browser.activeId)api.activate(id)});
  copy.style.top=Math.round(box.top)+'px';copy.style.height=Math.round(box.height)+'px';
  mirror.replaceWith(copy);
}
function syncHomeMirror(target){
  let mirror=document.querySelector('#homeView.home-mirror');
  if(!target){clearInterval(homeMirrorTimer);homeMirrorTimer=0;mirror?.remove();return}
  if(!mirror){mirror=$('homeView').cloneNode(true);mirror.classList.add('home-mirror');mirror.removeAttribute('hidden');$('homeView').after(mirror)}else{const next=$('homeView').cloneNode(true);next.classList.add('home-mirror');next.removeAttribute('hidden');mirror.replaceWith(next);mirror=next}
  mirror.dataset.side=target.side;mirror.dataset.tabId=String(target.tabId);
  requestAnimationFrame(drawHomeMirror);
  if(!homeMirrorTimer)homeMirrorTimer=setInterval(()=>{if(!document.hidden)drawHomeMirror()},1000);
}
// Vertical tabs (Settings › Appearance; was Customize › Tabs; not the sidebar): the tab list moves out of the top strip into a side list on the
// window's start side (right in Arabic, left in English) and moves back when the setting is off. Same tabs, same rendering.
// As in Chrome's vertical tabs: a head row (collapse/expand, saved groups, tab search), the tabs, then + after the last
// tab. The search and + buttons are the strip's own, moved in and back out, so their handlers stay the same.
let vtabsTail=null;
function placeTabList(){
  const vertical=document.body.classList.contains('kx-vertical-tabs'),tabs=$('tabs');
  let rail=$('verticalTabs');
  if(vertical&&!rail){
    rail=document.createElement('aside');rail.id='verticalTabs';rail.className='tabstrip vertical-tabstrip';rail.setAttribute('aria-label',t('kxVerticalTabs'));
    rail.innerHTML='<div class="vtabs-head"><button type="button" id="vtabsCollapse" class="tab-action">'+KinanIcons.svg('sidebar')+'</button>'+
      '<button type="button" id="vtabsSaved" class="tab-action" aria-haspopup="menu" title="'+esc(t('tabSavedGroups'))+'" aria-label="'+esc(t('tabSavedGroups'))+'">'+KinanIcons.svg('archive')+'</button></div>';
    rail.querySelector('#vtabsCollapse').onclick=()=>{setVtabsPeek(false);pref.verticalTabsIcons=pref.verticalTabsIcons!==true;save();refresh()};
    rail.querySelector('#vtabsSaved').onclick=e=>openSavedGroups(e.currentTarget);
    rail.addEventListener('pointerenter',()=>{clearTimeout(vtabsPeekTimer);if(pref.verticalTabsIcons===true&&pref.verticalTabsHoverExpand===true)vtabsPeekTimer=setTimeout(()=>setVtabsPeek(true),300)});
    rail.addEventListener('pointerleave',()=>{clearTimeout(vtabsPeekTimer);if(document.body.classList.contains('kx-vtabs-peek'))vtabsPeekTimer=setTimeout(()=>setVtabsPeek(false),250)});
    document.body.append(rail);
  }
  // The top strip's last inline width (0 while it had no room) would keep the list 0 wide and the guard below never lays it out.
  if(vertical&&tabs.parentElement!==rail){
    // Tab search sits in the rail's head row (top); + sits right under the scrolling part (.vtabs-tail): after the last tab while the list fits, at the rail's bottom once it scrolls, so it is always reachable.
    vtabsTail=document.createElement('div');vtabsTail.className='vtabs-tail';vtabsTail.append($('newtab'));
    rail.querySelector('.vtabs-head').append($('tabSearchButton'));
    rail.append(tabs);tabsShell().scroll.after(vtabsTail);tabs.style.width=tabs.style.maxWidth='';tabs.setAttribute('aria-orientation','vertical');lastTabPaintSignature=null;requestAnimationFrame(sendBounds)}
  else if(!vertical&&rail){setVtabsPeek(false);document.querySelector('#browserChrome .window-drag-spacer').before(tabs,$('tabSearchButton'),$('newtab'));vtabsTail?.remove();vtabsTail=null;rail.remove();tabs.setAttribute('aria-orientation','horizontal');lastTabPaintSignature=null;requestAnimationFrame(sendBounds)}
  if(rail){
    rail.dataset.side=locale==='en'?'left':'right';document.body.dataset.vtabsSide=rail.dataset.side;
    const icons=pref.verticalTabsIcons===true,collapse=rail.querySelector('#vtabsCollapse'),label=t(icons?'vtabsExpand':'vtabsCollapse');
    collapse.title=label;collapse.setAttribute('aria-label',label);collapse.setAttribute('aria-pressed',String(!icons));
    rail.querySelector('#vtabsSaved').hidden=pref.verticalTabsSavedButton===false||browser.private;
  }else delete document.body.dataset.vtabsSide;
  return vertical;
}
// Click guard: for CLOSE_GUARD_MS after a tab becomes current, or after hover-expand reveals a × (an accounts or split tab
// opening in place, the icon rail peeking), a pointer click on a × is ignored, so the double-click that opens a tab never
// closes it. Keyboard (Enter/Space on a focused ×) and middle-click are not pointer clicks on the × and always work.
const CLOSE_GUARD_MS=400;
let tabCloseGuardUntil=0;
const closeButtonAt=node=>node?.closest?.('#tabs [data-close], #tabs [data-close-member]');
// A × is matched by its id, not its element: the strip re-renders its tiles on state pushes (title, favicon), which replaces
// the × between press and release (audit 2026-12-06).
const closeKey=button=>!button?'':button.dataset.closeMember!=null?'member:'+button.dataset.closeMember:'tab:'+button.dataset.close;
let closePress=null;
window.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  const button=closeButtonAt(e.target);
  // A press that began during the guard stays blocked even if it ends after the deadline.
  closePress=button&&performance.now()>=tabCloseGuardUntil?{key:closeKey(button),pointerId:e.pointerId,released:false}:null;
},true);
window.addEventListener('pointerup',e=>{
  if(!closePress||e.pointerId!==closePress.pointerId||e.button!==0)return;
  // Pointer capture can send pointerup to the original button even after the pointer leaves it.
  const hit=closeButtonAt(document.elementFromPoint(e.clientX,e.clientY));
  if(hit&&closeKey(hit)===closePress.key)closePress.released=true;
  else closePress=null;
},true);
window.addEventListener('pointercancel',e=>{if(e.pointerId===closePress?.pointerId)closePress=null},true);
window.addEventListener('blur',()=>{closePress=null});
window.KINAN_CLOSE_GUARD={MS:CLOSE_GUARD_MS,active:null,arm(ms=CLOSE_GUARD_MS){tabCloseGuardUntil=Math.max(tabCloseGuardUntil,performance.now()+ms)},
  // The rail's corner speaker: a pointer click within CLOSE_GUARD_MS of the tile becoming current (or of the speaker
  // appearing) is ignored, and so is the second click of a double-click. Keyboard and programmatic clicks always work.
  soundBlocks(e){if(!e?.isTrusted||e.detail===0)return false;return e.detail>1||performance.now()<tabCloseGuardUntil},
  blocks(e){
    // Keyboard activation and the middle-click shortcut use a click without a pointer gesture.
    if(!e?.isTrusted||e.detail===0)return false;
    const press=closePress;
    closePress=null;
    return performance.now()<tabCloseGuardUntil||!press?.released||
      press.key!==closeKey(closeButtonAt(e.target))||(e.pointerId!=null&&e.pointerId!==press.pointerId);
  }};
// The saved groups button: the saved groups alone, in the tab search menu's box under the button.
function openSavedGroups(button){
  const menu=$('tabOverflowMenu');if(!menu.hidden){closeTabOverflow();return}
  menu.innerHTML='<input id="tabSearchInput" type="search" hidden><div class="tab-search-list"></div><p class="tab-search-empty">'+esc(t('tabSavedGroupsEmpty'))+'</p>';
  placeTabMenu(menu,button);overlay(true);
  if(!browser.private)void fillSavedGroups(menu);
}
function placeTabMenu(menu,button){
  menu.hidden=false;
  const width=menu.offsetWidth; // layout width: the opening animation scales the box, which made it look narrower and let it overhang the window edge
  // Under the toolbar like every popover; the search field stays on top and the list scrolls.
  positionChromePopover(menu,button,width);
}
let boundsFrame=0,lastBoundsReport=null;
function queueBounds(){
  if(!boundsFrame)boundsFrame=requestAnimationFrame(()=>{boundsFrame=0;sendBounds()});
}
function sendBounds(){
  if(boundsFrame){cancelAnimationFrame(boundsFrame);boundsFrame=0}
  const shellStyle=document.documentElement.style;
  const setPx=(name,value)=>{const css=value+'px';if(shellStyle.getPropertyValue(name)!==css)shellStyle.setProperty(name,css)};
  const chrome=$('browserChrome'),sidebar=$('quickSidebar');
  if(!chrome)return;
  // Floor, not round: the page must start at or above the chrome's last pixel. Rounding up (and again after the zoom
  // scale in the main process) left a hairline gap under the bookmarks bar where the wallpaper showed.
  const y=Math.floor(chrome.getBoundingClientRect().bottom);

  // Dialog sheets and the main menu hang the same gap under the toolbar as the popovers.
  const popoverTop=chromePopoverTop();
  const visible=!!sidebar&&!sidebar.hidden&&!document.body.classList.contains('website-fullscreen');
  const rect=visible&&!document.body.classList.contains('kx-sidebar-auto')?sidebar.getBoundingClientRect():null,side=sidebarSideFor(locale);
  // An auto-hidden rail slides off its own edge: only the part still inside the window is reserved.
  // «عند المرور» never reserves: slid in from the edge it floats over the page, the way it does on Home.
  const shown=rect?Math.max(0,Math.min(rect.width,side==='right'?innerWidth-rect.left:rect.right)):0;
  const rail=$('verticalTabs'),railNow=rail&&!document.body.classList.contains('website-fullscreen')?Math.round(rail.getBoundingClientRect().width):0; // the open list (hover-expand) pushes the page too: it is never floated over it (vtabsPeekGlide)
  // While the open list glides the page keeps the open width (vtabsPeekPageWidth): its bounds change once as it opens and once as it has folded, never per frame.
  const railWidth=railNow?Math.max(railNow,vtabsPeekPageWidth(),vtabsMorphPageWidth()):0;
  // Owner 2026-12-13 (real Windows recording: a black strip at the rail's edge each time the open list opened and folded).
  // A page view that changes size shows its not-yet-painted part black on Windows until the page has drawn at the new size
  // (a heavy page: 100-250ms). So the open list never resizes the page: the page keeps its resting size and only slides
  // aside by the open list's extra width (main moves the view: no new layout, nothing unpainted), then slides back once
  // folded. scripts/vtabs-peek-size-runtime.js.
  const peekOn=!!railNow&&(document.body.classList.contains('kx-vtabs-peek')||vtabsPeekPageWidth()>0),rest=peekOn&&window.KINAN_VTABS_REST>0?Math.round(window.KINAN_VTABS_REST):0;
  const railShift=peekOn&&rest>0&&railWidth>rest?railWidth-rest:0;
  const railSide=locale==='en'?'left':'right';
  setPx('--shell-height',y);setPx('--chrome-popover-top',popoverTop);
  setPx('--vtabs-width',railNow);
  setPx('--vtabs-page-w',railWidth); // the width the page leaves (the open width while the open list glides)
  // The page's side insets (the vertical list's edge), for the wallpaper that must keep out of the page.
  setPx('--page-inset-left',(railSide==='left'?railWidth:0));
  setPx('--page-inset-right',(railSide==='right'?railWidth:0));
  // «الشريط الجانبي» on the same edge keeps the edge; the vertical tab list sits just inside it.
  setPx('--vtabs-offset',(side===railSide?Math.round(shown):0));
  if(y<=0){lastBoundsReport=null;return}
  const bounds={y,popup:document.body.classList.contains('popup-window'),viewportWidth:innerWidth,sidebarVisible:visible,sidebarWidth:shown,sidebarSide:side,railWidth:railWidth-railShift,railShift,railSide};
  // CSS pixels may not change across shell zoom; a changed DPR must still refresh native bounds.
  const key=JSON.stringify([bounds,window.devicePixelRatio]);
  if(key===lastBoundsReport?.key&&!bounds.popup)return;
  const report=lastBoundsReport={key};
  api.bounds(bounds).catch(()=>{if(lastBoundsReport===report)lastBoundsReport=null});
}
// Screen readers name a dialog after its own heading (History, Downloads...), not always "Settings".
function dialogLabel(html,kind){
  if(kind==='kinan-customize')return t('kxCustomization');
  const match=/<h([23])[^>]*>([\s\S]*?)<\/h\1>/i.exec(html||'');
  const text=match?match[2].replace(/<[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&').trim():'';
  return text||t('settings');
}
// No scroll arrows: a long strip scrolls with the wheel, the trackpad or a drag, and the current tab is kept in view (keepActiveTabVisible).
let tabPointerDown=false,tabPointerId=null,tabRepaintPending=false,lastKeepKey='';
$('tabs')?.addEventListener('pointerdown',event=>{
  if(tabPointerDown)return;
  tabPointerDown=true;tabPointerId=event.pointerId;
},true);
function releaseTabPaintHold(){
  if(!tabPointerDown)return;
  tabPointerDown=false;tabPointerId=null;
  setTimeout(()=>{if(tabRepaintPending)renderBrowser()},0);
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,event=>{
  if(event.pointerId===tabPointerId)releaseTabPaintHold();
},true);
window.addEventListener('blur',releaseTabPaintHold,true);
// The release may have landed on a different native view; when the pointer comes back, recover the held repaint.
window.addEventListener('pointermove',event=>{
  if(event.pointerId===tabPointerId&&event.buttons===0)releaseTabPaintHold();
},true);
// #tabs is two parts side by side (side by side in the strip, one above the other in the rail): the pinned tiles, which never
// scroll, and .tabs-scroll with the rest, which does. tabsShell() hands back both (made on first use, markup in index.html).
function tabsShell(){
  const tabs=$('tabs');let pins=tabs.querySelector(':scope > .tabs-pins'),scroll=tabs.querySelector(':scope > .tabs-scroll');
  if(!pins){pins=document.createElement('div');pins.className='tabs-pins';tabs.prepend(pins)}
  if(!scroll){scroll=document.createElement('div');scroll.className='tabs-scroll';pins.after(scroll)}
  return{pins,scroll};
}
function tabScroller(){return tabsShell().scroll}


function syncAdBlockButton(){
  const button=$('adblock');if(!button)return;
  const active=browser.adBlockEnabled!==false;
  button.classList.toggle('is-active',active);
  button.setAttribute('aria-pressed',String(active));
  button.title=t(active?'adBlockEnabledTitle':'adBlockDisabledTitle');
  // Block report badge: requests stopped on the active page (see block-report.js).
  for(const id of [...blockCounts.keys()])if(!browser.tabs.some(tab=>tab.id===id))blockCounts.delete(id);
  const count=active?blockCounts.get(browser.activeId)||0:0,badge=$('adBlockCount');
  if(badge){badge.textContent=count>99?'99+':String(count);badge.hidden=count===0}
  if(count)button.title=t('adBlockBadgeTitle').replace('{count}',count.toLocaleString()).replace('{العدد}',count.toLocaleString());
  button.setAttribute('aria-label',button.title);

}
// What finished while nobody was looking: the downloads button keeps a green count (a red one for a download that
// failed) and a full ring until the list is opened, and a short message says which file it was.
const downloadSeen=new Map(),downloadUnseenDone=new Set(),downloadUnseenFailed=new Set();
let downloadResultsReady=false;
const noticeText=message=>notice(message);
const fillName=(key,name)=>t(key).replace('{name}',name).replace('{الاسم}',name);
function trackDownloadResults(){
  const list=browser.downloads||[],present=new Set(list.map(d=>d.id));
  for(const id of [...downloadUnseenDone])if(!present.has(id))downloadUnseenDone.delete(id);
  for(const id of [...downloadUnseenFailed])if(!present.has(id))downloadUnseenFailed.delete(id);
  const watching=!$('downloadsPopover').hidden||activeModal==='download-manager';
  for(const d of list){
    // A screenshot stays in the list silently: its own message is the one thing shown (no popover, no dot, no notice).
    if(d.capture){downloadSeen.set(d.id,d.status);continue}
    // A failed row restarted in place (Retry, or the link clicked again) counts as a new download: its next failure is told again.
    const restarted=['interrupted','cancelled','scan-blocked'].includes(downloadSeen.get(d.id))&&['progressing','queued','paused'].includes(d.status);
    if(restarted){downloadSeen.delete(d.id);downloadUnseenFailed.delete(d.id);downloadUnseenDone.delete(d.id)}
    // A finished transfer is not a successful download while the required antivirus result is pending.
    const result=d.status==='completed'?(d.scan==='scanning'?'scanning':downloadScanBlocked(d)?'scan-blocked':'completed'):d.status;
    const before=downloadSeen.get(d.id),fresh=downloadResultsReady&&(before===undefined||before==='progressing'||before==='paused'||before==='queued'||before==='scanning');
    // The list open on one download (opened by itself) follows a new one: a Retry from it, or the next file, is shown.
    if(watching&&downloadResultsReady&&before===undefined&&downloadsPopoverOnly&&downloadsPopoverOnly!==d.id){downloadsPopoverOnly=d.id;drawRecentDownloads()}
    if(fresh&&!watching){
      // The finished file opens the recent-downloads popover (app-managers.js), not only a toast: the toast is drawn
      // in the shell, which sits below the page view while browsing, so over a live page it is not seen at all.
      // A new transfer opens it at once too, as Chrome does: until now nothing but the small ring on the button changed
      // before the file had finished, so a large or slow file seemed to start only when it was already done.
      if(before===undefined&&['progressing','queued','paused'].includes(d.status))autoOpenDownloadsPopover(d.id);
      else if(result==='scanning'){downloadUnseenDone.delete(d.id);if(before!=='scanning')autoOpenDownloadsPopover(d.id)}
      else if(result==='completed'&&!downloadUnseenDone.has(d.id)){downloadUnseenDone.add(d.id);autoOpenDownloadsPopover(d.id)}
      else if(result==='scan-blocked'&&!downloadUnseenFailed.has(d.id)){
        downloadUnseenDone.delete(d.id);downloadUnseenFailed.add(d.id);noticeText(d.filename+': '+downloadDetail(d)[0]);autoOpenDownloadsPopover(d.id)
      }
      // A download that fails (often at once: a folder it may not write to, Windows or the antivirus refusing the file)
      // opens the same popover on its failed row (Retry / Resume): the notice alone is drawn in the shell, under the page.
      else if(d.status==='interrupted'&&!downloadUnseenFailed.has(d.id)){downloadUnseenFailed.add(d.id);
      // A refusal by Controlled Folder Access (Documents, Pictures...) says so, not a bare failure.
      noticeText(fillName(d.protectedFolder?'downloadFailedProtectedNotice':'downloadFailedNotice',d.filename));autoOpenDownloadsPopover(d.id)}
    }
    downloadSeen.set(d.id,result);
  }
  downloadResultsReady=true;
}
function markDownloadsSeen(){
  if(!downloadUnseenDone.size&&!downloadUnseenFailed.size)return;
  downloadUnseenDone.clear();downloadUnseenFailed.clear();syncDownloadButton();
}
function syncDownloadButton(){
  const button=$('downloadsToolbar'),badge=$('downloadCount');if(!button||!badge)return;
  trackDownloadResults();
  // Persisted interruptions, paused files and history are not running transfers.
  const active=(browser.downloads||[]).filter(item=>item.status==='progressing');
  const count=active.length,done=downloadUnseenDone.size,failed=downloadUnseenFailed.size;
  const shown=count||failed||done;
  badge.textContent=shown?String(shown>99?'99+':shown):'';badge.hidden=!shown;
  const fill=(key,n)=>t(key).replace('{count}',String(n)).replace('{العدد}',String(n));
  const label=count?fill('downloadsInProgress',count):failed?fill('downloadsFailedCount',failed):done?fill('downloadsFinishedCount',done):t('downloads');
  button.title=label;button.setAttribute('aria-label',label);button.classList.toggle('has-active',count>0);
  // A new transfer drops the arrow once, on top of the steady drop while transfers run.
  if(count>Number(button.dataset.activeCount||0))KinanIcons.play(button,'drop');button.dataset.activeCount=String(count);
  button.classList.toggle('has-failed',!count&&failed>0);button.classList.toggle('has-done',!count&&!failed&&done>0);
  // The ring around the icon: overall progress of the running transfers; a spinner when the size is unknown;
  // a still ring while everything running is paused.
  const running=(browser.downloads||[]).filter(item=>item.status==='progressing'||item.status==='paused'||item.status==='queued');
  const known=running.filter(item=>item.total>0),total=known.reduce((sum,item)=>sum+item.total,0),received=known.reduce((sum,item)=>sum+Math.min(item.received||0,item.total),0);
  const percent=total>0?Math.max(1,Math.min(100,Math.round(received/total*100))):0;
  button.classList.toggle('has-ring',running.length>0);
  button.classList.toggle('is-paused',running.length>0&&count===0);
  button.classList.toggle('is-indeterminate',running.length>0&&total===0);
  button.style.setProperty('--download-percent',String(percent));
  button.dataset.downloadPercent=running.length?String(percent):'';
}
function applyWarpToolbar(){
  const button=$('vpn');if(!button)return;
  const state={...(toolbarWarpState||{})};
  if(toolbarWarpActionStatus)state.status=toolbarWarpActionStatus;
  button.classList.remove('is-connected','is-connecting','is-disconnecting','is-disconnected','is-warning','is-missing');
  let key='encryptedConnectionOff',pressed=false,klass='is-disconnected';
  if(!state.supported||!state.installed){key='encryptedConnectionInstall';klass='is-missing'}
  else if(state.status==='connecting'){key='encryptedConnectionConnecting';klass='is-connecting'}
  else if(state.status==='disconnecting'){key='encryptedConnectionDisconnecting';klass='is-disconnecting';pressed=true}
  else if(state.status==='connected'){
    pressed=true;
    if(state.verified===true){key='encryptedConnectionOn';klass='is-connected'}
    else{key='encryptedConnectionUnverified';klass='is-warning'}
  }
  button.classList.add(klass);button.classList.toggle('is-active',klass==='is-connected');button.setAttribute('aria-pressed',String(pressed));
  button.title=t(key);button.setAttribute('aria-label',button.title);
  button.disabled=toolbarWarpActionBusy;
  button.setAttribute('aria-busy',String(toolbarWarpActionBusy));

}
let toolbarWarpPending=null,toolbarWarpActionBusy=false,toolbarWarpActionStatus='';
async function refreshWarpToolbar(force=false){
 if(toolbarWarpPending)return toolbarWarpPending;
 if(!force&&Date.now()-toolbarWarpCheckedAt<15000)return toolbarWarpState;
 toolbarWarpBusy=true;
 toolbarWarpPending=(async()=>{try{toolbarWarpState=await api.encryptedStatus()||toolbarWarpState;toolbarWarpCheckedAt=Date.now()}catch{toolbarWarpState={supported:false,installed:false,status:'unknown',verified:null};toolbarWarpCheckedAt=Date.now()}finally{toolbarWarpBusy=false;toolbarWarpPending=null;applyWarpToolbar()}return toolbarWarpState})();return toolbarWarpPending;
}
async function toggleWarpToolbar(){
  if(toolbarWarpActionBusy)return;
  toolbarWarpActionBusy=true;
  applyWarpToolbar();
  try{
    const state=await refreshWarpToolbar(true);
    if(!state?.supported||!state?.installed){kex.openSettings('vpn');return}
    if(!['connected','disconnected'].includes(state.status)){kex.openSettings('vpn');return}
    toolbarWarpActionStatus=state.status==='connected'?'disconnecting':'connecting';
    applyWarpToolbar();
    const result=await api.encryptedToggle();
    if(!result?.ok&&result?.error!=='cancelled'){notice(result?.error==='registration-required'?'kxWarpRegistrationRequired':result?.error==='browser-unreachable'?'kxWarpBrowserFailed':result?.error==='registration-failed'?'kxBrowserVpnRegFailed':result?.error==='other-provider-active'?'kxBrowserVpnOtherActive':result?.error==='engine-missing'?'kxBrowserVpnEngineMissing':'kxWarpFailure');if(result?.error==='registration-required')kex.openSettings('vpn')}
  }catch{notice('kxWarpFailure')}
  finally{
    toolbarWarpCheckedAt=0;
    try{await refreshWarpToolbar(true)}finally{
      toolbarWarpActionStatus='';toolbarWarpActionBusy=false;toolbarWarpBusy=false;applyWarpToolbar();
    }
  }
}
function refresh(){return api.state().then(renderBrowser).catch(()=>notice('error'))}
let tabStripNeedsLayout=false;
function renderBrowser(state){
  if(state){
    const retentionChanged=(browser.historyRetentionMs||0)!==(state.historyRetentionMs||0);
    const selectionRemoved=!state.private&&(browser.historySelectionRevision||0)!==(state.historySelectionRevision||0);
    browser=state;document.body.classList.remove('kx-booting');
    if(retentionChanged||selectionRemoved){
      refreshOpenSuggestions();
      refreshOpenHistoryMenu();
      if(selectionRemoved&&activeModal==='history-search')void refreshHistoryResults();
      else if(retentionChanged)expireHistoryRows();
    }
  }
  const safeBanner=$('safeModeBanner');
  if(safeBanner){const safeMode=browser.safeMode===true;safeBanner.hidden=!safeMode;if(safeMode)safeBanner.textContent=t('kxSafeModeBanner')}
  applyToolbarItems();
  // While a website shows, the shell is transparent so panels draw over the live page. The PDF editor is a live page
  // in its own view too (kinan://pdf): an opaque shell raised for a panel hid it (owner 2026-12-08, Windows). So is every
  // page that is not KINAN's own (kinan://home, settings, bookmarks): a PDF or file from the device (file:), data:,
  // view-source:, about:blank. Only http(s) counted, and a right-click on a device PDF covered it with the theme
  // background (owner, Windows, 2026-12-11; check:pdf-context-menu).
  const shownUrl=String(current()?.url||'');
  const siteLive=current()?.pdfEditor===true||(!!shownUrl&&!/^kinan:/i.test(shownUrl)&&current()?.sleeping!==true);
  document.documentElement.classList.toggle('site-live',siteLive);document.body.classList.toggle('site-live',siteLive);
  document.body.classList.toggle('site-loading',siteLive&&!!current()?.loading);
  // Until the first state reply names a tab there is no page yet: its arrival is not a navigation and must not
  // close a dialog the person opened on Home in the meantime (the slow Windows runner lost the task editor to it).
  const pageKey=browser.activeId==null?null:String(browser.activeId)+':'+String(current()?.url);
  const activePageChanged=lastActivePageKey!==pageKey;
  // A redirect or SPA navigation in the same tab must not overwrite a new address
  // being typed. Changing tabs still shows the newly selected tab's URL.
  const sameAddressTab=lastActivePageKey!==null&&browser.activeId!=null&&lastActivePageKey.startsWith(String(browser.activeId)+':');
  const preserveAddressEdit=sameAddressTab&&document.activeElement===$('address')&&$('address').dataset.raised==='1';
  if(activePageChanged)document.body.classList.remove('kx-native-select-open');
  if(lastActivePageKey!==null && activePageChanged){
    // A sign-in usually moves to another page: the save offer stays (on screen while still on that site,
    // otherwise behind the key in the address bar). Only an explicit answer ends it.
    if(pendingAutofillCandidate&&(pendingAutofillCandidate.tabId!==browser.activeId||AUTOFILL_ORIGIN(current()?.url)!==pendingAutofillCandidate.origin))hideAutofillBubble();
    closeAllPopups(false); // the password offer survives navigation
  }
  if(tabContextId && !browser.tabs.some(tab=>tab.id===tabContextId))closeTabContext();
  lastActivePageKey=pageKey;
  if(activePageChanged)void refreshVideoSkipState();
  const home=homeActive(),isExplorer=current()?.url==='kinan://bookmarks',isSettings=current()?.url==='kinan://settings';
  const wasHome=!$('homeView').hidden;
  // Home as one pane of a split: the page view covers the other half, so Home is drawn in its own half
  // (body[data-split-home]="left"|"right") and stays there while the website half is the active tab.
  const sides=browser.split?.ids.includes(browser.activeId)?splitSides():null;
  // Home beside Home: the live Home is drawn in the active tab's half and a copy of it in the other (syncHomeMirror).
  const homeSides=sides?['right','left'].filter(side=>browser.tabs.find(x=>x.id===sides[side])?.url==='kinan://home'):[];
  const splitHome=homeSides.length===2?(sides.right===browser.activeId?'right':'left'):homeSides[0]||'';
  if(splitHome)document.body.dataset.splitHome=splitHome;else delete document.body.dataset.splitHome;
  syncHomeMirror(homeSides.length===2?{side:splitHome==='right'?'left':'right',tabId:sides[splitHome==='right'?'left':'right']}:null);
  $('homeView').hidden=!(home||splitHome);
  $('bookmarkExplorerView').hidden=!isExplorer;
  $('settingsView').hidden=!isSettings;
  explorer.setActive(isExplorer);
  kex.sync();
  if(isExplorer)explorer.update(browser,locale);
  if(activeModal==='download-manager')drawDownloads();
  if(!$('downloadsPopover').hidden)drawRecentDownloads();
  if(pendingAutofillCandidate&&pendingAutofillCandidate.tabId!==browser.activeId)hideAutofillBubble();
  syncPasswordKey();syncPopupBlocked();
  document.body.classList.toggle('private-mode',browser.private);
  // A window.open popup (popup,width,height): only the read-only address and the window buttons (popup-window.css).
  // With a second tab the full chrome returns: the compact bar has no way to reach it.
  const popup=browser.popupWindow===true&&browser.tabs.length<2;document.body.classList.toggle('popup-window',popup);$('address').readOnly=popup;
  $('privateBadge').hidden=!browser.private;
  // Do not clobber a typed URL/search query on background download or
  // progress events. Update the address only on actual navigation/tab change.
  if(!preserveAddressEdit&&(activePageChanged||document.activeElement!==$('address')))
    showAddress(home?'':tabAddress(current()));
  {const pageUrl=current()?.url||'',web=validURL(pageUrl),secureButton=$('secure');
   secureButton.hidden=!web;secureButton.classList.toggle('is-insecure',web&&pageUrl.startsWith('http:'));
   // «معلومات الموقع» (owner 2026-12-12): its own sliders icon; a page without a secure connection keeps the warning on it.
   const icon=web&&pageUrl.startsWith('http:')?'alert':'site-info';if(secureButton.dataset.securityIcon!==icon){secureButton.dataset.securityIcon=icon;secureButton.innerHTML=KinanIcons.svg(icon)}
   if(!web)closeSiteInfo();
   // Reader mode buttons: offered on article pages, kept while the tab shows its reader page.
   const tab=current(),reading=!!tab?.reader,offer=reading||(web&&!!tab?.readerable);
   const toggle=$('readerToggle'),settings=$('readerSettings');
   // On web pages the reader slot keeps its room even before the article check answers, so the
   // address text does not jump when the button appears after the page loads.
   // Owner 2026-12-12: the bar shows only what is offered now, so the reader no longer keeps an empty slot on every page.
   if(toggle){if(toggle.classList.contains('is-idle-slot'))setIdleSlot(toggle,false);toggle.hidden=!offer;toggle.classList.toggle('is-active',reading);toggle.setAttribute('aria-pressed',String(reading));
    const label=t(reading?'readerExit':'readerEnter');if(toggle.title!==label){toggle.title=label;toggle.setAttribute('aria-label',label)}}
   if(settings)settings.hidden=!reading;
   if(typeof paintReaderSummary==='function')paintReaderSummary(reading,tab); // «أبرز الجمل» in the reader settings (app-panels.js)
   // «افتح في المحرّر» over Chromium's PDF viewer (a tab that is the PDF itself), while the editor and this switch are on.
   const pdfButton=$('pdfOpenEditor');if(pdfButton)pdfButton.hidden=!(tab?.pdfViewer&&pref.pdfEditorEnabled!==false&&pref.pdfEditorViewerButton!==false);
   if(!reading)closeReaderSettings();
   // Site note button: on web pages (and reader pages) in normal windows; a dot shows an existing note.
   const noteButton=$('siteNoteButton'),noteOffered=!browser.private&&(web||reading);
   if(noteButton){noteButton.hidden=!noteOffered;noteButton.classList.toggle('has-note',!!tab?.hasNote)}
   // Clipboard manager: offered in normal windows only, on every page (copying happens anywhere).
   const clipboardButton=$('clipboardButton');
   if(clipboardButton){clipboardButton.hidden=!!browser.private;if(browser.private)closeClipboardPanel()}
   // One button for the current tab: add another account of this site. The tab strip itself stays clean.
   const accountButton=$('accountAdd');
   if(accountButton){
    const size=tab?.siteGroup?browser.tabs.filter(x=>x.siteGroup===tab.siteGroup).length:1;
    accountButton.hidden=!(web&&!browser.private&&tab&&!tab.pinned&&size<window.KINAN_TAB_SITES.MAX);
   }
   if(!noteOffered)closeNotePanel();
   // Site appearance (site-dark.js): offered on every web page, in normal and private windows alike.
   window.KINAN_SITE_DARK?.refresh();
   // Site app (owner 2026-12-11): «install {site} as an app» or «open in app», as main.js offers it for this tab.
   window.KINAN_SITE_APPS?.paintButton(tab);
   // Translate button: only on web pages that need translating (also in a private window), not kinan:// pages.
   const translateButton=$('translateButton');
   if(translateButton){const wanted=web&&translateIconWanted(tab);translateButton.hidden=!wanted;translateButton.classList.toggle('is-active',wanted&&translatedNow(tab));if(!wanted)closeTranslatePopover()}
   if(typeof layoutAddressIcons==='function')layoutAddressIcons();}
  const groupsSeen=new Set();
  const vertical=placeTabList(),strip=document.querySelector('#browserChrome .tabstrip'),stripStyle=getComputedStyle(strip);
  // A minimized, hidden or locked window can report a 0-wide strip; laying tabs out then moved every tab into the
  // tab-search overflow and they stayed there after the window came back. Keep the last layout until it has width.
  // (Vertical tabs: the same guard on the side list.)
  if(strip.clientWidth<=0||(vertical&&$('tabs').clientWidth<=0)){tabStripNeedsLayout=true;return}
  tabStripNeedsLayout=false;
  // Everything else in the strip takes its own room (window buttons, new tab, tab search, the private badge),
  // and a little stays free to drag the window. Leaving the window buttons out made the tabs wider than the
  // strip on narrower windows, so the last tab and its close button were cut off.
  // Their margins count too (tab search 14px, + 6px): left out, the drag room shrank from 40px to 20px (check:tabs-behaviour r8).
  const stripActions=[...strip.children].filter(x=>x!==$('tabs')&&!x.classList.contains('window-drag-spacer')&&!x.hidden&&!['absolute','fixed'].includes(getComputedStyle(x).position)&&x.getBoundingClientRect().width>0); // the window buttons are absolute and already inside the strip padding
  const STRIP_DRAG_MIN=40;
  // A vertical list has room for every tab (it scrolls), so nothing goes to the overflow.
  const stripWidth=vertical?1e6:Math.max(0,strip.clientWidth-parseFloat(stripStyle.paddingLeft)-parseFloat(stripStyle.paddingRight)-
    stripActions.reduce((sum,x)=>{const c=getComputedStyle(x);return sum+x.getBoundingClientRect().width+(parseFloat(c.marginLeft)||0)+(parseFloat(c.marginRight)||0)},0)-(stripActions.length+1)*parseFloat(stripStyle.columnGap||5)-STRIP_DRAG_MIN);
  $('tabs').style.maxWidth=vertical?'':stripWidth+'px';
  // A split (electron/view-layout.js) is ONE strip item built like an accounts tile (sami): its two pages are the mini tabs.
  // It stands where the start tab is and carries the active member's id. A page that also belongs to an accounts tile shows
  // in the split tile; the site's other accounts keep their own tile until the split ends.
  const splitTabs=(browser.split?.ids||[]).map(id=>browser.tabs.find(t=>t.id===id)),splitPair=splitTabs.length===2&&splitTabs.every(Boolean)?splitTabs:null;
  // The accounts of one site are a single strip item, the same size as any other tab.
  const folded=window.KINAN_TAB_SITES.fold(splitPair?browser.tabs.filter(t=>!splitPair.includes(t)):browser.tabs,browser.activeId);
  if(splitPair){
    const lead=splitPair.find(t=>t.id===browser.activeId)||splitPair[0],from=browser.tabs.indexOf(splitPair[0]),at=folded.reps.findIndex(r=>browser.tabs.indexOf(folded.members.get(r.id)[0])>from);
    folded.reps.splice(at<0?folded.reps.length:at,0,{...lead,splitPair});folded.members.set(lead.id,splitPair);
  }
  const tabGap=parseFloat(getComputedStyle($('tabs')).columnGap);
  // The hidden members of a collapsed group keep their place but take no room, so the other tabs grow into it.
  const collapsedGroups=new Set((browser.groups||[]).filter(g=>g.collapsed).map(g=>g.id));
  const stripLayout=window.KINAN_TAB_STRIP.layout(folded.reps.map(rep=>{const n=folded.members.get(rep.id).length,out=n>1?{...rep,siteCount:n}:rep;
    return collapsedGroups.has(rep.groupId)&&rep.id!==browser.activeId&&!rep.pinned?{...out,folded:true}:out}),stripWidth,Number.isFinite(tabGap)?tabGap:3,
    {island:!vertical,activeId:browser.activeId,tile:parseFloat(getComputedStyle($('tabs')).getPropertyValue('--tab-tile'))||undefined});
  tabOverflowItems=stripLayout.overflow;
  tabStripItems=stripLayout.visible.filter(tab=>!tab.folded);
  if(vertical)$('tabs').style.removeProperty('--tab-width');else $('tabs').style.setProperty('--tab-width',stripLayout.tabWidth+'px');
  // Chrome's shrinking: narrow tabs drop the close button of background tabs, tiny ones keep only the icon
  // (the current tab keeps its close button instead), and a strip past the minimum scrolls.
  $('tabs').dataset.density=stripLayout.density;
  $('tabs').classList.toggle('is-scrolling',stripLayout.scroll);$('tabs').dataset.layoutScroll=stripLayout.scroll?'1':''; // fitTabsWidth may still turn scrolling on
  // Settings › Appearance can hide the search button in the tab strip; Ctrl+Shift+A and the menu still open it.
  $('tabSearchButton').hidden=pref?.tabSearchButton===false;
  $('splitToolbar')?.setAttribute('aria-pressed',String(!!browser.splitIds));
  $('tabSearchButton').classList.toggle('has-overflow',!!tabOverflowItems.length);
  $('tabSearchButton').dataset.count=String(tabOverflowItems.length);
  $('tabs').style.width=typeof vertical!=='undefined'&&vertical?'':stripWidth+'px';
  // Native download/network notifications can arrive several times a second.
  // Preserve real tab DOM (focus, drag targets and hover state) unless the
  // ordered tab/group presentation or language actually changed.
  for(const id of [...selectedTabs])if(!browser.tabs.some(tab=>tab.id===id))selectedTabs.delete(id);
  if(selectedTabs.size<2&&selectedTabs.size)selectedTabs.clear();
  const tabSignature=JSON.stringify([locale,typeof document!=='undefined'&&document.body.classList.contains('kx-vertical-icons'),Math.round(stripWidth),tabGap,stripLayout.tabWidth,stripLayout.visible.map(tab=>tab.id),browser.activeId,browser.split,browser.tabs.map(tab=>[
    tab.id,tab.url,tab.title,tab.favicon,tab.loading,tab.sleeping,tab.loadFailed,tab.pinned,tab.groupId,tab.muted,tab.accountId,tab.siteGroup,tab.siteName,tab.siteFavicon,selectedTabs.has(tab.id),tab.audible
  ]),browser.groups,browser.accounts]);
  // A press on a tab must reach its release on the same element: rebuilding the strip in between (a title or icon update on any tab) lost the click.
  // A tab that has just become the current one shows its ×: the guard keeps the second click of a double-click from closing it.
  {const guard=typeof window!=='undefined'?window.KINAN_CLOSE_GUARD:null,on=browser.tabs.find(item=>item.id===browser.activeId),loud=!!(on&&(on.audible||on.muted));
   // ... and so does the corner speaker of the icon rail's current tile when it first appears (the tab starts to sound).
   if(guard&&(browser.activeId!==guard.active||loud&&!guard.loud)){guard.active=browser.activeId;guard.arm()}if(guard)guard.loud=loud}
  if(tabSignature!==lastTabPaintSignature&&!draggingTabId&&!tabPointerDown){
    tabRepaintPending=false;
    lastTabPaintSignature=tabSignature;
    const tileOf=tabTileMaker({browser,folded,vertical,groupsSeen,selectedTabs}); // ui/features/tab-tile.js (shared with the floating browser)
    // Pinned tiles are their own block at the start of the strip (top of the rail) and never scroll; everything else scrolls beside it.
    const shell=tabsShell(),shown=stripLayout.visible,accountFocus=typeof acctFocusKey==='function'?acctFocusKey():null;
    shell.pins.innerHTML='<div class="pin-zone" data-pin-zone aria-hidden="true">'+KinanIcons.svg('pin')+'</div>'+shown.filter(x=>x.pinned).map(tileOf).join('');
    shell.scroll.innerHTML=shown.filter(x=>!x.pinned).map(tileOf).join('');
    if(vertical&&vtabsTail)shell.scroll.after(vtabsTail);
    if(typeof acctAfterPaint==='function')acctAfterPaint(accountFocus); // the open tab stays open across a rebuild
    if($('kHintTip')?.dataset.beside==='1')window.KINAN_HINT?.hide(); // its tile was just rebuilt
    // Only a change of current tab, layout or folded groups scrolls it into view; a title or icon update must not undo the user's own scrolling.
    const keepKey=JSON.stringify([browser.activeId,vertical,document.body.classList.contains('kx-vertical-icons'),vertical?Math.round($('tabs').clientHeight):0,Math.round(stripWidth),[...collapsedGroups],browser.tabs.filter(x=>x.pinned).length,locale]);
    if(keepKey!==lastKeepKey){lastKeepKey=keepKey;requestAnimationFrame(keepActiveTabVisible);setTimeout(keepActiveTabVisible,260)} // again once the width transition has settled
  }else if(tabPointerDown&&tabSignature!==lastTabPaintSignature)tabRepaintPending=true;
  fitTabsWidth(vertical,stripWidth,tabGap);
  for(const [node,id] of [['newtab','newTab'],['tabSearchButton','tabSearch'],['back','back'],['forward','forward'],['reload','reload'],['home','home']]){const el=$(node),command=SHORTCUTS.commands.find(c=>c.id===id);if(el)el.title=t(command.label)+(shortcutText(id)?' ('+shortcutText(id)+')':'')}
  const currentTab=current();
  $('back').disabled=!currentTab?.canGoBack;
  $('forward').disabled=!currentTab?.canGoForward;
  $('reload').disabled=!currentTab || currentTab.url?.startsWith('kinan://');
  // As in Chrome, Reload and Stop share one place: while the current website loads the button is × (stop), then
  // it turns back into Reload. Only one of the two is shown, so the address field keeps one width.
  const pageLoading=!!currentTab?.loading&&!currentTab.url?.startsWith('kinan://');
  // The one that appears grows its icon in (motion system icon morph, kinan-motion.css §8).
  if($('reload').hidden!==pageLoading){$('reload').hidden=pageLoading;KinanMotion.swapIn(pageLoading?$('stopLoading'):$('reload'))}
  if($('stopLoading').hidden!==!pageLoading)$('stopLoading').hidden=!pageLoading;
  const saved=browser.bookmarks.some(b=>b.url===current()?.url);
  const bookmarkButton=$('bookmark'),bookmarkUrl=current()?.url||'',justSaved=saved&&bookmarkButton.dataset.saved==='0'&&bookmarkButton.dataset.url===bookmarkUrl;
  bookmarkButton.dataset.saved=saved?'1':'0';bookmarkButton.dataset.url=bookmarkUrl;
  bookmarkButton.innerHTML=KinanIcons.svg(saved?'star-filled':'star');if(justSaved)KinanIcons.play(bookmarkButton,'pop');$('bookmark').classList.toggle('is-active',saved);$('bookmark').classList.toggle('is-saved',saved);
  $('bookmark').disabled=home||isExplorer||isSettings;
  $('bookmark').title=t(saved?'removeBookmark':'bookmark');
  renderBookmarkBar();syncAdBlockButton();applyWarpToolbar();syncDownloadButton();
  void refreshWarpToolbar(false);
  // Background tab loads can fire many notifications. Avoid destroying the
  // active dashboard's task input/keyboard focus on each unrelated event.
  const appsFingerprint=JSON.stringify(browser.apps.map(app=>[app.id,app.name,app.path,app.icon?.length||0]));
  if(home && (!wasHome||!dashboardMounted||appsFingerprint!==lastDashboardApps)){
    render();dashboardMounted=true;lastDashboardApps=appsFingerprint;
  }
  if(!home)dashboardMounted=false;
  if(typeof checkTranslateHint==='function')checkTranslateHint();
 if(typeof checkTranslateNeed==='function')checkTranslateNeed();
  setTimeout(sendBounds,0);
}
// The strip is as wide as its tiles (the pinned block, then the scrolling rest) up to the room it has; the rest scrolls. A site
// tab that opens (app-account-tabs.js) calls it again with no arguments: the room is the max width renderBrowser set.
function fitTabsWidth(vertical=document.body.classList.contains('kx-vertical-tabs'),stripWidth=parseFloat($('tabs').style.maxWidth),tabGap=parseFloat(getComputedStyle($('tabs')).columnGap)){
  if(!vertical&&!(stripWidth>=0))return;
  // Use the same measured gap as layout; pill tabs use 6px, so a fixed 3px clips the last close button.
  const gapPx=Number.isFinite(tabGap)?tabGap:3,shellNow=tabsShell(),pinTiles=[...shellNow.pins.querySelectorAll('.tab')],restTiles=[...shellNow.scroll.children],span=nodes=>nodes.reduce((sum,node)=>sum+node.getBoundingClientRect().width+(parseFloat(node.style?.marginInlineStart)||0),0)+Math.max(0,nodes.length-1)*gapPx;
  // The last tile showed cut (sami, 2026-12-05): the pinned block was counted without its own padding, and margins that the
  // stylesheet gives a tile were left out. The block is measured as a box, and the rest from the first tile's edge to the last's.
  // A tile still gliding to its new place (tab-flow.js moves it with a 220ms translate) is measured where it will rest:
  // the running translate is taken off, so a strip fitted mid-glide is not left short (audit 2026-12-06: Arabic, 70px for 116px).
  const resting=node=>{const b=node.getBoundingClientRect(),tf=getComputedStyle(node).transform;let dx=0;
    if(tf&&tf!=='none'&&typeof DOMMatrixReadOnly==='function')try{dx=new DOMMatrixReadOnly(tf).m41||0}catch{}
    return dx?{left:b.left-dx,right:b.right-dx,width:b.width}:b};
  const extent=nodes=>{const boxes=nodes.map(resting).filter(b=>b.width>0);if(!boxes.length)return 0;
    if(!boxes.every(b=>Number.isFinite(b.left)&&Number.isFinite(b.right)))return span(nodes);
    return Math.max(...boxes.map(b=>b.right))-Math.min(...boxes.map(b=>b.left))};
  const pinsBox=pinTiles.length?(shellNow.pins.getBoundingClientRect?.().width||span(pinTiles)):0;
  const occupied=(pinTiles.length?pinsBox+parseFloat(getComputedStyle(shellNow.pins).marginInlineEnd||0)+(restTiles.length?gapPx:0):0)+(restTiles.length?extent(restTiles):0);
  const tabs=$('tabs');tabs.style.width=vertical?'':Math.min(stripWidth,occupied)+'px';
  if(vertical)return;
  // Tiles wider than the room (an open tile, a measure the layout could not foresee) make the strip scroll rather than cut its end.
  tabs.classList.toggle('is-scrolling',tabs.dataset.layoutScroll==='1'||occupied>stripWidth+0.5);
  if(typeof markTabsEnd==='function')markTabsEnd();
}
// The soft end edge of a scrolling strip (tab-anatomy.css) shows only while tiles lie past the end: scrolled to the last tile,
// it goes, so that tile shows whole. scrollLeft runs from 0 toward negative values in RTL (Chromium), so its size counts.
function markTabsEnd(){
  const tabs=$('tabs'),sc=tabScroller();if(!tabs||!sc)return;
  const left=Math.max(0,sc.scrollWidth-sc.clientWidth-Math.abs(sc.scrollLeft));
  tabs.classList.toggle('at-end',!tabs.classList.contains('is-scrolling')||left<1);
}
function navigate(raw){return api.navigate(browser.activeId,raw).catch(()=>{notice('error');return false})}
function navigateHomeSearch(raw){
 const input=$('query'),value=String(raw||'').trim();if(!value)return Promise.resolve(false);
 return api.navigate(browser.activeId,value).then(result=>{if(result===true)input.value='';else notice('error');return result}).catch(()=>{notice('error');return false});
}
function validURL(raw){try{const u=new URL(raw);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}}
function displaySite(s){return s.key?t(s.key):localText(s.name,'siteFallback')}
const siteIconRequests=new Map();
const knownSiteIcon=url=>{try{const host=new URL(url).hostname.replace(/^www\./,'');return ({'google.com':'google','bing.com':'bing','duckduckgo.com':'duckduckgo','search.brave.com':'brave','qwant.com':'qwant','startpage.com':'startpage'})[host]||''}catch{return ''}};
function hydrateSiteIcons(){
  const shortcuts=[...$('homeView').querySelectorAll('.site[data-site-url]')];
  const urls=[...new Set(shortcuts.filter(node=>!node.dataset.customIcon).map(node=>node.dataset.siteUrl))];
  for(const url of urls){
    const bundled=knownSiteIcon(url);if(bundled){for(const node of shortcuts.filter(n=>n.dataset.siteUrl===url)){const img=node.querySelector('.site-favicon');img.src='../assets/search/'+bundled+'.ico';img.hidden=false;const fallback=node.querySelector('.site-initial');if(fallback)fallback.hidden=true}continue}
    // A temporary network error must not permanently poison this URL in the
    // current session. Successful icons stay cached; failures retry later.
    const existing=siteIconRequests.get(url),now=Date.now();
    if(!existing || (!existing.success && now-existing.at>60000)){
      const record={at:now,success:false,promise:null};
      record.promise=Promise.resolve().then(()=>api.siteIcon(url))
        .then(icon=>{record.success=typeof icon==='string' && icon.startsWith('data:image/png;base64,');record.icon=record.success?icon:'';return icon})
        .catch(()=>'');
      siteIconRequests.set(url,record);
    }
    siteIconRequests.get(url).promise.then(icon=>{
      if(typeof icon!=='string'||!(icon.startsWith('data:image/png;base64,')||
        /^https:\/\/www\.google\.com\/s2\/favicons\?/.test(icon)))return;
      for(const node of $('homeView').querySelectorAll('.site[data-site-url]')){
        if(node.dataset.siteUrl!==url)continue;
        const image=node.querySelector('.site-favicon');
        if(!image || image.dataset.loadedIcon===icon)continue;
        image.dataset.loadedIcon=icon;
        // siteIcon() already returns a validated compact PNG. Show it immediately
        // instead of depending on a later bubbling/render cycle to unhide it.
        image.loading='eager';
        image.src=icon;
        image.hidden=false;
        const fallback=node.querySelector('.site-initial');
        if(fallback)fallback.hidden=true;
        image.onerror=()=>{image.hidden=true;if(fallback)fallback.hidden=false;siteIconRequests.delete(url)};
        // No DOM rerender needed: these images update independently.
      }
    });
  }
}

// The date in the day card, in the card's shape: compact (two lines, Gregorian then Hijri or the other way) or expanded
// (a calendar tile beside the weekday and the dates). The device's own time zone, like the clock.
function homeDateColumn(){
  const daily=pref.home.sections,dw=pref.widgets.date,shape=pref.home.cards.size.daily==='full'?'full':'compact';
  if(!daily.gregorianDate&&!daily.hijriDate)return '';
  const body=shape==='full'?HW.calendarHtml(widgetCtx(),daily.gregorianDate,daily.hijriDate,dw.hijriFirst):
    HW.compactDateHtml(widgetCtx(),dw.hijriFirst,daily.gregorianDate,daily.hijriDate);
  return '<div class="kinan-date-column" data-date-mode="'+shape+'">'+body+'</div>';
}
function quickSiteTiles(){
  const visible=pref.sites.map((site,index)=>({site,index,url:validURL(site.url)}))
    .filter(item=>item.url);
  return visible.map(({site,index,url})=>{
    const name=displaySite(site),mark=KinanIcons.svg('globe'),custom=typeof site.icon==='string'&&site.icon.startsWith('data:image/'),cached=custom?site.icon:(siteIconRequests.get(url)?.icon||'');
    return '<a draggable="false" class="hb-tile site" href="'+esc(url)+'" data-site="'+index+'" data-site-url="'+esc(url)+
      (custom?' data-custom-icon="1"':'')+
      '" title="'+esc(name)+'" aria-label="'+esc(name)+'">'+
      '<span class="site-icon-frame"><span class="site-initial" aria-hidden="true" '+(cached?'hidden':'')+'>'+mark+'</span>'+
      '<img class="site-favicon" alt="" loading="eager" decoding="async" '+(cached?'src="'+esc(cached)+'"':'hidden')+'></span></a>';
  }).join('')+
  '';
}
function quickAppTiles(){
  return browser.apps.slice(0,15).map(app=>{
    const isIcon=typeof app.icon==='string'&&app.icon.startsWith('data:image/png;base64,')&&app.icon.length<450000;
    const name=localText(app.name,'apps');
    const icon='<span class="windows-app-icon-frame"><span class="app-fallback-icon" aria-hidden="true" '+(isIcon?'hidden':'')+'>'+KinanIcons.svg('app')+'</span>'+
      (isIcon?'<img class="windows-app-icon" alt="" src="'+esc(app.icon)+'" decoding="async">':'')+'</span>';
    return '<button type="button" class="hb-tile hb-app" data-launch="'+esc(app.id)+
      '" title="'+esc(name)+'" aria-label="'+esc(name)+'">'+icon+'</button>';
  }).join('');
}
// My shortcuts: sites, then Windows programs, in one row as wide as the search that wraps on its own, and "+" last.
// Names are tooltips only. The "+" offers a site or a program and opens the matching add flow directly; ordering and
// removing stay in Customize.
function renderQuickAccess(){
  const root=$('quickAccess'),showSites=pref.home.sections.sites,showApps=pref.home.sections.apps;
  if(root)root.hidden=!showSites&&!showApps;
  if(!$('homeAddMenu')?.hidden)closeHomeAddMenu();
  const add='<button type="button" class="hb-tile hb-add" data-home-shortcuts-manage aria-haspopup="menu" aria-expanded="false" title="'+esc(t('hbAddShortcut'))+'" aria-label="'+esc(t('hbAddShortcut'))+'">'+KinanIcons.svg('plus')+'</button>';
  paintOnce($('quickSites'),(showSites?quickSiteTiles():'')+(showApps?quickAppTiles():'')+add);
}
// The "+" choice: a small menu under the tile. «Site» opens the single-site form (name, address, icon) straight away;
// «Program» opens the Windows program picker. Both are the same flows Customize already used, just one press sooner.
function closeHomeAddMenu(){
  const menu=$('homeAddMenu');if(!menu||menu.hidden)return;
  menu.hidden=true;
  document.querySelector('#quickSites [data-home-shortcuts-manage]')?.setAttribute('aria-expanded','false');
  overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden);
}
function openHomeAddMenu(){
  const menu=$('homeAddMenu'),button=document.querySelector('#quickSites [data-home-shortcuts-manage]');
  if(!menu||!button)return;
  if(!menu.hidden){closeHomeAddMenu();return}
  menu.hidden=false;button.setAttribute('aria-expanded','true');
  const rect=button.getBoundingClientRect(),box=menu.getBoundingClientRect();
  menu.style.left=Math.round(Math.max(8,Math.min(innerWidth-box.width-8,rect.left+rect.width/2-box.width/2)))+'px';
  const below=rect.bottom+8;
  menu.style.top=Math.round(below+box.height>innerHeight-8?Math.max(8,rect.top-box.height-8):below)+'px';
  const items=[...menu.querySelectorAll('[data-home-add]')];
  menu.onkeydown=e=>{
    const index=items.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();items[(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();return;
    }
    if(e.key==='Escape'){e.preventDefault();closeHomeAddMenu();button.focus({preventScroll:true})}
  };
  overlay(true);
  items[0]?.focus({preventScroll:true});
}
function homeAddChoice(kind){
  closeHomeAddMenu();
  if(kind==='site')return addSiteDialog();
  if(kind==='program')return api.addApp().then(refresh).catch(()=>notice('kxOperationFailed'));
}
function renderSearchEngineBadge(){
  const button=$('homeSearchEngine');if(!button)return;
  const id=['google','duckduckgo','bing','brave','qwant','startpage'].includes(browser.searchEngine)?browser.searchEngine:'google';
  button.innerHTML='<img src="../assets/search/'+id+'.ico" alt="">';
  button.title=t('kxSearchEngine');button.setAttribute('aria-label',button.title);
}
function render(){
  applyTheme();applyWallpaper();kex.appearance();
  renderQuickAccess();renderSearchEngineBadge();
  const d=pref.home.sections;
  for(const node of document.querySelectorAll('[data-home-section]'))node.hidden=!d[node.dataset.homeSection];
  $('quickSearch').hidden=!pref.home.searchVisible;
  // The day card: clock, both dates and the next prayer together.
  $('homeDailyCard').hidden=!d.daily||!(d.clock||d.gregorianDate||d.hijriDate||d.prayer);
  paintOnce($('homeClock'),d.clock?HW.clockHtml(pref.widgets.clock,widgetCtx()):'');
  paintOnce($('homeDate'),homeDateColumn());
  if(d.prayer){if(!$('prayerLive'))$('homePrayer').innerHTML='<span class="hb-prayer-icon">'+KinanIcons.svg('prayer')+'</span><div id="prayerLive" class="prayer-live" role="status" aria-live="off"></div>'}
  else $('homePrayer').innerHTML='';
  $('homePrayer').hidden=!d.prayer;
  homeBoard.apply();homeBoard.bind();
  // Sports off: the card stays in its place as a narrow rail (customize, Hark and the sticky note never hide); only the
  // matches and the football button go. The emptied card forgets its last markup, so turning sports on again draws
  // the matches again instead of matching the old markup and leaving the card blank.
  $('homeSports').classList.toggle('hb-sports-off',!d.league);
  if(!d.league){$('homeLeague').innerHTML='';delete $('homeLeague').dataset.leagueMarkup}
  if(homeWallSections!==d.wallpaperPreview){homeWallSections=d.wallpaperPreview;homeBoard.wallStart()}
  renderWeather();renderLeague();
  updateClock();updatePrayerUI();
  if(d.prayer&&prayerStatus!=='ready'&&!prayerBusy)void loadJeddahPrayers();
  if(d.weather&&!weatherBusy)void loadWeather();
  if(d.league&&!leagueBusy)void loadLeague();
  hydrateSiteIcons();
  window.KINAN_NOTES_UI?.render(); // app-sticky-notes.js (loads later; absent during the first render)
}

function updateClock(){HW.tickClock(document,pref.widgets.clock,locale)}
setInterval(()=>{
  if(document.hidden||!homeActive())return;
  updateClock();updatePrayerUI();window.KINAN_LEAGUE_DAY?.();
  const today=PRAYER.keyFor(new Date());
  if(today!==lastCalendarDay){
    lastCalendarDay=today;prayerData=null;prayerStatus='loading';
    if(homeActive())render();
    loadJeddahPrayers();
  }else if(prayerStatus==='unavailable'&&Date.now()-lastPrayerAttempt>=5*60*1000){
    loadJeddahPrayers();
  }
  if(homeActive()&&pref.home.sections.weather&&Date.now()-lastWeatherAttempt>=(weatherStatus==='unavailable'?5:15)*60*1000)loadWeather();
  if(homeActive()&&pref.home.sections.league&&Date.now()-lastLeagueAttempt>=(leagueStatus==='unavailable'?60000:(leagueData?.refreshAfterMs||300000)))loadLeague();
},1000);
// KINAN message boxes from the main process (electron/kinan-dialog.js), drawn as the theme's own dialog. Closing it
// any other way (Escape, the close button, another dialog taking its place) answers with its cancel button.
let kinanBox=null;
function answerKinanBox(response,checked){const box=kinanBox;if(!box)return;kinanBox=null;
  // A box with fields (a site's sign-in) sends their values only with a button other than cancel.
  const values=box.fields&&response!==box.cancelId?Object.fromEntries([...$('dialogRoot').querySelectorAll('.kx-box-field input')].map(i=>[i.name,i.value])):undefined;
  api.kinanDialogAnswer(box.id,response,checked,values)}
// One rule for every KINAN question (audit B1, both the main-process box and kinanConfirm): the action button sits at the
// end with Cancel right before it (other buttons before Cancel), and the X closes as Cancel. A destructive question
// (danger:true) paints its action red; it and a box whose default button is its Cancel focus Cancel, so Enter never
// does the harm. Any other question focuses its action.
function kinanDialogButtons(count,defaultId,cancelId,danger){
  const ok=i=>Number.isInteger(i)&&i>=0&&i<count;
  const cancel=ok(cancelId)?cancelId:count-1,def=ok(defaultId)?defaultId:0;
  let action=def;
  if(def===cancel&&count>1)action=[...Array(count).keys()].find(i=>i!==cancel);
  const red=action!==cancel&&danger===true,safe=red||(action!==cancel&&def===cancel);
  const order=[...Array(count).keys()].filter(i=>i!==action&&i!==cancel).concat(cancel!==action?[cancel]:[],[action]);
  return {order,action,cancel,danger:red,focus:safe?cancel:action};
}
function showKinanBox(box){
  if(translating){closeTranslatePopover();hideTranslateHint()}
  if(kinanBox)answerKinanBox(kinanBox.cancelId,false);
  const buttons=Array.isArray(box.buttons)&&box.buttons.length?box.buttons:[t('close')];
  const plan=kinanDialogButtons(buttons.length,box.defaultId,box.cancelId,box.danger);
  const heading=box.message||box.title||'';
  const tone=box.tone==='ok'?'ok':(box.tone==='danger'||plan.danger||box.type==='error')?'danger':'';
  // A button that is neither the main one nor Cancel (Show in folder, Open in Google Translate) is a quiet text button.
  const cls=i=>i===plan.action?'primary'+(plan.danger?' danger':''):i===plan.cancel?'':'kd3-quiet';
  showDialog('<div class="kx-box kd3" data-box-type="'+esc(box.type||'none')+'"'+(tone?' data-tone="'+tone+'"':'')+'>'+
    kd3Head({icon:box.icon||{question:'help',warning:'alert',error:'alert'}[box.type]||'info',title:heading,site:box.site,sub:box.title&&box.title!==heading?box.title:''})+
    (box.detail?'<p class="kx-box-detail">'+esc(box.detail)+'</p>':'')+kd3Well(box.well)+kd3Note(box.note)+
    (Array.isArray(box.fields)?box.fields.map(f=>'<label class="kx-box-field"><span>'+esc(f.label)+'</span><input name="'+esc(f.name)+'" type="'+(f.type==='password'?'password':'text')+'" dir="auto" autocomplete="off" spellcheck="false" value="'+esc(f.value||'')+'"></label>').join(''):'')+
    (box.checkboxLabel?'<label class="kx-box-check"><input type="checkbox"'+(box.checkboxChecked?' checked':'')+'> <span>'+esc(box.checkboxLabel)+'</span></label>':'')+
    '<div class="modalactions">'+plan.order.map(i=>'<button type="button" data-box-index="'+i+'"'+(cls(i)?' class="'+cls(i)+'"':'')+'>'+esc(buttons[i])+'</button>').join('')+'</div></div>','kinan-box');
  kinanBox={id:box.id,cancelId:plan.cancel,fields:Array.isArray(box.fields)&&box.fields.length>0};
  const root=$('dialogRoot');
  kd3FitActions(root);
  // Enter in a field presses the main button (the box has no <form>: the dialog root's submit handlers are other dialogs').
  for(const input of root.querySelectorAll('.kx-box-field input'))input.addEventListener('keydown',event=>{
    if(event.key!=='Enter')return;event.preventDefault();event.stopPropagation();root.querySelector('[data-box-index].primary')?.click()});
  for(const b of root.querySelectorAll('[data-box-index]'))b.addEventListener('click',event=>{event.stopPropagation();
    answerKinanBox(Number(b.dataset.boxIndex),!!root.querySelector('.kx-box-check input')?.checked);closeDialog()});
  // Focus as the sheets do (showDialog): the ring shows once the keyboard moves, not on a box that just opened.
  (root.querySelector('.kx-box-field input')||root.querySelector('[data-box-index="'+plan.focus+'"]'))?.focus({focusVisible:false});
  return true;
}
// A yes/no question asked in KINAN's own dialog, never the system's: the native confirm() draws a Windows box
// inside the browser. It sits in its own layer above any open dialog or panel and closes nothing under it, so a
// manager asking "delete this?" is still there afterwards. Resolves true only on the confirm button; Escape,
// a click outside or the cancel button is no. With {dismissOnShade:false} only the two buttons answer: a click outside
// and Escape leave the question open (the default browser offer uses this).
let kinanConfirmResolve=null,kinanConfirmShade=true;
// KINAN dialog v3 (approved mockup, 2026-12-16): every site question and site bubble is one 360px card: a 40px icon
// tile, the title with the asking site as a chip under it (its address isolated left-to-right), the body, an optional
// detail row (a file, an app and its link), then the buttons with the main one at the end. kd3* draw those parts for the
// KINAN box, kinanConfirm and the translate, blocked-windows and saved-login bubbles; dialogs-v3.css styles them.
function kd3Icon(name){return KinanIcons.svg(KinanIcons.has?.(name)?name:'info')}
function kd3Site(host){
  const h=String(host||'').trim();if(!h)return'';
  const letter=(h.replace(/^www\./i,'').match(/[\p{L}\p{N}]/u)||['•'])[0].toUpperCase();
  return '<p class="kd3-site"><i aria-hidden="true">'+esc(letter)+'</i><bdi dir="ltr">'+esc(h)+'</bdi></p>';
}
// head: {icon, title, site, sub (a muted line when there is no site), close (the bubble's close button html)}
function kd3Head({icon,title,site,sub,close,level=2}){
  const tag='h'+level;
  return '<div class="kd3-head"><span class="kd3-ico" aria-hidden="true">'+kd3Icon(icon)+'</span><div class="kd3-heading"><'+tag+' class="kd3-title">'+esc(title)+'</'+tag+'>'+
    (site?kd3Site(site):sub?'<p class="kd3-sub">'+esc(sub)+'</p>':'')+'</div>'+(close||'')+'</div>';
}
function kd3Well(w){
  if(!w||!(w.title||w.code||w.meta))return'';
  return '<div class="kd3-well"><span class="kd3-well-ico" aria-hidden="true">'+kd3Icon(w.icon||'file')+'</span><div class="kd3-well-text">'+
    (w.title?'<bdi class="kd3-well-title" dir="auto">'+esc(w.title)+'</bdi>':'')+(w.meta?'<span class="kd3-well-meta">'+esc(w.meta)+'</span>':'')+
    (w.code?'<bdi class="kd3-code" dir="ltr" title="'+esc(w.code)+'">'+esc(w.code)+'</bdi>':'')+'</div></div>';
}
function kd3Note(n){return n&&n.text?'<p class="kd3-pill" data-tone="'+(n.tone==='ok'?'ok':'warn')+'">'+kd3Icon(n.tone==='ok'?'check':'alert')+'<span>'+esc(n.text)+'</span></p>':''}
// Buttons that do not fit side by side in the card stack full width (the main one on top) instead of wrapping one
// button onto a line of its own. Measured after the card is on screen, so a long English label stacks and a short one does not.
function kd3FitActions(root){
  for(const row of root?.querySelectorAll?.('.kd3 :is(.modalactions,.chrome-popover-actions)')||[]){
    row.removeAttribute('data-stack');
    // The row is end-aligned, so in Arabic an overflow runs off the start side and scrollWidth does not see it: add up the buttons instead.
    const buttons=[...row.children].filter(b=>b.offsetParent);if(!buttons.length)continue;
    const gap=parseFloat(getComputedStyle(row).columnGap)||0;
    const need=buttons.reduce((sum,b)=>sum+b.getBoundingClientRect().width,0)+gap*Math.max(0,buttons.length-1);
    if(need>row.clientWidth+1)row.setAttribute('data-stack','');
  }
}
function settleKinanConfirm(answer){
  const done=kinanConfirmResolve;kinanConfirmResolve=null;
  // The question and its shade always go, and the shell's overlay is always read again, whatever the caller does next.
  try{$('confirmRoot')?.replaceChildren()}finally{overlay()}
  // A question with choices answers {choices:[ids]} or {action:'extra'}; every other question answers true or false.
  done?.(answer===true||(answer&&typeof answer==='object'&&!(answer instanceof Event))?answer:false);
}
// Choices inside a kinanConfirm (the bookmark import uses it): options.choices = [{id,label,detail,meta,icon,checked}],
// any number can be ticked, a «select all» box sits on top when there is more than one, and the confirm button stays
// off until one is ticked. icon is a data: image (a browser's own icon) or a KinanIcons name.
function kinanConfirmChoices(options){
  const list=Array.isArray(options.choices)?options.choices:null;if(!list)return'';
  const icon=c=>/^data:image\//.test(c.icon||'')?'<img src="'+esc(c.icon)+'" alt="">':KinanIcons.svg(c.icon||'globe');
  return '<div class="kx-choice-list" role="group" aria-label="'+esc(options.choicesLabel||'')+'">'+
    (list.length>1?'<label class="kx-choice kx-choice-all"><input type="checkbox" data-choice-all><span class="kx-choice-text"><b>'+esc(t(options.selectAllLabel||'bookmarkSelectAll'))+'</b></span></label>':'')+
    list.map(c=>'<label class="kx-choice"><input type="checkbox" data-choice value="'+esc(c.id)+'"'+(c.checked?' checked':'')+'>'+
      '<span class="kx-choice-icon" aria-hidden="true">'+icon(c)+'</span><span class="kx-choice-text"><b>'+esc(c.label)+'</b>'+(c.detail?'<small>'+esc(c.detail)+'</small>':'')+'</span>'+
      (c.meta?'<span class="kx-choice-meta">'+esc(c.meta)+'</span>':'')+'</label>').join('')+'</div>';
}
function syncKinanConfirmChoices(root){
  const boxes=[...root.querySelectorAll('input[data-choice]')],all=root.querySelector('input[data-choice-all]'),on=boxes.filter(x=>x.checked).length;
  if(all){all.checked=on===boxes.length;all.indeterminate=on>0&&on<boxes.length}
  const yes=root.querySelector('[data-kinan-confirm="yes"]');if(yes)yes.disabled=!on;
}
document.addEventListener('change',event=>{
  const root=$('confirmRoot');if(!root||!root.contains(event.target)||!event.target.matches('input[data-choice],input[data-choice-all]'))return;
  if(event.target.matches('[data-choice-all]'))for(const box of root.querySelectorAll('input[data-choice]'))box.checked=event.target.checked;
  syncKinanConfirmChoices(root);
});
function kinanConfirm(message,options={}){
  settleKinanConfirm(false);
  let root=$('confirmRoot');
  if(!root){root=document.createElement('div');root.id='confirmRoot';document.body.append(root)}
  const returnTo=document.activeElement instanceof HTMLElement?document.activeElement:null;
  return new Promise(resolve=>{
    root.innerHTML='<div class="shade" data-kinan-confirm-shade><section class="modal kx-confirm" role="alertdialog" aria-modal="true" aria-label="'+esc(message)+'">'+
      '<button type="button" class="dialog-close" data-kinan-confirm="no" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button>'+
      '<div class="kx-box kd3" data-box-type="'+(options.danger===false?'question':'warning')+'"'+(options.danger===false?'':' data-tone="danger"')+'>'+
      kd3Head({icon:options.icon||(options.danger===false?'help':'alert'),title:message,site:options.site})+
      (options.detail?'<p class="kx-box-detail">'+esc(options.detail)+'</p>':'')+kinanConfirmChoices(options)+
      '<div class="modalactions">'+(options.extraLabel?'<button type="button" class="kx-confirm-extra'+(options.dangerOnExtra?' danger':'')+'" data-kinan-confirm="extra">'+esc(t(options.extraLabel))+'</button>':'')+
      '<button type="button" data-kinan-confirm="no">'+esc(t(options.cancelLabel||'cancel'))+'</button>'+
      '<button type="button" class="primary'+(options.danger===false||options.dangerOnExtra?'':' danger')+'" data-kinan-confirm="yes">'+esc(t(options.confirmLabel||'kxConfirmOk'))+'</button></div></div></section></div>';
    if(options.choices)syncKinanConfirmChoices(root);
    overlay(true);kd3FitActions(root);
    kinanConfirmShade=options.dismissOnShade!==false;
    kinanConfirmResolve=answer=>{resolve(answer);returnTo?.focus?.({preventScroll:true})};
    root.querySelector(options.danger===false?'[data-kinan-confirm="yes"]':'.modalactions [data-kinan-confirm="no"]')?.focus({focusVisible:false});
  });
}
document.addEventListener('click',event=>{
  const root=$('confirmRoot');if(!root||!kinanConfirmResolve||!root.contains(event.target))return;
  const answer=event.target.closest('[data-kinan-confirm]');
  if(answer){event.stopPropagation();const kind=answer.dataset.kinanConfirm,list=root.querySelector('.kx-choice-list');
    if(kind==='extra'){settleKinanConfirm({action:'extra'});return}
    if(kind==='yes'&&list){const ids=[...list.querySelectorAll('input[data-choice]:checked')].map(x=>x.value);if(ids.length)settleKinanConfirm({choices:ids});return}
    settleKinanConfirm(kind==='yes');return}
  if(event.target.matches('[data-kinan-confirm-shade]')){event.stopPropagation();if(kinanConfirmShade)settleKinanConfirm(false)}
},true);
document.addEventListener('keydown',event=>{
  if(!kinanConfirmResolve||event.key!=='Escape')return;
  event.preventDefault();event.stopImmediatePropagation();if(kinanConfirmShade)settleKinanConfirm(false);
},true);
// Sheets whose job is a search start in their search field (UI audit B6).
const SEARCH_SHEETS=new Set(['history-search']);
function showDialog(html,kind){
  if(kinanBox&&kind!=='kinan-box')answerKinanBox(kinanBox.cancelId,false);
  closeVideoSkipPopover();closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeReaderSettings();closeNotePanel();hideAutofillBubble();closeToolbarMore();closeTabOverflow();closeBookmarkBarMenu();
  closeTabContext(true);hideMenu(true);
  if(!activeModal)returnFocusTo=document.activeElement instanceof HTMLElement?document.activeElement:null;
  // Drawing the open Customize window again (after a choice) is a redraw: the raised layer stays as it is and focus is not
  // pulled to the close button, so choosing a theme causes no relayout or focus jump.
  const redraw=kind==='kinan-customize'&&activeModal===kind;
  const again=activeModal===kind;
  activeModal=kind;$('dialogRoot').dataset.dialogKind=kind;if(!redraw)overlay(true);
  const target=kind==='kinan-customize'?$('customizeModal'):$('dialogRoot');
  $('dialogRoot').replaceChildren();$('customizeModal').replaceChildren();
  const close=kind==='kinan-customize'?'':'<button type="button" class="dialog-close" data-close-dialog aria-label="'+esc(t('close'))+("\">"+KinanIcons.svg("close")+"</button>");
  target.innerHTML='<div class="shade"><section class="modal" role="dialog" aria-modal="true" aria-label="'+esc(dialogLabel(html,kind))+'">'+close+html+'</section></div>';
  if(again)target.querySelector('.shade')?.classList.add('no-anim');
  for(const id of ['browserChrome','homeView','settingsView','bookmarkExplorerView','quickSidebar'])$(id).inert=true;
  // UI audit B6: the sheet's first control (its × only when it has nothing else; the field of a search sheet); closeDialog
  // returns focus to the control that opened it.
  if(!redraw)KinanFocus.first(target.querySelector('.modal'),{search:SEARCH_SHEETS.has(kind)})?.focus({focusVisible:false});
}
// One placement rule for what the toolbar's buttons open (sami, 0.9.164: one window sat on the bar and another far from it):
// it starts CHROME_GAP under the row of toolbar icons (a bookmarks bar folder: under that bar) and never climbs over it,
// a taller panel scrolls inside instead. It lines up with its button by the edge on the button's side of the window and
// stays 8px inside the window. Any other button (the tab strip's, the vertical list's head, Home) keeps it right under itself.
// Context menus follow the pointer instead (placeAtPointer, app-managers.js).
const CHROME_GAP=6;
function chromePopoverTop(anchor){
 const row=anchor?.closest?.('#bookmarkBar')||document.querySelector('#browserChrome .navigation');
 return Math.round((row?.getBoundingClientRect().bottom||90)+CHROME_GAP);
}
// Agreed motion 3d (owner 2026-12-09): a popup grows from the button that opened it (its transform-origin is that button's
// middle, set by positionChromePopover below) on the spring curve (zen-sheet.css kx-pop-in), and closes at once. Moving from
// one open popup to the next button (press another toolbar or bar button while a popup is open) swaps them with no
// close-and-grow animation: the new popup is marked kx-pop-swap as it is shown. scripts/popup-motion-runtime.js.
const POPUP_MENUS='.kinan-main-menu,.tab-context-menu,.toolbar-more-menu,.tab-overflow-menu,.bookmark-bar-menu,.kn-menu,.bm-context-menu,.home-add-menu,.downloads-popover,.autofill-save-bubble,.kx-translate-hint,.zoom-bubble,.update-bubble,.snap-layouts';
let popupSwapAt=-1e9;
document.addEventListener('pointerdown',event=>{
  const t=event.target;
  popupSwapAt=t?.closest?.('#browserChrome,#verticalTabs,#bookmarkBar')&&[...document.querySelectorAll(POPUP_MENUS)].some(p=>!p.hidden&&!p.contains(t))?performance.now():-1e9;
},true);
new MutationObserver(records=>{
  for(const r of records){const p=r.target;if(!(p instanceof Element)||p.hidden||!p.matches(POPUP_MENUS))continue;p.classList.toggle('kx-pop-swap',performance.now()-popupSwapAt<500)}
}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden']});
function popupOrigin(panel,rect){
  if(!rect){panel.style.removeProperty('transform-origin');return}
  const box=panel.getBoundingClientRect(),w=panel.offsetWidth||box.width;
  const x=Math.max(0,Math.min(w,rect.left+rect.width/2-(parseFloat(panel.style.left)||box.left))),y=Math.max(-40,Math.min(0,rect.top+rect.height/2-(parseFloat(panel.style.top)||box.top)));
  panel.style.transformOrigin=Math.round(x)+'px '+Math.round(y)+'px';
}
function positionChromePopover(panel,anchor,width=0){
 if(!panel)return;
 // The last placement's height limit is dropped before measuring.
 panel.style.maxHeight='';
 // A tool folded into the extensions button is a hidden 1px box: its popover hangs from that button.
 if(anchor?.classList?.contains('in-launcher'))anchor=$('addons');
 // An address-bar icon moved into «معلومات الموقع» (owner 2026-12-12): its panel hangs from that button.
 if(anchor&&anchor.closest?.('#addressForm')&&anchor.id!=='address'&&!anchor.getClientRects().length&&$('secure')?.getClientRects().length)anchor=$('secure');
 const w=panel.offsetWidth||width||350;
 let rect=anchor?.getBoundingClientRect();if(!rect?.width)rect=null;
 const left=rect?(rect.left+rect.width/2<innerWidth/2?rect.left:rect.right-w):(locale==='ar'?innerWidth-w-12:12);
 panel.style.left=Math.max(8,Math.min(innerWidth-w-8,left))+'px';
 if(rect&&!anchor.closest('.navigation,#bookmarkBar')){
  const below=Math.max(8,Math.min(rect.bottom+CHROME_GAP,innerHeight-Math.min(panel.offsetHeight,160)-8));
  panel.style.top=below+'px';panel.style.maxHeight=Math.max(150,innerHeight-below-8)+'px';popupOrigin(panel,rect);return;
 }
 const top=chromePopoverTop(anchor);
 panel.style.top=top+'px';popupOrigin(panel,rect);
 // Always limited to the room: a list that fills in after opening scrolls instead of running off the window.
 panel.style.maxHeight=Math.max(160,innerHeight-top-8)+'px';
}
// Ad blocker and video skip: turning one on or off gives its icon the same short pop as the other toolbar toggles.
(()=>{
  const pop=button=>{const icon=button.querySelector('.ki');if(!icon||(typeof pref!=='undefined'&&pref.reducedMotion))return;
    icon.classList.remove('ki-anim-pop');void icon.getBoundingClientRect();icon.classList.add('ki-anim-pop');
    icon.addEventListener('animationend',()=>icon.classList.remove('ki-anim-pop'),{once:true})};
  for(const id of ['adblock','videoSkip']){const button=document.getElementById(id);if(!button)continue;
    let on=button.classList.contains('is-active');
    new MutationObserver(()=>{const now=button.classList.contains('is-active');if(now!==on){on=now;pop(button)}}).observe(button,{attributes:true,attributeFilter:['class']});}
})();
