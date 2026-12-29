 // The main menu in five groups. Every entry stays; the order is sami's (2026-11-13), and the menu is sized to
 // show whole, with no scrolling, in a normal window.
 const menuSections=[
  [['new','newTab','Ctrl+T',"plus"],['new-window','kxNewWindow','Ctrl+N',"new-window"],['private','privateWindow','Ctrl+Shift+N',"private-window"],
   ['floating','kxFloatingBrowser','Alt+W',"floating-browser"]],
  [['bookmarks','bookmarks','',"bookmarks"],['history','history','Ctrl+H',"history"],['downloads','downloads','Ctrl+J',"download"],['extensions','kxExtensions','',"extensions"],['vpn','kxVpn','',"vpn"],['clear-history','clearHistory','',"trash"]],
  [['command','commandBarTitle','',"search"],['tab-search','tabSearchTitle','Ctrl+Shift+A',"tab-search"],['sessions','sessionsTitle','',"archive"],['notes','kxMenuNotes','',"edit"],['translate','ctxTranslatePage','',"language"],['reader','readerEnter','',"file"]],
  [['print','kxPrint','Ctrl+P',"print"],['find','kxFind','Ctrl+F',"find-in-page"],['save','kxSavePage','Ctrl+S',"save"]],
  [['settings','settings','',"settings"],['help','kxHelp','',"help"],['exit','kxExit','',"exit"]]
 ];
 let menuRecent=[];
 function openMenu(){
  const m=$('menu');hideMenu(true);
  // UI audit B10: − and + carry their name and shortcut as the accessible name and KINAN's tip.
  const zoomName=(key,id)=>{const k=h.shortcutText?.(id)||'';return esc(tr(key)+(k?' ('+k+')':''))};
  const zoomButton=(dir,key,id,icon)=>'<button type="button" data-kx-zoom="'+dir+'" aria-label="'+zoomName(key,id)+'" data-k-tip="'+zoomName(key,id)+'">'+KinanIcons.svg(icon)+'</button>';
  const zoomRow='<div class="kx-zoom"><span>'+tr('kxZoom')+'</span>'+zoomButton('-1','shortcutZoomOut','zoomOut','minus')+
   '<output id="kxZoomOutput">'+Math.round(zoom*100)+'%</output>'+zoomButton('1','shortcutZoomIn','zoomIn','plus')+
   '<button data-kx-menu="fullscreen" aria-label="'+tr('kxFullScreen')+("\">"+KinanIcons.svg("fullscreen")+"</button></div>");
  // The floating browser runs on the normal profile, so a private window does not offer it.
  const isPrivate=!!h.getBrowser?.()?.private;
  // The history row opens its items beside the menu (the same cascade as the tab menu): the full page, then the recent visits.
  // A private window keeps no history, so its row stays a plain button that opens the full page.
  menuRecent=isPrivate?[]:[...new Map((h.getBrowser?.()?.history||[]).filter(x=>x&&/^https?:/i.test(x.url)).map(x=>[x.url,x])).values()].slice(0,8);
  const historyCascade=(label,icon,key)=>'<div class="kx-cascade" role="none"><button type="button" class="kx-cascade-trigger" role="menuitem" aria-haspopup="menu" aria-expanded="false"><span class="kx-menu-icon">'+KinanIcons.svg(icon)+
   '</span><span class="kx-menu-label">'+label+'</span><span class="kx-cascade-arrow" aria-hidden="true">'+KinanIcons.svg('chevron-right')+'</span></button><div class="kx-cascade-items" hidden>'+
   '<button type="button" data-kx-menu="history-full"><span class="kx-menu-icon">'+KinanIcons.svg(icon)+'</span><span class="kx-menu-label">'+tr('historyOpenFull')+'</span><kbd dir="ltr">'+esc(key)+'</kbd></button>'+
   menuRecent.map((x,n)=>'<button type="button" data-kx-menu="history-recent:'+n+'" title="'+esc(x.url)+'"><span class="kx-menu-icon" data-kx-fav="'+n+'">'+KinanIcons.svg('globe')+'</span><span class="kx-menu-label">'+esc(x.title||x.url)+'</span></button>').join('')+'</div></div>';
  m.innerHTML=menuSections.map((group,i)=>'<div class="kx-menu-section">'+group.filter(([id])=>!(isPrivate&&id==='floating')).map(([id,label,key,icon])=>
   id==='history'&&!isPrivate?historyCascade(tr(label),icon,esc(h.shortcutText('history'))):
   '<button type="button" data-kx-menu="'+id+'"><span class="kx-menu-icon">'+KinanIcons.svg(icon)+
   '</span><span class="kx-menu-label">'+tr(label)+'</span><kbd dir="ltr">'+esc(h.shortcutText(({new:'newTab','new-window':'newWindow',private:'privateWindow',floating:'floatingBrowser',bookmarks:'bookmarks',history:'history',downloads:'downloads','tab-search':'tabSearch',print:'print',printNative:'printNative',find:'find',save:'save',settings:'settings',reader:'reader',command:'commandBar'})[id]))+'</kbd></button>').join('')+'</div>'+
   (i===3?zoomRow:'')).join('');
  m.dataset.kxSubmenuClass='tab-context-menu kx-main-sub';window.KINAN_SUBMENU.attach(m);
  m.classList.add('kx-menu');m.hidden=false;overlay(true);$('mainmenu')?.setAttribute('aria-expanded','true');fitMenu(m);
  KinanFocus.opened(m); // UI audit B6: focus on the first item; back to the control that opened the menu when it closes (app.js hideMenu)
  // The recent visits' site icons come from the cache a moment later; the cascade copies the rows when it opens.
  menuRecent.forEach((x,n)=>{const slot=m.querySelector('[data-kx-fav="'+n+'"]');if(!slot)return;
   Promise.resolve(api.siteIconCached?.(x.url)).then(icon=>{if(slot.isConnected&&typeof icon==='string'&&icon.startsWith('data:image/png;base64,')){slot.innerHTML='<img src="'+icon+'" alt="" width="16" height="16">';window.KINAN_SUBMENU.syncIcons()}}).catch(()=>{});
  });
 }
 // UX audit 2026-12-11 (item 1): the menu's height comes from the window (max-height in experience-v2.css); when its items do not
 // fit it takes the tighter rows (kx-menu-tight in design-v2.css), and only a window too short even for those scrolls.
 function fitMenu(m){m.classList.remove('kx-menu-tight');if(m.scrollHeight>m.clientHeight+1)m.classList.add('kx-menu-tight')}
 addEventListener('resize',()=>{const m=$('menu');if(m&&!m.hidden&&m.classList.contains('kx-menu'))fitMenu(m)});
 function action(name){
  if(name.startsWith('history-recent:')){const visit=menuRecent[Number(name.slice(15))];hideMenu();if(visit)api.newTab(visit.url);return}
  hideMenu();
  if(name==='history-full')return h.openHistory?.();
  if(name==='new')return api.newTab();
  if(name==='new-window')return api.newWindow();
  if(name==='command')return h.openCommandBar?.();
  if(name==='private')return api.private();
  if(name==='split')return h.toggleSplit?.();
  // Always opens the floating browser (switched on first when it is off) with its address field focused.
  if(name==='floating')return api.floatingOpen?.().then(ok=>{if(!ok)h.notify('kxOperationFailed')}).catch(()=>h.notify('kxOperationFailed'));
  if(name==='sidebar')return openCustomize('sidebar');
  if(name==='customize')return openCustomize();
  if(name==='settings')return openSettings();
  if(name==='vpn')return openSettings('vpn');
  if(name==='extensions')return openSettings('extensions');
  if(name==='bookmarks')return h.openBookmarks();
  if(name==='history')return h.openHistory();
  if(name==='downloads')return h.openDownloads();
  if(name==='tab-search')return h.openTabSearch();
  if(name==='sessions')return h.openSessions?.();
  if(name==='notes')return h.openNotes?.();
  if(name==='translate')return h.translatePage();
  if(name==='reader')return h.toggleReader?.();
  if(name==='print')return h.printPage();
  if(name==='fullscreen')return api.windowFullscreen();
  if(name==='save')return h.savePage();
  // «بحث في الصفحة» is Brave's small bar over the page (ui/find-bar.js), not a modal.
  if(name==='find')return window.KINAN_FIND?.open();
  if(name==='help')return openSettings('about');
  if(name==='exit')return api.windowClose();
  if(name==='clear-history')return h.legacyAction('clear-history');
 }
