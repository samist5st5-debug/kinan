'use strict';
// Where a native menu opened from a button should appear: under that button from its left edge (window coordinates;
// Chromium's UI direction is forced LTR, so the native menu always opens to the right of that point).
// Without a position Windows placed the account menu far from the button (sami, 2026-11-25).
function menuUnder(el){const r=el?.getBoundingClientRect?.();return r?{x:Math.round(r.left),y:Math.round(r.bottom+4)}:null}
/* KINAN shell UI, part of app.js: downloads, history, tab search, tab menu and main menu actions.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
// PDF editor (owner 2026-12-08): a finished PDF in Downloads gets «تحرير» while the editor and its Downloads switch are on.
function pdfEditable(d){return pref.pdfEditorEnabled!==false&&pref.pdfEditorDownloadsEdit!==false&&(/\.pdf$/i.test(String(d?.filename||d?.path||''))||d?.mime==='application/pdf')}
// Opens the editor: an empty editor tab, a file from Downloads ({download:id}) or the PDF a tab shows ({fromTab:id}).
function openPdfEditor(request={}){
  if(pref.pdfEditorEnabled===false)return Promise.resolve(false);
  return api.pdfEditorOpen(request).then(r=>{if(!r?.ok)notice(r?.error==='missing'?'pdfErrMissing':'pdfErrOpen');return !!r?.ok},()=>{notice('pdfErrOpen');return false});
}
$('pdfEditorToolbar').onclick=()=>void openPdfEditor();
$('pdfOpenEditor').onclick=()=>void openPdfEditor({fromTab:browser.activeId});
// UX audit 2026-12-11 (item 6): one empty state for the lists (history, downloads, bookmarks, sessions, notes, clipboard): an icon
// from kinan-icons, a title and one helper line, drawn with the price watch's empty card (.pw-empty) so it is the same everywhere.
function emptyStateHTML(icon,titleKey,hintKey){
 return '<div class="pw-empty" role="status"><span class="pw-empty-icon" aria-hidden="true">'+KinanIcons.svg(icon)+'</span><strong>'+esc(t(titleKey))+'</strong>'+(hintKey?'<p>'+esc(t(hintKey))+'</p>':'')+'</div>';
}
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeHistoryRowMenu()});

// UI audit B3: a page or address-bar menu built by main (electron/themed-menu.js) drawn here like the tab menu: the
// theme's colours, the reading direction, KINAN's submenus and its shortcut column. The picked row (or none, on Esc or a
// click elsewhere) goes back to main with api.themedMenuPick; the field it was opened on gets the keyboard back first.
// Windows test item 3 (owner 2026-12-11): a menu opened on a text field (the address) leaves the keyboard in the field, so
// its selection stays drawn and Copy/Cut act on it; the arrows step into the menu (app-events.js) and closing the menu
// puts the field's selection back as it was (themedFieldBack). check:ux-fixes winfix3.
let themedMenuField=null;
function themedFieldBack(back){
  const field=themedMenuField;themedMenuField=null;
  if(!back?.isConnected)return;
  back.focus({preventScroll:true});
  if(field&&field.el===back&&back.value===field.value&&typeof back.setSelectionRange==='function'){try{back.setSelectionRange(field.start,field.end,field.dir||'none')}catch{}}
}
let peekMenuMaskSeq=0;
function clearPeekMenuMask(seq){
  if(peekMenuMaskSeq!==Number(seq))return false;
  peekMenuMaskSeq=0;const root=$('quickPeek');root?.classList.remove('quick-peek-menu-expose');return true;
}
function applyPeekMenuMask(menu){
  const r=menu.peekRect,root=$('quickPeek');if(!root||root.hidden||!r||!['x','y','width','height'].every(k=>Number.isFinite(r[k])))return false;
  for(const [k,v] of Object.entries(r))root.style.setProperty('--peek-menu-'+k,v+'px');
  peekMenuMaskSeq=Number(menu.seq)||0;root.classList.add('quick-peek-menu-expose');return true;
}
function awaitPeekMenuPaint(seq){
  // overlay() queues the shared shell-under transition first; the mask must
  // have painted even when the overlay state was already raised.
  return new Promise(resolve=>queueMicrotask(()=>{
    const current=()=>{const el=$('tabContext'),root=$('quickPeek');return peekMenuMaskSeq===Number(seq)&&themedMenuSeq===Number(seq)&&!!el&&!el.hidden&&!!root&&!root.hidden};
    if(!current()){resolve('cancelled');return}
    if(typeof shellUnder!=='function'||typeof afterShellPaint!=='function'){resolve('unsupported');return}
    shellUnder(false);
    afterShellPaint(()=>{
      if(!current()){resolve('cancelled');return}
      const bg=getComputedStyle(document.body);
      // A native fallback is preferable to an opaque shell covering the video.
      resolve((bg.backgroundColor==='rgba(0, 0, 0, 0)'||bg.backgroundColor==='transparent')&&bg.backgroundImage==='none'?true:'unsupported');
    });
  }));
}
function showThemedContext(menu){
  if(!menu||!Array.isArray(menu.items)||!menu.items.length)return false;
  if(menu.peekRect&&!applyPeekMenuMask(menu))return false;
  const focus=!menu.peekRect&&document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null;
  hideMenu(true);closeTabContext(true);
  const field=focus&&focus.matches('input,textarea')&&typeof focus.selectionStart==='number'?focus:null;
  themedMenuField=field?{el:field,value:field.value,start:field.selectionStart,end:field.selectionEnd,dir:field.selectionDirection}:null;
  const rows=list=>list.map(item=>{
    if(item.sep)return '<div class="tab-menu-divider" role="separator"></div>';
    const label='<span dir="auto">'+esc(item.label)+'</span>';
    if(Array.isArray(item.submenu)&&item.submenu.length&&item.enabled!==false)return window.KINAN_SUBMENU.row(esc(item.label),rows(item.submenu));
    const check=typeof item.checked==='boolean';
    return '<button type="button" role="'+(check?'menuitemcheckbox':'menuitem')+'" data-themed-item="'+esc(item.id)+'"'+(check?' aria-checked="'+item.checked+'"':'')+(item.enabled===false?' disabled':'')+'>'+
      (check?'<span class="themed-menu-check" aria-hidden="true">'+(item.checked?KinanIcons.svg('check'):'')+'</span>':'')+label+
      (item.accel?'<kbd dir="ltr">'+esc(item.accel)+'</kbd>':'')+'</button>';
  }).join('');
  const el=$('tabContext');window.KINAN_SUBMENU.attach(el);el.innerHTML=rows(menu.items);el.classList.add('kx-themed-menu');el.toggleAttribute('data-peek-menu',!!menu.peekRect);
  // One label column (Windows feedback 2, item 4): in a list that has check rows, every row (a submenu's row too) gets
  // the check's place, empty when it has none, so no label starts or ends 24px off; the column is drawn by
  // .kx-themed-menu in ui/tab-management.css (labels on the reading side, shortcuts and arrows on the far side).
  for(const list of [el,...el.querySelectorAll('.kx-cascade-items')]){
    const own=[...list.children].map(n=>n.matches('.kx-cascade')?n.querySelector(':scope>.kx-cascade-trigger'):n).filter(n=>n?.matches('button'));
    if(own.some(b=>b.querySelector(':scope>.themed-menu-check')))for(const b of own)if(!b.querySelector(':scope>.themed-menu-check'))b.insertAdjacentHTML('afterbegin','<span class="themed-menu-check" aria-hidden="true"></span>');
  }
  el.hidden=false;
  themedMenuSeq=Number(menu.seq)||0;themedMenuFocus=focus;
  const box=menu.anchor&&['left','right','top','bottom'].every(k=>Number.isFinite(menu.anchor[k]))?menu.anchor:null;
  if(box){el.dataset.anchorOwner=menu.anchor.owner==='siteInfo'?'siteInfo':'';placeBeside(el,box)}
  else placeAtPointer(el,Number(menu.x)||0,Number(menu.y)||0);
  overlay(true);if(!field)el.querySelector('button:not([disabled])')?.focus({preventScroll:true,focusVisible:false});
  return menu.peekRect?awaitPeekMenuPaint(menu.seq):true;
}
// The chrome's live height (a group editor with no chip on screen, the notices).
function shellBottom(){
  const value=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-height'));
  return Number.isFinite(value)&&value>0?value:40;
}
// A context menu opens where the pointer is, as in Chrome and Windows, over the bars too: one corner on the pointer,
// growing toward the reading end (left in Arabic, right in English; beside the vertical list that is toward the page).
// It flips only to stay inside the window. The gap rule under the toolbar is for what toolbar buttons open, not for this.
function placeAtPointer(el,clientX,clientY){
  const w=el.offsetWidth||240,h=el.offsetHeight||300,rtl=document.documentElement.dir==='rtl';
  let left=rtl?clientX-w:clientX;
  if(left<8||left+w>window.innerWidth-8)left=rtl?clientX:clientX-w;
  // Taller than the room below and above (a long menu in a short window): it stays inside and keeps the pointer within it.
  const top=clientY+h<=window.innerHeight-8?clientY:clientY-h>=8?clientY-h:window.innerHeight-h-8;
  const x=Math.max(8,Math.min(Math.round(left),window.innerWidth-w-8)),y=Math.max(8,Math.min(Math.round(top),window.innerHeight-h-8));
  el.style.left=x+'px';el.style.top=y+'px';
  // It unfolds from the pointer's corner (top right in Arabic: it grows leftward; bottom when it opened above).
  el.style.transformOrigin=Math.max(0,Math.min(w,clientX-x))+'px '+Math.max(0,Math.min(h,clientY-y))+'px';
}
// A menu opened beside a box, as a submenu (the site information window's account row, owner 2026-12-14): against the
// box's left edge in Arabic and its right edge in English, its top on the row. With no room on that side it takes the
// other side; with room on neither it is held inside the window, over the box. With no room below the row's top its
// bottom goes on the row's bottom, and it is held inside the window from there.
function placeBeside(el,box){
  const w=el.offsetWidth||240,h=el.offsetHeight||300,rtl=document.documentElement.dir==='rtl',gap=4,W=window.innerWidth,H=window.innerHeight;
  const before=box.left-gap-w,after=box.right+gap,fitsBefore=before>=8,fitsAfter=after+w<=W-8;
  let left=rtl?(fitsBefore?before:fitsAfter?after:null):(fitsAfter?after:fitsBefore?before:null);
  if(left===null)left=rtl?8:W-w-8;
  let top=box.top+h<=H-8?box.top:box.bottom-h;
  const x=Math.max(8,Math.min(Math.round(left),W-w-8)),y=Math.max(8,Math.min(Math.round(top),H-h-8));
  el.style.left=x+'px';el.style.top=y+'px';
  el.style.transformOrigin=(x+w/2<(box.left+box.right)/2?w+'px ':'0px ')+Math.max(0,Math.min(h,box.top-y))+'px';
}
function saveResult(result){
  if(result?.status==='saved')notice('tabSaved');
  else if(result?.status==='failed')notice('tabSaveFailed');
  else if(result?.status==='unavailable')notice('tabSaveNotAvailable');
}
function saveCurrentPage(){
  const tab=current();
  if(!tab||!validURL(tab.url)){notice('tabSaveNotAvailable');return Promise.resolve(false)}
  return api.savePage(tab.id).then(result=>{saveResult(result);return result})
   .catch(()=>{notice('tabSaveFailed');return{status:'failed'}});
}
function printCurrentPage(){
  const tab=current();
  if(!tab||!validURL(tab.url)){notice('pageActionNeedsWebsite');return Promise.resolve(false)}
  overlay(false);
  return new Promise(resolve=>setTimeout(resolve,80)).then(()=>api.pagePrint())
   .then(ok=>{if(ok===false)notice('printCanceledOrUnavailable');return ok})
   .catch(()=>{notice('kxOperationFailed');return false});
}

function refreshOpenHistoryMenu(){
  const menu=$('menu');
  if(!menu||menu.hidden)return;
  if(menu.classList.contains('kx-menu'))popupMenu('main');
  else if(menu.querySelector('[data-menu-action^="open-history|"]'))popupMenu('history');
}
function popupMenu(type='main'){
  if(type==='main'||type==='history')browser.history=visibleVisits(browser.history,refreshOpenHistoryMenu);
  if(type==='main')return kex.openMenu();
  closeTabContext(true);
  let content='';
  if(type==='main'){
    content=menuSection('tabMenu',[['new','newTab'],['private','privateWindow']])+
    menuSection('libraryMenu',[['bookmarks','bookmarks'],['history','history'],['downloads','downloads']])+
    menuSection('toolsMenu',[['settings','settings'],['language','settingLanguage'],['widgets','widgetLibrary']])+
    menuSection('privacyMenu',[['extensions','extensions'],['vpn','vpn'],['passwords','passwords']]);
  }else if(type==='bookmarks'){
    const folders=[{id:null,name:t('bookmarkUnfiled')},...(browser.bookmarkFolders||[])];
    content='<h3>'+esc(t('bookmarks'))+'</h3>';
    for(const folder of folders){
      const entries=(browser.bookmarks||[]).map((b,i)=>({...b,index:i}))
        .filter(b=>(b.folderId||null)===folder.id).slice(0,80);
      if(!entries.length)continue;
      content+='<h4 class="bookmark-folder-heading">'+esc(folder.name)+'</h4>'+
        entries.map(b=>'<button data-menu-action="open-bookmark|'+b.index+("\">"+KinanIcons.svg("star-filled")+" ")+esc(localText(b.title,'siteFallback'))+'</button>').join('');
    }
    if(!(browser.bookmarks||[]).length)content+='<p class="bookmark-empty">'+esc(t('bookmarkEmpty'))+'</p>';
    content+=("<button data-menu-action=\"manage-bookmarks\">"+KinanIcons.svg("edit")+" ")+esc(t('bookmarkManager'))+'</button>'+
      ("<button data-menu-action=\"main\">"+KinanIcons.svg("back")+" ")+esc(t('menu'))+'</button>';
  }else if(type==='history'){
    content='<h3>'+esc(t('history'))+'</h3>'+browser.history.slice(0,35).map((h,i)=>'<button data-menu-action="open-history|'+i+("\">"+KinanIcons.svg("history")+" ")+esc(localText(h.title,'webPage'))+'</button>').join('')+'<button data-menu-action="clear-history">'+esc(t('clearHistory'))+("</button><button data-menu-action=\"main\">"+KinanIcons.svg("back")+" ")+esc(t('menu'))+'</button>';
  }else{
    content='<h3>'+esc(t('downloads'))+'</h3>'+browser.downloads.slice(0,30).map(d=>'<div class="download-row">'+esc(d.filename)+'</div>').join('')+'<button data-menu-action="open-downloads">'+esc(t('openDownloads'))+("</button><button data-menu-action=\"main\">"+KinanIcons.svg("back")+" ")+esc(t('menu'))+'</button>';
  }
  $('menu').innerHTML=content;$('menu').hidden=false;overlay(true);
}
function doAction(action){
  const destinationOpensPanel=['history','bookmarks','downloads','main','settings','language','widgets','wallpaper-settings','manage-bookmarks'].includes(action);
  hideMenu(destinationOpensPanel);
  if(action==='new')return api.newTab();
  if(action==='private')return api.private();
  if(action==='history')return historyManager();
  if(action==='downloads')return downloadManager();
  if(['bookmarks','main'].includes(action))return popupMenu(action);
  if(action==='settings')return settingsPanel();
  if(action==='language')return settingsPanel('language');
  if(action==='widgets')return library();
  if(action==='manage-bookmarks')return openBookmarksExplorer();
  if(action==='wallpaper')return $('wallInput').click();
  if(action==='wallpaper-settings')return wallpaperSettings();
  if(action.startsWith('open-bookmark|'))return api.newTab(browser.bookmarks[+action.split('|')[1]]?.url);
  if(action.startsWith('open-history|'))return api.newTab(browser.history[+action.split('|')[1]]?.url);
  if(action==='open-downloads')return downloadManager();
  if(action==='clear-history'||action==='clear-cache'||action==='clear-cookies'||action==='clear-all')return clearDataDialog(action.slice(6));
  notice(action==='extensions'?'extensionsUnavailable':action==='vpn'?'vpnUnavailable':'unavailable');
}

// Page zoom bubble (Chrome): Ctrl + wheel and the zoom shortcuts show the new level with - / + / reset for two seconds.
// The shell is lifted 'passively' meanwhile (the page keeps the wheel and the keyboard), like the tab hover card.
let zoomBubbleTimer=0,zoomBubbleLevel=1;
function armZoomBubble(){clearTimeout(zoomBubbleTimer);zoomBubbleTimer=setTimeout(hideZoomBubble,2200)}
function hideZoomBubble(){clearTimeout(zoomBubbleTimer);zoomBubbleTimer=0;const b=$('zoomBubble');if(b&&!b.hidden){b.hidden=true;overlay()}}
function showZoomBubble(level){
  if(!Number.isFinite(level))return;
  let b=$('zoomBubble');
  if(!b){
    b=document.createElement('div');b.id='zoomBubble';b.className='zoom-bubble';b.setAttribute('role','status');b.hidden=true;
    b.innerHTML='<button type="button" data-zoom-step="out" aria-label="'+esc(t('zoomBubbleOut'))+'" title="'+esc(t('zoomBubbleOut'))+'">'+KinanIcons.svg('minus')+'</button><output></output><button type="button" data-zoom-step="in" aria-label="'+esc(t('zoomBubbleIn'))+'" title="'+esc(t('zoomBubbleIn'))+'">'+KinanIcons.svg('plus')+'</button><button type="button" class="zoom-bubble-reset" data-zoom-step="reset">'+esc(t('zoomBubbleReset'))+'</button>';
    document.body.append(b);
    b.addEventListener('click',e=>{
      const a=e.target.closest('[data-zoom-step]');if(!a)return;
      // − / + step through main's Chrome levels (25%–500%, browser-zoom.js), as Ctrl + / − do.
      const step=a.dataset.zoomStep,asked=step==='reset'?api.pageZoom(1):api.pageZoomStep(step==='in'?1:-1);
      asked.then(ok=>{if(Number.isFinite(ok))showZoomBubble(ok)}).catch(()=>{});
    });
    b.addEventListener('pointerenter',()=>clearTimeout(zoomBubbleTimer));
    b.addEventListener('pointerleave',armZoomBubble);
  }
  zoomBubbleLevel=level;
  const wasHidden=b.hidden;zoomBubbleLabel(b,level,wasHidden);
  b.style.top=chromePopoverTop()+'px';
  b.hidden=false;if(wasHidden)overlay();
  armZoomBubble();
}
// The level rolls to its new value (KinanMotion.springValue); a bubble that opens shows it at once.
function zoomBubbleLabel(b,level,jump){
  const pct=Math.round(level*100);KinanMotion.springValue(b.querySelector('output'),pct,v=>Math.round(v)+'%',jump);
  b.querySelector('.zoom-bubble-reset').disabled=pct===100;
}
api.onPageZoomBubble?.(showZoomBubble);
// Every page shares one level (electron/browser-zoom.js): a change made anywhere else (another window, the menu row,
// Settings) keeps the bubble's next step and its open label on that level. The interface itself never zooms; Home,
// Settings and the bookmarks page are drawn here, so their content takes the level as CSS zoom (experience-v2.css).
function applyPageZoomLevel(level){document.documentElement.style.setProperty('--kinan-page-zoom',String(level))}
api.onPageZoom?.(level=>{if(!Number.isFinite(level))return;applyPageZoomLevel(level);zoomBubbleLevel=level;const b=$('zoomBubble');if(b&&!b.hidden)zoomBubbleLabel(b,level,false)});

// Selecting several tabs (Ctrl / Shift): the picked tabs are closed, grouped or moved together from their menu.
function stripTabIds(){return[...$('tabs').querySelectorAll('[data-activate]')].map(node=>+node.dataset.activate)}
function clearTabSelection(){if(!selectedTabs.size)return;selectedTabs.clear();selectionAnchor=null;lastTabPaintSignature=null;renderBrowser?.()}
function selectTabs(id,range){
  const order=stripTabIds(),from=selectionAnchor!=null&&order.includes(selectionAnchor)?selectionAnchor:browser.activeId;
  if(range){
    const a=order.indexOf(from),b=order.indexOf(id);
    if(a<0||b<0)return;
    selectedTabs=new Set(order.slice(Math.min(a,b),Math.max(a,b)+1));
  }else{
    if(!selectedTabs.size)selectedTabs.add(browser.activeId);
    if(selectedTabs.has(id))selectedTabs.delete(id);else selectedTabs.add(id);
    selectionAnchor=id;
  }
  if(range&&selectionAnchor==null)selectionAnchor=from;
  if(selectedTabs.size<2)selectedTabs.clear();
  lastTabPaintSignature=null;renderBrowser?.();
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&selectedTabs.size&&!hasOpenOverlay()){clearTabSelection()}});
// One call closes every picked tab (one Ctrl+Shift+T brings them all back); the selection is cleared first so the strip repaints once.
async function closeSelectedTabs(ids){selectedTabs.clear();selectionAnchor=null;lastTabPaintSignature=null;await api.closeTabs(browser.activeId,'selected',ids)}
// Ctrl+W: every picked tab when several are picked, otherwise the current tab.
function closeCurrentOrSelected(){
  const ids=selectedTabs.size>1?stripTabIds().filter(id=>selectedTabs.has(id)):[];
  if(ids.length>1)return closeSelectedTabs(ids).catch(()=>notice('tabActionError'));
  if(selectedTabs.size)clearTabSelection();
  return api.closeTab(browser.activeId);
}
