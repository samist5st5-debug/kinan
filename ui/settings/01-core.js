 const {api,esc,t,save,render,applyWallpaper,setTheme,setLanguage,showDialog,closeDialog,hideMenu,overlay,
  getPref,getBrowser,getLocale}=h;
 const $=id=>document.getElementById(id),p=()=>getPref(),tr=k=>esc(t(k));
 // A number with its unit in the interface language («4 ثوانٍ», «12 ميجابايت»; «4 seconds», «12 MB»), never a Latin unit in
 // Arabic. The placeholder is {العدد} in Arabic and {count} in English, like the other counted strings.
 const unit=(key,n)=>esc(t(key).replace(/\{[^{}]+\}/,String(n)));
 let legalPage='privacy';
 const openFolds=new Set();
 // Look and feel: each option, its allowed values and its default. Applied as data-look-* on the body.
 const LOOK=window.KINAN_THEME.LOOK;
 let section='profile',custom='modes',shown=false,lastLang='',sidebarStamp='',zoom=1,lastDrawnSection='';
 let vpnProfiles=[],vpnSupported=false,vpnBusy=false,vpnError='',vpnGeneration=0;
 let warpInfo=null,warpBusy=false,warpError='',warpGeneration=0;
 let kinanVpnInfo=null,kinanVpnBusy=false,kinanVpnError='',kinanVpnGeneration=0;
 let extBusy=false,extError='',extGeneration=0,videoConfig=null,videoCurrent=null;
 let adBlockInfo={enabled:true,ready:false,rules:0,blocked:0},adBlockBusy=false,adBlockSites=[];
 // Add-ons sub-page: null on the Add-ons list, or 'video' / 'adblock' for that add-on's «Advanced settings» page.
 let extAdvanced=null,lastDrawnView='',advancedNavOpen=false;
 const ADVANCED_NAV='kxAdvancedSettings';
 let vaultCache=[],vaultQuery='',vaultType='',vaultListOpen=false,vaultConfirm='';
 let vaultSecretEpoch=0,vaultSecretTimer=0;
 const vaultOpenGroups=new Set(),vaultIcons=new Map();
 const VAULT_LABELS={password:'vaultPasswords',payment:'vaultPayment',contact:'vaultContact',address:'vaultAddress',travel:'vaultTravel'};
 // Settings navigation in three groups, in the order the list shows them, so arrow keys walk the same order.
 // The section ids never change: other code and saved links open sections by id.
 const navGroups=[
  ['kxNavGroupPersonal',['profile','appearance','siteStyles','extensions','stickyNotes','floating','language','shortcuts','accessibility']],
  // Performance and the Default browser are pages of their own again, right after Downloads (sami, 2026-11-14).
  // Site apps sits next to the Default browser (both tie the browser to Windows); Printing keeps its place between Downloads and Performance.
  ['kxNavGroupBrowsing',['privacy','autofill','search','startup','downloads','printing','performance','siteApps','default']],
  // The rest is advanced: the group stays folded until its heading is clicked.
  [ADVANCED_NAV,['system','reset','backup','legal','about']]
 ];
 const navItems={
  profile:['kxProfile','profile'],appearance:['kxAppearance','appearance'],siteStyles:['kxSiteStyles','site-styles'],stickyNotes:['knTitle','sticky-note'],siteApps:['siteAppsTitle','app'],autofill:['vaultTitle','key'],
  privacy:['kxPrivacy','privacy'],search:['kxSearchEngine','search'],vpn:['kxVpn','vpn'],
  extensions:['kxExtensions','extensions'],startup:['kxStartup','startup'],downloads:['kxDownloads','download'],printing:['kxPrinting','print'],
  floating:['kxFloatingBrowser','floating-browser'],shortcuts:['shortcutTitle','keyboard'],language:['kxLanguages','language'],performance:['kxPerformance','performance'],
  accessibility:['kxAccessibility','accessibility'],default:['kxDefaultBrowser','check-circle'],system:['kxSystem','system'],
  reset:['kxResetSettings','reset'],backup:['backupTitle','upload'],legal:['legalTitle','legal'],about:['kxAbout','info']
 };
 // Pages that moved into another one keep their id, so saved links and commands still open them.
 const SECTION_ALIAS={vpn:'extensions',priceWatch:'extensions',pdfEditor:'extensions'};
 const nav=navGroups.flatMap(([,ids])=>ids.map(id=>[id,...navItems[id]]));
 const navGroupOf=Object.fromEntries(navGroups.flatMap(([group,ids])=>ids.map(id=>[id,group])));
 const settingSearchTerms={
  floating:['kxFloatingBrowser','kxFloatingBrowserNote'],shortcuts:['shortcutTitle'],legal:['privacyPolicy','termsOfUse','licenses'],
  profile:['kxLocalProfileName','kxCustomization','accountsTitle'],backup:['backupTitle','backupExport','backupImport'],
  autofill:['fieldMemoryTitle','autofillOnLoad','vaultNeverTitle','vaultTitle','vaultPasswords','vaultPayment','vaultContact','vaultAddress','vaultTravel','autofillTitle','chromeImport'],
  home:['kxOpenCustomize','kxBackgroundTitle','kxQuickAccess','kxClock','kxCards'],
  appearance:['kxAppearance','kxCustomization','kxThemesTitle','kxThemeTitle','kxThemeLight','kxThemeDark','kxThemeSystem','kxStudioModes','kxColorsTitle','kxColorTint','kxLookAccent','kxThemeStudio','kxLayoutTitle','kxVerticalTabs','kxTabBehavior','kxTabPosition','kxBackgroundTitle','kxWallGallery','snapLayoutsTitle','snapLayoutsHover','=ثيم','=ثيمات','=سمة','=سمات','=theme','=themes'],
  siteStyles:['kxSiteStyles','siteDarkTitle','siteDarkMode','siteDarkSitesTitle','siteTextSizeTitle','siteStylesStepsTitle','siteStylesNoSites','siteStylesExport','siteStylesImport','siteStylesNote','siteStylesSearch','siteStylesHide','siteStylesFontFamily','siteStylesSubdomains'],
  stickyNotes:['knShow','knRemoveChecked','knAskDelete','knDefaultColor','knFontSize','knDeleteAll','knAdd','knNew'],
  search:['kxSearchEngine'],startup:['newTab','kxRestoreSession'],
  language:['arabic','english','kxTranslationTitle','kxTrTarget','kxTrAlways','kxTrNever','kxTrGoogle','kxTrSelection','kxTrModelsTitle','kxTrAdd'],
  downloads:['fastDownloadSetting','downloadChooseLocation','downloadShow','kxPerformance','kxPerfRestore','tabSleepTitle','kxDefaultBrowser','kxDefaultSetHint'],
  privacy:['kxPrivacyForSite','pageBehaviorGlobalAutoplay','pageBehaviorGlobalCopy','quickPeekNoHistorySetting','clearHistory','clearCache','clearCookies','sitePermissionLocation','cookieManagerTitle','sitePermissionsAll'],
  performance:['kxPerfMemory','kxPerfRestore','tabSleepTitle','tabSleepNeverTitle','pipKeepPlayingSetting','linkPrefetchSetting','kxLoadMedian'],
  accessibility:['kxReducedMotion','kxHighContrast','kxAccessibilityScale'],
  default:['kxOpenDefaultApps'],system:['kxSystemArchitecture','kxSystemVersion','kxUpdates'],
  extensions:['pdfEditorTitle','pdfEditorEnabled','pdfEditorIcon','pdfEditorViewerButton','pdfEditorDownloadsEdit','pdfEditorShortcut','kxVpn','kxBrowserVpnTitle','kxVpnOpenWindows','kxWarpTitle','kxKinanVpnTitle','adBlocker','blockReportManage','videoSkipTitle','videoSkipEnabled','videoSkipIcon','videoSkipMode','videoSkipNotifications','screenshotTitle','screenshotIcon','screenshotOpenFolder','priceWatchTitle','priceWatchEnabled','priceWatchNotify','priceWatchEvery','vsubTitle','vsubEnabled','vsubSubdlKey','vsubOsKey','vsubAudioSync'],reset:['kxResetBrowser'],about:['kxLocalBuild'],
  siteApps:['siteAppsTitle','siteAppsInstallCurrent','siteAppsAddByAddress']
 };
 function normalizeSettingsSearch(value){
  return String(value||'').normalize('NFKC')
   .replace(/[\u064B-\u065F\u0670\u0640]/g,'')
   .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي')
   .toLocaleLowerCase(getLocale()==='ar'?'ar':'en');
 }
 // A Settings page with several groups shows them as a folded list: only the titles, each opened on request. In the
 // appearance window only the cards marked collapsible (the fold option of group(), data-kx-collapsible) fold. A group the
 // user opens stays open while the page is drawn again (a toggle, a language change) in this session.
 // The state is kept by the card's own key (data-kx-addon, else data-kx-group), never by its position: a card that
 // appears above another (the dark tone under a dark theme) must not hand its state to the next one.
 const groupState=new Map();
 function foldGroups(section,root=$('kxSettingsContent'),defaultOpen=false,onlyCollapsible=false){
  if(!root)return;
  const groups=(Array.isArray(root)?root:[...root.children]).filter(node=>node?.matches('section.kx-group')&&node.firstElementChild?.matches('h3')&&(!onlyCollapsible||node.hasAttribute('data-kx-collapsible')));
  if(!onlyCollapsible&&groups.length<2)return;
  const seen=new Map();
  groups.forEach((group,index)=>{
   const id=group.dataset.kxAddon||group.dataset.kxGroup||String(index),repeat=seen.get(id)||0;seen.set(id,repeat+1);
   const key=section+':'+id+(repeat?'#'+repeat:''),title=group.firstElementChild;
   if(title.querySelector('.kx-group-toggle'))return;
   const button=document.createElement('button');button.type='button';button.className='kx-group-toggle';
   // Card heading (B+): tile, title, short description and status chip open the card; the add-on's main switch
   // stays beside them (a switch inside a button is not allowed), and the arrow comes last.
   const keep=title.querySelector(':scope>.kx-card-switch');
   button.append(...[...title.childNodes].filter(node=>node!==keep));
   const chevron='<span class="kx-group-chevron" aria-hidden="true">'+KinanIcons.svg('chevron-down')+'</span>';
   title.prepend(button);title.classList.add('km-tint');
   if(keep){title.insertAdjacentHTML('beforeend',chevron);title.lastElementChild.addEventListener('click',()=>button.click())}
   else button.insertAdjacentHTML('beforeend',chevron);
   let open=groupState.has(key)?groupState.get(key):defaultOpen;
   const paint=()=>{group.classList.toggle('kx-folded',!open);button.setAttribute('aria-expanded',String(open))};
   button.addEventListener('click',()=>{open=!open;groupState.set(key,open);paint()});
   paint();
  });
 }
 // Opening the advanced group scrolls the side list (it scrolls on its own, without a bar) so its revealed pages show
 // at once: down to the last one, but never past the heading, which stays in view if the group is taller than the list.
 function revealAdvancedNav(navRoot,toggle){
  const rows=[...navRoot.querySelectorAll('[role="tab"][data-kx-nav-group="'+ADVANCED_NAV+'"]:not([hidden])')];
  if(!rows.length||navRoot.scrollHeight<=navRoot.clientHeight+1)return;
  const box=navRoot.getBoundingClientRect(),pad=8;
  const toLast=rows[rows.length-1].getBoundingClientRect().bottom-box.bottom+pad;
  const toHead=toggle.getBoundingClientRect().top-box.top-pad;
  const delta=Math.min(toLast,toHead);
  if(delta<=0)return;
  const reduce=document.body.classList.contains('kx-reduced-motion')||!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  navRoot.scrollTo({top:navRoot.scrollTop+delta,behavior:reduce?'auto':'smooth'});
 }
 function filterSettingsNav(value){
  const navRoot=$('kxSettingsNav');if(!navRoot)return;
  const q=normalizeSettingsSearch(value);
  let matches=0;
  navRoot.querySelectorAll('[data-kx-section]').forEach(row=>{
   const entry=nav.find(item=>item[0]===row.dataset.kxSection);
   const terms=[entry?.[1],...(settingSearchTerms[entry?.[0]]||[])].filter(Boolean);
   // A term written '=word' is a search word, not a label key: older names (ثيم, theme) still find their page.
   const match=terms.some(term=>normalizeSettingsSearch(term.startsWith('=')?term.slice(1):t(term)).includes(q));
   // With no search, the advanced group stays folded until its heading is clicked. A search still finds its pages.
   row.hidden=q?!match:(row.dataset.kxNavGroup===ADVANCED_NAV&&!advancedNavOpen);
   if(!row.hidden)matches++;
  });
  navRoot.querySelectorAll('.kx-settings-nav-heading:not(.kx-settings-nav-toggle)').forEach(head=>{
   head.hidden=!navRoot.querySelector('[role="tab"][data-kx-nav-group="'+head.dataset.kxNavGroup+'"]:not([hidden])');
  });
  navRoot.querySelector('.kx-settings-nav-toggle')?.setAttribute('aria-expanded',String(advancedNavOpen));
  // A separator shows only between two groups that both still have rows.
  navRoot.querySelectorAll('.kx-settings-nav-sep').forEach(sep=>{
   const next=sep.nextElementSibling,before=[...navRoot.querySelectorAll('.kx-settings-nav-heading')].filter(h=>h.compareDocumentPosition(sep)&Node.DOCUMENT_POSITION_FOLLOWING);
   sep.hidden=!!next?.hidden||!before.some(h=>!h.hidden);
  });
  $('kxSettingsNoResults')?.remove();
  if(q&&!matches){
   const empty=document.createElement('p');empty.id='kxSettingsNoResults';
   empty.className='kx-note';empty.textContent=t('kxNoSectionsFound');
   navRoot.append(empty);
  }
  // No matching page: the open page's cards are not search results, so they leave with the nav rows and an
  // empty note stands in the content instead (visual audit 2026-12-28, item 5). Cards hidden here are marked,
  // so clearing the search restores exactly those and never unhides a card hidden for another reason.
  const content=$('kxSettingsContent');
  if(content){
   const showEmpty=!!(q&&!matches);
   for(const child of content.children){
    if(child.id==='kxSettingsNoResultsContent')continue;
    if(showEmpty&&!child.hidden){child.hidden=true;child.dataset.kxSearchHidden='1'}
    else if(!showEmpty&&child.dataset.kxSearchHidden){child.hidden=false;delete child.dataset.kxSearchHidden}
   }
   let empty=content.querySelector('#kxSettingsNoResultsContent');
   if(showEmpty&&!empty){
    empty=document.createElement('p');empty.id='kxSettingsNoResultsContent';
    empty.className='kx-note';empty.textContent=t('kxNoSectionsFound');
    content.append(empty);
   }
   if(empty)empty.hidden=!showEmpty;
  }
  placeFlow(navRoot,'settings');
 }
 // The search finds settings, not only pages (sami, 2026-11-25): when the open page is not among the results, the first
 // result opens; the rows and cards whose names match are marked, their folded card opens, and the first one scrolls in.
 let searchJumpTimer=0;
 function jumpToSearch(value){
  const q=normalizeSettingsSearch(value),content=$('kxSettingsContent');if(!content)return;
  content.querySelectorAll('.kx-search-hit').forEach(n=>n.classList.remove('kx-search-hit'));
  if(!q)return;
  const navRoot=$('kxSettingsNav'),here=navRoot?.querySelector('[data-kx-section="'+section+'"]');
  if(here?.hidden){const first=navRoot.querySelector('[data-kx-section]:not([hidden])');if(first){section=first.dataset.kxSection;extAdvanced=null;drawSettings()}}
  const labels=$('kxSettingsContent').querySelectorAll('.kx-head-title,.kx-toggle>span:first-child,.kx-select>span:first-child,.kx-seg-row>span:first-child,.kx-row-label,.kx-sub,.kx-folder-row>span:first-child');
  const hits=[...labels].filter(n=>normalizeSettingsSearch(n.textContent).includes(q)).map(n=>n.closest('.kx-toggle,.kx-select,.kx-seg-row,.kx-link-row,.kx-folder-row,.kx-group-head,.kx-group-toggle,.kx-sub')||n);
  for(const hit of hits){
   hit.classList.add('kx-search-hit');
   const toggle=hit.closest('section.kx-group')?.querySelector('.kx-group-toggle[aria-expanded="false"]');
   toggle?.click();
  }
  hits[0]?.scrollIntoView({block:'center',behavior:document.body.classList.contains('kx-reduced-motion')?'auto':'smooth'});
 }
 // English mirrors Arabic: by default the quick sidebar is on the left in Arabic and on the right in English, unless
 // a side is chosen in Customize → Toolbar → Sidebar (pref.sidebarSide 'left'|'right'; 'auto' follows the language). The
 // toolbar's nav side (back/forward) is on the right in Arabic and on the left in English.
 const sidebarEdge=()=>{const side=p().sidebarSide;return side==='left'||side==='right'?side:getLocale()==='en'?'right':'left'};
 const toolbarNavEdge=()=>getLocale()==='en'?'left':'right';
 function ensure(){
  const x=p();
  if(!['floating','solid'].includes(x.cardMode))x.cardMode='solid';
  for(const [k,v] of Object.entries({showHints:true,sidebarVisible:false,sidebarAutoHide:false,reducedMotion:false,highContrast:false,verticalTabs:false,verticalTabsIcons:false,verticalTabsHoverExpand:false,verticalTabsSavedButton:true}))if(typeof x[k]!=='boolean')x[k]=v;
  if(typeof x.floatingBrowserEnabled!=='boolean')x.floatingBrowserEnabled=false;
  if(typeof x.snapLayoutsHover!=='boolean')x.snapLayoutsHover=true;
  // PDF editor (Settings › Add-ons): on, with its viewer button and Downloads «تحرير», until the person turns them off.
  for(const k of ['pdfEditorEnabled','pdfEditorViewerButton','pdfEditorDownloadsEdit'])if(typeof x[k]!=='boolean')x[k]=true;
  if(!['auto','left','right'].includes(x.sidebarSide))x.sidebarSide='auto';
  x.home=window.KINAN_HOME.normalize(x.home);
  if(typeof x.bookmarkBarVisible!=='boolean')x.bookmarkBarVisible=true;
  // Every item the shell knows (ui/app.js KNOWN_TOOLBAR_ITEMS): one missing here is dropped from the saved toolbar when
  // Settings opens (the media panel vanished so on the owner's profile, 2026-12-11; scripts/toolbar-build-qa.js).
  const toolbar=['home','split','bookmark','downloads','adblock','private','vpn','extensions','videoSkip','screenshot','mediaPanel','priceWatch','history','bookmarks','settings','hark','canvas','pdfEditor'];
  x.toolbarItems=Array.isArray(x.toolbarItems)?[...new Set(x.toolbarItems.filter(id=>toolbar.includes(id)))]:[...toolbar.slice(0,8),'videoSkip','screenshot','mediaPanel','priceWatch','pdfEditor','hark','canvas'];
  // Logical sides: 'nav' next to back/forward (right in Arabic, left in English) and 'menu' by the main menu.
  // Older profiles saved the Arabic physical side, so 'right' reads as 'nav' and 'left' as 'menu'.
  const sides=x.toolbarSides&&typeof x.toolbarSides==='object'?x.toolbarSides:{},defaultSides={home:'nav',split:'nav',bookmark:'nav',hark:'nav',...Object.fromEntries(window.KINAN_ADDONS.toolbarIds().map(id=>[id,'pack'])),mediaPanel:'pack'};
  const logical=side=>side==='nav'||side==='right'?'nav':side==='menu'||side==='left'?'menu':side==='pack'?'pack':null;
  x.toolbarSides=Object.fromEntries(toolbar.map(id=>[id,logical(sides[id])||defaultSides[id]||'menu']));
  if(!['small','normal','large','xl'].includes(x.fontScale))x.fontScale='normal';
  x.look=window.KINAN_THEME.normalizeLook(x.look);
  x.savedThemes=(Array.isArray(x.savedThemes)?x.savedThemes:[]).map(savedThemeOf).filter(Boolean).slice(0,SAVED_THEMES_MAX);
  return x;
 }

 // Settings show only what matters. A sentence worth knowing sits behind one small «?» at the end of the label of the
 // setting it explains, read as a translucent tip on hover or focus; explanations that only restate the control are
 // gone. A group or fold title never carries a «?».
 // note(key) keeps a status line (loading, empty, private window) as text, drops a removed explanation, and marks
 // a tip for attachHints, which puts it on its setting row.
 const NOTE_DROP=new Set(['kxFloatingBrowserNote','kxFloatingBrowserHint','kxThemeNote',
  'kxKinanVpnEngineNote',
  'kxUpdateFeedNote','screenshotCardNote','videoSkipDescription','setupReplayNote','kxAccessibilityDescription','kxKinanVpnProtection',
  'kxDefaultBrowserNote','kxCardFloatingNote','kxCardSolidNote','kxCustomGroupLookNote']);
 const NOTE_HINT=new Set(['knRemoveCheckedNote','kcLiveHintsNote','kxVpnDescription','kxWarpDescription','kxBrowserVpnDescription','kxBrowserVpnLimits','kxKinanVpnDescription','kxVpnWarning',
  'downloadScanSettingNote','httpsFirstSettingNote','stripTrackingSettingNote','quickPeekNoHistoryNote','kxPerfRestoredNote','tabSleepNote','tabSleepNeverNote','kxUpdateAutoNote',
  'backupNote','accountsNote','autofillOnLoadNote','chromeImportNote','vaultNeverNote',
  'vaultSecurityNote','kxPrivacyNotice','diagnosticsNote','shortcutCaptureHint','kxDefaultSetHint',
  'kxTrTargetNote','kxTrAlwaysNote','kxTrGoogleNote','kxTrSelectionNote','kxTrAddNote','priceWatchCompareNote','priceWatchStoresNote']);
 // Inside the Customize window (studioDraw, set while drawStudio draws the cards) there are titles and controls only:
 // no note, no «?» tip and no card subtitle (sami, 2026-11-18).
 let studioDraw=false,studioTitleKey='';
 const note=key=>studioDraw||NOTE_DROP.has(key)?'':NOTE_HINT.has(key)?'<span class="kx-hint-pending" hidden data-hint-text="'+tr(key)+'"></span>':'<p class="kx-note">'+tr(key)+'</p>';
 // Where a tip goes: the setting row right before it (the tip follows what it explains), else the first row after it in
 // its block (a description at the top of a group or fold belongs to the first setting there), else the nearest row of
 // the block. Tips that land on the same row share one «?» listing them as bullets. Status lines and action rows of
 // the VPN folds are rows too. The tips stay in the page as hidden sources, so a row drawn again later (a status
 // that refreshes, a list that loads) gets its «?» back, and one that appears later takes the tips waiting for it.
 const HINT_ROW='.kx-home-reset,.kx-toggle,.kx-select,.kx-folder-row,.shortcut-row,.kx-vault-actions,.kx-permission,.kx-privacy-actions,.kx-warp-actions,'+
  '.kx-theme-studio-actions,.kx-fold-body>[role="status"],.kx-fold-body>[role="region"],.kx-fold-body>.kx-action';
 const HINT_BLOCK='details,section.kx-group';
 const hintRowOk=n=>n instanceof Element&&!n.matches('.kx-hint-src,.k-hint')&&n.textContent.trim()!=='';
 // A row itself, or the first/last row inside a container.
 const hintRowIn=(n,last)=>{if(!hintRowOk(n))return null;const inner=[...n.querySelectorAll(HINT_ROW)].filter(hintRowOk);
  if(inner.length)return last?inner[inner.length-1]:inner[0];return n.matches(HINT_ROW)?n:null};
 function hintRowFor(src){
  let prev=src.previousElementSibling;while(prev?.matches('.kx-hint-src,.k-hint'))prev=prev.previousElementSibling;
  const before=prev&&!prev.matches('h3,h4,summary')?hintRowIn(prev,true):null;if(before)return before;
  for(let next=src.nextElementSibling;next;next=next.nextElementSibling){if(next.matches(HINT_BLOCK))break;const row=hintRowIn(next,false);if(row)return row}
  const block=src.closest(HINT_BLOCK)||src.parentElement;
  return block?[...block.querySelectorAll(HINT_ROW)].filter(n=>hintRowOk(n)&&n.closest(HINT_BLOCK)===block)[0]||null:null;
 }
 // The end of the row's label: inside its first span when the row is «label text + control», after the label text
 // when the text is bare, after a lone action button, else at the end of the row.
 function placeHint(row,mark){
  if(row.matches('.kx-fold-body>.kx-action')){row.after(mark);return}
  // A bare label («words<select>», Settings › Performance) gets its own span first: the «?» then ends the words instead of
  // standing alone in the middle of the row (audit 2026-12-06).
  if(row.matches('.kx-toggle,.kx-select,.kx-folder-row,.shortcut-row,.kx-permission')&&row.firstChild?.nodeType===3&&row.firstChild.textContent.trim()){
   const words=document.createElement('span');while(row.firstChild?.nodeType===3)words.append(row.firstChild);row.prepend(words);
  }
  const label=row.querySelector(':scope>span:first-child');
  if(label&&row.matches('.kx-toggle,.kx-select,.kx-folder-row,.shortcut-row,.kx-permission')&&row.children.length>1){label.append(mark);return}
  const control=row.matches('.kx-select,.kx-permission')?[...row.children].find(c=>!c.matches('.k-hint')):null;
  if(control&&row.firstChild!==control){row.insertBefore(mark,control);return}
  row.append(mark);
 }
 const hintMarkOn=(row,mark)=>mark.isConnected&&(row.contains(mark)||row.nextElementSibling===mark);
 function attachHints(root){
  if(!root||!window.KINAN_HINT)return;
  for(const pending of root.querySelectorAll('.kx-hint-pending'))pending.className='kx-hint-src';
  const wanted=new Map();
  for(const src of root.querySelectorAll('.kx-hint-src')){
   const text=String(src.dataset.hintText||'').replace(/\s+/g,' ').trim(),row=text&&hintRowFor(src);if(!row)continue;
   const list=wanted.get(row)||[];if(!list.includes(text))list.push(text);wanted.set(row,list);
  }
  const kept=new Set();
  for(const mark of root.querySelectorAll('.k-hint[data-kx-tip]')){
   const row=mark.kxRow,list=row&&wanted.get(row);
   if(list&&!kept.has(row)&&hintMarkOn(row,mark)&&mark.dataset.kHint===list.join('\n'))kept.add(row);else mark.remove();
  }
  for(const [row,list] of wanted){if(kept.has(row))continue;
   const mark=window.KINAN_HINT.node(list);if(!mark)continue;mark.dataset.kxTip='';mark.kxRow=row;placeHint(row,mark)}
 }
 // Parts drawn later (update status, VPN, add-ons) carry tips too: attach them whenever they land. Nothing changes
 // when every tip already sits on its row, so this settles after one pass.
 let hintQueued=false;
 new MutationObserver(()=>{if(hintQueued)return;hintQueued=true;queueMicrotask(()=>{hintQueued=false;
  if(document.querySelector('.kx-hint-pending,.kx-hint-src'))attachHints(document.body)})}).observe(document.body,{childList:true,subtree:true});
 // Keeps each dependents() block in step with its switch (data-kx-controls). A switch flipped in place slides its block
 // open or closed. Most switches draw their page again after saving: the fresh block then starts from the old state
 // and slides to the new one, so the motion is the same either way. Closed blocks are inert (no tabbing into them).
 // A block can be drawn again while it is still sliding, or after its slide (a switch that saves and redraws later,
 // like the ad blocker waiting for its engine): the fresh block then carries on from where the old one was (a negative
 // transition delay, set in the same frame from the start state so no frame shows the old height) or simply shows the end
 // state. It never starts the same slide again, which was the shake.
 const DEP_SLIDE_MS=260;
 let depPending=null,depQueued=false;const depMotion=new Map();
 function setDependents(wrap,on,animate,elapsed=0){
  clearTimeout(wrap.kxDepTimer);
  if(!animate)wrap.classList.add('kx-dep-instant');else{wrap.classList.add('kx-dep-moving');wrap.style.transitionDelay=elapsed>0?'-'+Math.round(elapsed)+'ms':''
   // Agreed motion 3e: opening, the rows come in one after another (experience-v2.css kx-dep-row, opacity and transform);
   // a block drawn again mid-slide carries on with them where they were.
   if(on){let i=0;for(const row of wrap.querySelectorAll(':scope>.kx-dependents-inner>*'))row.style.setProperty('--kx-dep-i',String(Math.min(3,i++)));
    wrap.style.setProperty('--kx-dep-elapsed',Math.round(elapsed)+'ms')}}
  wrap.classList.toggle('kx-dep-off',!on);wrap.inert=!on;
  if(on)wrap.removeAttribute('aria-hidden');else wrap.setAttribute('aria-hidden','true');
  if(!animate){void wrap.offsetHeight;wrap.classList.remove('kx-dep-instant')}
  else{depMotion.set(wrap.dataset.kxDepends,{on,at:performance.now()-elapsed});
   // Chrome holds a height (grid-template-rows) transition that starts in the same frame as opacity/transform ones until
   // the compositor reports their start: two or three frames (~60ms) of a still block after the switch moves. Give every
   // slide that just started this moment as its start, so the block moves on the very next frame.
   const start=performance.now();
   for(const a of wrap.getAnimations({subtree:true}))if(a.pending&&a.startTime===null)a.startTime=start;
   wrap.kxDepTimer=setTimeout(()=>{wrap.classList.remove('kx-dep-moving');wrap.style.transitionDelay=''},Math.max(0,DEP_SLIDE_MS+60-elapsed))}
 }
 function syncDependents(){
  for(const wrap of document.querySelectorAll('[data-kx-depends]')){
   // The nearest switch of that name (Settings and the customize panel can both be drawn).
   const name=wrap.dataset.kxDepends;let control=null;
   for(let node=wrap.parentElement;node&&!control;node=node.parentElement)control=node.querySelector('input[data-kx-controls="'+name+'"]');
   if(!control)continue;
   const on=control.checked,shown=!wrap.classList.contains('kx-dep-off');
   if(!wrap.dataset.kxDepReady){
    wrap.dataset.kxDepReady='1';
    const motion=depMotion.get(name),now=performance.now();
    const sliding=motion&&motion.on===on&&now-motion.at<DEP_SLIDE_MS;
    // Agreed motion 3e: flipped back while the old block was still sliding the other way: the fresh block turns round from
    // the height the old one had reached (it has done that much of the way back), never from the far end.
    const turning=motion&&motion.on!==on&&now-motion.at<DEP_SLIDE_MS&&depPending&&depPending.name===name&&depPending.at>motion.at;
    const slidSinceFlip=motion&&depPending&&motion.at>=depPending.at;
    if(turning){setDependents(wrap,!on,false);setDependents(wrap,on,true,Math.max(0,DEP_SLIDE_MS-(now-motion.at)))}
    else if(sliding){setDependents(wrap,!on,false);setDependents(wrap,on,true,performance.now()-motion.at)}
    else if(!slidSinceFlip&&depPending&&depPending.name===name&&Date.now()<depPending.until&&depPending.from!==on){setDependents(wrap,depPending.from,false);setDependents(wrap,on,true)}
    else if(shown!==on)setDependents(wrap,on,false);
    continue;
   }
   if(shown!==on)setDependents(wrap,on,true);
  }
 }
 const queueDependents=()=>{if(depQueued)return;depQueued=true;queueMicrotask(()=>{depQueued=false;syncDependents()})};
 // The state before the flip is read on pointerdown/keydown, before any handler redraws or reverts the switch.
 for(const type of ['pointerdown','keydown'])document.addEventListener(type,e=>{const c=e.target.closest?.('input[data-kx-controls]');if(c)depPending={name:c.dataset.kxControls,from:c.checked,until:Date.now()+2000,at:performance.now()}},true);
 for(const type of ['change','click'])document.addEventListener(type,e=>{if(e.target.closest?.('input[data-kx-controls]'))queueDependents()},true);
 new MutationObserver(()=>{if(document.querySelector('[data-kx-depends]:not([data-kx-dep-ready])'))queueDependents()}).observe(document.body,{childList:true,subtree:true});
 const pick=(attr,current,values)=>'<div class="kx-choices">'+values.map(([v,key])=>
  '<button type="button" '+attr+'="'+v+'" class="'+(current===v?'selected':'')+'">'+tr(key)+'</button>').join('')+'</div>';
 // Sites allowed to start several downloads in a row (downloads-controller.js remembers "Always allow").
 const multiDownloadSites=b=>{const list=Array.isArray(b.multiDownloadAllowed)?b.multiDownloadAllowed:[];
  return '<div class="kx-subgroup" id="kxMultiDownloadSites"><p class="kx-note"><strong>'+tr('multiDownloadSites')+'</strong></p>'+
   (list.length?list.map(origin=>'<div class="kx-folder-row"><span dir="ltr">'+esc(origin.replace(/^https?:\/\//,''))+'</span><button type="button" data-kx-multi-remove="'+esc(origin)+'">'+tr('multiDownloadRemove')+'</button></div>').join(''):
   note('multiDownloadSitesEmpty'))+'</div>'};
 // Dependent settings (Sami, batch 3): a switch with settings that only matter while it is on hides them when it is
 // off and shows them when it is on, sliding open and closed. The switch carries data-kx-controls="<name>" (toggle's
 // fourth argument, or controls(name) inside a hand-written input) and its settings are wrapped in dependents(name,on,
 // html). syncDependents() keeps every pair in step, also after a page is drawn again. New settings use these two.
 const controls=name=>' data-kx-controls="'+name+'"';
 const dependents=(name,on,html)=>'<div class="kx-dependents'+(on?'':' kx-dep-off')+'" data-kx-depends="'+name+'"'+(on?'':' inert aria-hidden="true"')+'><div class="kx-dependents-inner">'+html+'</div></div>';
 const toggle=(key,label,value,owns)=>'<label class="kx-toggle"><span>'+tr(label)+'</span>'+
  '<input data-kx-pref="'+key+'" type="checkbox" role="switch" aria-label="'+tr(label)+'" '+(value?'checked':'')+(owns?controls(owns):'')+'></label>';
 const link=(action,key)=>'<button type="button" class="kx-action" data-kx-action="'+action+'" title="'+tr(key)+'"><span aria-hidden="true" class="kx-action-icon">'+(action.startsWith('clear-')?(KinanIcons.svg("trash")):action==='dns-test'?(KinanIcons.svg("reload")):action.includes('refresh')?(KinanIcons.svg("reload")):action.includes('import')?(KinanIcons.svg("upload")):action.includes('download')?(KinanIcons.svg("download")):action.startsWith('legal-')?(KinanIcons.svg("legal")):(KinanIcons.svg("open-external")))+'</span><span>'+tr(key)+'</span></button>';
 // Settings cards (Sami, batch 4): every section is one card under a heading with a small coloured icon tile and a
 // one-line subtitle (kxSub_<key> in i18n). GROUP_META gives each section its icon (from kinan-icons.js) and tile colour;
 // a new group(key) needs an entry here and its subtitle in Arabic and English (settings-cards-qa checks it).
 const GROUP_META={siteStyles:['site-styles','violet'],weather:['weather-sun','amber'],kxStudioMotion:['motion','slate'],kxBookmarkBarName:['bookmarks','blue'],sites:['link','blue'],apps:['desktop-app','teal'],kxColorTint:['appearance','violet'],videoSkipTitle:['video-skip','rose'],pdfEditorTitle:['pdf-editor','rose'],priceWatchTitle:['price-watch','teal'],siteAppsTitle:['app','teal'],vsubTitle:['subtitles','rose'],vaultTitle:['key','amber'],vaultNeverTitle:['key','slate'],sitePermissionsAll:['privacy','green'],shortcutTitle:['keyboard','violet'],screenshotTitle:['screenshot','teal'],siteDarkTitle:['site-styles','violet'],siteTextSizeTitle:['text-size','violet'],siteStylesStepsTitle:['help','slate'],hbCardStyle:['appearance','violet'],hbVisible:['eye','slate'],kxVpn:['vpn','blue'],kxUpdates:['update','blue'],kxUpdateFeed:['update','blue'],kxTranslationTitle:['language','teal'],kxTrModelsTitle:['language-pack','teal'],kxThemeTitle:['appearance','violet'],kxSystem:['system','slate'],kxStudioSaveTitle:['save','violet'],kxStudioPacks:['appearance','slate'],kxStudioMine:['appearance','violet'],kxStartup:['startup','blue'],kxSiteData:['archive','amber'],kxSecurityTitle:['lock','green'],kxDnsTitle:['globe','green'],kxSearch:['search','blue'],kxResetTitle:['reset','rose'],kxResetSettings:['reset','rose'],kxProfile:['profile','violet'],kxPrivacyForSite:['privacy','green'],kxPerformance:['performance','green'],kxTabBehavior:['tab-search','violet'],kxVerticalTabs:['tab-search','violet'],kxLookRadius:['customize','violet'],kxLookFont:['font','violet'],kxLookDensity:['list','violet'],kxLanguageTitle:['language','teal'],kxIconsTitle:['grid','violet'],kxFloatingBrowser:['floating-browser','teal'],kxDownloads:['download','blue'],kxPrinting:['print','blue'],kxDefaultBrowser:['check-circle','blue'],kxColorsSuggested:['customize','violet'],kxGradientsTitle:['appearance','violet'],kxGradPicker:['customize','violet'],kxCards:['cards','violet'],kxAppearance:['appearance','violet'],kxAccessibility:['accessibility','blue'],knTitle:['sticky-note','amber'],fieldMemoryTitle:['form','amber'],diagnosticsTitle:['diagnostics','slate'],cookieManagerTitle:['archive','amber'],backupTitle:['upload','green'],adBlocker:['ad-blocker','rose'],accountsTitle:['user-plus','violet'],hbShortcuts:['link','amber'],hbDailyCard:['clock','violet'],hbSportsCard:['football','teal'],kxWallSource:['appearance','violet'],kxWallAdjust:['customize','violet'],kxSidePanelTitle:['sidebar','violet']};
 // Cards that only the Customize window draws: titles only, no subtitle (kxSub_) at all (sami, 2026-11-18).
 const STUDIO_GROUPS=new Set(['kxStudioMotion','kxBookmarkBarName','sites','apps','kxStudioSaveTitle','kxStudioMine','kxStudioPacks','kxColorsSuggested','kxGradientsTitle','kxGradPicker','kxWallSource','kxWallAdjust','kxLookFont','kxLookDensity','kxLookRadius','hbDailyCard','weather','hbShortcuts','hbSportsCard','hbVisible','hbCardStyle','kxIconsTitle','kxSidePanelTitle','kxThemeTitle','kxTabBehavior']);
 const groupHead=(key,o={})=>{const m=GROUP_META[key];return '<h3>'+(m?'<span class="kx-head-icon" data-tile="'+m[1]+'" aria-hidden="true">'+KinanIcons.svg(m[0])+'</span><span class="kx-head-text"><span class="kx-head-title">'+tr(key)+'</span>'+(studioDraw||STUDIO_GROUPS.has(key)?'':'<small class="kx-head-sub">'+tr('kxSub_'+key)+'</small>')+'</span>':tr(key))+(o.chip||'')+(o.sw?'<span class="kx-card-switch">'+o.sw+'</span>':'')+'</h3>'};
 // B+ (feat/settings-bplus): an add-on card is the same group() with o.addon (its id), an optional status chip
 // (o.chip), its main switch in the heading row (o.sw, outside the fold button) and o.off (options fade, disabled).
 // o.fold: a card that folds in the appearance window (only the wallpaper cards on the Themes page), folded at first.
 const group=(key,content,o={})=>'<section class="kx-group'+(o.addon?' kx-card'+(o.off?' kx-card-off':''):'')+'" data-kx-group="'+key+'"'+(o.addon?' data-kx-addon="'+o.addon+'"':'')+(o.fold?' data-kx-collapsible':'')+'>'+(key===studioTitleKey?'':groupHead(key,o))+content+'</section>';
 // An add-on's «Advanced settings» page: one card with no heading (the page title names it).
 const advPage=(id,content)=>'<section class="kx-group kx-adv-page" data-kx-addon="'+id+'">'+content+'</section>';
 // Destructive actions sit in their own small card after the section they belong to: the label, a caption under it and
 // a soft red button carrying the same data-* the handlers already listen to.
 const dangerRow=(label,caption,attrs,button)=>'<div class="kx-danger-row"><span class="kx-row-label">'+tr(label)+(studioDraw?'':'<small>'+tr(caption)+'</small>')+'</span><button type="button" class="kx-danger-btn" '+attrs+'><span aria-hidden="true">'+KinanIcons.svg('trash')+'</span><span>'+tr(button)+'</span></button></div>';
 // A row that opens another window or page: the label, a caption under it and a small accent button at the end.
 const linkRow=(label,caption,action,button)=>'<div class="kx-select kx-link-row"><span class="kx-row-label">'+tr(label)+(studioDraw?'':'<small>'+tr(caption)+'</small>')+'</span><button type="button" class="kx-row-button" data-kx-action="'+action+'"><span aria-hidden="true">'+KinanIcons.svg('open-external')+'</span><span>'+tr(button)+'</span></button></div>';
 const dangerCard=(rows,key)=>'<section class="kx-group kx-danger-card"'+(key?' data-kx-group="'+key+'">'+groupHead(key):'>')+rows+'</section>';
 // A choice of two or three (mode, font size): a segmented control in the row, the label at the start.
 const segmented=(label,attr,current,values)=>'<div class="kx-select kx-seg-row"><span>'+tr(label)+'</span><div class="kx-choices kx-seg" role="radiogroup" aria-label="'+tr(label)+'">'+
  values.map(([v,key])=>'<button type="button" role="radio" '+attr+'="'+v+'" aria-checked="'+(current===v)+'" class="'+(current===v?'selected':'')+'">'+tr(key)+'</button>').join('')+'</div></div>';
 // The same segmented control as the only thing in its card, under the card's own title (UX audit 2026-12-11, item 7: Customize's
 // font, corners and density were bordered chips and separate filled buttons, a third and a second style). wrap lets a long
 // list (the fonts) take a second line inside the one track.
 const segStrip=(label,attr,current,values,wrap)=>segmented(label,attr,current,values).replace('<span>'+tr(label)+'</span>','').replace('class="kx-choices kx-seg"','class="kx-choices kx-seg'+(wrap?' kx-seg-wrap':'')+'"');
 // Agreed motion 3a (owner 2026-12-09): picking an option slides ONE shared pill from the old option to the new one (transform
 // only, --ease-spring through KinanMotion) instead of one fill blinking out and another in. The settings page is drawn again
 // after a pick, so the old option is measured on the press and the new one found on the next frames by the strip's label.
 // The pill wears the legal-switch selected look itself (kinan-motion.css §9), never a copy of an option's computed fill
 // (that copy caught half-faded gradients, 2026-12-19); the new option's own fill waits under it until the pill lands.
 // Reduced motion: no pill. scripts/seg-pill-runtime.js.
 const segGlide=(seg,now,from)=>{
  const box=seg.getBoundingClientRect(),to=now.getBoundingClientRect();if(!to.width||!from.width)return;
  const dx=from.left-to.left,dy=from.top-to.top,sx=from.width/to.width,sy=from.height/to.height;
  if(Math.abs(dx)<1&&Math.abs(dy)<1)return;
  seg.querySelector(':scope>.kx-seg-pill')?.remove();
  const pill=document.createElement('span');pill.className='kx-seg-pill';pill.setAttribute('aria-hidden','true');
  Object.assign(pill.style,{left:(to.left-box.left-seg.clientLeft)+'px',top:(to.top-box.top-seg.clientTop)+'px',width:to.width+'px',height:to.height+'px'});
  seg.prepend(pill);
  for(const [k,v] of [['background','transparent'],['box-shadow','none']])now.style.setProperty(k,v,'important');
  const done=()=>{pill.remove();now.style.removeProperty('background');now.style.removeProperty('box-shadow')};
  const run=pill.animate([{transform:'translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')'},{transform:'none'}],{duration:KinanMotion.ms('--t-med'),easing:KinanMotion.spring()});
  run.onfinish=done;run.oncancel=done;
 };
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('.kx-seg>button'),seg=button?.parentElement;
  if(!seg||button.classList.contains('selected')||typeof KinanMotion==='undefined'||KinanMotion.reduced())return;
  const old=seg.querySelector(':scope>button.selected');if(!old)return;
  const box=seg.getBoundingClientRect(),o=old.getBoundingClientRect(),label=seg.getAttribute('aria-label')||'',index=[...seg.querySelectorAll(':scope>button')].indexOf(button);
  let tries=0;
  const look=()=>{
   const target=seg.isConnected?seg:[...document.querySelectorAll('.kx-seg')].find(s=>(s.getAttribute('aria-label')||'')===label);
   const now=target?.querySelector(':scope>button.selected');
   if(!now||now===old||[...target.querySelectorAll(':scope>button')].indexOf(now)!==index){if(++tries<6)requestAnimationFrame(look);return}
   if(KinanMotion.reduced())return;
   const nb=target.getBoundingClientRect(); // the strip may be drawn again a little elsewhere: the old place is kept relative to it
   segGlide(target,now,{left:o.left-box.left+nb.left,top:o.top-box.top+nb.top,width:o.width,height:o.height});
  };
  requestAnimationFrame(look);
 },true);
