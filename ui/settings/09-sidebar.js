 function floatingSettings(){queueMicrotask(()=>api.floatingToggle?.().then(enabled=>{const control=document.querySelector('[data-kx-pref="floatingBrowserEnabled"]');if(control&&!control.disabled)control.checked=enabled===true}).catch(()=>{}));const enabled=p().floatingBrowserEnabled===true;return group('kxFloatingBrowser',note('kxFloatingBrowserNote')+toggle('floatingBrowserEnabled','kxFloatingBrowserEnabled',enabled)+note('kxFloatingBrowserHint'))}
 function sidebarSettings(){
  const x=ensure(),items=[['home','kxToolbarHome',"home"],['split','kxSplitView',"split-view"],['bookmark','bookmark',"star"],['bookmarks','kxToolbarBookmarksOpen',"bookmarks"],['downloads','kxToolbarDownloads',"download"],['adblock','kxToolbarAdblock',"ad-blocker"],['private','privateWindow',"private-window"],['vpn','kxToolbarVpn',"vpn"],['extensions','kxToolbarExtensions',"extensions"],['videoSkip','videoSkipTitle',"video-skip"],['screenshot','screenshotTitle',"screenshot"],['mediaPanel','mediaPanelTitle',"media-panel"],['priceWatch','priceWatchTitle',"price-watch"],['pdfEditor','pdfEditorTitle',"pdf-editor"],['history','history',"history"],['settings','settings',"settings"],['hark','kxToolbarHark',"hark"],['canvas','canvasTitle',"canvas"]];
  // Icons are placed by dragging only (sami, 2026-11-24): four places of square tiles, no arrows and no switches. «All icons» holds the
  // ones not on the toolbar; dropping on the left or right place shows the icon there at once, in the order of the drop; the third place is the
  // extensions card. The names appear on hover. Physical sides: the nav side is the right in Arabic and the left in English.
  const navEdge=toolbarNavEdge(),byId=Object.fromEntries(items.map(i=>[i[0],i]));
  const tile=([id,label,icon])=>'<button type="button" class="kx-icon-tile" draggable="true" data-kx-icon="'+id+'" data-name="'+esc(tr(label))+'" aria-label="'+esc(tr(label))+'">'+KinanIcons.svg(icon)+'</button>';
  // The star is fixed in the address field (owner, 2026-12-09): it is not a place to drag.
  const zoneIds=zone=>zone==='pool'?items.map(i=>i[0]).filter(id=>!x.toolbarItems.includes(id)&&id!=='bookmark'):x.toolbarItems.filter(id=>id!=='bookmark'&&x.toolbarSides[id]===(zone==='pack'?'pack':zone===navEdge?'nav':'menu'));
  const zone=(key,title)=>'<section class="kx-zone" data-kx-zone="'+key+'" aria-label="'+esc(tr(title))+'"><h4 class="kx-sub">'+tr(title)+'</h4><div class="kx-zone-tiles">'+zoneIds(key).map(id=>byId[id]).filter(Boolean).map(tile).join('')+'</div></section>';
  const sideZones=getLocale()==='en'?zone('left','kxIconsLeft')+zone('right','kxIconsRight'):zone('right','kxIconsRight')+zone('left','kxIconsLeft');
  const list=()=>zone('pool','kxIconsAll')+'<div class="kx-zone-pair">'+sideZones+'</div>'+zone('pack','kxIconsPack');  // Customize → Toolbar (sami, 2026-11-18): «Bars» (the bookmarks bar and snap layouts, the flyout over the window's
  // maximize button, app-snap-layouts.js), then «Sidebar» (#quickSidebar): its visibility as one three-way choice over
  // the two existing switches (Always = visible, On hover = visible + auto-hide, Hidden = not visible) and its side
  // (pref.sidebarSide), then the toolbar icons under «Extensions» (kxIconsTitle), per side as before. No separate side
  // panel section and no sidebar on/off switch: the visibility choice is the one control.
  // How it works, said once above the places (sami, 2026-11-25): the tiles move only by dragging.
  const hint='<div class="kx-drag-hint" role="note"><span class="kx-drag-hint-icon" aria-hidden="true">'+KinanIcons.svg('menu')+'</span><span>'+tr('kxIconsDragHint')+'</span></div>';
  return group('kxIconsTitle',hint+list());
 }
 // Sidebar: its visibility as one three-way choice and its side.
 function sidePanelSettings(){
  const x=ensure(),mode=!x.sidebarVisible?'hidden':x.sidebarAutoHide?'hover':'always';
  return group('kxSidePanelTitle',segmented('kxSidePanelShow','data-kx-sidebar-mode',mode,[['always','kxSidePanelAlways'],['hover','kxSidePanelHover'],['hidden','kxSidePanelHidden']])+
   segmented('kxSidePanelPosition','data-kx-sidebar-side',sidebarEdge(),[['right','kxSideRight'],['left','kxSideLeft']]));
 }
 // Dragging an icon tile between the places (Customize → Toolbar). Arrow keys are not needed: Enter on a focused tile moves it to the next place.
 function placeIcon(id,zone,refId){
  const cfg=ensure(),list=cfg.toolbarItems.filter(i=>i!==id);
  if(zone!=='pool'){
   if(zone==='pack'&&id==='extensions')return;
   cfg.toolbarSides[id]=zone==='pack'?'pack':zone===toolbarNavEdge()?'nav':'menu';
   let at=refId?list.indexOf(refId):-1;if(at<0)at=list.length;list.splice(at,0,id);
  }
  cfg.toolbarItems=list;save();h.refreshBrowser();openCustomize('sidebar');
 }
 let draggedIcon='';
 document.addEventListener('dragstart',e=>{const t=e.target.closest?.('#customizeModal [data-kx-icon]');if(!t)return;draggedIcon=t.dataset.kxIcon;e.dataTransfer.setData('text/plain',draggedIcon);e.dataTransfer.effectAllowed='move'});
 document.addEventListener('dragend',()=>{draggedIcon='';document.querySelectorAll('.kx-zone-over').forEach(z=>z.classList.remove('kx-zone-over'))});
 document.addEventListener('dragover',e=>{const z=draggedIcon&&e.target.closest?.('#customizeModal [data-kx-zone]');if(!z)return;e.preventDefault();document.querySelectorAll('.kx-zone-over').forEach(o=>o!==z&&o.classList.remove('kx-zone-over'));z.classList.add('kx-zone-over')});
 document.addEventListener('drop',e=>{
  const z=draggedIcon&&e.target.closest?.('#customizeModal [data-kx-zone]');if(!z)return;
  e.preventDefault();const id=draggedIcon;draggedIcon='';
  const rtl=getComputedStyle(z).direction==='rtl';
  const ref=[...z.querySelectorAll('[data-kx-icon]')].find(n=>{const r=n.getBoundingClientRect(),c=r.left+r.width/2;return e.clientY<r.bottom&&(rtl?e.clientX>c:e.clientX<c)});
  placeIcon(id,z.dataset.kxZone,ref&&ref.dataset.kxIcon!==id?ref.dataset.kxIcon:'');
 });
 document.addEventListener('keydown',e=>{
  const t=e.target.closest?.('#customizeModal [data-kx-icon]');if(!t||(e.key!=='Enter'&&e.key!==' '))return;
  e.preventDefault();const id=t.dataset.kxIcon,at=t.closest('[data-kx-zone]').dataset.kxZone,order=['pool','right','left','pack'];
  placeIcon(id,order[(order.indexOf(at)+1)%order.length],'');
  // The redraw restores focus by position; the keyboard keeps hold of the icon it just moved.
  document.querySelector('#customizeModal [data-kx-icon="'+id+'"]')?.focus();
 }); document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-kx-sidebar-mode],[data-kx-sidebar-side]');if(!b||!b.closest('#customizeModal'))return;
  e.preventDefault();e.stopPropagation();
  const x=ensure();
  if(b.dataset.kxSidebarMode){const m=b.dataset.kxSidebarMode;if(!['always','hover','hidden'].includes(m))return;x.sidebarVisible=m!=='hidden';if(m!=='hidden')x.sidebarAutoHide=m==='hover'}
  else{const side=b.dataset.kxSidebarSide;if(side!=='left'&&side!=='right')return;
   // The side that matches the language's mirror is stored as 'auto', so switching language keeps the mirror.
   x.sidebarSide=side===(getLocale()==='en'?'right':'left')?'auto':side}
  save();appearance();refresh();h.refreshBrowser();
  if(typeof updateInterfaceDirection==='function')updateInterfaceDirection();
  openCustomize('sidepanel');
 },true);
