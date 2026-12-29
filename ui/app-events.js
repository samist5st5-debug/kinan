'use strict';
/* KINAN shell UI, part of app.js: click, drag and keyboard wiring for the shell.
   Classic script: shares one global scope with the other app*.js files and must load in the order listed in index.html. */
$('newtab').onclick=()=>api.newTab();
$('newtab').oncontextmenu=e=>{e.preventDefault();void api.accountMenu('new-tab',0,menuUnder($('newtab')))};
$('tabSearchButton').onclick=openTabOverflow;
// A strip past Chrome's minimum tab width scrolls with the mouse wheel, toward the later tabs in either direction.
$('tabs').addEventListener('wheel',e=>{
  const strip=e.currentTarget;if(!strip.classList.contains('is-scrolling'))return;
  e.preventDefault();
  const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY,sc=tabScroller();
  sc.scrollLeft+=getComputedStyle(sc).direction==='rtl'?-delta:delta;
},{passive:false});
// The strip's soft end edge follows its scrolling (markTabsEnd), and a tile that has finished growing or shrinking is measured again.
tabScroller().addEventListener('scroll',markTabsEnd,{passive:true});
$('tabs').addEventListener('transitionend',e=>{if(/^(width|max-width|flex-basis)$/.test(e.propertyName)&&e.target.classList?.contains('tab'))fitTabsWidth()});
$('tabOverflowMenu').onkeydown=e=>{
  const rows=tabOverflowRows(),i=rows.findIndex(r=>r.classList.contains('is-active'));
  const inField=e.target.id==='tabSearchInput';
  const go=n=>{e.preventDefault();if(rows.length)setActiveRow(rows[(n+rows.length)%rows.length],true)};
  if(e.key==='Escape'){closeTabOverflow();$('tabSearchButton').focus()}
  else if(e.key==='Enter'&&inField){e.preventDefault();rows[i>=0?i:0]?.click()}
  else if(inField&&['Home','End'].includes(e.key))return;
  else if(e.key==='ArrowDown')go(i+1);else if(e.key==='ArrowUp')go(i<0?-1:i-1);
  else if(e.key==='Home')go(0);else if(e.key==='End')go(rows.length-1);
  // Typing on a listed tab goes on in the search field.
  else if(!inField&&e.key.length===1&&!e.ctrlKey&&!e.altKey&&!e.metaKey)$('tabSearchInput').focus();
};
// The pointer moves the active row (pointermove: a list scrolled by the arrows under a resting pointer keeps its row).
$('tabOverflowMenu').addEventListener('pointermove',e=>{const row=e.target.closest?.('[data-overflow-tab],[data-overflow-closed],[data-saved-group-open]');if(row&&!row.classList.contains('is-pointer'))setActiveRow(row,false,true)});
// A pointer preview expires on exit. Arrow navigation owns its cursor until the pointer moves again.
$('tabOverflowMenu').addEventListener('pointerout',e=>{
  const row=e.target.closest?.('.is-active.is-pointer');
  if(row&&!row.contains(e.relatedTarget))setActiveRow(null,false);
});
$('tabOverflowMenu').onclick=e=>{const savedOpen=e.target.closest('[data-saved-group-open]'),savedDelete=e.target.closest('[data-saved-group-delete]');
  if(savedOpen){closeTabOverflow();api.sessionOpen(savedOpen.dataset.savedGroupOpen).then(ok=>{if(!ok)notice('tabActionError')}).catch(()=>notice('tabActionError'));return}
  if(savedDelete){api.sessionDelete(savedDelete.dataset.savedGroupDelete).then(ok=>{if(ok)savedDelete.closest('.tab-saved-group')?.remove();else notice('tabActionError')}).catch(()=>notice('tabActionError'));return}
  const closed=e.target.closest('[data-overflow-closed]');if(closed){closeTabOverflow();api.restoreTab(Number(closed.dataset.overflowClosed)).catch(()=>notice('tabActionError'));return}
  const button=e.target.closest('[data-overflow-tab]');if(button){closeTabOverflow();api.activate(Number(button.dataset.overflowTab))}};
$('windowClose').onclick=()=>api.windowClose();
$('windowMinimize').onclick=()=>api.windowMinimize();
$('windowMaximize').onclick=()=>api.windowToggleMaximize();
// A window snapped to a zone (app-snap-layouts.js) shows the restore button too: it goes back to its size before the snap.
const windowSizeState={maximized:false,snapped:false};
function paintMaximizeButton(){
 const restore=windowSizeState.maximized||windowSizeState.snapped;
 $('windowMaximize').title=t(restore?'windowRestore':'windowMaximize');
 $('windowMaximize').setAttribute('aria-label',$('windowMaximize').title);
 $('windowMaximize').classList.toggle('is-maximized',restore);$('windowMaximize').innerHTML=KinanIcons.svg(restore?'win-restore':'win-max');
}
api.onWindowMaximized?.(value=>{windowSizeState.maximized=!!value;paintMaximizeButton()});
api.onWindowSnapped?.(value=>{windowSizeState.snapped=!!value;paintMaximizeButton()});
$('back').onclick=()=>api.back();$('forward').onclick=()=>api.forward();$('reload').onclick=()=>{KinanIcons.play($('reload'),'spin');api.reload()};$('stopLoading').onclick=()=>api.stopLoading();
$('home').onclick=()=>api.home();
// Icons answer the action (Sami, review 5): a toggle or panel button pops its icon, a delete button pops its bin.
// Reload spins in its own handler, the star pops when the page is saved and the downloads arrow drops on a new
// download (syncDownloadButton). The motion starts after the click's own handlers, so a button that redraws its
// icon animates the new one. KinanIcons.play skips it under reduced motion.
{ // block scope: no new top-level name
const ICON_MOTIONS={'sticky-note':'pop','split-view':'pop',sidebar:'pop',extensions:'pop',bell:'pop',trash:'pop'};
document.addEventListener('click',e=>{
  const button=e.target.closest?.('button,[role="menuitem"]');if(!button||button.disabled)return;
  // Every icon-row button (.k-ib) answers a press with the same pop.
  const name=Object.keys(ICON_MOTIONS).find(key=>button.querySelector('svg.ki-'+key));if(!name&&!button.classList.contains('k-ib'))return;
  requestAnimationFrame(()=>{if(button.isConnected)KinanIcons.play(button,ICON_MOTIONS[name]||'pop')});
});
}
// One Hark card for the whole window: the toolbar icon, the Home button and Ctrl+Shift+H all toggle it.
{const harkButtons=[$('harkToggle'),$('harkHome')].filter(Boolean);
 if(harkButtons.length){
  const paint=open=>{for(const button of harkButtons){button.setAttribute('aria-pressed',String(!!open));button.classList.toggle('active',!!open)}};
  for(const button of harkButtons)button.onclick=()=>api.harkToggle().then(paint).catch(()=>{});
  api.onHarkState(paint);
  api.harkState().then(paint).catch(()=>{});
 }}
// On Home the shell is opaque, so while a panel is open it gets a hole where the Hark card sits and the
// card shows through (it is under the shell then, so the panel stays above it).
function applyHarkHole(rect){
  document.documentElement.classList.toggle('hark-hole',!!rect);
  for(const id of ['homeView','settingsView','bookmarkExplorerView']){
    const view=$(id);if(!view)continue;
    if(!rect||view.hidden||getComputedStyle(view).display==='none'){view.style.clipPath='';continue}
    const k=innerWidth/rect.contentWidth,box=view.getBoundingClientRect();
    const x=rect.x*k-box.x,y=rect.y*k-box.y,w=rect.width*k,h=rect.height*k;
    view.style.clipPath='path(evenodd,"M0 0H'+box.width+'V'+box.height+'H0Z M'+x+' '+y+'h'+w+'v'+h+'h'+(-w)+'Z")';
  }
}
// The frame around a website (electron/view-layout.js syncPageFrame): the shell is transparent over the page, so it paints
// the bars' wash around each page rectangle with a rounded hole of the page's own radius. Without it the gap and the
// cut-off corners showed the window background (near white). Each frame reaches a little under the bars (they are drawn
// above it with the same fixed wash, so nothing shows) and, in a split, only half way into the gap between the panes.
const PAGE_FRAME_REACH=16;
function applyPageFrame(frame){
  const panes=frame&&Array.isArray(frame.panes)?frame.panes.slice(0,2):[];
  const k=frame&&frame.contentWidth>0?innerWidth/frame.contentWidth:1,r=Math.max(0,(+frame?.radius||0)*k),half=Math.max(0,(+frame?.split||0)*k/2);
  let boxes=[...document.querySelectorAll('body>.kx-page-frame')];
  while(boxes.length<panes.length){const el=document.createElement('div');el.className='kx-page-frame';el.setAttribute('aria-hidden','true');document.body.prepend(el);boxes=[...document.querySelectorAll('body>.kx-page-frame')]}
  boxes.forEach((el,i)=>{
    const pane=panes[i];el.hidden=!pane;if(!pane)return;
    const x=pane.x*k,y=pane.y*k,w=pane.width*k,h=pane.height*k;
    const others=panes.filter(o=>o!==pane),near=side=>others.some(o=>side==='l'?Math.abs((o.x+o.width)*k-x)<=half*2+2:Math.abs(o.x*k-(x+w))<=half*2+2);
    const t=PAGE_FRAME_REACH,b=PAGE_FRAME_REACH,l=near('l')?half:PAGE_FRAME_REACH,rr=near('r')?half:PAGE_FRAME_REACH;
    // The hole's corners curve two pixels wider than the page's own curve (ri: the arc sits further in). Chromium cuts
    // the page's corner with its own anti-aliasing, the frame cut the same curve with CSS anti-aliasing, and where both were part-clear the window's
    // background (near white) showed through both: a light dot at each rounded corner (owner 2026-12-09, clearest at
    // 125/150%). Under the page the wider curve is never seen; it only makes the frame solid under the page's soft edge.
    // scripts/page-corner-seal-runtime.js. Do not set it back to r.
    // Owner 2026-12-12: while a popup has the shell above the page, the page is square (view-layout.js, frame.square)
    // and this frame, then above it, IS the visible corner: exactly the page's radius r.
    const ri=r>0?(frame?.square?r:r+2):0;
    // Chromium quantizes CSS border widths to physical pixels. At fractional
    // scale the 16px reach may actually be 15.3846px; using the nominal reach
    // displaced the transparent hole and increased its effective radius when
    // the shell rose above the native page. Use the painted border dimensions
    // for the outer box AND corner radii so its inner curve exactly follows
    // the stable native bounds. The original r/r+2 and popup workaround remain.
    el.style.borderWidth=t+'px '+rr+'px '+b+'px '+l+'px';
    const cs=getComputedStyle(el),pt=parseFloat(cs.borderTopWidth)||0,pr=parseFloat(cs.borderRightWidth)||0,pb=parseFloat(cs.borderBottomWidth)||0,pl=parseFloat(cs.borderLeftWidth)||0;
    Object.assign(el.style,{left:(x-pl)+'px',top:(y-pt)+'px',width:(w+pl+pr)+'px',height:(h+pt+pb)+'px',
      borderTopLeftRadius:(ri+pl)+'px '+(ri+pt)+'px',borderTopRightRadius:(ri+pr)+'px '+(ri+pt)+'px',borderBottomRightRadius:(ri+pr)+'px '+(ri+pb)+'px',borderBottomLeftRadius:(ri+pl)+'px '+(ri+pb)+'px'});
  });
  document.documentElement.classList.toggle('page-framed',panes.length>0);
  if(!panes.length&&document.body.classList.contains('kx-sidebar-ghost'))setSidebarPeek(false); // not over a website any more
  // The revealed «عند المرور» sidebar draws the page's rounded top corner beside it (bug 11, zen-sheet.css): the same radius.
  document.documentElement.style.setProperty('--page-frame-r',r+'px');
}
api.onPageFrame?.(applyPageFrame);
api.onHarkHole?.(applyHarkHole);$('mainmenu').onclick=()=>{$('menu').hidden?popupMenu('main'):hideMenu()};
$('addressForm').onsubmit=e=>{
  e.preventDefault();
  if($('address').readOnly)return; // a popup's address only shows where it is
  // A highlighted suggestion wins over the typed text (switch to the tab, or open that address).
  const picked=addressSuggestions[addressSuggestIndex];closeAddressSuggest();
  if(picked){openAddressSuggestion(picked);return}
  // Enter on a PDF editor tab's own file name keeps the editor (and its changes) as it is.
  if(current()?.pdfEditor&&addressTarget()===tabAddress(current())){$('address').blur();return}
  navigate(addressTarget());
  // The page takes the keyboard, and the shell goes back under it so the first click reaches the site.
  $('address').blur();
};
$('quickSearch').onsubmit=e=>{e.preventDefault();closeHomeSuggest();void navigateHomeSearch($('query').value)};
$('bookmark').onclick=()=>quickBookmarkDialog();
$('addons').onclick=()=>addonTools().length?openAddonsLauncher():kex.openSettings('extensions');

$('splitToolbar').onclick=()=>void toggleSplitView();
// Home in one pane of a split: a click there makes the Home tab the active one, as a click into a page pane does.
$('homeView').addEventListener('pointerdown',()=>{const sides=document.body.dataset.splitHome&&splitSides(),id=sides?.[document.body.dataset.splitHome];if(id!=null&&id!==browser.activeId)api.activate(id)},true);
$('privateToolbar').onclick=()=>api.private();

$('vpn').onclick=()=>toggleWarpToolbar();
$('downloadsToolbar').onclick=()=>openDownloadsPopover();
$('historyToolbar').onclick=()=>historyManager();
$('bookmarksToolbar').onclick=()=>openBookmarksExplorer();
$('settingsToolbar').onclick=()=>kex.openSettings();
$('toolbarMore').onclick=openToolbarMore;
$('toolbarMoreMenu').onclick=e=>{
  const action=e.target.closest('[data-toolbar-overflow]');if(!action)return;
  const id=action.dataset.toolbarOverflow,node=toolbarNodes()[id]||(['forward','reload'].includes(id)?$(id):null);closeToolbarMore();node?.click();
};
function setAdBlockEnabled(next){
  return api.adblockSetEnabled(next).then(ok=>{
    if(!ok){notice('kxOperationFailed');return false}
    browser.adBlockEnabled=next;syncAdBlockButton();notice(next?'adBlockEnabledNotice':'adBlockDisabledNotice');
    refresh();return true;
  }).catch(()=>{notice('kxOperationFailed');return false});
}
$('adblock').onclick=()=>void openBlockReport();
$('bookmarkBar').onclick=e=>{
  const manage=e.target.closest('[data-bookmark-manage]');
  if(manage){openBookmarksExplorer();return}
  const folder=e.target.closest('[data-bookmark-folder]');
  const menu=$('bookmarkBarMenu');
  if(folder){
    const same=!menu?.hidden&&menu.dataset.folder===folder.dataset.bookmarkFolder;
    if(same){closeBookmarkBarMenu();return}
    if(menu){menu.dataset.folder=folder.dataset.bookmarkFolder;delete menu.dataset.more}
    openBookmarkBarMenu(bookmarkFolderMenu(folder.dataset.bookmarkFolder),folder);return;
  }
  const menuFolder=e.target.closest('[data-bookmark-menu-folder]');
  if(menuFolder){
    if(menu){menu.dataset.folder=menuFolder.dataset.bookmarkMenuFolder;delete menu.dataset.more}
    openBookmarkBarMenu(bookmarkFolderMenu(menuFolder.dataset.bookmarkMenuFolder),menuFolder);return;
  }
  const more=e.target.closest('[data-bookmark-more]');
  if(more){
    const hidden=[...$('bookmarkBar').querySelectorAll('.bookmark-bar-entry[hidden]')];
    const content=hidden.map(entry=>{
      const folderButton=entry.querySelector('[data-bookmark-folder]');
      if(folderButton)return '<button type="button" data-bookmark-menu-folder="'+esc(folderButton.dataset.bookmarkFolder)+("\"><span aria-hidden=\"true\">"+KinanIcons.svg("folder")+"</span><span>")+esc(folderButton.title)+'</span></button>';
      const linkButton=entry.querySelector('[data-bookmark-url]');
      return linkButton?'<button type="button" data-bookmark-menu-url="'+esc(linkButton.dataset.bookmarkUrl)+("\"><span aria-hidden=\"true\">"+KinanIcons.svg("star-filled")+"</span><span>")+esc(linkButton.title.split('\n')[0])+'</span></button>':'';
    }).join('');
    const same=!menu?.hidden&&menu.dataset.more==='true';
    if(same){closeBookmarkBarMenu();return}
    if(menu){menu.dataset.more='true';delete menu.dataset.folder}
    openBookmarkBarMenu(content||'<p class="bookmark-menu-empty">'+esc(t('bookmarkFolderEmpty'))+'</p>',more);return;
  }
  const menuItem=e.target.closest('[data-bookmark-menu-url]');
  if(menuItem){closeBookmarkBarMenu();navigate(menuItem.dataset.bookmarkMenuUrl);return}
  const item=e.target.closest('[data-bookmark-url]');
  if(item)navigate(item.dataset.bookmarkUrl);
};
$('bookmarkBar').addEventListener('auxclick',e=>{
  if(e.button!==1)return;
  const button=e.target.closest('[data-bookmark-url]');
  if(button){e.preventDefault();api.newTab(button.dataset.bookmarkUrl)}
  const menuItem=e.target.closest('[data-bookmark-menu-url]');
  if(menuItem){e.preventDefault();api.newTab(menuItem.dataset.bookmarkMenuUrl)}
});
$('wallInput').onchange=e=>{
  const file=e.target.files?.[0];e.target.value='';
  if(!file||!/^image\/(png|jpeg|webp)$/.test(file.type))return;
  const reader=new FileReader();reader.onerror=()=>notice('wallSaveError');
  reader.onload=()=>{const img=new Image();img.onerror=()=>notice('wallSaveError');img.onload=()=>{
    try{
      const c=document.createElement('canvas'),scale=Math.min(1,2560/img.width,1600/img.height);
      c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      let quality=.82,data=c.toDataURL('image/jpeg',quality);
      while(data.length>2200000&&quality>.4){quality-=.1;data=c.toDataURL('image/jpeg',quality)}
      if(data.length>2200000)throw Error('Wallpaper too large');
      localStorage.setItem('kinan-wallpaper-v1',data);
      window.KINAN_HOME_APPEARANCE.setImage(data);pref.wallpaper.mode='image';leaveHomeColour();save();applyWallpaper();
      if(activeModal==='kinan-customize')kex.openCustomize('background');
    }catch{notice('wallSaveError')}
  };img.src=reader.result};reader.readAsDataURL(file);
};
try{window.KINAN_HOME_APPEARANCE.setImage(localStorage.getItem('kinan-wallpaper-v1'))}catch{}
$('tabs').addEventListener('error',e=>{
  if(!e.target.matches?.('.tab-favicon,.site-favicon'))return;
  // In a tab's lead slot only the broken icon is replaced: the sound pip and the speaker beside it stay.
  if(e.target.closest('.tab-mark')){e.target.outerHTML=KinanIcons.svg("globe");return}
  const symbol=e.target.closest('.tab-symbol,.site-acc-icon');if(symbol)symbol.innerHTML=(KinanIcons.svg("globe"));
},true);
// Middle-click closes a tab, like Chrome (the press is cancelled so Windows does not start auto-scroll).
$('tabs').addEventListener('mousedown',e=>{if(e.button===1&&e.target.closest('[data-activate]'))e.preventDefault()});
$('tabs').addEventListener('auxclick',e=>{if(e.button!==1||e.target.closest('[data-add-account],[data-end-split]'))return;const tab=e.target.closest('[data-activate]');if(!tab)return;e.preventDefault();(e.target.closest('.site-acc-cell')?.querySelector('[data-close-member]')||tab.querySelector('[data-close]'))?.click()});
$('tabs').onclick=e=>{
  const toggle=e.target.closest('[data-group-toggle]');
  if(toggle){
    const group=browser.groups?.find(g=>g.id===toggle.dataset.groupToggle);
    if(group)api.updateGroup(group.id,{collapsed:!group.collapsed}).catch(()=>notice('tabActionError'));
    return;
  }
  const edit=e.target.closest('[data-group-edit]');
  if(edit){groupEditor(edit.dataset.groupEdit);return}
  // «End split view» on a split tab: both pages become ordinary tabs again.
  if(e.target.closest('[data-end-split]')){closeTabContext();api.splitView('close').then(()=>notice('noticeSplitClosed')).catch(()=>notice('kxOperationFailed'));return}
  // The mini tabs of an open site tab: show an account, close it, or separate it into a tab of its own.
  // The click guard (KINAN_CLOSE_GUARD, app-toolbar.js): a × that has only just appeared ignores a pointer click.
  const memberCloser=e.target.closest('[data-close-member]');if(memberCloser){if(window.KINAN_CLOSE_GUARD?.blocks(e))return;closeTabContext();return api.closeTab(+memberCloser.dataset.closeMember)}
  const detacher=e.target.closest('[data-detach-member]');if(detacher){closeTabContext();api.accountDetach(+detacher.dataset.detachMember).then(ok=>{if(!ok)notice('kxOperationFailed')}).catch(()=>notice('kxOperationFailed'));return}
  const memberButton=e.target.closest('[data-activate-member]');if(memberButton){closeTabContext();api.activate(+memberButton.dataset.activateMember);return}
  const addButton=e.target.closest('[data-add-account]');if(addButton){const at=menuUnder(addButton);closeTabContext();void api.accountMenu('add-account',+addButton.dataset.addAccount,at);return}
  const audio=e.target.closest('[data-tab-audio]');if(audio){if(audio.classList.contains('tab-sound')&&window.KINAN_CLOSE_GUARD?.soundBlocks(e))return;return api.muteTab(+audio.dataset.tabAudio,audio.dataset.muted!=='true')}
  const closer=e.target.closest('[data-close]');if(closer){if(window.KINAN_CLOSE_GUARD?.blocks(e))return;return api.closeTab(+closer.dataset.close)}
  const tab=e.target.closest('[data-activate]');
  if(tab){
    closeTabContext();
    const id=+tab.dataset.activate;
    // Ctrl + click adds or removes one tab; Shift + click picks the run from the last picked tab, like Explorer.
    if(e.ctrlKey||e.metaKey||e.shiftKey){selectTabs(id,e.shiftKey&&!(e.ctrlKey||e.metaKey));return}
    if(selectedTabs.size)clearTabSelection();
    if(id!==browser.activeId)window.KINAN_CLOSE_GUARD?.arm();
    api.activate(id);
  }
};
document.addEventListener('contextmenu',e=>{
  // Any empty spot of the strip or the rail (not a tile, button, field or window button) opens the tab strip's menu; drag regions reach the same menu through the window's system-context-menu.
  if(e.target.closest('.tabstrip')&&!e.target.closest('#tabs,button,input,.window-controls')){e.preventDefault();showTabStripContext(e.clientX,e.clientY);return}
  if(e.target.closest('#tabs,#tabContext,#kxSubmenu,#menu,.kx-menu'))return;
  const editable=e.target.closest('input,textarea,[contenteditable="true"]');
  let selected=false;
  if(editable&&'selectionStart' in editable)selected=editable.selectionStart!==editable.selectionEnd;
  else selected=!!String(window.getSelection()?.toString()||'').trim();
  if(!editable&&!selected)return;
  e.preventDefault();
  // UX audit 2026-12-11 (item 10): the menu opens at the event's point (the OS cursor is not where a keyboard or synthetic
  // right-click is), and the address field adds «لصق والانتقال».
  api.showUiContextMenu({editable:!!editable,selection:selected,address:editable?.id==='address'&&!editable.readOnly,x:e.clientX,y:e.clientY}).catch(()=>{});
});
$('tabs').addEventListener('contextmenu',e=>{
  const accountButton=e.target.closest('.site-acc-cell')?.querySelector('[data-activate-member]');if(accountButton){e.preventDefault();const id=+accountButton.dataset.activateMember;if(accountButton.closest('.split-group'))showTabContext(id,e.clientX,e.clientY);else void api.accountMenu('group-item',id,menuUnder(accountButton));return}
  const group=e.target.closest('[data-group-id]');if(group){e.preventDefault();groupEditor(group.dataset.groupId);return}
  const tab=e.target.closest('[data-activate]');
  if(!tab){if(!e.target.closest('button,input')){e.preventDefault();showTabStripContext(e.clientX,e.clientY)}return}
  e.preventDefault();showTabContext(+tab.dataset.activate,e.clientX,e.clientY);
});
$('tabs').addEventListener('dragstart',e=>{
  const tab=e.target.closest('[data-activate]');
  if(!tab||e.target.closest('button')){e.preventDefault();return}
  draggingTabId=+tab.dataset.activate;
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('text/plain','kinan-tab:'+draggingTabId);
  // Dropping a tab on the spatial canvas adds it as a card there (ui/canvas.js reads this type).
  try{const dragged=browser.tabs.find(t=>t.id===draggingTabId);if(dragged)e.dataTransfer.setData('text/x-kinan-tab',JSON.stringify({url:dragged.url,title:dragged.title||''}))}catch{}
  // Without this the ghost is pinned to the tab's top-left corner and jumps away from the pointer.
  // Anchoring it where the tab was actually grabbed makes it sit under the cursor the whole drag.
  try{const rect=tab.getBoundingClientRect();e.dataTransfer.setDragImage(tab,e.clientX-rect.left,e.clientY-rect.top)}catch{}
  closeTabContext();hideTabPreview();
  tab.classList.add('tab-being-dragged');document.body.classList.add('kinan-dragging');
  // The pinned place appears while an unpinned tab is dragged; a pinned tab can be dropped anywhere else to unpin it.
  document.body.classList.toggle('kinan-drag-unpinned',!browser.tabs.find(t=>t.id===draggingTabId)?.pinned);
});
// Dropping a tab. The slot comes from where the pointer is among the tiles, not from the element under it, so a gap between two
// tiles, the strip's end, empty room, the pinned block and the rail all give the same exact answer: {pin, target, after}.
// One marker (#tabDropMark) shows it: a bar between the two tiles (a vertical one in the strip and among pinned tiles, a horizontal one in the list).
function tabDropMark(){let m=$('tabDropMark');if(!m){m=document.createElement('div');m.id='tabDropMark';m.className='tab-drop-mark';m.hidden=true;document.body.append(m)}return m}
function hideTabDropMark(){const m=$('tabDropMark');if(m&&!m.hidden)m.hidden=true}
function dropSlot(e){
  const tabs=$('tabs'),dragged=browser.tabs.find(t=>t.id===draggingTabId);if(!dragged)return null;
  const vertical=tabs.getAttribute('aria-orientation')==='vertical',shell=tabsShell(),x=e.clientX,y=e.clientY;
  const pinsShown=shell.pins.offsetParent!==null,pb=shell.pins.getBoundingClientRect(),sb=shell.scroll.getBoundingClientRect();
  const rtl=getComputedStyle(shell.scroll).direction==='rtl',inside=(r,pad)=>x>=r.left-pad&&x<=r.right+pad&&y>=r.top-pad&&y<=r.bottom+pad;
  // The pinned block is where the pointer is over it, or before the scrolling part along the strip's axis.
  const before=vertical?y<sb.top:(rtl?x>sb.right:x<sb.left);
  const pin=pinsShown&&(inside(pb,6)||before)&&!(vertical&&y>sb.top);
  const pool=[...(pin?shell.pins:shell.scroll).querySelectorAll('.tab[data-activate]')].filter(n=>n.dataset.activate!==String(draggingTabId));
  if(!pool.length)return{pin,target:null,after:false,node:null};
  const dist=r=>{const dx=x<r.left?r.left-x:x>r.right?x-r.right:0,dy=y<r.top?r.top-y:y>r.bottom?y-r.bottom:0;return(vertical&&!pin)?dy*1000+dx:dx*1000+dy};
  let node=null,best=Infinity;for(const n of pool){const d=dist(n.getBoundingClientRect());if(d<best){best=d;node=n}}
  const r=node.getBoundingClientRect(),listRows=vertical&&!pin;
  let after=listRows?y>r.top+r.height/2:(pin&&getComputedStyle(shell.pins).direction==='rtl'||!pin&&rtl)?x<r.left+r.width/2:x>r.left+r.width/2;
  const target=browser.tabs.find(t=>t.id===Number(node.dataset.activate));if(!target)return null;
  // Next to another tab group the tab lands on that group's outer edge (the main process does the same): mark that edge.
  let edge=node;
  if(!pin&&target.groupId&&dragged.groupId!==target.groupId){const members=pool.filter(n=>browser.tabs.some(t=>t.id===Number(n.dataset.activate)&&t.groupId===target.groupId));edge=after?members.at(-1)||node:members[0]||node}
  return{pin,target:target.id,after,node:edge};
}
function showTabDropMark(slot){
  const m=tabDropMark();if(!slot?.node){m.hidden=true;return}
  const r=slot.node.getBoundingClientRect(),vertical=$('tabs').getAttribute('aria-orientation')==='vertical',rows=vertical&&!slot.pin,rtl=document.documentElement.dir==='rtl',T=3,gap=rows?4:4;
  let left,top,w,h;
  if(rows){left=r.left;w=r.width;h=T;top=(slot.after?r.bottom+gap:r.top-gap)-T/2}
  else{w=T;h=r.height;top=r.top;const endSide=(slot.after!==rtl);left=(endSide?r.right+gap:r.left-gap)-T/2}
  m.hidden=false;m.style.cssText='left:'+Math.round(left)+'px;top:'+Math.round(top)+'px;width:'+Math.round(w)+'px;height:'+Math.round(h)+'px';
}
// While a tab is dragged, hovering near the strip's edge scrolls it (dragover repeats while the pointer rests), like Chrome.
function dragEdgeScroll(e){
  const tabs=tabScroller(),r=tabs.getBoundingClientRect(),vertical=!!tabs.closest('#verticalTabs'),EDGE=28,STEP=22;
  const p=vertical?e.clientY:e.clientX,a=vertical?r.top:r.left,b=vertical?r.bottom:r.right,d=p<a+EDGE?-STEP:p>b-EDGE?STEP:0;
  if(!d)return;
  if(vertical)tabs.scrollTop+=d;else if($('tabs').classList.contains('is-scrolling'))tabs.scrollLeft+=d;
}
const overTabStrip=e=>draggingTabId!==null&&!!e.target.closest?.('#browserChrome .tabstrip,#verticalTabs');
document.addEventListener('dragover',e=>{
  if(!overTabStrip(e))return;
  dragEdgeScroll(e);
  if(e.target.closest('[data-group-id]')){e.preventDefault();e.dataTransfer.dropEffect='move';hideTabDropMark();return}
  const slot=dropSlot(e);
  // A pinned tab dropped on an empty pinned block, or an unpinned one on the empty pin place, is still a valid drop.
  if(!slot||(slot.target===null&&!slot.pin&&!browser.tabs.find(t=>t.id===draggingTabId)?.pinned)){hideTabDropMark();return}
  e.preventDefault();e.dataTransfer.dropEffect='move';showTabDropMark(slot);
});
document.addEventListener('drop',e=>{
  if(!overTabStrip(e))return;
  const group=e.target.closest('[data-group-id]');if(group){e.preventDefault();const id=draggingTabId,ids=selectedTabs.has(id)?stripTabIds().filter(x=>selectedTabs.has(x)):[id];draggingTabId=null;hideTabDropMark();ids.reduce((chain,x)=>chain.then(()=>api.groupTab(x,group.dataset.groupId)),Promise.resolve()).finally(()=>{clearTabSelection();lastTabPaintSignature=null;renderBrowser()});return}
  const dragged=browser.tabs.find(t=>t.id===draggingTabId),slot=dropSlot(e);
  if(!dragged||!slot)return;
  e.preventDefault();
  const moved=dragged.id;draggingTabId=null;hideTabDropMark();
  document.querySelectorAll('.tab-being-dragged').forEach(x=>x.classList.remove('tab-being-dragged'));document.body.classList.remove('kinan-drag-unpinned');
  const fail=()=>notice('tabActionError'),place=()=>slot.target!==null&&slot.target!==moved?api.reorderTab(moved,slot.target,slot.after):null;
  if(!!dragged.pinned!==slot.pin)api.pinTab(moved,slot.pin).then(place).catch(fail);else if(slot.target!==null)Promise.resolve(place()).catch(fail);
});
$('tabs').addEventListener('dragend',()=>{
  draggingTabId=null;hideTabDropMark();document.body.classList.remove('kinan-dragging','kinan-drag-unpinned');
  document.querySelectorAll('.tab-drag-before,.tab-drag-after,.tab-being-dragged').forEach(x=>x.classList.remove('tab-drag-before','tab-drag-after','tab-being-dragged'));
  lastTabPaintSignature=null;renderBrowser();overlay();
});
// A themed menu opened on a text field (showThemedContext): the field keeps the keyboard, so the arrows step into the
// menu and Esc closes the menu alone (the address field's own Esc would end editing and put the page's address back).
document.addEventListener('keydown',e=>{
  const menu=$('tabContext'),field=themedMenuField?.el;
  if(menu.hidden||!menu.classList.contains('kx-themed-menu')||!field||document.activeElement!==field)return;
  if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeTabContext();return}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();e.stopImmediatePropagation();
    const rows=[...menu.querySelectorAll(':scope>button:not([disabled]),:scope>.kx-cascade>.kx-cascade-trigger')];
    (e.key==='ArrowDown'?rows[0]:rows.at(-1))?.focus({preventScroll:true});
  }
},true);
$('tabContext').onclick=e=>{
  const themed=e.target.closest('[data-themed-item]');
  if(themed){if(themed.disabled)return;const seq=themedMenuSeq,back=themedMenuFocus,owner=$('tabContext').dataset.anchorOwner;themedMenuSeq=0;themedMenuFocus=null;closeTabContext();
    // A pick in the account menu of the site information window closes that window too (owner 2026-12-14).
    if(owner==='siteInfo')closeSiteInfo();
    themedFieldBack(back);void api.themedMenuPick(seq,themed.dataset.themedItem).catch(()=>{});return}
  const strip=e.target.closest('[data-strip-command]')?.dataset.stripCommand;
  if(strip){closeTabContext();if(strip==='newTab'||strip==='restoreTab')void runCommand(strip);else receiveCommand(strip);return}
  const action=e.target.closest('[data-tab-action]')?.dataset.tabAction;
  if(action)tabContextAction(action);
};
$('tabs').addEventListener('keydown',e=>{
  if(e.target.closest('[data-activate-member],[data-add-account],[data-close-member],[data-detach-member],[data-end-split]'))return;
  const tab=e.target.closest('[data-activate]');if(!tab)return;
  if(['Enter',' '].includes(e.key)){e.preventDefault();api.activate(+tab.dataset.activate)}
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();
    const direction=(e.key==='ArrowRight'?1:-1)*(locale==='ar'?-1:1);
    (direction>0?api.nextTab():api.previousTab()).then(()=>document.querySelector('[role="tab"][aria-selected="true"]')?.focus());
  }
});
$('menu').onclick=e=>{const b=e.target.closest('[data-menu-action]');if(b)doAction(b.dataset.menuAction)};
$('homeAddMenu').onclick=e=>{const choice=e.target.closest('[data-home-add]')?.dataset.homeAdd;if(choice)homeAddChoice(choice)};
$('homeView').addEventListener('click',async e=>{
  const customize=e.target.closest('#homeCustomizeFloating');
  if(customize){e.preventDefault();return kex.openCustomize('list')} // Home's own button opens the window's main list (sami, 2026-11-26)

  const button=e.target.closest('button');
  if(button?.id==='homeSearchEngine'){e.preventDefault();return kex.openCustomize('search')}
  if(button?.hasAttribute('data-home-shortcuts-manage')){e.preventDefault();return openHomeAddMenu()}
  // The rail's sticky-note button (#homeNotesFloating) is bound in app-sticky-notes.js: click adds a note, right click opens its menu.
  if(button?.id==='homeSportsSettings'){e.preventDefault();return leagueCustomizeOpen()}
  if(button?.dataset.launch){e.preventDefault();const res=await api.launchApp(button.dataset.launch);if(res)notice('appMissing');return}
  if(button?.dataset.removeApp){e.preventDefault();const id=button.dataset.removeApp;kinanConfirm(t('removeAppAsk'),{confirmLabel:'kxConfirmRemove'}).then(ok=>{if(ok)api.removeApp(id).then(refresh)});return}
  const site=e.target.closest('#quickSites [data-site]');
  if(site){e.preventDefault();api.newTab(site.href)}
});
$('homeView').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-refresh-prayers')){prayerStatus='loading';updatePrayerUI();loadJeddahPrayers(true)}

});
// Image events do not bubble; capture them and keep visible initials if loading fails.
$('homeView').addEventListener('load',e=>{
  if(e.target.matches('.site-favicon,.windows-app-icon')){
    e.target.hidden=false;
    const fallback=e.target.parentElement?.querySelector(
      e.target.matches('.site-favicon')?'.site-initial':'.app-fallback-icon');
    if(fallback)fallback.hidden=true;
  }
},{capture:true});
$('homeView').addEventListener('error',e=>{
  if(e.target.matches('.site-favicon')){
    e.target.hidden=true;
    const fallback=e.target.parentElement?.querySelector('.site-initial');
    if(fallback)fallback.hidden=false;
  }
  if(e.target.matches('.windows-app-icon')){
    e.target.hidden=true;
    const fallback=e.target.parentElement?.querySelector('.app-fallback-icon');
    if(fallback)fallback.hidden=false;
  }
},{capture:true});
document.addEventListener('click',e=>{
  if(openWidgetMenu && !e.target.closest('.quickmenu') &&
     !e.target.closest('[data-more]')){
    openWidgetMenu=null;render();
  }
});
$('homeView').addEventListener('change',e=>{

});
$('homeView').addEventListener('submit',e=>{

});
let draggingSite=null;
function clearSiteDrop(){for(const node of $('quickSites').querySelectorAll('.site-drop-before,.site-drop-after'))node.classList.remove('site-drop-before','site-drop-after')}
function siteDropAfter(event,node){const r=node.getBoundingClientRect();return locale==='ar'?event.clientX<r.left+r.width/2:event.clientX>r.left+r.width/2}
$('quickSites').addEventListener('dragstart',e=>{
 const site=e.target.closest('[data-site]');if(!site||e.target.closest('button')){e.preventDefault();return}
 draggingSite=Number(site.dataset.site);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-kinan-site',String(draggingSite));
 for(const node of $('quickSites').querySelectorAll('.quick-access-tile')){node.style.transform='';node.style.setProperty('--dock-scale','1')}
 document.body.classList.add('kinan-dragging');
});
$('quickSites').addEventListener('dragover',e=>{
 const target=e.target.closest('[data-site]');if(draggingSite===null||!target||Number(target.dataset.site)===draggingSite)return;
 e.preventDefault();e.dataTransfer.dropEffect='move';clearSiteDrop();target.classList.add(siteDropAfter(e,target)?'site-drop-after':'site-drop-before');
});
$('quickSites').addEventListener('drop',e=>{
 const target=e.target.closest('[data-site]');if(!target||draggingSite===null)return;e.preventDefault();
 const from=draggingSite,to=Number(target.dataset.site),after=siteDropAfter(e,target);draggingSite=null;clearSiteDrop();document.body.classList.remove('kinan-dragging');
 if(!Number.isInteger(to)||to<0||to>=pref.sites.length||from===to)return;
 const next=pref.sites.slice(),[site]=next.splice(from,1),slot=to+(after?1:0)-(from<to?1:0);next.splice(Math.max(0,Math.min(next.length,slot)),0,site);pref.sites=next;save();render();
});
$('quickSites').addEventListener('dragend',()=>{draggingSite=null;clearSiteDrop();document.body.classList.remove('kinan-dragging')});
function finishChromeDrag(){
 const hadTabDrag=draggingTabId!==null||!!document.querySelector('.tab-being-dragged');
 draggingSite=null;draggingTabId=null;clearSiteDrop();hideTabDropMark();document.body.classList.remove('kinan-dragging');
 document.querySelectorAll('.tab-drag-before,.tab-drag-after,.tab-being-dragged').forEach(node=>node.classList.remove('tab-drag-before','tab-drag-after','tab-being-dragged'));
 if(hadTabDrag){lastTabPaintSignature=null;renderBrowser()}
}
document.addEventListener('dragend',finishChromeDrag);
// Bubble after each target has consumed the source ID, including group drops
// that can detach the source before its dragend reaches the document.
document.addEventListener('drop',finishChromeDrag);
document.addEventListener('dragstart',event=>{
 if(event.target.matches?.('img')&&!event.target.closest('[draggable="true"]'))event.preventDefault();
},true);
$('quickSites').addEventListener('pointermove',e=>{
  if(draggingSite!==null)return;
  if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
  const tiles=[...$('quickSites').querySelectorAll('.quick-access-tile')];
  if(!tiles.length)return;
  for(const tile of tiles){
    const rect=tile.getBoundingClientRect(),distance=Math.abs((rect.left+rect.width/2)-e.clientX);
    const influence=Math.max(0,1-distance/120),scale=1+influence*.22;
    tile.style.transform='translateY('+(-influence*5)+'px) scale('+scale+')';
    tile.dataset.dockActive=influence>.1?'1':'0';
  }
});
$('quickSites').addEventListener('pointerleave',()=>{
  $('quickSites').querySelectorAll('.quick-access-tile').forEach(tile=>{tile.style.transform='';tile.dataset.dockActive='0'});
});
$('quickSites').addEventListener('keydown',e=>{
 const site=e.target.closest('[data-site]');if(!site||!e.altKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
 e.preventDefault();const from=Number(site.dataset.site),step=(e.key==='ArrowRight'?1:-1)*(locale==='ar'?-1:1),to=from+step;
 if(to<0||to>=pref.sites.length)return;const [item]=pref.sites.splice(from,1);pref.sites.splice(to,0,item);save();render();$('quickSites').querySelector('[data-site="'+to+'"]').focus();
});
$('dialogRoot').addEventListener('submit',async e=>{
  if(e.target.id==='bmQuickSaveForm'){
    e.preventDefault();
    const form=e.target,url=form.dataset.url;
    const title=(form.elements.namedItem('title')?.value||'').trim().slice(0,120);
    const folderId=form.elements.namedItem('folderId')?.value||null;
    if(!title||!validURL(url)){notice('bookmarkFolderInvalid');return}
    api.bookmarkSave({url,title,folderId,explicitPrivateSave:browser.private===true}).then(ok=>{
      if(ok){closeDialog();notice('bookmarkExplorerUpdated')}
      else notice('tabActionError');
    }).catch(()=>notice('tabActionError'));
    return;
  }
  if(e.target.id==='newBookmarkFolder'||e.target.matches('[data-bookmark-rename]')){
    e.preventDefault();
    const name=(e.target.elements.namedItem('name')?.value||'').trim();
    if(!name){notice('bookmarkFolderInvalid');return}
    const isNew=e.target.id==='newBookmarkFolder';
    const task=isNew?api.bookmarkFolderCreate(name):
      api.bookmarkFolderRename(e.target.dataset.bookmarkRename,name);
    task.then(ok=>{if(ok){reloadBookmarkManager();notice('bookmarkExplorerUpdated')}else notice('bookmarkFolderInvalid')})
      .catch(()=>notice('bookmarkFolderInvalid'));
    return;
  }
  if(e.target.id!=='singleSiteForm')return;
  e.preventDefault();
  const title=$('newSiteName')?.value.trim()||'',url=$('newSiteUrl')?.value.trim()||'';
  const valid=validURL(url);
  if(!title||!valid){notice('siteInvalid');return}
  if(pref.sites.some(site=>validURL(site.url)===valid)){notice('siteExists');return}
  const icon=await readCustomIcon($('newSiteIcon'));
  pref.sites.push({key:null,name:title.slice(0,60),url:valid,icon});
  save();closeDialog();render();notice('siteAdded');
});
$('dialogRoot').addEventListener('change',e=>{
  if(e.target.id==='downloadAsk'||e.target.id==='downloadAskSetting'){
    api.downloadPreference(!!e.target.checked).then(ok=>notice(ok?'kxSettingSaved':'kxOperationFailed'),()=>notice('kxOperationFailed'));return;
  }
  if(e.target.id==='historyPeriod')refreshHistoryResults();
  // «Keep local history»: the choice is refused in a private window, and the failure
  // keeps the select where it was. Saving prunes the store, so refresh the list too.
  if(e.target.id==='historyRetention'){const call=api.historyRetentionSet?.(e.target.value);if(!call)return;
    call.then(ok=>{if(!ok)return notice('tabActionError');notice('historyKeepSaved');refreshHistoryResults()}).catch(()=>notice('tabActionError'));}
  if(e.target.id==='historySelectAll'){historySelection=e.target.checked?new Set(historyRows.map(historyKey)):new Set();document.querySelectorAll('[data-history-select]').forEach(x=>x.checked=e.target.checked);syncHistorySelection()}
  if(e.target.dataset.historySelect!==undefined){const item=historyRows[Number(e.target.dataset.historySelect)];if(item){if(e.target.checked)historySelection.add(historyKey(item));else historySelection.delete(historyKey(item));syncHistorySelection()}}
});
let historySearchTimer=0;
$('dialogRoot').addEventListener('input',e=>{
  // Typing: one search after a short pause, not one per key (each swapped the list for "loading").
  if(e.target.id==='historySearch'){clearTimeout(historySearchTimer);historySearchTimer=setTimeout(refreshHistoryResults,180);return}
});
$('dialogRoot').addEventListener('change',e=>{
  const select=e.target.closest('[data-bookmark-move]');
  if(!select)return;
  const item=browser.bookmarks[Number(select.dataset.bookmarkMove)];
  if(!item)return;
  api.bookmarkMove(item.url,select.value||null).then(ok=>
    ok?reloadBookmarkManager():notice('tabActionError')).catch(()=>notice('tabActionError'));
});
$('dialogRoot').onclick=e=>{
  const b=e.target.closest('button');if(b?.hasAttribute('data-close-dialog'))return closeDialog();
  if(!b)return;
  if(b.hasAttribute('data-downloads-clear')){void clearFinishedDownloads(b);return}
  if(b.dataset.downloadAction){
    const action=b.dataset.downloadAction,id=b.dataset.downloadId;
    if(action==='source'){void reportDownloadCommand(action,api.downloadSource(id));return}
    if(action==='image-edit'){closeDialog();void reportDownloadCommand(action,api.downloadEditImage(id));return}
    if(action==='pdf-edit'){closeDialog();void openPdfEditor({download:id});return}
    if(action==='remove'){void removeDownloadRow(id,b.closest('[data-dl-row]'));return}
    const call=action==='file'?api.downloadOpenFile(id):action==='open'?api.downloadOpen(id):action==='retry'?api.downloadRetry(id):api.downloadControl(id,action);
    // Open / Show in folder of a file moved or deleted since it finished: say that, not the generic error.
    const failed=action==='file'||action==='open'?'downloadOpenFailed':'kxOperationFailed';
    void reportDownloadCommand(action,call,failed);return;
  }
  if(b?.hasAttribute('data-history-more')){openHistoryRowMenu(b);return}
  if(b.dataset.historyVisit!==undefined){
    const url=b.dataset.historyUrl;if(validURL(url)){closeDialog();api.newTab(url)}return;
  }
  if(b.dataset.historyDelete!==undefined){
    api.historyRemove(b.dataset.historyUrl,Number(b.dataset.historyAt)).then(ok=>
      {if(!ok)return notice('kxOperationFailed');refreshHistoryResults();notice('noticeHistoryRemoved')}).catch(()=>notice('kxOperationFailed'));return;
  }
  if(b.dataset.folderDelete){
    api.bookmarkFolderDelete(b.dataset.folderDelete)
      .then(ok=>{if(!ok)return notice('tabActionError');reloadBookmarkManager();notice('noticeBookmarkRemoved')})
      .catch(()=>notice('tabActionError'));return;
  }
  if(b.dataset.removeBookmark!==undefined){
    const item=browser.bookmarks[Number(b.dataset.removeBookmark)];
    if(item)api.bookmarkRemove(item.url).then(ok=>{if(!ok)return notice('kxOperationFailed');reloadBookmarkManager();notice('noticeBookmarkRemoved')})
      .catch(()=>notice('tabActionError'));
    return;
  }
  if(b.hasAttribute('data-bookmark-export')){
    api.bookmarkExport().then(out=>{if(out?.status==='saved')notice('bookmarkExported');
      else if(out?.status==='failed')notice('bookmarkImportFailed')});
    return;
  }
  if(b.hasAttribute('data-bookmark-import')){
    api.bookmarkImport().then(out=>{
      if(out?.status==='saved'){reloadBookmarkManager();notice('bookmarkImported')}
      else if(out?.status==='failed')notice('bookmarkImportFailed');
    });return;
  }
  if(b.dataset.setLanguage)return setLanguage(b.dataset.setLanguage);
  if(b.dataset.setTheme)return setTheme(b.dataset.setTheme);
  if(b.dataset.settingSection)return settingsPanel(b.dataset.settingSection);
  if(b.dataset.action)return doAction(b.dataset.action);
  if(b.dataset.restore){pref.home.sections[b.dataset.restore]=true;save();render();return library()}
  if(b.id==='resetGrid'){kinanConfirm(t('confirmReset'),{confirmLabel:'kxConfirmReset'}).then(ok=>{if(ok){pref.order=base().order;pref.sizes=base().sizes;pref.home=window.KINAN_HOME.defaults();save();render();library()}});return}
  if(b.id==='chooseWallpaper'){closeDialog();return $('wallInput').click()}
  if(b.id==='clearWallpaper'){try{localStorage.removeItem('kinan-wallpaper-v1')}catch{}
    document.documentElement.style.removeProperty('--wall-image');closeDialog();return notice('wallRemoved')}
};
$('customizeModal').addEventListener('click',e=>{
  if(e.target.closest('[data-close-dialog]'))closeDialog();
});
// Whether a panel was open when this press began. Read on window in the capture phase, before any document listener:
// panels that close themselves on an outside press in their own capture listener (the translation offer, the tab
// group popover) were already hidden when the handler below asked, so the press was neither passed to the page nor
// left to the shell: the first click on a page after the translation offer appeared was lost.
let overlayAtPress=false;
window.addEventListener('pointerdown',e=>{overlayAtPress=e.isTrusted&&hasOpenOverlay()},true);
// Esc in the shell leaves F11 full screen only when it had nothing else to do: no popup, menu, dialog, raised field or
// picked tabs open when it was pressed (read here, before any handler closes them), and no text being edited.
let escapeHadLayer=false;
window.addEventListener('keydown',e=>{if(e.key==='Escape')escapeHadLayer=hasOpenOverlay()||(typeof selectedTabs!=='undefined'&&selectedTabs.size>0)},true);
function escapeLeavesFullscreen(e){
  if(e.repeat||e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||escapeHadLayer)return false;
  const t=e.target;if(t&&(t.isContentEditable||(/^(INPUT|TEXTAREA)$/.test(t.tagName)&&t.value)))return false;
  return true;
}
document.addEventListener('pointerdown',e=>{
  // A press on a kinanConfirm() question answers only it: it must not close the dialog or panel it was asked from
  // (the download list's «مسح» closed the list under the question, the shell dropped below the page and the
  // question's shade stayed over the bars with its buttons out of reach).
  if(e.target.closest?.('#confirmRoot'))return;
  // A press on the live page (the shell's transparent body over it) while a light panel is open closes the panel
  // and still reaches the page, as in Chrome. Dialogs keep the press. Sent after the overlay update below.
  const passToPage=e.isTrusted&&e.target===document.body&&document.body.classList.contains('site-live')&&!activeModal&&(overlayAtPress||hasOpenOverlay());
  // The find bar is a light panel that keeps the page usable: a press on the page closes it and still lands on the site
  // (the bar lives in the shell, which is raised above the page while it is open).
  if(passToPage)window.KINAN_FIND?.close();
  // A press on the page ends address editing now. The blur handler drops the lift 120 ms later, so until then
  // the shell stayed above the page, the page refused the click, and each link needed several presses.
  if(passToPage&&$('address').dataset.raised==='1'){delete $('address').dataset.raised;closeAddressSuggest();$('address').blur();overlay()}
  // The history row's ⋮ menu floats outside the dialog box (above it) but belongs to it: a press there must reach its buttons.
  // UI audit B5: Customize follows the same rule as every other sheet (it ignored the press); a press in its submenu
  // panel or a tip floating on <body> belongs to it.
  const openSheet=(activeModal==='kinan-customize'?$('customizeModal'):$('dialogRoot')).querySelector('.modal');
  if(activeModal&&!openSheet?.contains(e.target)&&!e.target.closest?.('#historyRowMenu,#kxSubmenu,.k-hint-tip,#tabContext'))closeDialog(); // customizeModal/dialogRoot
  document.body.classList.toggle('kx-native-select-open',!!e.target.closest('select'));
  document.body.classList.remove('kx-keyboard-navigation');
  // Transient panels and regular dialogs share outside dismissal.
  // Customization keeps its explicit outside-click exception.
  if(!$('menu').hidden && !e.target.closest('#kinanMainMenu') &&
     !e.target.closest('#mainmenu') && !e.target.closest('#kxSubmenu'))hideMenu();
  // A press on a history row's ⋮ button reopens the row menu, so it may not close it here.
  if(historyRowMenu&&!e.target.closest('#historyRowMenu,[data-history-more]'))closeHistoryRowMenu();
  // The submenu panel floats outside the menu (ui/menu-submenu.js) but belongs to it.
  if(!e.target.closest('#tabContext,#kxSubmenu'))closeTabContext();
  if(!e.target.closest('#bookmarkBar'))closeBookmarkBarMenu();
  if(!e.target.closest('#toolbarMore,#toolbarMoreMenu'))closeToolbarMore();
  if(!e.target.closest('#addons,#addonsLauncher'))closeAddonsLauncher();
  if(!e.target.closest('#addons,#addonsLauncher'))closeAddonsLauncher();
  if(!e.target.closest('#tabSearchButton,#tabOverflowMenu'))closeTabOverflow();
  if(!e.target.closest('#quickSites [data-home-shortcuts-manage],#homeAddMenu'))closeHomeAddMenu();
  if(!e.target.closest('#secure,#siteInfoPopover'))closeSiteInfo();
  if(!e.target.closest('#adblock,#adBlockPopover,#toolbarMore,#toolbarMoreMenu'))closeBlockReport();
  if(!e.target.closest('#videoSkip,#videoSkipPopover,#toolbarMore,#toolbarMoreMenu'))closeVideoSkipPopover();
  if(!e.target.closest('#screenshotToolbar,#screenshotPopover,#toolbarMore,#toolbarMoreMenu'))closeScreenshotPopover();
  // The path, not the target: the editor inside the window redraws on a click. Its delete question is part of it.
  if(!e.composedPath().some(n=>n.id==='siteDarkButton'||n.id==='siteDarkPopover'||n.id==='confirmRoot'))window.KINAN_SITE_DARK?.close();
  if(!e.target.closest('#priceWatchToolbar,#priceWatchPopover,#toolbarMore,#toolbarMoreMenu'))closePriceWatchPopover();
  if(!e.target.closest('#couponsButton,#couponsPopover'))closeCouponsPopover();
  if(!e.target.closest('#mediaPanelToolbar,#mediaPanelPopover,#toolbarMore,#toolbarMoreMenu,#confirmRoot')&&typeof closeMediaPanel==='function')closeMediaPanel();
  if(!e.target.closest('#autofillSaveBubble,#passwordKey'))hideAutofillBubble();
  if(!e.target.closest('#popupBlockedBubble,#popupBlockedKey'))closePopupBlockedBubble();
  if(!e.target.closest('#readerSettings,#readerPopover'))closeReaderSettings();
  if(!e.target.closest('#siteNoteButton,#notePopover'))closeNotePanel();
  if(!e.target.closest('#translateButton,#translatePopover'))closeTranslatePopover();
  if(!e.target.closest('#downloadsPopover,#downloadsToolbar'))closeDownloadsPopover();
  if(!e.target.closest('#updateBubble,#updateToolbar'))hideUpdateBubble();
  if(passToPage)queueMicrotask(()=>api.passClick?.({x:e.clientX,y:e.clientY,button:e.button}).catch(()=>{}));

});
document.addEventListener('change',()=>document.body.classList.remove('kx-native-select-open'));
document.addEventListener('keyup',event=>{if(event.key==='Escape')document.body.classList.remove('kx-native-select-open')});
document.addEventListener('focusout',event=>{if(event.target.matches?.('select'))document.body.classList.remove('kx-native-select-open')});
// UI audit B7: keyboard order follows what the eye sees. visualOrder sorts controls into rows (top to bottom; a control whose
// middle is within 16px of a row's first middle belongs to that row) and each row in reading order (right to left in
// Arabic). chromeTabOrder applies it to the window's top area: icon rail or tab strip, toolbar, bookmarks bar, each area in
// turn; past either end the browser's own order continues from the area's first/last control in the page.
function visualOrder(items,rtl){
  const at=items.map(el=>{const r=el.getBoundingClientRect();return {el,mid:r.top+r.height/2,x:r.left+r.width/2}}).sort((a,b)=>a.mid-b.mid);
  const rows=[];for(const it of at){const row=rows.at(-1);if(row&&Math.abs(it.mid-row[0].mid)<=16)row.push(it);else rows.push([it])}
  return rows.flatMap(row=>row.sort((a,b)=>rtl?b.x-a.x:a.x-b.x)).map(it=>it.el);
}
// A composite control (role=application, the gradient circle) keeps its own points in their own order, right after it:
// a point's place on the circle follows its colour, so reading order would scramble them (picker audit: Tab skipped points).
function keepGroups(list){
  const group=el=>{const g=el.parentElement?.closest('[role="application"]');return g&&list.includes(g)?g:null};
  return list.filter(el=>!group(el)).flatMap(el=>[el,...list.filter(x=>group(x)===el).sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1)]);
}
const TAB_STOPS='button,input,select,textarea,a[href],[tabindex]';
function tabStops(root){return [...root.querySelectorAll(TAB_STOPS)].filter(x=>x.tabIndex>=0&&!x.disabled&&!x.closest('[hidden],[inert]')&&x.getClientRects().length&&getComputedStyle(x).visibility!=='hidden')}
function chromeTabOrder(e){
  const active=document.activeElement,areas=[...document.querySelectorAll('#verticalTabs,#browserChrome>.tabstrip,#browserChrome>.navigation,#bookmarkBar')];
  if(!active||!areas.some(area=>area.contains(active)))return;
  const rtl=document.documentElement.dir==='rtl',list=areas.flatMap(area=>visualOrder(tabStops(area),rtl)),i=list.indexOf(active);
  if(i<0)return;
  const next=list[i+(e.shiftKey?-1:1)];
  if(next){e.preventDefault();next.focus();return}
  // Leaving the top area: start the browser's own step from its first/last control in the page's order.
  const dom=[...list].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
  (e.shiftKey?dom[0]:dom.at(-1))?.focus();
}
document.addEventListener('keydown',e=>{
  if(e.target.matches?.('select')&&[' ','ArrowDown','ArrowUp'].includes(e.key))document.body.classList.add('kx-native-select-open');
  if(e.key==='Escape')document.body.classList.remove('kx-native-select-open');
  if(e.key==='Tab')document.body.classList.add('kx-keyboard-navigation');
  if(activeModal&&e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
    // UI audit B7: the keyboard goes round the dialog in reading order (it followed the DOM), and stays inside it.
    const controls=keepGroups(visualOrder([...document.querySelectorAll('.modal button,.modal input,.modal select,.modal textarea,.modal [tabindex="0"]')].filter(x=>!x.disabled&&x.getClientRects().length),document.documentElement.dir==='rtl'));
    if(controls.length){e.preventDefault();const i=controls.indexOf(document.activeElement);controls[i<0?(e.shiftKey?controls.length-1:0):(i+(e.shiftKey?-1:1)+controls.length)%controls.length].focus()}
    return;
  }
  if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.defaultPrevented)chromeTabOrder(e);
  if(e.defaultPrevented||e.target?.hasAttribute?.('data-shortcut-capture'))return;
  const command=SHORTCUTS.match(browser.shortcuts,e);
  // The spatial canvas zooms on its own (ui/canvas.js): while it is open Ctrl + / − zoom the board and Ctrl+0 fits it,
  // never the browser's shared level (focus outside the board still reaches it here).
  if(command&&/^zoom(In|Out|Reset)$/.test(command)&&document.body.classList.contains('kinan-canvas-open')){e.preventDefault();window.KinanCanvas?.zoomCommand?.(command);return}
  if(command){e.preventDefault();runCommand(command);return}
  // On a website the (hidden) local page is not redrawn: render() would refetch the home feeds on every Escape.
  if(e.key==='Escape'){const leave=escapeLeavesFullscreen(e);closeAllPopups(true);openWidgetMenu=null;if(!/^https?:/i.test(current()?.url||''))render();if(leave)void api.windowExitFullscreen?.().catch(()=>{})}
});

// Copying or dragging the whole shown address gives the real one (encoded, punycode host), like Chrome.
{const input=$('address');
 const whole=()=>input.dataset.real&&input.value===input.dataset.shown&&input.selectionStart===0&&input.selectionEnd===input.value.length;
 input.addEventListener('copy',e=>{if(!whole())return;e.preventDefault();e.clipboardData.setData('text/plain',input.dataset.real)});
 input.addEventListener('cut',e=>{if(!whole())return;e.preventDefault();e.clipboardData.setData('text/plain',input.dataset.real);input.value='';input.dispatchEvent(new Event('input'))});
 input.addEventListener('dragstart',e=>{if(!whole())return;e.dataTransfer.setData('text/plain',input.dataset.real);e.dataTransfer.setData('text/uri-list',input.dataset.real)});}
// Typing direction (Sami, batch 3), like Chrome's dir=auto: in the address bar and the search fields the caret and the
// text start on the right for Arabic and on the left for English, decided by the first strong letter typed; an empty
// field follows the interface language. The address bar keeps its centred left-to-right address while it shows the
// page's own address and only follows the typing once something is typed (or it is emptied).
const TYPING_FIELDS='#address,#query,#tabSearchInput,.kx-settings-search input,.bm-search input,.command-input input,.kc-search input,.kx-city-input,input[type="search"]';
const RTL_LETTER=/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/,STRONG_LETTER=/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFCA-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
function typingDir(text){const m=STRONG_LETTER.exec(String(text||''));return m?(RTL_LETTER.test(m[0])?'rtl':'ltr'):(document.documentElement.dir==='ltr'?'ltr':'rtl')}
function syncTypingDir(input){
  if(!input?.matches?.(TYPING_FIELDS))return;
  if(input.id==='address'){
    const typing=document.activeElement===input&&(input.value===''||addressTyped()!=='');
    input.classList.toggle('is-typing',typing);
    const dir=typing?typingDir(input.value):'ltr';if(input.dir!==dir)input.dir=dir;return;
  }
  // An empty field that is not being typed in simply follows the interface (also after a language switch).
  if(input.value===''&&document.activeElement!==input){input.removeAttribute('dir');return}
  const dir=typingDir(input.value);if(input.dir!==dir)input.dir=dir;
}
for(const type of ['input','focusin','focusout'])document.addEventListener(type,e=>{if(type==='focusout')requestAnimationFrame(()=>syncTypingDir(e.target));else syncTypingDir(e.target)},true);

// Only mark focus reached during Tab traversal, including dialogs that cycle focus.
{
  let tabbing=false;
  window.addEventListener('keydown',event=>{
    tabbing=event.key==='Tab';
    if(tabbing)setTimeout(()=>{tabbing=false},0);
  },true);
  window.addEventListener('pointerdown',()=>{
    tabbing=false;
    document.querySelector('input[data-search-tab]')?.removeAttribute('data-search-tab');
  },true);
  document.addEventListener('focusin',({target})=>{
    if(tabbing&&target.matches('input[type="search"],#query,#address,#commandInput,#kinanFindInput,[data-kx-font-search]'))
      target.setAttribute('data-search-tab','');
  },true);
  document.addEventListener('focusout',({target})=>{if(target.hasAttribute('data-search-tab'))target.removeAttribute('data-search-tab')},true);
}
