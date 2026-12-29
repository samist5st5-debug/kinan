 function appearance(){
  const x=ensure(),b=document.body;
  b.dataset.kxCard=x.cardMode;
  b.classList.toggle('kx-search-hidden',!x.home.searchVisible);
  b.classList.toggle('kx-daily-hidden',!['clock','gregorianDate','hijriDate','prayer'].some(id=>x.home.sections[id]));
  b.classList.toggle('kx-sidebar-auto',!!x.sidebarAutoHide);
  b.classList.toggle('kx-reduced-motion',x.reducedMotion);
  b.classList.toggle('kx-no-hints',x.showHints===false);
  b.classList.toggle('kx-high-contrast',x.highContrast);
  const vertical=b.classList.contains('kx-vertical-tabs')+'|'+b.classList.contains('kx-vertical-icons');
  // kx-vtabs-peek: the icon list opened by the pointer for now (setVtabsPeek in app-toolbar.js). kx-vtabs-morph-out: the
  // pinned list is gliding back to the icon rail (vtabsMorph); it shows the rows until the glide ends.
  const iconsNext=x.verticalTabs===true&&x.verticalTabsIcons===true&&!b.classList.contains('kx-vtabs-peek')&&!b.classList.contains('kx-vtabs-morph-out');
  // The pinned rail switching between icons and the list glides (vtabsMorph): measure where it starts.
  const morphFrom=b.classList.contains('kx-vertical-tabs')&&x.verticalTabs===true&&!b.classList.contains('kx-vtabs-peek')&&iconsNext!==b.classList.contains('kx-vertical-icons')?
    (document.getElementById('verticalTabs')?.getBoundingClientRect().width||0):0;
  b.classList.toggle('kx-vertical-tabs',x.verticalTabs===true);b.classList.toggle('kx-vertical-icons',iconsNext);
  if(vertical!==b.classList.contains('kx-vertical-tabs')+'|'+b.classList.contains('kx-vertical-icons')){
    if(morphFrom>0&&typeof window.vtabsMorph==='function'){window.vtabsMorph?.(morphFrom,iconsNext);h.refreshBrowser?.()}
    else{h.refreshBrowser?.();requestAnimationFrame(()=>window.sendBounds?.())}}
  b.dataset.kxFontScale=x.fontScale;
  const tabLook=b.dataset.lookTabs+'|'+b.dataset.lookDensity;
  for(const [k,v] of Object.entries(x.look))if(k!=='customColor'&&k!=='fontLocal')b.dataset['look'+k[0].toUpperCase()+k.slice(1)]=v;
  window.KINAN_THEME.apply(b,x.look,b.classList.contains('dark'));
  syncFolder();
  // Tab style and density change the space tabs take: lay the strip out again so no tab is clipped.
  if(tabLook!==b.dataset.lookTabs+'|'+b.dataset.lookDensity)h.refreshBrowser?.();
  b.dataset.kxSide=sidebarEdge();
  applyWallpaper();syncWallChip();
  for(const box of document.querySelectorAll('[data-kx-home-colour]'))box.checked=x.look.homeGradient===true;
 }
 // «الشريط الجانبي» on every page, websites too (owner, 2026-12-04), as Customize → Sidebar says: «دائماً» keeps a 48px
 // column that main lays every page out beside; «عند المرور» reserves nothing and slides in over the page from the
 // window edge (app-events.js setSidebarPeek). It used to show only on Home, Bookmarks and Settings.
 function sidebar(){
  appearance();
  const activeURL=getBrowser().tabs.find(x=>x.id===getBrowser().activeId)?.url;
  const x=ensure(),visible=x.sidebarVisible===true,auto=x.sidebarAutoHide===true,side=sidebarEdge();
  document.body.classList.toggle('kx-sidebar-on',visible);
  if(!visible||!auto){document.body.classList.remove('kx-sidebar-peek');if(document.body.classList.contains('kx-sidebar-ghost')&&typeof setSidebarPeek==='function')setSidebarPeek(false)}
  const stamp=(visible?'yes':'no')+(auto?'hover':'always')+side+getLocale();
  const changed=sidebarStamp!==stamp;
  $('quickSidebar').hidden=!visible;
  // Preserve keyboard focus and control DOM when download progress/status
  // notifications arrive. Only recreate when visibility or locale changes.
  if(visible&&changed)$('quickSidebar').innerHTML=[
   ['home','home','home'],['split','split-view','kxSplitView'],['canvas','canvas','canvasTitle'],['bookmarks','bookmarks','bookmarks'],['history','history','history'],
   ['downloads','download','downloads'],['customize','customize','kxCustomization'],['settings','settings','settings']]
   .map(([key,icon,label])=>'<button type="button" data-kx-sidebar="'+key+
   '" title="'+tr(label)+'" aria-label="'+tr(label)+'">'+KinanIcons.svg(icon)+'</button>').join('');
  for(const button of $('quickSidebar').querySelectorAll('[data-kx-sidebar]')){
   // The canvas button is a toggle: active (aria-pressed) while the spatial canvas is open; the others mark the open page.
   if(button.dataset.kxSidebar==='canvas'){const open=document.body.classList.contains('kinan-canvas-open');button.classList.toggle('is-active',open);button.setAttribute('aria-pressed',String(open));continue}
   const current=activeURL==='kinan://'+button.dataset.kxSidebar;button.classList.toggle('is-active',current);if(current)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
  if(changed){sidebarStamp=stamp;api.sidebarLayout(visible,side,auto).catch(()=>{})}
 }
 // The canvas opens and closes without a browser refresh (canvas.js toggles body.kinan-canvas-open): follow it.
 new MutationObserver(()=>{const b=$('quickSidebar')?.querySelector('[data-kx-sidebar="canvas"]'),open=document.body.classList.contains('kinan-canvas-open');
  if(b&&b.classList.contains('is-active')!==open){b.classList.toggle('is-active',open);b.setAttribute('aria-pressed',String(open))}}).observe(document.body,{attributes:true,attributeFilter:['class']});
 function sync(){
  sidebar();
  const active=getBrowser().tabs.find(x=>x.id===getBrowser().activeId)?.url==='kinan://settings';
  if(!active&&shown)hideVaultPasswords();
  $('settingsView').hidden=!active;
  if(active&&(!shown||lastLang!==getLocale()))drawSettings();
  shown=active;lastLang=getLocale();
 }
 function refresh(){
  sidebar();
  const page=$('settingsView');
  if(!page.hidden&&(lastDrawnSection!==section||page.dataset.kxLocale!==getLocale()))drawSettings();
  if(h.isHome())render();
 }
