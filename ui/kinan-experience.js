'use strict';
/* Original KINAN browser interface; Brave-inspired organization, no Brave assets. */
window.KINAN_EXPERIENCE=function(h){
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
 // The interface size (pref.fontScale, the shell zoom): one control drawn in Settings › Accessibility and in Customize ›
 // Fonts, both saved by the same data-kx-font-scale change handler.
 const interfaceSize=()=>'<label class="kx-select">'+tr('kxAccessibilityScale')+'<select data-kx-font-scale>'+
  [['small','kxAccessibilityCompact'],['normal','kxAccessibilityNormal'],['large','kxAccessibilityLarge'],['xl','kxAccessibilityXL']]
   .map(([id,label])=>'<option value="'+id+'" '+(ensure().fontScale===id?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select></label>';
 // The sticky-note options, in Settings → الملاحظات اللاصقة (under its «shown» switch) and in Card settings. The
 // controls are handled in app-sticky-notes.js (data-kn-*). The rail's note button never hides, so it has no switch.
 const KN_CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
 const knSwitch=(on,label,key,owns)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kn-pref="'+key+'" '+(on?'checked':'')+(owns?controls(owns):'')+'></label>';
 function stickyNotesOptions(x){
  const KN=window.KINAN_STICKY_NOTES;
  return knSwitch(x.removeChecked,'knRemoveChecked','removeChecked')+note('knRemoveCheckedNote')+
   knSwitch(x.askDelete,'knAskDelete','askDelete')+
   '<div class="kx-select kn-row"><span>'+tr('knDefaultColor')+'</span><div class="kn-swatches" role="group" aria-label="'+tr('knDefaultColor')+'">'+
    KN.COLORS.map(c=>'<button type="button" class="kn-sw" data-kn-default-color="'+c+'" style="--d:'+KN.SWATCH[c]+'" aria-pressed="'+(x.color===c)+'" title="'+tr('knColor_'+c)+'" aria-label="'+tr('knColor_'+c)+'">'+(x.color===c?KN_CHECK:'')+'</button>').join('')+'</div></div>'+
   segmented('knFontSize','data-kn-font',x.fontSize,[['small','knFontSmall'],['normal','knFontNormal'],['large','knFontLarge']]);
 }
 // Settings → Add-ons → مراقب الأسعار (price watcher). The card is drawn here so every row keeps the add-on card's
 // shapes; ui/app-price-watch.js fills the saved values and the watched-product list into these controls.
 const PRICE_WATCH_INTERVALS=[60,180,360,720,1440];
 const PRICE_WATCH_MIN_DROPS=[0,1,2,3,5,10];
 function priceWatchSettings(){
  const priv=getBrowser().private,onToolbar=ensure().toolbarItems.includes('priceWatch');
  const minDrop=PRICE_WATCH_MIN_DROPS.map(value=>'<option value="'+value+'">'+(value?value+'%':tr('priceWatchMinDropAny'))+'</option>').join('');
  return addonCard('priceWatch','priceWatchTitle',
   (priv?'<p class="kx-note">'+tr('priceWatchPrivateNote')+'</p>':'')+
   '<label class="kx-toggle"><span>'+tr('priceWatchIcon')+'</span><input type="checkbox" role="switch" data-kx-price-icon '+(onToolbar?'checked':'')+'></label>'+
   '<label class="kx-toggle"><span>'+tr('priceWatchEnabled')+'</span><input type="checkbox" role="switch" data-kx-price-enabled'+controls('priceWatch')+' checked></label>'+
   dependents('priceWatch',true,
    '<label class="kx-toggle"><span>'+tr('priceWatchNotify')+'</span><input type="checkbox" role="switch" data-kx-price-notify checked></label>'+
    '<label class="kx-select"><span>'+tr('priceWatchMinDrop')+'</span><select data-kx-price-mindrop>'+minDrop+'</select></label>'+
    '<label class="kx-select"><span>'+tr('priceWatchEvery')+'</span><select data-kx-price-interval>'+PRICE_WATCH_INTERVALS.map(m=>'<option value="'+m+'">'+tr('priceWatchEvery'+m)+'</option>').join('')+'</select></label>'+
    // Price compare: its switch only. The country and city come from the weather card or the IP (main.js), never a list.
    '<label class="kx-toggle"><span>'+tr('priceWatchCompareEnabled')+'</span><input type="checkbox" role="switch" data-kx-price-compare-enabled checked></label>'+note('priceWatchCompareNote')+
    '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-price-add>'+tr('priceWatchAddCurrent')+'</button>'+
     '<button type="button" class="kx-action" data-kx-price-link-toggle>'+tr('priceWatchAddLink')+'</button>'+
     '<button type="button" class="kx-action" data-kx-price-check>'+tr('priceWatchCheckNow')+'</button></div>'+
    '<form class="kx-price-watch-link" data-kx-price-link-form hidden><input type="url" name="url" dir="ltr" autocomplete="off" spellcheck="false" placeholder="'+tr('priceWatchAddLinkPlaceholder')+'" aria-label="'+tr('priceWatchAddLink')+'"><button type="submit" class="kx-action">'+tr('priceWatchAddLinkButton')+'</button></form>'+
    '<div id="kxPriceWatchSummary" class="kx-price-watch-summary" aria-live="polite"></div>'+
    '<div id="kxPriceWatchList" class="kx-price-watch-list" role="list" aria-live="polite"><p class="kx-note">'+tr('priceWatchLoading')+'</p></div>')+
   // Discount coupons live in this card: they are the price watcher's checkout half (electron/coupons.js).
   '<label class="kx-toggle"><span>'+tr('couponsEnabled')+'</span><input type="checkbox" role="switch" data-kx-coupons-enabled checked></label>'+note('couponsSettingsNote')+
   '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-coupons-update>'+tr('couponsUpdateList')+'</button>'+
    '<button type="button" class="kx-action" data-kx-coupons-clear-disabled>'+tr('couponsClearDisabled')+'</button></div>'+
   '<p class="kx-note" id="kxCouponsMeta" aria-live="polite"></p>'+
   linkRow('priceWatchCustomize','priceWatchCustomizeNote','price-watch-icons','priceWatchOpenCustomize')+
   dangerRow('priceWatchClear','priceWatchClearNote','data-kx-price-clear="1"','priceWatchClearButton')
  );
 }
 // Site apps (owner 2026-12-11): part of the browser, not an add-on, so a page of its own in the Browsing group; the
 // address bar offers «install» and «open in app» per site. ui/app-site-apps.js fills the body.
 function siteAppsSettings(){
  return group('siteAppsTitle',
   '<div id="kxSiteAppsBody" role="region" aria-live="polite"><p class="kx-note">'+tr('siteAppsLoading')+'</p></div>');
 }
 // Settings → Add-ons → محرّر بي دي إف (owner 2026-12-08, docs/design/pdf-editor/PROPOSAL.ar.md §5.1): its switch in the
 // heading, then the toolbar icon, «افتح في المحرّر» over Chromium's viewer, «تحرير» in Downloads, the shortcut (changed on
 // the Shortcuts page, where conflicts are refused) and the privacy line. The editor never opens PDFs instead of the viewer.
 function pdfEditorSettings(){
  const x=ensure(),on=x.pdfEditorEnabled!==false,key=(window.KINAN_SHORTCUTS?.bindings(getBrowser().shortcuts||{})||{}).pdfEditor||'';
  return addonCard('pdfEditor','pdfEditorTitle','<div class="kx-internal-addon">'+
   '<label class="kx-toggle"><span>'+tr('pdfEditorIcon')+'</span><input type="checkbox" role="switch" data-kx-pdf-icon '+(x.toolbarItems.includes('pdfEditor')?'checked':'')+'></label>'+
   toggle('pdfEditorViewerButton','pdfEditorViewerButton',x.pdfEditorViewerButton!==false)+toggle('pdfEditorDownloadsEdit','pdfEditorDownloadsEdit',x.pdfEditorDownloadsEdit!==false)+
   '<div class="kx-select kx-link-row"><span class="kx-row-label">'+tr('pdfEditorShortcut')+'<small>'+tr('pdfEditorShortcutNote')+'</small></span>'+
    (key?'<kbd class="kx-kbd" dir="ltr" data-kx-pdf-key>'+esc(key)+'</kbd>':'')+'<button type="button" class="kx-row-button" data-kx-action="open-shortcuts"><span aria-hidden="true">'+KinanIcons.svg('keyboard')+'</span><span>'+tr('pdfEditorShortcutOpen')+'</span></button></div>'+
   note('pdfEditorPrivacy')+'</div>',
   {sw:'<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('pdfEditorEnabled')+'</span><input type="checkbox" role="switch" data-kx-pref="pdfEditorEnabled" '+(on?'checked':'')+'></label>',off:!on});
 }
 // Arabic video subtitles (electron/subtitles/video-subtitles.js). The card is drawn here with the shared helpers;
 // ui/app-video-subtitles.js fills the saved values in and saves changes. Key and password boxes are never filled: the
 // main process says only whether each one is saved.
 const VSUB_BACKGROUNDS=[0,25,40,60,75,90];
 const VSUB_ORDERS=['subdl,opensubtitles','opensubtitles,subdl','subdl','opensubtitles'];
 function videoSubtitlesSettings(){
  const priv=getBrowser().private;
  const secret=(field,label,type)=>'<label class="kx-select"><span>'+tr(label)+' <small data-kx-vsub-state="'+field+'"></small></span>'+
   '<input type="'+type+'" dir="ltr" autocomplete="off" spellcheck="false" data-kx-vsub-secret="'+field+'" aria-label="'+tr(label)+'"></label>';
  return addonCard('videoSubtitles','vsubTitle',
   (priv?'<p class="kx-note">'+tr('vsubPrivateNote')+'</p>':'')+
   dependents('videoSubtitles',true,
    note('vsubHow')+
    segmented('vsubFontSize','data-kx-vsub-font','normal',[['small','vsubFontSmall'],['normal','vsubFontNormal'],['large','vsubFontLarge']])+
    '<label class="kx-select"><span>'+tr('vsubBackground')+'</span><select data-kx-vsub-background>'+VSUB_BACKGROUNDS.map(v=>'<option value="'+v+'">'+tr('vsubBg'+v)+'</option>').join('')+'</select></label>'+
    '<label class="kx-toggle"><span>'+tr('vsubAudioSync')+'</span><input type="checkbox" role="switch" data-kx-vsub-audio checked></label>'+note('vsubAudioSyncNote')+
    note('vsubShortcuts')+
    '<h4 class="kx-sub">'+tr('vsubSourcesTitle')+'</h4>'+note('vsubSourcesNote')+
    '<label class="kx-select"><span>'+tr('vsubProviders')+'</span><select data-kx-vsub-order>'+VSUB_ORDERS.map(v=>'<option value="'+v+'">'+tr('vsubOrder_'+v.replace(',','_'))+'</option>').join('')+'</select></label>'+
    '<form data-kx-vsub-form>'+secret('subdlKey','vsubSubdlKey','password')+secret('osKey','vsubOsKey','password')+secret('osUser','vsubOsUser','text')+secret('osPassword','vsubOsPassword','password')+
     '<label class="kx-select"><span>'+tr('vsubProxy')+'</span><input type="url" dir="ltr" autocomplete="off" spellcheck="false" data-kx-vsub-proxy placeholder="https://" aria-label="'+tr('vsubProxy')+'"></label>'+note('vsubProxyNote')+
     '<div class="kx-inline-actions"><button type="submit" class="kx-action">'+tr('vsubSave')+'</button></div></form>'+
    '<p class="kx-note" data-kx-vsub-message role="status" aria-live="polite"></p>'+
    '<h4 class="kx-sub">'+tr('vsubSitesOff')+'</h4><div id="kxVsubSites"></div>'+
    '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-vsub-action="clearOffsets">'+tr('vsubClearOffsets')+'</button>'+
     '<button type="button" class="kx-action" data-kx-vsub-action="clearCache">'+tr('vsubClearCache')+'</button></div>'),
   {sw:'<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('vsubEnabled')+'</span><input type="checkbox" role="switch" data-kx-vsub-enabled'+controls('videoSubtitles')+' checked></label>'});
 }
 function stickyNotesSettings(){
  const x=window.KINAN_STICKY_NOTES.normalizePrefs(p().stickyNotes);
  // Add-ons card: its «shown» switch is the same preference Home elements and Card settings use, so turning the notes
  // off here turns them off there (and back).
  return addonCard('stickyNotes','knTitle',
   (getBrowser().private?'<p class="kx-note">'+tr('knPrivateNote')+'</p>':'')+
   knSwitch(x.visible,'knShow','visible','stickyNotes')+dependents('stickyNotes',!!x.visible,stickyNotesOptions(x))+
   dangerRow('knDeleteAll','knDeleteAllNote','data-kn-action="delete-all"','knDeleteAllButton')
  );
 }
 // B+ add-on card: one card per add-on (ad blocker, screenshot, video skip, KINAN VPN). The heading is the shared
 // group() heading (icon tile and subtitle from GROUP_META/kxSub_) plus a status chip and the add-on's main switch.
 const addonCard=(id,key,body,o={})=>group(key,body,{...o,addon:id});
 // Site dark mode: the general mode and the sites that have a choice of their own (electron/site-dark-ipc.js).
 // The list is drawn after the card appears, from the same state the address-bar menu reads.
 const siteDarkRow=(site)=>{const host=esc(site.key);
  return '<div class="kx-select kx-site-dark-row" data-kx-site-dark-row="'+host+'"><span class="kx-site-dark-host" dir="ltr">'+host+'</span>'+
   '<span class="kx-site-dark-tools"><select class="kx-site-dark-set" data-kx-site-dark-set="'+host+'" aria-label="'+host+'">'+
   [['auto','siteDarkFollow'],['on','siteDarkOn'],['off','siteDarkOff']].map(([value,key])=>'<option value="'+value+'" '+
    ((value==='auto'&&typeof site.on!=='boolean')||(value==='on'&&site.on===true)||(value==='off'&&site.on===false)?'selected':'')+'>'+tr(key)+'</option>').join('')+
   '</select><span class="km-actions km-still">'+KinanMotion.action({attrs:'data-kx-site-dark-remove="'+host+'" data-k-tip="'+tr('siteDarkRemove')+'"',label:tr('siteDarkRemove'),name:'trash',danger:true,cls:'kx-site-dark-remove'})+'</span></span></div>'};
 const siteDarkSettings=()=>{setTimeout(()=>{void refreshSiteDarkCard()},0);
  return group('siteDarkTitle','<div id="kxSiteDarkBody" class="kx-site-dark" role="region" aria-live="polite"><p class="kx-note">'+tr('siteDarkSitesLoading')+'</p></div>')};
 async function refreshSiteDarkCard(){
  const body=$('kxSiteDarkBody');if(!body)return;
  let state=null;try{state=await api.siteDarkSites?.()}catch{}
  if(!body.isConnected)return;
  if(!state){body.textContent=tr('siteDarkFailed');return}
  body.innerHTML=segmented('siteDarkMode','data-kx-site-dark-mode',state.mode,[['auto','siteDarkModeAuto'],['always','siteDarkModeAlways'],['never','siteDarkModeNever']])+
   '<h4 class="kx-sub">'+tr('siteDarkSitesTitle')+'</h4>'+
   (state.sites.length?state.sites.map(siteDarkRow).join(''):'<p class="kx-note">'+tr('siteDarkNoSites')+'</p>');
  for(const mode of body.querySelectorAll('[data-kx-site-dark-mode]'))mode.addEventListener('click',()=>{
   void api.siteDarkMode?.(mode.getAttribute('data-kx-site-dark-mode')).then(()=>refreshSiteDarkCard()).catch(()=>{})});
  for(const select of body.querySelectorAll('[data-kx-site-dark-set]'))select.addEventListener('change',()=>{
   const value=select.value,on=value==='auto'?null:value==='on';
   void api.siteDarkSet?.({url:'https://'+select.getAttribute('data-kx-site-dark-set'),on}).then(()=>refreshSiteDarkCard()).catch(()=>{})});
  for(const remove of body.querySelectorAll('[data-kx-site-dark-remove]'))remove.addEventListener('click',()=>{
   void api.siteDarkSet?.({url:'https://'+remove.getAttribute('data-kx-site-dark-remove'),remove:true}).then(()=>refreshSiteDarkCard()).catch(()=>{})});
 }
 // The general text size for every site (electron/site-style-ipc.js): one slider, 100% is the site's own size,
 // and a site's own size from the «مظهر الموقع» window beats it. Built with elements, like the dark card's rows.
 const siteTextSizeSettings=()=>{setTimeout(()=>{void refreshSiteTextSizeCard()},0);
  return group('siteTextSizeTitle','<div id="kxSiteTextSizeBody" role="region" aria-live="polite"><p class="kx-note">'+tr('siteTextSizeNote')+'</p></div>')};
 async function refreshSiteTextSizeCard(){
  const body=$('kxSiteTextSizeBody');if(!body)return;
  let state=null;try{state=await api.siteStyleState?.()}catch{}
  if(!body.isConnected)return;
  if(!state||state.private){const p=document.createElement('p');p.className='kx-note';p.textContent=tr(state?'siteStylesPrivate':'siteTextSizeFailed');body.replaceChildren(p);return}
  const row=document.createElement('label');row.className='kx-range';
  const name=document.createElement('span');name.textContent=tr('siteTextSize');
  const range=document.createElement('input');
  range.type='range';range.min='80';range.max='150';range.step='5';
  range.value=String(state.textScaleDefault||100);
  range.dataset.kxSiteTextSize='';
  range.setAttribute('aria-label',tr('siteTextSize'));
  const out=document.createElement('output');out.textContent=range.value+'%';
  row.append(name,range,out);
  const note=document.createElement('p');note.className='kx-note';note.textContent=tr('siteTextSizeNote');
  body.replaceChildren(note,row);
  let pending=0;
  const save=()=>{void api.siteTextScaleSet?.(Number(range.value)).catch(()=>{})};
  range.addEventListener('input',()=>{
   out.textContent=range.value+'%';
   if(!pending)pending=setTimeout(()=>{pending=0;save()},150);
  });
  range.addEventListener('change',()=>{clearTimeout(pending);pending=0;save()});
 }
 const advRow=(id,disabled=false)=>'<button type="button" class="kx-adv-row km-tint" data-kx-action="ext-adv-'+id+'"'+(disabled?' disabled':'')+'><span>'+tr('kxAdvancedSettings')+'</span>'+KinanIcons.svg('chevron-right')+'</button>';
 const ADV_TITLES={video:'videoSkipTitle',adblock:'adBlocker'};
 (function installSelectScrolling(){
 // Lists open downward everywhere (theme-system.css). Before one opens, the page around the field scrolls so the list
 // fits under it: the nearest scrolling box moves up by what is missing (never past its end).
 const SELECT_LIST_MAX=320;
 function roomForSelect(select){
  if(!(select instanceof HTMLSelectElement)||select.disabled)return;
  const want=Math.min(SELECT_LIST_MAX,select.options.length*36+20)+10,r=select.getBoundingClientRect();
  let box=select.parentElement;
  while(box&&box!==document.body){const y=getComputedStyle(box).overflowY;if((y==='auto'||y==='scroll')&&box.scrollHeight>box.clientHeight)break;box=box.parentElement}
  if(!box||box===document.body)return;
  const bottom=Math.min(box.getBoundingClientRect().bottom,innerHeight),missing=want-(bottom-r.bottom);
  if(missing>0)box.scrollTop=Math.min(box.scrollTop+missing,box.scrollHeight-box.clientHeight);
 }
 document.addEventListener('mousedown',e=>{if(e.button===0&&e.target instanceof HTMLSelectElement)roomForSelect(e.target)},true);
 document.addEventListener('keydown',e=>{if(e.target instanceof HTMLSelectElement&&[' ','Enter','ArrowDown','ArrowUp'].includes(e.key)&&(e.altKey||e.key===' '||e.key==='Enter'))roomForSelect(e.target)},true);
 })();
 const MODE_CHECK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
 const THEME_CHOICES=[['soft','kxThemeLight'],['midnight','kxThemeDark'],['system','kxThemeSystem']];
 // Mode glyphs, drawn for the tiles: a sun with eight short rays, a crescent with one star, a monitor split light/dark.
 const MODE_GLYPH={
  soft:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity=".18"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>',
  midnight:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2z" fill="currentColor" fill-opacity=".18"/><path d="M17.5 3.5v3M16 5h3" stroke-width="1.4"/></svg>',
  system:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16.5V20"/><path d="M12 4.5v12h6.5a2.5 2.5 0 0 0 2.5-2.5V7a2.5 2.5 0 0 0-2.5-2.5z" fill="currentColor" fill-opacity=".3" stroke="none"/></svg>'};
 function modeTiles(current,setup=false){
  return '<div class="kx-mode-tiles" role="radiogroup" aria-label="'+tr('kxThemeTitle')+'">'+THEME_CHOICES.map(([id,label])=>{const on=current===id;
   const binding=setup?'data-ks-k="mode" data-ks-v':'data-kx-theme';
   return '<button type="button" role="radio" '+binding+'="'+id+'" aria-checked="'+on+'" class="kx-mode-tile'+(on?' selected':'')+'">'+
    '<span class="kx-mode-art" data-mode-art="'+id+'" aria-hidden="true"><i class="ma-tabs"><b></b></i><i class="ma-bar"></i><i class="ma-page"><b></b><b></b></i></span>'+
    '<span class="kx-mode-name"><span class="kx-mode-glyph" aria-hidden="true">'+MODE_GLYPH[id]+'</span>'+(on?'<span class="kx-mode-check">'+MODE_CHECK+'</span>':'')+tr(label)+'</span></button>'}).join('')+'</div>';
 }
 function modesSection(){
  const current=p().theme,l=ensure().look;
  const tiles=modeTiles(current);
  const tone=dependents('darkTone',current!=='soft',segmented('kxDarkTone','data-kx-look-dark-tone',l.darkTone,[['standard','kxDarkToneStandard'],['dim','kxDarkToneDim'],['gray','kxDarkToneGray']]));
  return group('kxThemeTitle',tiles+tone);
 }
 // The customization panel and Settings - Appearance mount the same sections over the same preferences, so a
 // change made on either shows on both. Redraw the one that is actually open; opening the other would be a jump
 // the person did not ask for.
 // Design v2 «Flow»: one indicator per navigation (Settings, Customize) under the selected item. It takes the content
 // panel's fill and joins the panel with concave corners (design-settings.css), glides to a newly chosen item with a
 // short stretch, and starts from where it was when its navigation is drawn again (Customize redraws on every choice).
 const flowAt={};
 function placeFlow(nav,key){
  if(!nav)return;
  let bar=nav.querySelector(':scope>.kx-flow');
  const item=nav.querySelector('.selected:not([hidden])');
  if(!item||!item.offsetHeight){if(bar)bar.hidden=true;delete flowAt[key];return}
  if(!bar){bar=document.createElement('span');bar.className='kx-flow';bar.setAttribute('aria-hidden','true');nav.prepend(bar)}
  bar.hidden=false;
  // The item may sit in a positioned group: add the offsets up to the navigation (rects would carry the opening scale).
  let y=0;for(let n=item;n&&n!==nav;n=n.offsetParent)y+=n.offsetTop;
  const height=item.offsetHeight,last=flowAt[key];
  const set=(top,h)=>{bar.style.translate='0 '+top+'px';bar.style.height=h+'px'};
  if(last&&!bar.kxPlaced){bar.classList.add('kx-flow-still');set(last.y,last.h);void bar.offsetHeight;bar.classList.remove('kx-flow-still')}
  set(y,height);bar.kxPlaced=true;flowAt[key]={y,h:height};
  if(last&&last.y!==y){bar.classList.remove('kx-flow-move');void bar.offsetWidth;bar.classList.add('kx-flow-move');dropOnEnd(bar,'kx-flow-move')}
 }
 // The motion classes leave as soon as they have played: a class left behind replays its animation whenever the shell
 // lifts body.kx-theme-switching (animation:none) again, which read as the content shaking 300ms after every choice.
 function dropOnEnd(el,name){
  const done=e=>{if(e&&e.target!==el)return;el.removeEventListener('animationend',done);el.removeEventListener('animationcancel',done);el.classList.remove(name)};
  el.addEventListener('animationend',done);el.addEventListener('animationcancel',done);
 }
 // A newly opened section slides in 6px from the navigation side (design-settings.css).
 function flowEnter(el){el.classList.remove('kx-flow-enter');void el.offsetWidth;el.classList.add('kx-flow-enter');dropOnEnd(el,'kx-flow-enter')}
 function redrawLook(page){
  if(studioRoot())openCustomize(page);
  else if($('settingsView')&&!$('settingsView').hidden)drawSettings();
 }
 // Settings - Appearance carries the whole set, so the panel is a shortcut and never the only way in.
 function appearanceSettings(){
  // Settings keeps one entry for Appearance: the shortcut to the appearance window, where every control lives.
  // The card with the shortcut stays as it was (sami, 2026-11-13); the options below it are new.
  const x=ensure();
  const mode=segmented('kxModeTitle','data-kx-theme',p().theme,THEME_CHOICES);
  const shortcut=h.shortcutText('commandBar');
  // Nothing folds (sami's review, 2026-11-13): the window shortcut, the mode, Say it and KINAN does it; then every tab
  // option under it (sami, 2026-11-21): behaviour, vertical tabs, and a row to the tab look in the Appearance window.
  return group('kxAppearance',linkRow('kxCustomization','kxAppearanceNote','customize','kxOpenWindow')+
   mode+
   linkRow('kxStudioMotion','kxStudioMotionNote','customize-motion','kxOpenWindow')+
   toggle('commandBarEnabled','kxCommandBarEnabled',x.commandBarEnabled!==false,'commandBar')+
   dependents('commandBar',x.commandBarEnabled!==false,toggle('commandSuggestions','kxCommandSuggestions',x.commandSuggestions!==false)+
   '<div class="kx-folder-row"><span>'+tr('kxCommandBarShortcut')+'</span><kbd dir="ltr">'+esc(shortcut||'—')+'</kbd>'+
   '<button type="button" data-kx-action="open-shortcuts">'+tr('kxChangeShortcut')+'</button></div>')+
   // The tab options live in the appearance window's Interface › Tabs (sami, 2026-11-25); this row opens them there.
   linkRow('kxTabsTitle','kxTabsNote','customize-tabs','kxOpenWindow'));
 }
 // Tabs: behaviour, then Chrome's «Tab position» (actions tabs-top / tabs-side update the page in place) and the vertical list.
 function tabSettings(){
  const x=ensure();
  return group('kxTabBehavior',toggle('tabSearchButton','kxTabSearchButton',x.tabSearchButton!==false)+toggle('tabHoverPreview','kxTabHoverPreview',x.tabHoverPreview===true,'tabPreview')+
    dependents('tabPreview',x.tabHoverPreview===true,toggle('tabPreviewImages','kxTabPreviewImages',x.tabPreviewImages!==false)))+
   // Vertical tabs (not the sidebar): the same tabs in a list on the start side of the window. The position choice heads
   // this card (so it is never an empty card) and its options slide in below while the list is on.
   group('kxVerticalTabs',segmented('kxTabPosition','data-kx-action',x.verticalTabs===true?'tabs-side':'tabs-top',[['tabs-top','kxTabPositionTop'],['tabs-side','kxTabPositionSide']])+dependents('tabPosition',x.verticalTabs===true,toggle('verticalTabsIcons','kxVerticalTabsIcons',x.verticalTabsIcons===true,'verticalIcons')+
    dependents('verticalIcons',x.verticalTabsIcons===true,toggle('verticalTabsHoverExpand','kxVerticalTabsHoverExpand',x.verticalTabsHoverExpand===true))+
    toggle('verticalTabsSavedButton','kxVerticalTabsSavedButton',x.verticalTabsSavedButton!==false)));
 }
 // My themes: the current look saved under a name, the saved list, and theme pack import/export.
 const SAVED_THEMES_MAX=12;
 function savedThemeOf(value){
  if(!value||typeof value!=='object')return null;
  const name=window.KINAN_THEME.cleanLabel(value.name);if(!name)return null;
  const w=value.wallpaper&&typeof value.wallpaper==='object'?value.wallpaper:{},n=window.KINAN_HOME_APPEARANCE.normalize(w);
  return{id:/^[a-z0-9-]{1,40}$/.test(value.id||'')?value.id:'t'+Math.random().toString(36).slice(2,10),name,
   theme:window.KINAN_THEME.normalizeTheme(value.theme),look:window.KINAN_THEME.normalizeLook(value.look),
   cardMode:['floating','solid'].includes(value.cardMode)?value.cardMode:'solid',
   // Only the plain wallpapers travel with a theme (the default art or a colour): a personal image or a folder stays where it is.
   wallpaper:{mode:n.mode==='color'?'color':'gradient',color:n.color,colorSource:n.colorSource}};
 }
 function studioSection(){
  const list=ensure().savedThemes;
  const rows=list.length?'<div class="kx-saved-themes">'+list.map(item=>'<div class="kx-saved-theme"><span class="kx-saved-theme-dot" style="--swatch:'+esc(window.KINAN_THEME.colorsOf(item.look).accent)+'"></span><bdi>'+esc(item.name)+'</bdi>'+
   '<button type="button" class="kx-action" data-kx-action="studio-apply" data-kx-studio="'+esc(item.id)+'"><span>'+tr('kxStudioApply')+'</span></button>'+
   '<button type="button" class="kx-action" data-kx-action="studio-delete" data-kx-studio="'+esc(item.id)+'"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('trash')+'</span><span>'+tr('kxStudioDelete')+'</span></button></div>').join('')+'</div>':'<p class="kx-note">'+tr('kxStudioEmpty')+'</p>';
  return group('kxStudioSaveTitle','<div class="kx-studio-save"><label class="kx-select"><span>'+tr('kxStudioName')+'</span><input id="kxStudioName" maxlength="64" autocomplete="off" spellcheck="false"></label>'+
   '<button type="button" class="kx-action" data-kx-action="theme-save"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('save')+'</span><span>'+tr('kxStudioSave')+'</span></button></div>')+
   group('kxStudioMine',rows)+themeStudio();
 }
 // Reset: one bordered button that asks for a second press before the look returns to its defaults.
 function resetSection(){
  return dangerCard(dangerRow('kxResetAppearance',null,'data-kx-action="reset-appearance-ask"','dangerReset'));
 }
 // Theme studio: import/export use the data-only Theme Pack model. A pack is applied through the same theme and look
 // normalisation as every built-in choice, so imported documents cannot introduce CSS, images or unknown options.
 function themeStudio(){
  const name=ensure().look.themeName;
  return group('kxStudioPacks',
   '<div class="kx-theme-studio-actions">'+
   '<button type="button" class="kx-action" data-kx-action="theme-import"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('upload')+'</span><span>'+tr('kxThemeImport')+'</span></button>'+
   '<button type="button" class="kx-action" data-kx-action="theme-export"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('download')+'</span><span>'+tr('kxThemeExport')+'</span></button>'+
   '</div>'+
   (name?'<p class="kx-note kx-theme-last">'+tr('kxThemeLastImport')+' <bdi>'+esc(name)+'</bdi></p>':''));
 }
 // ---------- Colours (sami, 2026-11-25) ----------
 // The eight gradient colours as chips (each its own family, theme-preferences.js SETS), then KINAN's gradient picker for
 // colours that are not in the eight, then «My gradients» saved from the picker.
 // The picker is our own (Zen Browser's gradient generator was the reference for how it works, none of its code is used):
 // a colour circle where the angle is the hue and the distance from the centre the saturation, one to three dots (the
 // first is the main one), harmony rules that keep the other dots at fixed hue offsets from the main one, and a
 // brightness slider for the selected dot (each dot keeps its own). Every move recolours the window live; letting go saves.
 const hexToHsv=hex=>{
  const n=parseInt(hex.slice(1),16),r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255,max=Math.max(r,g,b),d=max-Math.min(r,g,b);
  const h=d?(max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60:0;
  return{h,s:max?d/max:0,v:max};
 };
 const hsvToHex=(h,s,v)=>{const f=n=>{const k=(n+h/60)%6;return v-v*s*Math.max(0,Math.min(k,4-k,1))};
  return '#'+[f(5),f(3),f(1)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')};
 // Harmony rules: hue offsets of the other dots from the main dot, by number of dots. «free» lets every dot move alone.
 const HARMONY={1:[['single',[]]],2:[['free',null],['complementary',[180]],['analogous1',[330]]],3:[['free',null],['analogous',[35,325]],['split',[150,210]],['triadic',[120,240]]]};
 const HARMONY_LABEL={single:'kxHarmonySingle',free:'kxHarmonyFree',complementary:'kxHarmonyComplementary',analogous1:'kxHarmonyAnalogous',analogous:'kxHarmonyAnalogous',split:'kxHarmonySplit',triadic:'kxHarmonyTriadic'};
 const gradCss=stops=>stops.length>1?'linear-gradient(135deg,'+stops.join(',')+')':stops[0];
 function colorChips(){
  const l=ensure().look,T=window.KINAN_THEME;
  const chip=(id,stops,on)=>'<button type="button" class="kx-gchip'+(on?' selected':'')+'" data-kx-look-accent="'+id+'" aria-pressed="'+on+'"><span class="kx-gchip-dot" style="background:'+(id!=='custom'&&T.SETS[id]?.backdrop?T.swatchCss(id):gradCss(stops))+'"></span><span>'+tr('kxLookAccent_'+id)+'</span></button>';
  return '<div class="kx-gchips" role="group" aria-label="'+tr('kxStudioColors')+'">'+wallChip()+T.colors.map(id=>chip(id,T.SETS[id].stops,l.accent===id)).join('')+chip('custom',l.customGradient,l.accent==='custom')+'</div>';
 }
 // A wallpaper with a colour of its own offered it as the first suggestion (sami, 2026-11-27); none has one any more.
 function wallColors(){
  // Since 2026-12-04 Home's gradient is the theme's own (it has no colour of its own to offer), so there is no such chip.
  return null;
 }
 function wallChip(){
  const c=wallColors();
  return c?'<button type="button" class="kx-gchip" data-kx-wall-colors="'+c.id+'" data-stops="'+c.stops.join()+'"><span class="kx-gchip-dot" style="background:'+gradCss(c.stops)+'"></span><span>'+tr('kxLookAccent_background')+'</span></button>':'';
 }
 // The wallpaper changed while the chips are on screen (here or in another window): redraw this one chip, only if it differs.
 function syncWallChip(){
  const c=wallColors();
  for(const box of document.querySelectorAll('.kx-gchips')){
   const old=box.querySelector('[data-kx-wall-colors]');
   if((old?old.dataset.kxWallColors+old.dataset.stops:'')===(c?c.id+c.stops.join():''))continue;
   old?.remove();box.insertAdjacentHTML('afterbegin',wallChip());
  }
 }
 // The interface takes the wallpaper's colour; the wallpaper and the saved custom gradient stay as they are.
 function useWallColors(){const c=wallColors();if(!c)return;ensure().look.accent=c.id;save();appearance();redrawLook(custom)}
 document.addEventListener('click',e=>{if(!e.target.closest?.('[data-kx-wall-colors]'))return;e.preventDefault();useWallColors()});
 function gradientPicker(){
  // The points of the gradient in use: the custom one, or the ready one chosen above (editing it makes it custom).
  const l=ensure().look,dots=window.KINAN_THEME.uiColors(l).points.map(hexToHsv);
  // The remembered rule, when it fits this number of points; a ready colour's own points always open free.
  const rules=HARMONY[dots.length]||HARMONY[1],harmony=(rules.find(([key])=>l.accent==='custom'&&key===l.gradientHarmony)||rules[0])[0];
  return '<div class="kx-grad" data-kx-grad data-sel="0" data-harmony="'+harmony+'" data-dots="'+esc(JSON.stringify(dots))+'">'+
   '<div class="kx-grad-field" data-kx-grad-field tabindex="0" role="application" aria-label="'+tr('kxGradField')+'" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Plus Minus Delete"></div>'+
   '<div class="kx-grad-tools">'+
    '<button type="button" class="kx-grad-btn" data-kx-grad-op="remove" aria-label="'+tr('kxGradRemove')+'">'+KinanIcons.svg('minus')+'</button>'+
    '<button type="button" class="kx-grad-harmony" data-kx-grad-op="harmony"></button>'+
    '<button type="button" class="kx-grad-btn" data-kx-grad-op="add" aria-label="'+tr('kxGradAdd')+'">'+KinanIcons.svg('plus')+'</button></div>'+
   '<label class="kx-grad-light"><span>'+tr('kxColorBrightness')+'</span><input type="range" data-kx-grad-v min="0" max="100" value="'+Math.round(dots[0].v*100)+'"></label>'+
   '<div class="kx-grad-result"><span class="kx-grad-preview" data-kx-grad-preview></span><span class="kx-grad-codes" dir="ltr" data-kx-grad-codes></span>'+
   '<button type="button" class="kx-action" data-kx-grad-op="save"><span>'+tr('kxGradSave')+'</span></button></div></div>';
 }
 function savedGradients(){
  const list=ensure().look.savedGradients||[];
  return '<div class="kx-saved-grads" data-kx-saved-grads'+(list.length?'':' hidden')+'><span>'+tr('kxGradSaved')+'</span><div>'+
   list.map((g,i)=>'<span class="kx-saved-grad"><button type="button" data-kx-grad-saved="'+i+'" style="background:'+gradCss(g)+'" aria-label="'+esc(g.join(' '))+'"></button>'+
    '<button type="button" class="kx-saved-grad-x" data-kx-grad-unsave="'+i+'" aria-label="'+tr('kxGradUnsave')+'">'+KinanIcons.svg('close')+'</button></span>').join('')+'</div></div>';
 }
 function colorsSection(){
  setTimeout(()=>document.querySelectorAll('[data-kx-grad]').forEach(paintGrad),0);
  // Tint (look.tint → data-look-tint): the windows and surfaces follow --tint-k in theme-system.css as before (none is
  // neutral); the bars always wear the set's soft gradient and each level adds an equal step (theme-preferences.js BAR_STEP).
  const tint=group('kxColorTint',segmented('kxTintAmount','data-kx-look-tint',ensure().look.tint,[['none','kxTintNone'],['soft','kxTintSoft'],['medium','kxTintMedium'],['strong','kxTintStrong']]));
  const l=ensure().look,gradients=group('kxGradientsTitle',[['accentGradient','kxGradAccent'],['loadingGradient','kxGradLoading']].map(([key,label])=>
   '<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kx-look-switch="'+key+'" '+(l[key]?'checked':'')+'></label>').join(''));
  return group('kxColorsSuggested',colorChips())+tint+gradients+group('kxGradPicker',gradientPicker()+savedGradients());
 }
 // «My colour on Home» (look.homeGradient): one switch, in Wallpaper (it decides what Home shows).
 function homeColourToggle(){
  return '<label class="kx-toggle"><span>'+tr('kxHomeColor')+'</span><input type="checkbox" role="switch" data-kx-home-colour '+(ensure().look.homeGradient?'checked':'')+'></label>';
 }
 // Draws the dots, the harmony label, the preview and the codes from the picker's state (no redraw of the page).
 function gradState(el){const dots=JSON.parse(el.dataset.dots||'[]');return{dots,sel:Math.min(dots.length-1,Number(el.dataset.sel)||0),harmony:el.dataset.harmony||'free'}}
 function gradStops(st){return st.dots.map(d=>hsvToHex(d.h,d.s,d.v))}
 function paintGrad(el){
  const st=gradState(el),field=el.querySelector('[data-kx-grad-field]'),stops=gradStops(st);
  let dots=[...field.querySelectorAll('.kx-grad-dot')];
  while(dots.length<st.dots.length){const d=document.createElement('span');d.className='kx-grad-dot';d.tabIndex=0;d.setAttribute('role','button');field.append(d);dots.push(d)}
  dots.slice(st.dots.length).forEach(d=>d.remove());dots=dots.slice(0,st.dots.length);
  st.dots.forEach((d,i)=>{const a=d.h*Math.PI/180,node=dots[i];node.dataset.i=i;node.classList.toggle('is-main',i===0);node.classList.toggle('is-selected',i===st.sel);
   node.setAttribute('aria-pressed',String(i===st.sel));node.setAttribute('aria-label',t('kxGradDot').replace('{n}',i+1)+' '+stops[i]);
   node.style.left=(50+Math.cos(a)*d.s*50)+'%';node.style.top=(50+Math.sin(a)*d.s*50)+'%';node.style.setProperty('--dot',stops[i])});
  // The circle is dimmed, and the slider set, by the selected dot's own brightness.
  field.style.setProperty('--grad-v',st.dots[st.sel].v);
  el.querySelector('[data-kx-grad-v]').value=Math.round(st.dots[st.sel].v*100);
  el.querySelector('.kx-grad-harmony').textContent=t(HARMONY_LABEL[st.harmony]||'kxHarmonyFree');
  el.querySelector('.kx-grad-harmony').disabled=st.dots.length<2;
  el.querySelector('[data-kx-grad-op="add"]').disabled=st.dots.length>=3;
  el.querySelector('[data-kx-grad-op="remove"]').disabled=st.dots.length<=1;
  el.querySelector('[data-kx-grad-preview]').style.background=gradCss(stops);
  el.querySelector('[data-kx-grad-codes]').textContent=stops.join('  ');
 }
 // The other dots follow the main one when a harmony rule is on.
 function applyHarmony(st){
  const rule=(HARMONY[st.dots.length]||[]).find(([k])=>k===st.harmony);
  if(rule&&rule[1])rule[1].forEach((off,i)=>{st.dots[i+1]={...st.dots[i+1],h:(st.dots[0].h+off)%360,s:st.dots[0].s}});
  return st;
 }
 function gradCommit(el,st,commit){
  el.dataset.dots=JSON.stringify(st.dots);el.dataset.sel=String(st.sel);el.dataset.harmony=st.harmony;
  if(st.dots.length>1)ensure().look.gradientHarmony=st.harmony;
  paintGrad(el);
  // A colour shown but not yet saved is remembered here, so whatever ends the change can still save it (gradFlush).
  const stops=gradStops(st);gradPending=commit?null:stops;setCustomGradient(stops,commit);
 }
 let gradPending=null,gradIdle=0;
 function gradFlush(){clearTimeout(gradIdle);const stops=gradPending;gradPending=null;if(stops)setCustomGradient(stops,true)}
 // The window itself closing: save, then hand the profile copy over at once (app.js already ran its own flush).
 for(const type of ['pagehide','beforeunload'])window.addEventListener(type,()=>{if(gradPending){gradFlush();flushUiPreferences()}});
 // Adding or removing a dot from the keyboard leaves the focus on the selected dot.
 function gradKeepFocus(el,change){
  const field=el.querySelector('[data-kx-grad-field]'),had=field.contains(document.activeElement);change();
  if(had)field.querySelector('.kx-grad-dot.is-selected')?.focus({preventScroll:true});
 }
 const range=(id,label,value,max=100)=>'<label class="kx-range"><span>'+tr(label)+'</span><input data-kx-wall="'+id+'" type="range" min="0" max="'+max+'" value="'+value+'"><output>'+(id==='blur'?unit('unitPx',value):value+'%')+'</output></label>';
 // Themes page, under the ready-made themes: «Wallpaper» (source, folder, the theme-wallpaper gallery, choose a picture,
 // your saved picture) and «Wallpaper adjustments» (gradients, colour, dim, position). Both fold, folded at first, so
 // the page stays short; nothing else in the window folds. The folder also feeds the Home wallpaper-preview card.
 // Online photo gallery (Lorem Picsum, open source): not a grid here. Choosing it turns on the Home wallpaper card, which then
 // shows the photos one by one (arrows); its picture is saved like a picture chosen from disk («image» mode).
 function setOnlineWallpaper(index){
  return Promise.resolve(api.wallpaperOnlinePhoto?.(index,'full')).then(r=>{
   if(typeof r?.data!=='string'||!r.data.startsWith('data:image/jpeg;base64,'))return false;
   try{localStorage.setItem('kinan-wallpaper-v1',r.data)}catch{return false}
   window.KINAN_HOME_APPEARANCE.setImage(r.data);p().wallpaper.mode='image';leaveHomeColour();save();appearance();
   if(studioRoot())redrawLook('background');
   return true;
  }).catch(()=>false);
 }
 window.KINAN_ONLINE_WALLPAPER_SET=setOnlineWallpaper;
 function showGalleryCard(){
  const x=ensure();if(p().wallpaper.mode==='folder')p().wallpaper.mode=localStorage.getItem('kinan-wallpaper-v1')?'image':'gradient';
  x.home.sections.wallpaperPreview=true;save();appearance();
  try{homeBoard.wallStart()}catch{}
  closeDialog();
 }
 // The two wallpapers of the theme: its gradient (the bars' own wash, painted by zen-sheet.css) and its calm solid colour.
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-kx-wall-set]');if(!b)return;
  e.preventDefault();const w=p().wallpaper;
  const kind=b.dataset.kxWallSet;
  // «Theme gradient» applies at once (it is the theme's own wash, there is nothing to choose). «Solid colour» applies the theme's
  // calm colour and opens the calm colours of the other themes; a press on one keeps that colour (custom).
  if(kind==='grad'){w.mode='gradient';w.off=false;wallBrowse=''}
  else if(kind==='mute'){
   if(w.mode==='color'&&w.colorSource==='mute'){wallBrowse=wallBrowseNow()==='mute'?'':'mute';redrawLook(custom);return}
   w.mode='color';w.colorSource='mute';w.off=false;wallBrowse='mute';
  }
  else if(kind.startsWith('mute:')){w.mode='color';w.colorSource='custom';w.color=kind.slice(5);w.off=false}
  else return;
  window.KINAN_HOME_APPEARANCE.setFolderImage('');leaveHomeColour();save();appearance();redrawLook(custom);
 });
 // Live thumbnails of the gallery (g<n>) and the wallpaper folder (f<n>): fetched three at a time by the main process (scaled to 360px),
 // kept in memory for the session and painted in place, so opening the picker never redraws the page when they arrive.
 const wallThumbs=new Map(),wallFailed=new Set(),wallShown={gallery:12,folder:12};
 let wallBrowse=null,wallGalleryCount=0,wallPrevMode='',wallHydrating=false;
 function wallBrowseNow(){const w=p().wallpaper;return wallBrowse!==null?wallBrowse:w.mode==='folder'?'folder':''}
 function wallResetFolderThumbs(){for(const k of [...wallThumbs.keys()])if(k[0]==='f')wallThumbs.delete(k);for(const k of [...wallFailed])if(k[0]==='f')wallFailed.delete(k);wallShown.folder=12}
 const wallThumbAttr=key=>' data-kx-thumb="'+key+'"'+(wallThumbs.has(key)?' style="background-image:url(\''+wallThumbs.get(key)+'\')"':'');
 function wallPaint(key){const d=wallThumbs.get(key);if(!d)return;for(const n of document.querySelectorAll('[data-kx-thumb="'+key+'"]'))n.style.backgroundImage="url('"+d+"')"}
 function wallFetch(key){
  const kind=key[0]==='g'?'gallery':'folder',index=Number(key.slice(1));
  return Promise.resolve(kind==='gallery'?api.wallpaperOnlinePhoto?.(index,'thumb'):api.wallpaperFolderImage?.(index,'thumb')).then(r=>{
   if(typeof r?.data==='string'&&r.data.startsWith('data:image/jpeg;base64,')){
    wallThumbs.set(key,r.data);wallPaint(key);
    if(kind==='gallery'&&!wallGalleryCount&&r.count){wallGalleryCount=r.count;if(wallBrowseNow()==='gallery'&&studioRoot())redrawLook('background')}
   }else wallFailed.add(key);
  }).catch(()=>{wallFailed.add(key)});
 }
 function wallHydrate(){
  if(wallHydrating)return;wallHydrating=true;
  const next=()=>[...new Set([...document.querySelectorAll('[data-kx-thumb]')].filter(n=>!n.style.backgroundImage).map(n=>n.dataset.kxThumb))].filter(k=>!wallThumbs.has(k)&&!wallFailed.has(k));
  (async()=>{for(let q=next();q.length;q=next())await Promise.all(q.slice(0,3).map(wallFetch))})().finally(()=>{wallHydrating=false});
 }
 function wallThumbGrid(kind,count,selected){
  const shown=Math.min(count,wallShown[kind]),mark=kind==='gallery'?'g':'f';let html='<div class="kx-wall-thumbs">';
  for(let i=0;i<shown;i++)html+='<button type="button" class="kx-wall-pic'+(selected===i?' selected':'')+'" data-kx-wall-pick="'+kind+':'+i+'"'+wallThumbAttr(mark+i)+' aria-label="'+tr(kind==='gallery'?'hxOnlineGallery':'kxWallFolder')+' '+(i+1)+'"></button>';
  return html+'</div>'+(count>shown?'<button type="button" class="kx-text-action" data-kx-wall-more="'+kind+'">'+tr('kxWallMore')+'</button>':'');
 }
 document.addEventListener('click',e=>{
  const t=e.target.closest?.('[data-kx-wall-browse],[data-kx-wall-pick],[data-kx-wall-more]');if(!t)return;
  e.preventDefault();
  if(t.dataset.kxWallBrowse!==undefined){wallBrowse=wallBrowseNow()===t.dataset.kxWallBrowse?'':t.dataset.kxWallBrowse;redrawLook(custom);return}
  if(t.dataset.kxWallMore!==undefined){wallShown[t.dataset.kxWallMore]+=12;redrawLook(custom);return}
  const [kind,index]=t.dataset.kxWallPick.split(':');
  Promise.resolve(kind==='gallery'?setOnlineWallpaper(Number(index)):setFolderWallpaper(Number(index))).then(ok=>{if(!ok)h.notify('kxOperationFailed')});
 });
 function wallpaperGroups(){
  const w=p().wallpaper;
  const positions=[['center center','kxWallpaperCenter'],['top center','kxWallpaperTop'],['bottom center','kxWallpaperBottom'],['left center','kxWallpaperLeft'],['right center','kxWallpaperRight']];
  const info=folderInfo,every=[[0,'kxWallEveryLaunch'],[15,'kxWallEvery15'],[60,'kxWallEveryHour'],[1440,'kxWallEveryDay']];
  const folder=wallBrowseNow()!=='folder'?'':
   '<div class="kx-folder-row"><strong>'+(!info?tr('loading'):info.chosen?esc(info.name)+' · '+info.count+' '+tr('kxWallFolderImages'):tr('kxWallFolderNone'))+'</strong>'+
   '<button type="button" data-kx-action="wallpaper-folder-choose">'+tr('kxWallFolderChoose')+'</button>'+
   (info?.chosen?'<button type="button" data-kx-action="wallpaper-folder-next" '+(info.count?'':'disabled')+'>'+tr('kxWallFolderNext')+'</button><button type="button" data-kx-action="wallpaper-folder-clear">'+tr('kxWallFolderRemove')+'</button>':'')+'</div>'+
   (info?.chosen&&!info.count?'<p class="kx-note kx-warning">'+tr('kxWallFolderEmpty')+'</p>':'')+
   '<label class="kx-select"><span>'+tr('kxWallFolderEvery')+'</span><select data-kx-wall-every>'+every.map(([v,key])=>'<option value="'+v+'" '+(w.every===v?'selected':'')+'>'+tr(key)+'</option>').join('')+'</select></label>';
  // Zen-style picker (sami, 2026-11-25): a «Wallpapers» switch, then one grid of picture tiles with the name under each. The gallery,
  // the folder and your saved picture show a LIVE thumbnail of a real image; the tile you open (gallery, folder, solid colour) lists
  // the real pictures below it, and a press on one makes it the wallpaper.
  const T=window.KINAN_THEME;
  // Off: Home shows the theme gradient and the tiles rest (home-appearance.js normalize keeps w.off only with the gradient).
  const browse=wallBrowseNow(),mute=T.gradientOf(ensure().look).mute,on=!w.off,count=info?.chosen?info.count:0;
  const muteOn=w.mode==='color'&&w.colorSource==='mute',solid=window.KINAN_HOME_APPEARANCE.solidColor(w,ensure().look);
  const wtile=(attrs,label,art,sel,extra)=>'<button type="button" class="kx-wall-tile'+(sel?' selected':'')+(extra||'')+'" '+attrs+' aria-pressed="'+(!!sel)+'"><span class="kx-wall-art">'+art+'</span><strong>'+tr(label)+'</strong></button>';
  const live=(extra,key)=>'<span class="kx-wall-live '+extra+'"'+(key?wallThumbAttr(key):'')+'></span>';
  const folderArt=count?live('','f'+(w.folderIndex%count)):'<span class="kx-wall-live kx-wall-ph">'+KinanIcons.svg('folder')+'</span>';
  const tiles=wtile('data-kx-action="choose-wallpaper"','kxWallAddImage','<span class="kx-wall-add">'+KinanIcons.svg('plus')+'</span>',false,' is-add')+
   // Opens the folder's pictures like the gallery; only a press on a picture makes the folder the wallpaper (sami, 2026-11-25).
   wtile('data-kx-wall-browse="folder"','kxWallFolder',folderArt,w.mode==='folder'||browse==='folder')+
   wtile('data-kx-wall-browse="gallery"','hxOnlineGallery',live('','g0'),browse==='gallery')+
   (localStorage.getItem('kinan-wallpaper-v1')?wtile('data-wall-image','hxYourImage',live('kx-wall-current'),w.mode==='image'):'')+
   // The tile shows the very layers Home paints (the theme's wash over its veil and page), not a picture of them.
   wtile('data-kx-wall-set="grad"','kxWallGradient','<span class="kx-wall-live kx-wall-theme" style="background:var(--home-sky,var(--wash,linear-gradient(transparent,transparent))),var(--sheet-fill),var(--page,var(--surface))"></span>',w.mode==='gradient')+
   wtile('data-kx-wall-set="mute"','kxWallMute','<span class="kx-wall-live" style="background-color:'+esc(w.mode==='color'?solid:mute)+'"></span>',w.mode==='color');
  const panel=browse==='gallery'?'<div class="kx-wall-panel">'+wallThumbGrid('gallery',wallGalleryCount||12,-1)+'<button type="button" class="kx-text-action" data-kx-action="wall-gallery">'+tr('kxWallGalleryHome')+'</button></div>':
   browse==='folder'?'<div class="kx-wall-panel">'+folder+(count?wallThumbGrid('folder',count,w.mode==='folder'?w.folderIndex:-1):'')+'</div>':
   // The theme's calm colour first (it follows the theme), then every ready colour's calm solid (kept as picked).
   browse==='mute'?'<div class="kx-wall-panel"><div class="kx-wall-thumbs"><button type="button" class="kx-wall-pic'+(muteOn?' selected':'')+'" data-kx-wall-set="mute" title="'+tr('kxWallMute')+'" aria-label="'+tr('kxWallMute')+'" style="background-color:'+esc(mute)+'"></button>'+T.colors.map(id=>'<button type="button" class="kx-wall-pic'+(w.mode==='color'&&!muteOn&&w.color===T.SETS[id].mute?' selected':'')+'" data-kx-wall-set="mute:'+T.SETS[id].mute+'" title="'+tr('kxLookAccent_'+id)+'" aria-label="'+tr('kxLookAccent_'+id)+'" style="background-color:'+T.SETS[id].mute+'"></button>').join('')+'</div></div>':'';
  setTimeout(wallHydrate,60);
  return group('kxWallSource',homeColourToggle()+'<label class="kx-toggle kx-wall-head"><span>'+tr('kxWallpapers')+'</span><input data-kx-wall-on type="checkbox" role="switch" '+(on?'checked':'')+'></label>'+
    '<div class="kx-wall-grid'+(on?'':' is-off')+'"'+(on?'':' inert')+'>'+tiles+'</div>'+(on?panel:''))+
   group('kxWallAdjust','<div class="kx-wall-controls">'+range('dim','hxDimming',Math.round(w.dim*100),80)+range('blur','wallBlur',w.blur,28)+range('overlay','hxOverlay',Math.round(w.overlay*100),80)+range('opacity','wallOpacity',Math.round(w.opacity*100))+
    '<label class="kx-select"><span>'+tr('kxWallpaperPosition')+'</span><select data-kx-position>'+positions.map(([v,key])=>'<option value="'+v+'" '+(w.position===v?'selected':'')+'>'+tr(key)+'</option>').join('')+'</select></label>'+
    '<label class="kx-select"><span>'+tr('hxImageFit')+'</span><select data-wall-fit><option value="cover" '+(w.fit==='cover'?'selected':'')+'>'+tr('hxCover')+'</option><option value="contain" '+(w.fit==='contain'?'selected':'')+'>'+tr('hxContain')+'</option></select></label></div>'+
    '<button type="button" class="kx-text-action danger" data-kx-action="remove-wallpaper">'+tr('removeWallpaper')+'</button>',{fold:true});
 }
 // Fonts installed on this computer, listed by Chromium's queryLocalFonts (allowed for KINAN's own window only,
 // see downloads-controller.js). Windows can hold hundreds of families, so the list loads in the background and is
 // drawn and searched in place. A native select built every option on each redraw, closed itself on the first one
 // (so the fonts only appeared on a second try) and drew the accent focus ring around the whole control and its list.
 const FONT_CHEVRON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9.5l6 6 6-6"/></svg>';
 const FONT_SEARCH='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>';
 let localFonts=null,localFontState='idle',localFontPicking=false,fontQuery='',fontOpen=false,fontActive=-1,fontLoad=null;
 const fontKey=name=>String(name).toLocaleLowerCase().replace(/[\s._\-()]+/g,'');
 // silent: the warm-up when the appearance window opens (the first query takes ~5s on Windows, every later one a few ms),
 // so the list is ready by the time Fonts is opened; a failed warm-up says nothing and the next real request tries again.
 function loadLocalFonts(silent){
  if(localFontState==='ready'||localFontState==='denied')return Promise.resolve(localFonts);
  if(fontLoad)return fontLoad;
  localFontState='loading';syncFontPicker();
  fontLoad=(async()=>{
   try{
    const all=await window.queryLocalFonts();
    localFonts=[...new Set(all.map(f=>f.family).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    localFontState='ready';
   }catch{if(silent){localFontState='idle';fontLoad=null;return null}localFontState='denied';localFonts=null;h.notify('kxLookFontLocalDenied')}
   syncFontPicker();
   return localFonts;
  })();
  return fontLoad;
 }
 // Every family for the current query (800+ on some machines). The rows are cheap buttons and the CSS skips painting the
 // ones off screen; an earlier cap of 60 hid most of the installed fonts unless the user knew to search.
 function fontList(l){
  if(localFontState==='idle'||localFontState==='loading')return {html:'',note:tr('kxLookFontLoading')};
  if(localFontState==='denied')return {html:'',note:tr('kxLookFontLocalDenied')};
  const all=localFonts||[],query=fontQuery.trim(),key=fontKey(query);
  const names=query?all.filter(name=>fontKey(name).includes(key)):all;
  if(!names.length)return {html:'',note:tr('kxLookFontNone')};
  return {
   html:names.map(name=>'<button type="button" class="kx-font-row'+(name===l.fontLocal?' km-chosen':'')+'" data-kx-font-row data-kx-font-option="'+esc(name)+'" role="option" aria-selected="'+(name===l.fontLocal?'true':'false')+'"><span dir="auto">'+esc(name)+'</span></button>').join(''),
   note:''
  };
 }
 function localFontPicker(l){
  if(localFontState==='idle')queueMicrotask(()=>{void loadLocalFonts()});
  const list=fontList(l);
  return '<div class="kx-font-pick" data-kx-font-pick><button type="button" class="kx-font-trigger" data-kx-font-toggle aria-haspopup="listbox" aria-expanded="'+(fontOpen?'true':'false')+'"><span class="kx-font-value">'+esc(l.fontLocal||tr('kxLookFontLocalPick'))+'</span>'+FONT_CHEVRON+'</button>'+
   '<div class="kx-font-panel" data-kx-font-panel'+(fontOpen?'':' hidden')+'><div class="kx-font-search">'+FONT_SEARCH+'<input type="text" data-kx-font-search value="'+esc(fontQuery)+'" placeholder="'+tr('kxLookFontSearch')+'" aria-label="'+tr('kxLookFontSearch')+'" autocomplete="off" spellcheck="false"></div>'+
   '<div class="kx-font-list" data-kx-font-list role="listbox" aria-label="'+tr('kxLookFontLocal')+'">'+list.html+'</div>'+
   '<p class="kx-font-note" data-kx-font-note'+(list.note?'':' hidden')+'>'+esc(list.note)+'</p></div></div>';
 }
 // Repaints the open picker only: the list arriving, a keystroke and a choice never rebuild the whole window.
 function syncFontPicker(){
  const wrap=document.querySelector('[data-kx-font-pick]');if(!wrap)return;
  const l=ensure().look,list=fontList(l),value=wrap.querySelector('.kx-font-value'),
   body=wrap.querySelector('[data-kx-font-list]'),note=wrap.querySelector('[data-kx-font-note]');
  if(value)value.textContent=l.fontLocal||tr('kxLookFontLocalPick');
  if(body)body.innerHTML=list.html;
  if(note){note.textContent=list.note;note.hidden=!list.note}
 }
 function openFontPicker(wrap){
  if(!wrap)return;fontOpen=true;
  const panel=wrap.querySelector('[data-kx-font-panel]');
  if(panel)panel.hidden=false;
  wrap.querySelector('[data-kx-font-toggle]')?.setAttribute('aria-expanded','true');
  fontQuery='';fontActive=-1;
  const search=wrap.querySelector('[data-kx-font-search]');
  if(search)search.value='';
  syncFontPicker();
  void loadLocalFonts();
  requestAnimationFrame(()=>search?.focus());
 }
 function closeFontPicker(wrap){
  if(!wrap)return;fontOpen=false;fontActive=-1;
  const panel=wrap.querySelector('[data-kx-font-panel]');
  if(panel)panel.hidden=true;
  wrap.querySelector('[data-kx-font-toggle]')?.setAttribute('aria-expanded','false');
 }
 function chooseLocalFont(name){
  if(!name)return;
  const l=ensure().look;l.fontLocal=name;l.font='local';
  ensure().look=window.KINAN_THEME.normalizeLook(l);
  localFontPicking=false;save();appearance();
  const wrap=document.querySelector('[data-kx-font-pick]');
  closeFontPicker(wrap);
  document.querySelectorAll('[data-kx-look-font]').forEach(b=>b.classList.toggle('selected',b.dataset.kxLookFont==='local'));
  syncFontPicker();
  wrap?.querySelector('[data-kx-font-toggle]')?.focus();
 }
 function layoutSection(){
  const l=ensure().look;
  // Fonts (design v2): the family, then the text size and weight. The tab corners and the spacing live in Tabs.
  return group('kxLookFont',segStrip('kxLookFont','data-kx-look-font',l.font,[['plex','kxLookFontPlex'],['cairo','kxLookFontCairo'],['rubik','kxLookFontRubik'],['almarai','kxLookFontAlmarai'],['tahoma','kxLookFontTahoma'],['system','kxLookFontSystem'],['local','kxLookFontLocal']],true)+
    (l.font==='local'||localFontPicking?localFontPicker(l):'')+
    interfaceSize()+
    segmented('kxFontWeight','data-kx-look-font-weight',l.fontWeight,[['regular','kxFontRegular'],['medium','kxFontMedium']])+
    segmented('kxIconStroke','data-kx-look-icon-stroke',l.iconStroke,[['thin','kxIconThin'],['light','kxIconLight'],['regular','kxIconRegular']]));
 }
 // «صفحة بحث جوجل» follows the chosen engine: the choice opens that engine's page (owner 2026-12-12).
 function engineHomeLabel(engine){const id=['google','bing','duckduckgo','brave','qwant','startpage'].includes(engine)?engine:'google';
  return tr('kxEngineHome').replace('{0}',()=>tr('kxEngineName_'+id))}
 function searchSettings(){
  return homeSearch(true);
 }
 // The search engine. Settings → Search also shows the Home search box switch; in the appearance window that switch
 // lives with the other «shown on Home» switches (Home elements), so Card settings only picks the engine.
 function homeSearch(withSwitch){
  const engines=[['google','Google'],['brave','Brave Search'],['duckduckgo','DuckDuckGo'],['bing','Bing'],['startpage','Startpage'],['qwant','Qwant']];
  return group('kxSearch',(withSwitch?'<label class="kx-toggle"><span>'+tr('kxSearchOnHome')+'</span><input data-home-search type="checkbox" '+(p().home.searchVisible?'checked':'')+'></label>':'')+
   '<div class="search-engine-grid">'+engines.map(([id,name])=>'<button type="button" data-home-engine="'+id+'" class="engine-option '+((getBrowser().searchEngine||'google')===id?'selected':'')+'" aria-pressed="'+((getBrowser().searchEngine||'google')===id)+'" title="'+esc(name)+'" aria-label="'+esc(name)+'"><img src="../assets/search/'+id+'.ico" alt=""><span>'+esc(name)+'</span></button>').join('')+'</div>');
 }
 // segmented() over a widget value: data-kx-widget names the value, data-kx-value the choice (the shared click handler).
 const widgetSeg=(label,path,current,values)=>segmented(label,'data-kx-widget="'+path+'" data-kx-value',current,values);
 // Day card (0.9.151): shown on Home, what it holds (four chips), its shape, 12/24-hour time, and which date leads.
 // One design; the seconds always show; the time and date follow the device's time zone.
 function dayCardGroup(){
  const w=p().widgets,d=p().home.sections,shape=p().home.cards.size.daily==='full'?'full':'compact';
  const chip=(id,label,icon)=>'<button type="button" data-home-chip="'+id+'" aria-pressed="'+(!!d[id])+'">'+KinanIcons.svg(icon)+'<span>'+tr(label)+'</span></button>';
  const both=d.gregorianDate&&d.hijriDate;
  return group('hbDailyCard',
    '<div class="kx-select kx-chip-row"><span>'+tr('kxCardContent')+'</span><div class="kx-chips" role="group" aria-label="'+tr('kxCardContent')+'">'+
     chip('clock','kxClockShort','clock')+chip('gregorianDate','kxGregorian','calendar')+chip('hijriDate','kxHijri','calendar')+chip('prayer','kxPrayerShort','prayer')+'</div></div>'+
    segmented('kxCardShape','data-hb-card-size="daily" data-hb-size',shape,[['compact','wxCompact'],['full','kxCardExpanded']])+
    widgetSeg('kxTimeFormat','clock.hour12',String(w.clock.hour12),[['true','kxTime12'],['false','kxTime24']])+
    (both?widgetSeg('kxDateOrder','date.hijriFirst',String(w.date.hijriFirst),[['false','kxGregorian'],['true','kxHijri']]):''));
 }
 // Weather card: shown on Home, its shape, and its place: automatic (this computer, device-location.js) or a city the
 // person chose, which leads for the weather, the prayer times and the price watcher. Units are Celsius and km/h.
 let cityMode=null; // the choice on screen before a city is saved
 function placeRows(place){
  const mode=cityMode||(place?.source==='manual'?'city':'auto');
  return segmented('kxPlaceMode','data-kx-place-mode',mode,[['auto','kxPlaceAuto'],['city','kxPlaceCity']])+
   (mode==='city'?'<div class="kx-select kx-city-row"><input type="search" data-kx-city-query maxlength="60" dir="auto" placeholder="'+tr('kxPlaceSearch')+'" aria-label="'+tr('kxPlaceSearch')+'">'+
    '<button type="button" class="k-ib" data-kx-city-find data-k-tip="'+tr('kxPlaceFind')+'" aria-label="'+tr('kxPlaceFind')+'">'+KinanIcons.svg('search')+'</button></div>'+
    '<div class="kx-city-results" data-kx-city-results role="list" aria-live="polite"></div>':'');
 }
 // Suggestions follow the typing; an older answer never replaces a newer one.
 let cityAsk=0,cityTimer=0;
 async function findCity(group){
  const field=group.querySelector('[data-kx-city-query]'),box=group.querySelector('[data-kx-city-results]');if(!field||!box||!field.value.trim())return;
  const say=key=>{const p=document.createElement('p');p.className='kx-city-note';p.textContent=t(key);box.replaceChildren(p)};
  if(!box.childElementCount)say('kxPlaceSearching');
  const ask=++cityAsk;
  const found=await api.weatherCitySearch(field.value.trim()).catch(()=>null);
  if(ask!==cityAsk||!box.isConnected)return;
  if(!found?.ok){say('kxPlaceFailed');return}
  if(!found.results.length){say('kxPlaceNone');return}
  // The list takes the search row's own edges, whatever the card around it pads or indents.
  const own=box.getBoundingClientRect();
  const ends=[field,group.querySelector('[data-kx-city-find]')].map(e=>e.getBoundingClientRect());
  box.style.paddingLeft=Math.max(0,Math.min(...ends.map(r=>r.left))-own.left)+'px';box.style.paddingRight=Math.max(0,own.right-Math.max(...ends.map(r=>r.right)))+'px';
  box.replaceChildren(...found.results.map(city=>{
   const row=document.createElement('button');row.type='button';row.className='kx-city-result';row.setAttribute('role','listitem');
   row.appendChild(KinanIcons.el('location'));
   const name=document.createElement('b');name.dir='auto';name.textContent=city.city;
   const more=document.createElement('small');more.dir='auto';more.textContent=[city.region,city.country].filter(Boolean).join(' · ');
   // The field keeps the focus while the row is pressed, so nothing it triggers can redraw the list under the pointer.
   row.append(name,more);row.addEventListener('mousedown',event=>event.preventDefault());row.addEventListener('click',()=>{void chooseCity(city)});return row;
  }));
 }
 // The group lives in the appearance window: it is redrawn there the way the other card settings are.
 function redrawPlace(){refresh();if(studioRoot())openCustomize('weather')}
 async function chooseCity(city){
  const result=await api.weatherCitySet(city).catch(()=>null);
  if(!result?.ok){notice(result?.error==='private'?'kxPlacePrivate':'kxOperationFailed');return}
  cityMode=null;
  window.KINAN_WEATHER_PLACE=result.city?{source:'manual',city:result.city.city}:null;
  await Promise.allSettled([loadWeather(true),loadJeddahPrayers(true)]);
  redrawPlace();
 }
 document.addEventListener('click',event=>{
  const mode=event.target.closest?.('[data-kx-place-mode]');
  if(mode){cityMode=mode.dataset.kxPlaceMode;if(cityMode==='auto'&&window.KINAN_WEATHER_PLACE?.source==='manual')void chooseCity(null);else redrawPlace();return}
  const find=event.target.closest?.('[data-kx-city-find]');if(find)void findCity(find.closest('section')||document);
 });
 document.addEventListener('input',event=>{
  if(!event.target.matches?.('[data-kx-city-query]'))return;
  const field=event.target;clearTimeout(cityTimer);
  if(field.value.trim().length<2){cityAsk++;field.closest('section')?.querySelector('[data-kx-city-results]')?.replaceChildren();return}
  cityTimer=setTimeout(()=>{void findCity(field.closest('section')||document)},300);
 });
 // The city (or «your location») on the Home weather card opens the card's own settings.
 const openPlace=event=>{if(!event.target.closest?.('#homeWeather .wx-city'))return false;event.preventDefault();event.stopPropagation();cityMode=null;openCustomize('weather');return true};
 document.addEventListener('click',openPlace,true);
 document.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' ')openPlace(event)},true);
 document.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||!event.target.matches?.('[data-kx-city-query]'))return;
  event.preventDefault();void findCity(event.target.closest('section')||document);
 });
 function weatherCardGroup(){
  const shape=p().home.cards.size.weather==='full'?'full':'compact',place=window.KINAN_WEATHER_PLACE;
  const source={manual:'kxSourceManual',windows:'kxSourceWindows',ip:'kxSourceIp',zone:'kxSourceZone'}[place?.source];
  return group('weather',
    segmented('kxCardShape','data-hb-card-size="weather" data-hb-size',shape,[['compact','wxCompact'],['full','kxCardExpanded']])+
    placeRows(place)+
    '<div class="kx-select kx-source-row"><span>'+tr('kxWeatherSource')+'</span><span class="kx-source">'+KinanIcons.svg('location')+
     (source?'<b>'+tr(source)+'</b>'+(place.city?'<small>'+esc(place.city)+'</small>':''):'<b>'+tr('kxSourcePending')+'</b>')+'</span></div>');
 }
 // My shortcuts: the editors for the favourite websites and the Windows apps (their switches are in Home elements).
 // My shortcuts page (sami, 2026-11-25): shown on Home, then the sites and the apps edited in this panel: rename and
 // re-address in place, drag to reorder, remove, add. No second window, so the Customize window stays open.
 function shortcutsGroup(){
  const d=p().home.sections,on=d.sites||d.apps;
  const sw=(id,label,value,owns)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-hb-visible="'+id+'" '+(value?'checked':'')+(owns?controls(owns):'')+'></label>';
  const site=(s,i)=>'<div class="kx-site-row" draggable="true" data-kx-site="'+i+'"><span class="kx-site-grip" aria-hidden="true">'+KinanIcons.svg('menu')+'</span>'+
   '<input data-kx-hsite-name="'+i+'" value="'+esc(s.key?t(s.key):s.name)+'" maxlength="40" aria-label="'+tr('siteName')+'">'+
   '<input data-kx-hsite-url="'+i+'" value="'+esc(s.url)+'" dir="ltr" aria-label="'+tr('siteAddress')+'">'+
   '<span class="km-actions km-still">'+KinanMotion.action({attrs:'data-kx-site-remove="'+i+'" data-k-tip="'+tr('remove')+'"',label:tr('remove'),name:'trash',danger:true})+'</span></div>';
  const app=a=>'<div class="kx-site-row"><span class="kx-site-name">'+esc(a.name)+'</span><span class="km-actions">'+KinanMotion.action({attrs:'data-home-remove-app="'+esc(a.id)+'"',label:tr('remove'),name:'trash',danger:true})+'</span></div>';
  return group('hbShortcuts',sw('shortcuts','kxCardShowOnHome',on,'homeShortcuts')+dependents('homeShortcuts',on,sw('sites','hbShowSites',d.sites)+sw('apps','hbShowApps',d.apps)))+
   group('sites','<div class="kx-site-list">'+p().sites.map(site).join('')+'</div>'+
    '<div class="kx-site-add"><input id="kxNewSiteName" maxlength="40" placeholder="'+tr('siteName')+'" aria-label="'+tr('siteName')+'">'+
    '<input id="kxNewSiteUrl" dir="ltr" placeholder="https://example.com" aria-label="'+tr('siteAddress')+'">'+
    '<button type="button" class="kx-action" data-kx-site-add><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('plus')+'</span><span>'+tr('add')+'</span></button></div>')+
   group('apps','<div class="kx-site-list">'+getBrowser().apps.map(app).join('')+'</div>'+link('add-app','appAdd')+link('refresh-app-icons','refreshAppIcons'));
 }
 // A site address as the Home tile opens it: http(s) only, https:// added when no scheme was typed.
 function siteUrl(value){
  const text=String(value||'').trim();if(!text)return '';
  try{const url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(text)?text:'https://'+text);return /^https?:$/.test(url.protocol)&&url.hostname?url.href:''}catch{return ''}
 }
 function sitesChanged(){save();refresh();openCustomize('shortcuts')}
 document.addEventListener('change',e=>{
  const x=e.target;if(!x.closest?.('#customizeModal'))return;
  const i=x.dataset.kxHsiteName??x.dataset.kxHsiteUrl;if(i===undefined)return;
  const s=p().sites[+i];if(!s)return;
  if(x.dataset.kxHsiteUrl!==undefined){const url=siteUrl(x.value);if(!url){h.notify('siteInvalid');return sitesChanged()}s.url=url}
  else{const name=x.value.trim();if(!name){h.notify('siteInvalid');return sitesChanged()}
   // A built-in favourite keeps its translation key until its name is changed; then the name is the person's own.
   if(!s.key||name!==t(s.key)){s.key=null;s.name=name}}
  sitesChanged();
 },true);
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('#customizeModal [data-kx-site-remove],#customizeModal [data-kx-site-add]');if(!x)return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.kxSiteRemove!==undefined){p().sites.splice(+x.dataset.kxSiteRemove,1);return sitesChanged()}
  const name=$('kxNewSiteName')?.value.trim(),url=siteUrl($('kxNewSiteUrl')?.value);
  if(!name||!url){h.notify('siteInvalid');return}
  p().sites.push({name,key:null,url,icon:''});sitesChanged();
  $('kxNewSiteName')?.focus();
 },true);
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!e.target.matches?.('#kxNewSiteName,#kxNewSiteUrl'))return;
  e.preventDefault();document.querySelector('#customizeModal [data-kx-site-add]')?.click();
 });
 // Drag a site row onto another to put it there.
 let draggedSite=-1;
 document.addEventListener('dragstart',e=>{const r=e.target.closest?.('#customizeModal [data-kx-site]');if(!r||e.target.matches('input'))return;draggedSite=+r.dataset.kxSite;e.dataTransfer.setData('text/plain',String(draggedSite));e.dataTransfer.effectAllowed='move'});
 document.addEventListener('dragover',e=>{const r=draggedSite>=0&&e.target.closest?.('#customizeModal [data-kx-site]');if(!r)return;e.preventDefault();document.querySelectorAll('.kx-site-over').forEach(o=>o!==r&&o.classList.remove('kx-site-over'));r.classList.add('kx-site-over')});
 document.addEventListener('dragend',()=>{draggedSite=-1;document.querySelectorAll('.kx-site-over').forEach(o=>o.classList.remove('kx-site-over'))});
 document.addEventListener('drop',e=>{
  const r=draggedSite>=0&&e.target.closest?.('#customizeModal [data-kx-site]');if(!r)return;
  e.preventDefault();const to=+r.dataset.kxSite,from=draggedSite;draggedSite=-1;if(from===to)return;
  const list=p().sites,[moved]=list.splice(from,1);list.splice(to,0,moved);sitesChanged();
 });
 // Sports card: «My clubs» opens its window; the display options are the same ones that window shows, saved through
 // the one shared function KINAN_LEAGUE_OPTION (app-league-customize.js).
 function sportsCardGroup(){
  const KL=window.KINAN_LEAGUE,x=p().league||KL.DEFAULTS,hints=x.hints||{};
  const sw=(path,label,on)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kx-league-option="'+path+'"'+(on?' checked':'')+'></label>';
  const select=(path,label,values,current,name)=>'<label class="kx-select"><span>'+tr(label)+'</span><select data-kx-league-option="'+path+'">'+values.map(v=>'<option value="'+v+'"'+(String(v)===String(current)?' selected':'')+'>'+esc(name(v))+'</option>').join('')+'</select></label>';
  return group('hbSportsCard',
    linkRow('kcCustomize',null,'league-customize','kxOpenWindow')+
   select('defaultTab','kcDefaultTab',KL.DEFAULT_TABS,x.defaultTab,v=>t({auto:'kcTabAuto',live:'kcLive',upcoming:'kcUpcoming',results:'kcResults'}[v]))+
   select('resultDays','kcResultDays',KL.RESULT_DAYS,x.resultDays,v=>t(v===1?'kcOneDay':v===2?'kcTwoDays':'kcDays').replace('{n}',v))+
   sw('hideEmptyTabs','kcHideEmpty',x.hideEmptyTabs)+
   '<h4 class="kx-sub">'+tr('kcLiveHints')+'</h4>'+sw('hints.goals','kcHintGoals',hints.goals)+sw('hints.penalties','kcHintPenalties',hints.penalties)+sw('hints.red','kcHintReds',hints.red)+sw('hints.yellow','kcHintYellows',hints.yellow));
 }
 document.addEventListener('change',e=>{
  const x=e.target;if(!x.dataset?.kxLeagueOption||!x.closest('#customizeModal'))return;
  window.KINAN_LEAGUE_OPTION?.(x.dataset.kxLeagueOption,x.type==='checkbox'?x.checked:x.value);
 });
 // Day card values (widget-preferences.js checks every value before it is kept); the segmented choices carry 'true'/'false'.
 function setWidget(path,value){
  const [card,key]=path.split('.'),w=p().widgets;if(!w[card]||!(key in w[card]))return;
  w[card][key]=value==='true'?true:value==='false'?false:value;
  p().widgets=window.KINAN_WIDGETS.normalize(w);save();refresh();redrawLook('home');
 }
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('[data-kx-widget],[data-home-chip]');if(!x||!x.closest('#customizeModal'))return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.kxWidget){setWidget(x.dataset.kxWidget,x.dataset.kxValue);return}
  // A chip shows or hides one part of the day card; the card itself stays (its «Show on Home» switch decides that).
  const id=x.dataset.homeChip,d=p().home.sections;if(!['clock','gregorianDate','hijriDate','prayer'].includes(id))return;
  d[id]=!d[id];save();refresh();redrawLook('home');
 },true);
 // The local font picker: open/close, type to filter, pick a row. Delegated because the picker is redrawn with the
 // appearance window, and capture so a click never reaches the card handlers behind it.
 document.addEventListener('click',e=>{
  const toggle=e.target.closest?.('[data-kx-font-toggle]');
  if(toggle){
   const wrap=toggle.closest('[data-kx-font-pick]'),panel=wrap?.querySelector('[data-kx-font-panel]');
   if(panel?.hidden)openFontPicker(wrap);else closeFontPicker(wrap);
   return;
  }
  const option=e.target.closest?.('[data-kx-font-option]');
  if(option){chooseLocalFont(option.dataset.kxFontOption);return}
  const open=document.querySelector('[data-kx-font-pick] [data-kx-font-panel]:not([hidden])');
  if(open&&!e.target.closest?.('[data-kx-font-pick]'))closeFontPicker(open.closest('[data-kx-font-pick]'));
 },true);
 document.addEventListener('input',e=>{
  const x=e.target;if(!x.matches?.('[data-kx-font-search]'))return;
  fontQuery=x.value;fontActive=-1;syncFontPicker();
 });
 document.addEventListener('keydown',e=>{
  const input=e.target.closest?.('[data-kx-font-search]');if(!input)return;
  const wrap=input.closest('[data-kx-font-pick]'),rows=[...wrap.querySelectorAll('[data-kx-font-row]')];
  const move=step=>{
   if(!rows.length)return;
   fontActive=(fontActive+step+rows.length)%rows.length;
   rows.forEach((row,index)=>row.classList.toggle('is-active',index===fontActive));
   rows[fontActive].scrollIntoView({block:'nearest'});
  };
  if(e.key==='ArrowDown'){e.preventDefault();move(1)}
  else if(e.key==='ArrowUp'){e.preventDefault();move(-1)}
  else if(e.key==='Enter'){e.preventDefault();(rows[fontActive]||rows[0])?.click()}
  else if(e.key==='Escape'){e.preventDefault();closeFontPicker(wrap);wrap.querySelector('[data-kx-font-toggle]')?.focus()}
 });
 // Home elements: only what is shown on Home, the look every card shares, the card sizes and the default order.
 // A setting that belongs to one card lives in Card settings.
 // Home elements (sami, 2026-11-25): one list, one row per thing on Home. The switch shows or hides it; the row (and its
 // arrow) opens that element's own page in the same panel, where every other option of it lives.
 // One card row: icon and name (a button when the card has settings), its switch, and the arrow that opens them.
 function elementRow(label,icon,attrs,on,sub,open){
  const more=sub?' data-kx-sub="'+sub+'" aria-expanded="'+(!!open)+'"':'';
  return '<div class="kx-home-row'+(sub?' km-tint':'')+'">'+
   (sub?'<button type="button" class="kx-home-open"'+more+'>':'<span class="kx-home-open">')+'<span class="kx-home-icon" aria-hidden="true">'+KinanIcons.svg(icon)+'</span><span>'+tr(label)+'</span>'+(sub?'</button>':'</span>')+
   (attrs?'<label class="kx-toggle kx-home-switch"><input type="checkbox" role="switch" '+attrs+(on?' checked':'')+' aria-label="'+tr(label)+'"></label>':'')+
   (sub?'<button type="button" class="kx-home-arrow"'+more+' tabindex="-1" aria-hidden="true">'+KinanIcons.svg('chevron-right')+'</button>':'<span class="kx-home-arrow"></span>')+'</div>';
 }
 // Cards (sami, 2026-11-29): one row per Home card; its switch shows or hides it and the row opens its settings in place,
 // under the list (the window has two layers only: the list of pages, then a page).
 const HOME_CARDS=[['daily','hbDailyCard','calendar','day'],['weather','weather','weather-sun','weather'],['notes','knTitle','sticky-note','notes'],['league','hbSportsCard','football','league'],['wallpaperPreview','hbWallCardName','home-layout','']];
 let openCard='';
 const cardShownOnHome=id=>id==='notes'?window.KINAN_STICKY_NOTES.normalizePrefs(p().stickyNotes).visible:!!p().home.sections[id];
 function cardSettings(id){
  if(id==='day')return dayCardGroup();
  if(id==='weather')return weatherCardGroup();
  if(id==='league')return sportsCardGroup();
  return id==='notes'?group('knTitle',stickyNotesOptions(window.KINAN_STICKY_NOTES.normalizePrefs(p().stickyNotes))):'';
 }
 function homeCards(){
  const rows=HOME_CARDS.map(([id,label,icon,sub])=>elementRow(label,icon,id==='notes'?'data-kn-pref="visible"':'data-hb-visible="'+id+'"',cardShownOnHome(id),sub,sub&&sub===openCard)).join('');
  return group('hbVisible','<div class="kx-home-list">'+rows+'</div>')+cardSettings(openCard)+
   '<div class="kx-home-reset"><button type="button" class="kx-action" data-hb-layout-reset><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('reset')+'</span><span>'+tr('hbLayoutRestore')+'</span></button></div>';
 }
 // Search and shortcuts: the Home search box (shown, engine), then the shortcuts under it.
 function homeSearchAndShortcuts(){return homeSearch(true)+shortcutsGroup()}
 function cornersSection(){
  const l=ensure().look;
  return group('kxLookRadius',segStrip('kxLookRadius','data-kx-look-radius',l.radius,[['sharp','kxLookSharp'],['soft','kxLookSoft'],['round','kxLookRound']]))+
   group('kxLookDensity',segStrip('kxLookDensity','data-kx-look-density',l.density,[['compact','kxLookCompact'],['normal','kxLookNormal'],['comfortable','kxLookComfortable']]));
 }
 function motionSection(){
  const x=ensure();
  return group('kxStudioMotion',toggle('reducedMotion','kxReducedMotion',x.reducedMotion)+toggle('showHints','kxShowHints',x.showHints!==false));
 }
 function bookmarkBarSection(){return group('kxBookmarkBarName',toggle('bookmarkBarVisible','kxBookmarkBarShow',ensure().bookmarkBarVisible))}
 // Card look: the style every Home card shares, its veil.
 function cardLook(){
  const c=p().home.cards;
  const samples={dark:'rgba(9,12,16,.55)',light:'rgba(255,255,255,.6)',solid:'var(--surface)',solidDark:'#14181c'};
  const modes='<div class="kx-card-modes">'+[['dark','hbCardDark'],['light','hbCardLight'],['solid','hbCardSolid'],['solidDark','hbCardSolidDark']].map(([id,label])=>
   '<button type="button" data-hb-card-style="'+id+'" class="kx-card-mode '+(c.style===id?'selected':'')+'" aria-pressed="'+(c.style===id)+'"><span class="kx-card-sample hb-card-sample" style="background:linear-gradient(135deg,#c9a27e,#7a8fb0)"><span style="background:'+samples[id]+'"></span></span><strong>'+tr(label)+'</strong></button>').join('')+'</div>';
  const veil='<label class="kx-range"><span>'+tr('hbCardVeil')+'</span><input data-hb-card-range="veil" type="range" min="0" max="60" value="'+c.veil+'"'+(c.style==='solid'?' disabled':'')+'><output>'+c.veil+'%</output></label>';
  return group('hbCardStyle',modes+veil);
 }
 // Home card controls: each change is saved and drawn at once.
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('[data-hb-card-style],[data-hb-size],[data-hb-layout-reset]');if(!x||!x.closest('#customizeModal'))return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.hbCardStyle){p().home.cards.style=x.dataset.hbCardStyle;save();refresh();openCustomize('cards');return}
  if(x.dataset.hbSize){const id=x.dataset.hbCardSize,v=x.dataset.hbSize;if(id in p().home.cards.size&&window.KINAN_HOME.sizes.includes(v)){p().home.cards.size[id]=v;
   // A choice made now is measured afresh: the «too tall for this window» note from an earlier draw is dropped.
   for(const c of document.querySelectorAll('#homeView .hb-card[data-squeezed]'))delete c.dataset.squeezed;
   save();refresh();openCustomize(custom)}return}
  p().home.layout=window.KINAN_HOME.defaultLayout();save();refresh();h.notify('hbLayoutRestored');
 },true);
 // A card shown again goes back to its default place, wherever it was dragged before it was hidden. The other cards, the
 // search and the shortcuts keep theirs: only this card's saved place and slot are dropped.
 const CARD_OF_SECTION={league:'sports',weather:'weather',daily:'daily',wallpaperPreview:'wallpaper'};
 function restoreCardPlace(section,on){
  const card=CARD_OF_SECTION[section],home=p().home;if(!on||!card)return;
  const positions={...home.positions};delete positions[card];home.positions=positions;
  const layout=window.KINAN_HOME.slots.reduce((out,slot)=>({...out,[slot]:(home.layout[slot]||[]).filter(id=>id!==card)}),{});
  home.layout=window.KINAN_HOME.normalizeLayout(layout);
 }
 document.addEventListener('change',e=>{
  const x=e.target;if(!x.closest?.('#customizeModal'))return;
  if(!x.dataset.hbVisible)return;
  const id=x.dataset.hbVisible,on=x.checked,home=p().home;
  if(id==='search')home.searchVisible=on;
  else if(id==='shortcuts'){home.sections.sites=on;home.sections.apps=on}
  else if(id in home.sections){if(!home.sections[id])restoreCardPlace(id,on);home.sections[id]=on}
  save();refresh();
  // My shortcuts and its two switches follow each other: draw the page again (it keeps its scroll and focus).
  if(['shortcuts','sites','apps'].includes(id))openCustomize(custom);
 },true);
 document.addEventListener('input',e=>{
  const x=e.target;if(x.dataset?.hbCardRange!=='veil')return;
  const v=Number(x.value);p().home.cards.veil=v;
  const output=x.parentElement.querySelector('output');if(output)output.textContent=v+'%';
  save();window.KINAN_HOME_BOARD_LIVE?.applyLook();
 },true);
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
 function autofillBody(){
  const b=getBrowser();
  // The real protection state (secure-vault.js protectionState). Saving is refused only where nothing protects it
  // on Windows; a development build off Windows says plainly that its saved data is not protected.
  const protection=b.vaultProtection||(b.vaultProtectionAvailable===false?'unavailable':'os');
  const vaultUnavailable=protection==='unavailable';
  return group('vaultTitle',
   note('vaultSecurityNote')
   +(vaultUnavailable?'<p class="kx-note kx-warning">'+tr('vaultProtectionUnavailable')+'</p>':'')
   +(protection==='plain'||protection==='weak'?'<p class="kx-note kx-warning" data-kx-vault-protection="'+protection+'">'+tr(protection==='weak'?'vaultProtectionWeak':'vaultProtectionPlain')+'</p>':'')
   +'<label class="kx-toggle"><span>'+tr('autofillEnabled')+'</span><input type="checkbox" data-vault-toggle="autofillEnabled"'+controls('autofill')+' '+(b.autofillEnabled!==false?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>'
   +'<label class="kx-toggle"><span>'+tr('autoSavePasswords')+'</span><input type="checkbox" data-vault-toggle="autoSavePasswords" '+(b.autoSavePasswords!==false?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>'
   +dependents('autofill',b.autofillEnabled!==false,'<label class="kx-toggle"><span>'+tr('autofillOnLoad')+'</span><input type="checkbox" data-vault-toggle="autofillOnLoad" '+(b.autofillOnLoad===true?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>')
   +note('autofillOnLoadNote')
   +'<div class="kx-vault-actions"><button type="button" class="kx-action" data-kx-action="vault-add" '+(vaultUnavailable?'disabled':'')+'>'+tr('vaultAdd')+'</button>'
   +'<button type="button" class="kx-action" data-kx-action="vault-import-passwords" '+(vaultUnavailable?'disabled':'')+'>'+tr('vaultImportChromePasswords')+'</button></div>'
   +note('chromeImportNote')
   +'<details id="kxVaultDisclosure" class="kx-vault-disclosure"'+(vaultListOpen?' open':'')+'><summary>'+KinanIcons.svg('key')+'<span>'+tr('vaultShowSaved')+'</span></summary>'+'<div class="kx-vault-tools"><input id="kxVaultSearch" type="search" value="'+esc(vaultQuery)+'" placeholder="'+tr('vaultSearch')+'" aria-label="'+tr('vaultSearch')+'">'
    +'<select id="kxVaultType" aria-label="'+tr('vaultCategory')+'"><option value="">'+tr('vaultAllTypes')+'</option>'+Object.entries(VAULT_LABELS).map(([id,label])=>'<option value="'+id+'" '+(vaultType===id?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select>'
    +'<button type="button" class="kx-site-remove" data-kx-vault-dupes>'+tr('vaultDupes')+'</button></div>'
    +'<div id="kxVaultDupes" class="kx-vault-list" hidden></div><div id="kxVaultList" class="kx-vault-list" role="list"></div></details>')
   +group('fieldMemoryTitle','<label class="kx-toggle"><span>'+tr('fieldMemoryEnabled')+'</span><input type="checkbox" data-vault-toggle="fieldHistoryEnabled" '+(b.fieldHistoryEnabled!==false?'checked':'')+' '+(vaultUnavailable?'disabled':'')+'></label>'
    +'<p class="kx-note">'+tr(vaultUnavailable?'fieldMemoryUnavailable':'fieldMemoryNote')+'</p><div id="kxFieldMemory" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>')
   +group('vaultNeverTitle','<p class="kx-note">'+tr('vaultNeverNote')+'</p><div id="kxNeverSites" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>');
 }
 // Performance and Default browser are pages of their own now, after Downloads (their ids stay as aliases).
 function performanceBody(){
  const b=getBrowser(),choose=(attr,current,choices)=>'<select '+attr+'>'+choices.map(([id,label])=>
   '<option value="'+esc(id)+'" '+(String(current)===String(id)?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select>';
  return group('kxPerformance',
   '<label class="kx-select">'+tr('kxPerfRestore')+
    choose('data-kx-performance="restoreTabLimit"',b.restoreTabLimit||35,
     [[10,'kxRestoreTen'],[20,'kxRestoreTwenty'],[35,'kxRestoreThirtyFive']])+
   '</label>'+note('kxPerfRestoredNote')+
   '<label class="kx-select">'+tr('tabSleepTitle')+
    choose('data-kx-performance="tabSleepMinutes"',b.tabSleepMinutes||0,[[0,'tabSleepOff'],[5,'tabSleep5'],[30,'tabSleep30'],[60,'tabSleep60'],[180,'tabSleep180']])+
   '</label>'+note('tabSleepNote')+
   '<label class="kx-select kx-sleep-never">'+tr('tabSleepNeverTitle')+
    '<textarea data-kx-sleep-never rows="3" dir="ltr" spellcheck="false" placeholder="mail.google.com">'+esc((b.tabSleepNever||[]).join('\n'))+'</textarea>'+
   '</label>'+note('tabSleepNeverNote')+
   // Bug 14: a site's own pause() of the video in Picture in picture is ignored (page-preload.js pipGuard); default on.
   toggle('pipKeepPlaying','pipKeepPlayingSetting',b.pipKeepPlaying!==false)+note('pipKeepPlayingNote')+
   // Link prefetch on hover (feature 100): warmed through the tab's own session, never in a private window.
   toggle('linkPrefetchEnabled','linkPrefetchSetting',b.linkPrefetchEnabled!==false)+note('linkPrefetchSettingNote')+
   '<label class="kx-select">'+tr('kxPerfGpu')+
    choose('data-kx-performance="hardwareAcceleration"',b.hardwareAcceleration?.saved===false?0:1,[[1,'kxPerfGpuOn'],[0,'kxPerfGpuOff']])+
   '</label><p class="kx-note">'+tr(b.hardwareAcceleration?.autoOff?'kxPerfGpuAutoOff':'kxPerfGpuNote')+
    (b.hardwareAcceleration&&b.hardwareAcceleration.saved!==b.hardwareAcceleration.running?' '+tr('kxPerfGpuRestart'):'')+'</p>'+
   '<div id="kxPerformanceMetrics" class="kx-system-metrics"></div>'+
   link('refresh-metrics','kxPerfRefresh'));
 }
 function networkDiagnosticsBlock(b){
  const active=(b.tabs||[]).find(tab=>tab.id===b.activeId);
  let host='';try{if(/^https?:\/\//i.test(active?.url||''))host=new URL(active.url).hostname}catch{}
  return '<div class="kx-subgroup"><p class="kx-note"><strong>'+tr('netDiagTitle')+'</strong></p>'+note('netDiagNote')+
   '<label class="kx-select"><span>'+tr('netDiagAddress')+'</span>'+
   '<input type="text" id="kxNetDiagInput" dir="ltr" autocomplete="off" spellcheck="false" value="'+esc(host)+'" aria-label="'+tr('netDiagAddress')+'"></label>'+
   '<div class="kx-folder-row"><button type="button" data-kx-action="network-diagnostics">'+tr('netDiagRun')+'</button></div>'+
   '<div id="kxNetDiagResult" role="status" aria-live="polite"></div></div>';
 }
 function runNetworkDiagnostics(el){
  const input=$('kxNetDiagInput'),result=$('kxNetDiagResult');
  if(!input||!result)return;
  const value=input.value.trim();
  const say=key=>{result.replaceChildren();const p=document.createElement('p');p.className='kx-note';p.textContent=t(key);result.append(p)};
  if(!value){say('netDiagInvalid');input.focus();return}
  if(el)el.disabled=true;
  say('netDiagRunning');
  api.networkDiagnostics(value).then(r=>{
   if(!r?.ok){say(r?.error==='invalid-address'?'netDiagInvalid':'netDiagFailed');return}
   result.replaceChildren();
   const summary=document.createElement('p');summary.className='kx-note';
   const strong=document.createElement('strong');
   strong.textContent=t({ok:'netDiagSummaryOk','answered-despite-dns':'netDiagSummaryAnsweredDespiteDns',
    dns:'netDiagSummaryDns',cert:'netDiagSummaryCert','server-error':'netDiagSummaryServerError',
    refused:'netDiagSummaryRefused',timeout:'netDiagSummaryTimeout',offline:'netDiagSummaryOffline',
    blocked:'netDiagSummaryBlocked'}[r.summary]||'netDiagSummaryUnknown');
   summary.append(strong);result.append(summary);
   const row=(label,value)=>{
    const div=document.createElement('div');div.className='kx-folder-row';
    const name=document.createElement('span');name.textContent=t(label);
    const state=document.createElement('span');state.textContent=value;
    div.append(name,state);result.append(div);
   };
   row('netDiagDns',t({ok:'netDiagOk',failed:'netDiagDnsFailed',timeout:'netDiagDnsTimeout'}[r.dns?.state]||'netDiagUnknown'));
   row('netDiagCert',t({ok:'netDiagCertOk',invalid:'netDiagCertInvalid','not-applicable':'netDiagCertNa'}[r.certificate?.state]||'netDiagUnknown'));
   row('netDiagServer',t({answered:'netDiagAnswered','server-error':'netDiagServerError',refused:'netDiagRefused',
    timeout:'netDiagTimeout',offline:'netDiagOffline',blocked:'netDiagBlocked',cert:'netDiagCertInvalid',
    dns:'netDiagDnsFailed'}[r.server?.state]||'netDiagUnknown')+(r.server?.status?' ('+r.server.status+')':''));
   if(r.vpn){
    const provider=t({kinan:'kxBrowserVpnTitle',wireguard:'kxKinanVpnTitle',warp:'kxWarpTitle'}[r.vpn.provider]||'netDiagVpn');
    const state=r.vpn.error?t('netDiagVpnError')
     :t(r.vpn.status==='connected'?'netDiagVpnConnected':r.vpn.status==='connecting'?'netDiagVpnConnecting':'netDiagVpnDisconnected')+
      (r.vpn.status==='connected'?' '+t(r.vpn.verified?'netDiagVpnVerified':'netDiagVpnUnverified'):'');
    row('netDiagVpn',provider+': '+state);
   }
  }).catch(()=>say('netDiagFailed')).finally(()=>{if(el)el.disabled=false});
 }
 function defaultBody(){
  queueMicrotask(()=>void loadDefaultState());
  return group('kxDefaultBrowser',note('kxDefaultSetHint')+'<div id="kxDefaultStatus">'+defaultRow()+'</div>');
 }
 // Site styles «مظهر الموقع» (feat/site-styles): the saved rules, each with its switch, edit and delete. The rule
 // itself is written on the page it belongs to; this page only lists, searches, exports and imports them.
 // How to use it, as numbered steps; the shortcut is the one bound now, or only the button when none is.
 function siteStylesSteps(){
  const key=h.shortcutText('siteStyles');
  return group('siteStylesStepsTitle','<ol class="kx-note ss-steps">'+['siteStylesStep1',key?'siteStylesStep2':'siteStylesStep2NoKey','siteStylesStep3','siteStylesStep4','siteStylesStep5','siteStylesStep6']
   .map(step=>'<li>'+tr(step).replace('{0}',()=>'<kbd dir="ltr">'+esc(key)+'</kbd>')+'</li>').join('')+'</ol>');
 }
 // One section for the one address-bar window: dark mode, then the saved looks, then how to use both.
 function siteStylesBody(){
  queueMicrotask(()=>void window.KinanSiteStyles?.loadList());
  const query=window.KinanSiteStyles?.query?.()||'';
  return siteDarkSettings()+siteTextSizeSettings()+group('siteStyles',
   note('siteStylesNote')+
   '<label class="kx-select kx-ss-search"><span>'+tr('siteStylesSearch')+'</span>'+
    '<input type="search" id="kxSiteStylesSearch" value="'+esc(query)+'" placeholder="'+esc(tr('siteStylesSearchPlaceholder'))+'" autocomplete="off" spellcheck="false" aria-label="'+tr('siteStylesSearch')+'"></label>'+
   '<div id="kxSiteStylesList" class="kx-ss-list"><p class="ss-empty">'+tr('siteStylesLoading')+'</p></div>'+
   link('site-styles-export','siteStylesExport')+link('site-styles-import','siteStylesImport'))+
   siteStylesSteps()+
   dangerCard(dangerRow('siteStylesDeleteAll','siteStylesDeleteAllNote','data-kx-action="site-styles-delete-all"','siteStylesDeleteAll'));
 }
 const permissionSite=(()=>{
  let url='';
  return {
   select(value){url=value},
   current(sites){
    if(!sites.some(item=>item.url===url))url=sites[0]?.url||'';
    return url||null;
   }
  };
 })();
 function settingsBody(key){
  const x=ensure(),b=getBrowser();
  const availableSites=(b.tabs||[]).filter(item=>/^https?:\/\//i.test(item.url));
  const site=permissionSite.current(availableSites);
  const choose=(attr,current,choices)=>'<select '+attr+'>'+choices.map(([id,label])=>
   '<option value="'+esc(id)+'" '+(String(current)===String(id)?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select>';
  if(key==='floating')return floatingSettings();
  if(key==='siteApps')return siteAppsSettings();
  if(key==='siteStyles')return siteStylesBody();
  if(key==='profile'){
   const name=b.localProfile?.name||'';
   const icon=Array.from(name||t('kxProfileUser'))[0]||'K';
   return group('kxProfile','<div class="kx-profile-preview"><span class="kx-profile-avatar">'+
    esc(icon)+'</span><div><strong>'+esc(name||t('kxProfileUser'))+
    '</strong></div></div>'+
    '<form id="kxProfileForm" class="kx-profile-form"><label class="kx-select">'+tr('kxLocalProfileName')+
    '<input name="name" required maxlength="48" autocomplete="off" value="'+esc(name)+'"></label>'+
    '<button class="kx-action" type="submit">'+tr('kxSaveProfile')+'</button></form>')+
    group('accountsTitle','<p class="kx-note">'+tr('accountsNote')+'</p><div id="kxAccounts" class="kx-accounts">'+tr('privacySummaryLoading')+'</div>');
  }
  // Appearance in settings is only the shortcut to the appearance window.
  if(key==='appearance')return appearanceSettings();
  if(key==='backup')return group('backupTitle',note('backupNote')+'<div class="kx-privacy-actions">'+link('backup-export','backupExport')+link('backup-import','backupImport')+'</div>');
  if(key==='autofill')return autofillBody();
  if(key==='search')return searchSettings();
  // Downloads, Startup, Accessibility, Appearance and Performance are one group each, nothing folds (sami's review,
  // 2026-11-13). Privacy and Language keep their groups.
  if(key==='startup')return group('kxStartup',[['startupMode',[['restore','kxRestoreSession'],['home','kxKinanHome'],['google','kxGoogleHome']]],
    ['newTabMode',[['google','kxGoogleHome'],['kinan','kxKinanHome']]]].map(([name,options])=>
    '<label class="kx-select">'+tr(name==='startupMode'?'kxStartup':'newTab')+
    '<select data-kx-browser="'+name+'">'+options.map(([v,label])=>
    '<option value="'+v+'" '+(b[name]===v?'selected':'')+'>'+(label==='kxGoogleHome'?engineHomeLabel(b.searchEngine):tr(label))+'</option>').join('')+
    '</select></label>').join(''));
  // Language and translation, grouped by what each part does: the interface language, page translation, the engine,
  // and the models on the device. Everything but the language and the offer switch lives in main (store.translation,
  // translation packs) and is drawn by drawTranslation() once it arrives.
  if(key==='language')return group('kxLanguageTitle',pick('data-kx-lang',getLocale(),
   [['ar','arabic'],['en','english']]))+
   // Page translation and the engine are one card (Sami, batch 3); Language and Translation models stay their own.
   group('kxTranslationTitle',toggle('translateHint','kxTranslateHintSetting',x.translateHint!==false,'translateHint')+'<div id="kxTrPage">'+trPageHtml()+'</div><div id="kxTrEngine" class="kx-tr-engine">'+trEngineHtml()+'</div>')+
   group('kxTrModelsTitle','<div id="kxTrModels">'+trModelsHtml()+'</div><div id="kxTrPicker">'+trPickerHtml()+'</div>');
  // One Downloads page: the download settings only; Performance and Default browser follow it in the navigation.
  if(key==='downloads')return group('kxDownloads',
   '<div class="kx-folder-row" id="kxDownloadFolder"><span>'+tr('downloadFolderSetting')+'</span><span dir="ltr" id="kxDownloadFolderPath">'+esc(b.downloadFolder||'')+'</span><button type="button" data-kx-download-folder>'+tr('downloadFolderChange')+'</button></div>'+
   toggle('downloadAskLocation','downloadChooseLocation',!!b.downloadAskLocation)+
   toggle('fastDownloadEnabled','fastDownloadSetting',b.fastDownloadEnabled!==false)+note('fastDownloadSettingNote')+
   toggle('downloadScan','downloadScanSetting',b.downloadScan!==false)+note('downloadScanSettingNote')+
   multiDownloadSites(b)+link('downloads','downloadShow'));
  // One Printing page: Windows' own dialog instead of KINAN's preview, off by default (print-preview.js).
  if(key==='printing')return group('kxPrinting',note('kxPrintingNote')+
   toggle('windowsPrintDialog','kxUseWindowsPrintDialog',!!b.windowsPrintDialog)+note('kxUseWindowsPrintDialogNote'));
  if(key==='privacy'){
   const types=[['notifications','sitePermissionNotifications'],
    ['geolocation','sitePermissionLocation'],['media','sitePermissionMedia'],
    ['clipboard-read','sitePermissionClipboardRead'],['clipboard-sanitized-write','sitePermissionClipboardWrite'],
    ['fullscreen','sitePermissionFullscreen'],['pointerLock','sitePermissionPointerLock'],['popups','sitePermissionPopups']];
   const picker=availableSites.length?
    '<label class="kx-select">'+tr('kxPrivacyForSite')+'<select data-kx-site-select>'+
    availableSites.map(tab=>'<option value="'+esc(tab.url)+'" '+
      (tab.url===site?'selected':'')+'>'+esc(tab.title||new URL(tab.url).hostname)+'</option>').join('')+
    '</select></label>':'';
   const permissions=site?
    picker+'<p class="kx-note" dir="ltr">'+esc(new URL(site).origin)+'</p>'+
    types.map(([perm,label])=>'<label class="kx-permission"><span>'+tr(label)+'</span>'+
     choose('data-kx-site-permission="'+perm+'" data-kx-site-url="'+esc(site)+'"',
      'default',[['default','sitePermissionAsk'],['allow','sitePermissionAllow'],['block','sitePermissionBlock']])+
     '</label>').join('')+note('kxPrivacyNotice'):
    note('kxPrivacySelectSite');
   return group('kxSecurityTitle',
    toggle('httpsFirst','httpsFirstSetting',b.httpsFirst!==false)+note('httpsFirstSettingNote')+
    toggle('stripTracking','stripTrackingSetting',b.stripTracking!==false)+note('stripTrackingSettingNote')+
    // Quick Peek (electron/quick-peek.js): peeks stay out of history until opened as a tab; default on.
    toggle('quickPeekNoHistory','quickPeekNoHistorySetting',b.quickPeekNoHistory!==false)+note('quickPeekNoHistoryNote')+
    '<label class="kx-select"><span>'+tr('pageBehaviorGlobalAutoplay')+'</span><select data-kx-autoplay-global>'+
    [['default','pageBehaviorAutoplayDefault'],['block','pageBehaviorAutoplayBlock']]
     .map(([v,k])=>'<option value="'+v+'" '+((b.pageBehavior?.autoplay||'default')===v?'selected':'')+'>'+tr(k)+'</option>').join('')+
    '</select></label>'+note('pageBehaviorGlobalNote')+
    // Copy and right-click on every site, on by default (owner 2026-12-11); a site turns it off in its information popover.
    '<label class="kx-toggle"><span>'+tr('pageBehaviorGlobalCopy')+'</span><input type="checkbox" role="switch" data-kx-copy-global '+(b.pageBehavior?.allowCopy!==false?'checked':'')+'></label>'+note('pageBehaviorGlobalCopyNote')+
    '<label class="kx-toggle"><span>'+tr('restoreLoginSessions')+'</span><input type="checkbox" data-login-session-toggle '+(b.restoreLoginSessions!==false?'checked':'')+'></label>')+
    group('kxSiteData','<div id="kxPrivacySummary" class="kx-system-metrics">'+tr('privacySummaryLoading')+'</div>'+
    '')+dangerCard(dangerRow('clearDataTitle','clearDataCaption','data-kx-action="clear-all"','dangerClear')+dangerRow('clearCurrentSiteData','clearCurrentSiteCaption','data-kx-action="clear-site-data-current"','dangerClear')+
     dangerRow('clearAllSiteData','clearAllSiteCaption','data-kx-action="clear-site-data-all"','dangerClear'))+group('cookieManagerTitle','<div id="kxCookieManager" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>')+group('kxPrivacyForSite',permissions)+
    group('sitePermissionsAll','<div id="kxSitePermissionsAll" class="kx-cookies">'+tr('privacySummaryLoading')+'</div>')+
    group('kxDnsTitle','<div id="kxDns">'+tr('privacySummaryLoading')+'</div>');
  }
  if(key==='performance')return performanceBody();
  if(key==='stickyNotes')return stickyNotesSettings();
  if(key==='accessibility')return group('kxAccessibility',
   interfaceSize()+
   toggle('highContrast','kxHighContrast',x.highContrast)+
   linkRow('kxStudioMotion','kxStudioMotionNote','customize-motion','kxOpenWindow')+
   note('kxAccessibilityDescription'));
  if(key==='default')return defaultBody();
  if(key==='system')return group('kxSystem',
   '<div id="kxSystemMetrics" class="kx-system-metrics"></div>'+
   link('refresh-metrics','kxPerfRefresh'))+
   group('kxUpdateFeed','<div id="kxUpdateFeedStatus" class="kx-update-status"><p class="kx-note">'+tr('privacySummaryLoading')+'</p></div>')+
   group('diagnosticsTitle',
    '<p class="kx-note">'+esc(t('feedbackHelpUs')).replace('{e}','<bdi dir="ltr">'+FEEDBACK_EMAIL+'</bdi>')+'</p>'+
    '<p class="kx-note">'+tr('feedbackContains')+'</p><p class="kx-note">'+tr('feedbackExcludes')+'</p><p class="kx-note">'+tr('feedbackOptional')+'</p>'+
    networkDiagnosticsBlock(b)+
    '<div class="kx-folder-row"><button type="button" data-kx-action="diagnostics-export">'+tr('diagnosticsExport')+'</button>'+
    '<button type="button" data-kx-action="feedback-email">'+tr('feedbackEmail')+'</button></div>');
  if(key==='reset')return dangerCard(dangerRow('kxResetBrowser','kxResetWarning','data-kx-action="reset-browser"','dangerReset'),'kxResetSettings');
  if(key==='vpn'){
   // The four ways to connect are plain rows of one card, split by a line. Each title carries one «?» with what
   // that way does and its limits; nothing folds inside the card.
   const hint=(...keys)=>window.KINAN_HINT?window.KINAN_HINT.mark(keys.map(k=>t(k)).join(' ')):'';
   const row=(id,title,hints,inner,cls='')=>'<div class="kx-vpn-sub '+cls+'" data-kx-vpn-sub="'+id+'"><h4 class="kx-sub">'+tr(title)+hint(...hints)+'</h4>'+inner+'</div>';
   return addonCard('vpn','kxVpn',
    row('browser','kxBrowserVpnTitle',['kxBrowserVpnDescription','kxBrowserVpnLimits'],
     '<div id="kxBrowserVpnStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxWarpLoading')+'</div>'+
     '<div id="kxBrowserVpnActions" class="kx-warp-actions"></div>','kx-browser-vpn-card')+
    row('split','kxVpnSplitTitle',['kxVpnSplitDescription'],
     '<div id="kxVpnSplitStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxVpnSplitLoading')+'</div>'+
     '<div class="kx-vpn-split-add"><input type="text" id="kxVpnSplitInput" dir="ltr" placeholder="example.com" aria-label="'+tr('kxVpnSplitAdd')+'" autocomplete="off" spellcheck="false"><button type="button" class="kx-action" data-kx-action="vpn-split-add">'+tr('kxVpnSplitAdd')+'</button></div>'+
     '<div id="kxVpnSplitList" role="region" aria-live="polite"></div>'+
     note('kxVpnSplitNote'),'kx-vpn-split-card')+
    row('kinan','kxKinanVpnTitle',['kxKinanVpnDescription'],
     '<div id="kxKinanVpnStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxKinanVpnLoading')+'</div>'+
     '<div id="kxKinanVpnProfiles" role="region" aria-live="polite"></div>'+
     '<div class="kx-warp-actions">'+link('kinan-vpn-free-config','kxKinanVpnFreeConfig')+link('kinan-vpn-import','kxKinanVpnImport')+link('kinan-vpn-refresh','kxKinanVpnRefresh')+'</div>','kx-kinan-vpn-card')+
    row('warp','kxWarpTitle',['kxWarpDescription'],
     '<div id="kxWarpStatus" class="kx-vpn-status" role="status" aria-live="polite">'+tr('kxWarpLoading')+'</div>'+
     '<div id="kxWarpActions" class="kx-warp-actions"></div>')+
    row('windows','kxWarpWindowsProfiles',['kxVpnDescription','kxVpnWarning'],
     '<div id="kxVpnProfiles" role="region" aria-live="polite">'+tr('kxVpnLoading')+'</div>'+
     '<div class="kx-warp-actions">'+link('vpn-refresh','kxVpnRefresh')+link('vpn-open-settings','kxVpnOpenWindows')+'</div>'),
    {chip:'<span class="kx-card-chip" id="kxVpnChip" hidden></span>'});
  }
  if(key==='extensions'){
   // «Advanced settings» of one add-on: its own page with a way back (drawSettings puts the back button and title).
   if(extAdvanced==='adblock')return advPage('adblock-adv',
    '<div id="kxAdBlockStatus" class="kx-note" role="status" aria-live="polite">'+tr('adBlockLoading')+'</div>'+
    '<div id="kxAdBlockActions" data-kx-advanced="1"></div>');
   if(extAdvanced==='video')return '<div id="kxExtensionList" role="region" aria-live="polite"><p class="kx-note">'+tr('kxExtLoading')+'</p></div>';
   // One card per add-on of this page, in the order of the one add-ons registry (electron/internal-addons.js), each
   // headed by the registry's name (its icon tile comes from GROUP_META by that name).
   const cards={
    // Screenshot stays its own card; it no longer waits for the video-skip settings to load.
    screenshot:a=>addonCard(a.card,a.name,'<div class="kx-internal-addon">'+
     '<label class="kx-toggle"><span>'+tr('screenshotIcon')+'</span><input type="checkbox" role="switch" data-kx-screenshot-icon '+(ensure().toolbarItems.includes(a.settingsKey)?'checked':'')+'></label>'+
     '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-screenshot-folder>'+tr('screenshotOpenFolder')+'</button></div>'+
     '</div>'),
    // KINAN VPN has no page of its own: its card sits on Add-ons.
    vpn:()=>settingsBody('vpn'),
    adblock:a=>addonCard(a.card,a.name,
     '<div id="kxAdBlockActions"></div>'+advRow('adblock'),
     {chip:'<span class="kx-card-chip" id="kxAdBlockChip" hidden></span>',sw:'<span id="kxAdBlockSwitch"></span>'}),
    // The video-skip card is drawn into #kxExtensionList (display:contents) once its settings arrive.
    video:()=>'<div id="kxExtensionList" role="region" aria-live="polite"><p class="kx-note">'+tr('kxExtLoading')+'</p></div>',
    // The price watcher (sami, 2026-11-14), the KINAN editor and the video subtitles.
    priceWatch:()=>priceWatchSettings(),pdfEditor:()=>pdfEditorSettings(),videoSubtitles:()=>videoSubtitlesSettings()
   };
   return window.KINAN_ADDONS.onPage('extensions').map(a=>cards[a.card](a)).join('');
  }
  if(key==='shortcuts')return shortcutsBody();
  if(key==='legal')return legalBody();
  return '<section class="kinan-about"><svg class="brand-mark" viewBox="0 0 120 120" fill="currentColor" aria-hidden="true"><path d="M16 36L38 10V110H16Z"/><path d="M48 60L90 10H116L74 60L116 110H90Z"/></svg><h3>'+tr('appName')+'</h3><span dir="ltr">KINAN Browser · '+esc(h.version())+'</span><div class="about-links">'+link('legal-privacy','privacyPolicy')+link('legal-terms','termsOfUse')+link('legal-licenses','licenses')+'</div><p class="kx-note">'+tr('aboutPreviewNote')+'</p><div class="about-tour"><button type="button" class="kx-action" data-kx-action="setup-start"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('reload')+'</span><span>'+tr('setupReplay')+'</span></button><p class="kx-note">'+tr('setupReplayNote')+'</p></div></section>';

 }
 // Shortcuts that cannot be changed, listed too so the page tells the whole story.
 function fixedShortcutsHTML(){
  const rows=[['kxToolbarHark','Ctrl+Shift+H'],['shortcutDevTools','Ctrl+Shift+I'],['shortcutExitFullscreen','Esc']];
  // The drawing and moving keys of the picture and PDF editors (owner 2026-12-12; one list, ui/editor-tools.js).
  const KT=window.KinanEditorTools,mods=KT?'<h4 class="shortcut-fixed-title" data-shortcut-section="editor-mods">'+tr('editorModTitle')+'</h4>'+KT.MODIFIER_HELP.map(row=>'<div class="shortcut-row shortcut-fixed" data-mod="'+row[2]+'"><span>'+tr(row[2])+'</span><kbd dir="ltr">'+esc(KT.modifierKeys(row,t))+'</kbd></div>').join(''):'';
  return '<h4 class="shortcut-fixed-title">'+tr('shortcutFixedTitle')+'</h4>'+rows.map(([label,key])=>'<div class="shortcut-row shortcut-fixed"><span>'+tr(label)+'</span><kbd dir="ltr">'+key+'</kbd></div>').join('')+mods;
 }
 function shortcutsBody(){
  const bindings=window.KINAN_SHORTCUTS.bindings(getBrowser().shortcuts);
  return group('shortcutTitle',note('shortcutCaptureHint')+link('shortcuts-reset','shortcutResetAll')+
   '<div id="shortcutStatus" class="shortcut-status" role="status"></div>'+window.KINAN_SHORTCUTS.commands.map((c,i,all)=>
    // The owner's map (2026-12-12): the five sections of the printed sheet, and a command's fixed extra key (Alt+D, F5, F3) under its name.
    (c.section&&c.section!==all[i-1]?.section?'<h4 class="shortcut-fixed-title shortcut-section">'+tr('shortcutGroup_'+c.section)+'</h4>':'')+
    '<label class="shortcut-row"><span>'+tr(c.label)+window.KINAN_SHORTCUTS.alternateFor(c.id).map(k=>'<small class="shortcut-alt">'+esc(t('shortcutAlsoFixed')).split('{k}').join('<bdi dir="ltr">'+esc(k)+'</bdi>')+'</small>').join('')+'</span><input data-shortcut-capture="'+c.id+'" aria-label="'+tr(c.label)+'" readonly value="'+esc(bindings[c.id])+'" placeholder="'+tr('shortcutDisabled')+'"><button type="button" data-shortcut-reset="'+c.id+'" title="'+tr('shortcutReset')+'" aria-label="'+tr('shortcutReset')+("\">"+KinanIcons.svg("reset")+"</button><button type=\"button\" data-shortcut-clear=\"")+c.id+'" title="'+tr('shortcutDisable')+'" aria-label="'+tr('shortcutDisable')+("\">"+KinanIcons.svg("close")+"</button></label>")).join('')+fixedShortcutsHTML());
 }
 async function setShortcut(id,key){
  const result=await api.shortcutsSet(id,key).catch(()=>({ok:false,error:'kxOperationFailed'}));
  const status=$('shortcutStatus');
  if(!result.ok){if(status)status.style.color='var(--danger)';if(status)status.textContent=t(result.error)+(result.command?' · '+t(result.command):'');return}
  getBrowser().shortcuts=result.bindings;
  for(const input of document.querySelectorAll('[data-shortcut-capture]'))input.value=result.bindings[input.dataset.shortcutCapture]||'';
  if(status){status.textContent=t('kxSettingSaved');status.style.color='var(--success)'}
 }
 // Privacy, terms and licences, laid out like the other settings pages: a header card with the date and a
 // one-line summary, a switch between the three pages, and one card per section whose sentences are points.
 const LEGAL={
  privacy:{label:'privacyPolicy',icon:'privacy',sections:[['privacyScope','info'],['privacyLocal','desktop-notification'],['privacyAccounts','profile'],['privacyVault','key'],['privacyNetwork','globe'],['privacyIcons','app'],['privacyPrivate','private-window'],['privacyControl','trash']]},
  terms:{label:'termsOfUse',icon:'legal',sections:[['termsScope','info'],['termsAccounts','key'],['termsResponsibility','alert'],['termsThirdParty','link'],['termsUpdates','reload']]},
  licenses:{label:'licenses',icon:'file',sections:[['licenseApplication','legal'],['licenseThirdParty','extensions'],['licenseComponents','ad-blocker'],['licenseBrand','appearance']]}
 };
 // A section's text becomes one point per sentence (Arabic and English end sentences the same way here).
 // Bundled third-party code and data, with their licenses (see assets/adblock/SOURCES.md and electron/vendor/).
 // Feedback goes by email only for now; electron/diagnostics-ipc.js opens the message to the same address.
 const FEEDBACK_EMAIL='kinanbrowser@gmail.com';
 const LICENSE_LINKS=[['@ghostery/adblocker · MPL-2.0','https://github.com/ghostery/adblocker'],
  ['uBlock Origin scriptlets & uAssets lists · GPL-3.0','https://github.com/uBlockOrigin/uAssets'],
  ['EasyList / EasyPrivacy / Liste AR · GPL-3.0 or CC BY-SA 3.0','https://easylist.to'],
  ['StevenBlack hosts · MIT','https://github.com/StevenBlack/hosts'],['HaGeZi DNS blocklists · GPL-3.0','https://github.com/hagezi/dns-blocklists'],
  ['Mozilla Readability · Apache-2.0','https://github.com/mozilla/readability'],
  ['bergamot-translator · MPL-2.0','https://codeberg.org/mkljczk/bergamot-translator'],['Firefox Translations models · MPL-2.0','https://github.com/mozilla/translations'],
  ['Cairo · Rubik · Almarai · IBM Plex Sans Arabic · OFL-1.1','https://openfontlicense.org'],['yauzl · MIT','https://github.com/thejoshwolfe/yauzl'],
  ['SponsorBlock database · sponsor.ajay.app · CC BY-NC-SA 4.0','https://sponsor.ajay.app']];
 const legalPoints=text=>String(text).split(/(?<=[.!?؟])\s+(?=\S)/).map(x=>x.trim()).filter(Boolean);
 function legalBody(){
  const page=LEGAL[legalPage]||LEGAL.privacy;
  const tabs='<div class="legal-switch" role="tablist">'+Object.entries(LEGAL).map(([id,x])=>'<button type="button" role="tab" class="legal-switch-item'+(x===page?' selected':'')+'" aria-selected="'+(x===page)+'" data-kx-action="legal-'+id+'">'+KinanIcons.svg(x.icon)+'<span>'+tr(x.label)+'</span></button>').join('')+'</div>';
  const header='<header class="kx-group legal-header"><span class="legal-header-icon" aria-hidden="true">'+KinanIcons.svg(page.icon)+'</span><div><h2>'+tr(page.label)+'</h2><p>'+tr('legalSummary_'+legalPage)+'</p><small>'+tr('legalDate')+'</small></div></header>';
  const cards=page.sections.map(([id,icon])=>'<section class="kx-group legal-card"><h3><span class="legal-card-icon" aria-hidden="true">'+KinanIcons.svg(icon)+'</span>'+tr(id+'Title')+'</h3><ul>'+legalPoints(t(id)).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></section>').join('');
  const links=legalPage==='licenses'?'<section class="kx-group legal-card"><h3><span class="legal-card-icon" aria-hidden="true">'+KinanIcons.svg('open-external')+'</span>'+tr('legalLinksTitle')+'</h3><div class="legal-links"><a class="kx-action" href="https://www.electronjs.org/docs/latest/tutorial/about" target="_blank" rel="noreferrer">Electron</a><a class="kx-action" href="https://www.electronjs.org/docs/latest/tutorial/application-distribution#license-files" target="_blank" rel="noreferrer">LICENSE / LICENSES.chromium.html</a>'+
   LICENSE_LINKS.map(([name,href])=>'<a class="kx-action" dir="ltr" href="'+href+'" target="_blank" rel="noreferrer">'+name+'</a>').join('')+'</div></section>':'';
  return tabs+'<article class="legal-document">'+header+cards+links+'</article>';
 }
 let revealSettingsNav=false,lastNavSection='';
 // Scrolls only the side list (never the page) so the row is whole inside it.
 function revealNavRow(list,row){
  if(!list||!row||row.hidden||list.scrollHeight<=list.clientHeight+1)return;
  const l=list.getBoundingClientRect(),r=row.getBoundingClientRect();
  if(r.top<l.top)list.scrollTop-=l.top-r.top+4;else if(r.bottom>l.bottom)list.scrollTop+=r.bottom-l.bottom+4;
 }
 function drawSettings(){
  if($('settingsView').hidden)return;
  hideVaultPasswords();
  const source=$('kinanSettingsTemplate');
  if(!source)return;
  const page=$('settingsView');
  const previousFilter=$('kxSettingsFilter')?.value||'';
  const active=document.activeElement;
  const restoreNavFocus=$('kxSettingsNav')?.contains(active)||false;
  const supportsSelection=active instanceof HTMLTextAreaElement||
   (active instanceof HTMLInputElement&&['text','search','url','tel','password'].includes(active.type));
  const focusState=active instanceof HTMLElement&&page.contains(active)?{
   id:active.id||'',name:active.getAttribute('name')||'',
   attrs:Array.from(active.attributes).filter(attr=>attr.name.startsWith('data-kx-'))
    .map(attr=>[attr.name,attr.value]),
   start:supportsSelection?active.selectionStart:null,
   end:supportsSelection?active.selectionEnd:null
  }:null;
  if(section!=='extensions')extAdvanced=null;
  const view=section+(extAdvanced?':'+extAdvanced:'');
  const scrollTop=lastDrawnView===view?page.scrollTop:0;
  const localeNow=getLocale();
  const needsMount=!$('kxSettingsNav')||page.dataset.kxLocale!==localeNow;
  if(needsMount){
   page.replaceChildren(source.content.cloneNode(true));
   page.dataset.kxLocale=localeNow;
  }
  page.querySelector('.kx-settings-brand h1').textContent=t('settingsTitle');

  const filter=$('kxSettingsFilter');
  filter.placeholder=t('kxSearchSettings');
  filter.setAttribute('aria-label',t('kxSearchSettings'));
  filter.value=previousFilter;
  const currentLabel=nav.find(x=>x[0]===section)?.[1]||'kxCustomization';
  const navRoot=$('kxSettingsNav');
  // The advanced group opens when the current page belongs to it, so a saved link never lands behind a fold.
  if(navGroupOf[section]===ADVANCED_NAV)advancedNavOpen=true;
  navRoot.classList.toggle('kx-nav-advanced-open',advancedNavOpen);
  if(needsMount){
   navRoot.innerHTML=nav.map(([id,label,icon],i)=>{
    const group=navGroupOf[id],newGroup=i&&navGroupOf[nav[i-1][0]]!==group;
    const head=!i||newGroup?(i?'<div class="kx-settings-nav-sep" role="none"></div>':'')+
     (group===ADVANCED_NAV?
      '<button type="button" class="kx-settings-nav-heading kx-settings-nav-toggle" data-kx-nav-toggle="1" data-kx-nav-group="'+group+'" aria-expanded="'+advancedNavOpen+'">'+
       '<span>'+tr(group)+'</span><span class="kx-nav-chevron" aria-hidden="true">'+KinanIcons.svg('chevron-down')+'</span></button>':
      '<div class="kx-settings-nav-heading" role="none" aria-hidden="true" data-kx-nav-group="'+group+'">'+tr(group)+'</div>'):'';
    return head+'<button type="button" id="kx-tab-'+id+'" role="tab" aria-controls="kxSettingsPanel" data-kx-nav-group="'+group+'" '+
     (group===ADVANCED_NAV&&!advancedNavOpen?'hidden ':'')+
     'aria-selected="'+(id===section)+'" tabindex="'+(id===section?'0':'-1')+'" '+
     'data-kx-section="'+id+'" class="'+(id===section?'selected':'')+'"><span class="kx-settings-nav-icon">'+KinanIcons.svg(icon)+
     '</span><span>'+tr(label)+'</span></button>';
   }).join('');
  }else{
   // The advanced heading is a toggle button with a chevron; update only its label so the icon survives redraws.
   navRoot.querySelectorAll('.kx-settings-nav-heading').forEach(node=>{
    const label=node.querySelector('span:first-child');
    if(label)label.textContent=t(node.dataset.kxNavGroup);else node.textContent=t(node.dataset.kxNavGroup);
   });
   for(const [id,label] of nav){
    const button=$('kx-tab-'+id);if(!button)continue;
    const selected=id===section;
    const labelNode=button.querySelector('span:last-child');
    if(labelNode)labelNode.textContent=t(label);
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
   }
  }
  // The side list scrolls on its own when its nineteen pages do not fit (a short window, a large interface size): the
  // open page is brought into it when Settings opens on a page, the list is drawn anew or the page changes, so a page
  // opened from a link or a command is never selected out of sight (settings-runtime.js). A redraw of the same page
  // leaves a list the person scrolled where it is.
  if(needsMount||revealSettingsNav||section!==lastNavSection){
   const reveal=()=>revealNavRow(navRoot,$('kx-tab-'+section));reveal();requestAnimationFrame(reveal);
  }
  revealSettingsNav=false;lastNavSection=section;
  $('kxSettingsPanel').setAttribute('aria-labelledby','kx-tab-'+section);
  const heading=$('kxSettingsHeading');
  heading.textContent=extAdvanced?t(ADV_TITLES[extAdvanced])+': '+t('kxAdvancedSettings'):t(currentLabel);
  $('kxSettingsBack')?.remove();
  if(extAdvanced)heading.insertAdjacentHTML('beforebegin','<button type="button" id="kxSettingsBack" class="kx-back" data-kx-action="ext-adv-back">'+KinanIcons.svg('chevron-left')+'<span>'+tr(currentLabel)+'</span></button>');
  // Only the settings content column changes between sections. Keeping the
  // header/navigation DOM mounted prevents the visible shake/focus jump.
  // A private window writes nothing to the profile, so almost every control here is refused by the main
  // process. Say so once at the top of the page instead of letting each switch fail without a word.
  // Drawing the same page again keeps its height for a moment: cards that fill in asynchronously (add-ons, VPN,
  // privacy lists) would otherwise collapse the page, clamp the scroll and pull everything up, then push it back down.
  const content=$('kxSettingsContent');
  clearTimeout(drawSettings.hold);
  content.style.minHeight=lastDrawnView===view?content.offsetHeight+'px':'';
  if(content.style.minHeight)drawSettings.hold=setTimeout(()=>{content.style.minHeight=''},900);
  $('kxSettingsContent').innerHTML=(getBrowser().private&&section!=='about'&&section!=='legal'?
   '<p class="kx-note kx-private-note">'+tr('kxPrivateSettingsNote')+'</p>':'')+settingsBody(section);
  // The Add-ons page was one group, so foldGroups left it open; the ad blocker made it two, and both
  // folded shut — the add-ons list itself disappeared behind a chevron. This page stays open.
  attachHints($('kxSettingsContent'));
  if(section!=='appearance')foldGroups(section,$('kxSettingsContent')); // Appearance never folds (sami, 2026-11-13)
  if(section==='extensions'){loadExtensions();void loadAdBlock();loadBrowserVpn();loadVpnSplit();loadVpn();loadWarp();loadKinanVpn();void window.KINAN_PRICE_WATCH?.mountSettings();void window.KINAN_VIDEO_SUBTITLES?.mountSettings()}
  if(section==='siteApps')void window.KINAN_SITE_APPS?.mountSettings();
  if(section==='profile')void loadAccounts();
  if(section==='autofill'){void loadNeverSites();void loadFieldMemory()}
  if(section==='language')void loadTranslation();
  if(section==='privacy'){loadPermissions();loadPrivacySummary();void loadCookieSites();void loadSitePermissionsAll();loadDns()}
  // Saved sites/account metadata are not requested until explicitly expanded.
  if(section==='performance'||section==='system'||section==='downloads')loadSystemInfo();
  if(section==='system')loadUpdateInfo({auto:true});

  if(lastDrawnView!==view)flowEnter($('kxSettingsContent'));
  lastDrawnSection=section;lastDrawnView=view;
  filterSettingsNav(previousFilter);
  page.scrollTop=scrollTop;
  if(restoreNavFocus){$('kx-tab-'+section)?.focus({preventScroll:true});return}
  if(focusState){
   const controls=page.querySelectorAll('input,select,textarea,button,[tabindex]');
   const target=[...controls].find(node=>
    (focusState.id&&node.id===focusState.id)||
    (focusState.name&&node.getAttribute('name')===focusState.name)||
    (focusState.attrs.length&&focusState.attrs.every(([key,value])=>node.getAttribute(key)===value)));
   if(target){
    target.focus({preventScroll:true});
    if(focusState.start!==null&&typeof target.setSelectionRange==='function'){
     try{target.setSelectionRange(focusState.start,focusState.end)}catch{}
    }
   }
  }
 }
 async function loadPermissions(){
  const fields=[...$('settingsView').querySelectorAll('[data-kx-site-permission]')];
  if(!fields.length)return;
  const origin=fields[0].dataset.kxSiteUrl;
  try{
   const data=await api.sitePermissionGet(origin);
   if(section!=='privacy')return;
   for(const field of $('settingsView').querySelectorAll('[data-kx-site-permission]')){
    if(field.dataset.kxSiteUrl!==origin)continue;
    field.value=['allow','block'].includes(data?.[field.dataset.kxSitePermission])?
     data[field.dataset.kxSitePermission]:'default';
   }
  }catch{}
 }
 // Field memory: sites with remembered field values, each clearable, and clear all.
 async function loadFieldMemory(){
  const box=$('kxFieldMemory');if(!box)return;
  let list=[];try{list=await api.fieldHistorySites()||[]}catch{}
  if(!box.isConnected)return;
  box.innerHTML=list.length?'<div class="kx-cookie-sites">'+list.map(x=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(x.site.replace(/^https?:\/\//,''))+'</bdi></strong>'+
   '<small>'+esc(t('fieldMemoryCount').replace('{count}',x.values).replace('{العدد}',x.values))+'</small></div>'+
   '<button type="button" class="kx-site-remove" data-kx-memory-clear="'+esc(x.site)+'">'+tr('fieldMemoryClear')+'</button></div>').join('')+'</div>'+
   '<div class="kx-inline-actions"><button type="button" class="kx-site-remove" data-kx-memory-clear-all>'+tr('fieldMemoryClearAll')+'</button></div>':
   note('fieldMemoryEmpty');
 }
 document.addEventListener('click',async e=>{
  const one=e.target.closest('[data-kx-memory-clear]'),all=e.target.closest('[data-kx-memory-clear-all]');if(!one&&!all)return;
  e.preventDefault();if(all&&!await kinanConfirm(t('fieldMemoryClearAllAsk'),{confirmLabel:'kxConfirmClear'}))return;
  const ok=await api.fieldHistoryClear(all?null:one.dataset.kxMemoryClear).catch(()=>false);
  h.notify(ok?'kxSettingSaved':'kxOperationFailed');void loadFieldMemory();
 });
 // Settings › Language and translation: page translation, the engine and the translation models (main:
 // translation-settings.js, translation-models.js). trData {settings,neverSites} and trModels (installed list) come
 // from main; trCatalog is Mozilla's desktop catalog, fetched only when the user opens "Add a language".
 let trData=null,trModels=null,trCatalog=null,trPickerOpen=false,trQuery='';
 const trBusy=new Map(); // lang -> {received,total} while a language downloads from here
 const trName=code=>{try{return new Intl.DisplayNames([getLocale()],{type:'language'}).of(code)||code}catch{return code}};
 const trMB=bytes=>(Number(bytes)||0)>0?String(Math.max(0.1,Math.round(Number(bytes)/104857.6)/10)):'0';
 const trSort=list=>[...list].sort((a,b)=>trName(a).localeCompare(trName(b),getLocale()));
 const trToggle=(key,label,value)=>'<label class="kx-toggle"><span>'+tr(label)+'</span><input type="checkbox" role="switch" data-kx-tr-toggle="'+key+'" '+(value?'checked':'')+'></label>';
 const trDirections=dirs=>dirs.map(key=>{const [a,b]=key.split('-');return t('kxTrDirection').replace('{a}',trName(a)).replace('{b}',trName(b))}).join(' · ');
 const trRemoveRow=(label,attr,value,button)=>'<div class="kx-cookie-row"><div><strong>'+label+'</strong></div><button type="button" class="kx-site-remove" '+attr+'="'+esc(value)+'">'+tr(button)+'</button></div>';
 function trPageHtml(){
  if(!trData)return '<p class="kx-note">'+tr('privacySummaryLoading')+'</p>';
  const s=trData.settings,packs=trModels?.packs||[];
  // Into: the interface language (default), Arabic, English, or a language whose model works from English.
  const targets=[['',t('kxTrTargetUi').replace('{l}',trName(getLocale()))],['ar',trName('ar')],['en',trName('en')],
   ...trSort(packs.filter(x=>x.directions.includes('en-'+x.lang)).map(x=>x.lang)).map(lang=>[lang,trName(lang)])];
  if(s.target&&!targets.some(([v])=>v===s.target))targets.push([s.target,trName(s.target)]);
  const known=trSort([...new Set(['ar','en',...packs.map(x=>x.lang),...(trCatalog?.languages||[]).map(x=>x.lang)])]);
  const list=(which,label,hint)=>{const chosen=s[which];
   return '<label class="kx-select"><span>'+tr(label)+'</span><select data-kx-tr-add="'+which+'" aria-label="'+tr(label)+'"><option value="">'+tr('kxTrAddLanguageTo')+'</option>'+
    known.filter(lang=>!chosen.includes(lang)).map(lang=>'<option value="'+esc(lang)+'">'+esc(trName(lang))+'</option>').join('')+'</select></label>'+(hint?note(hint):'')+
    '<div class="kx-tr-chosen">'+(chosen.length?trSort(chosen).map(lang=>trRemoveRow(esc(trName(lang)),'data-kx-tr-list-remove',which+':'+lang,'kxTrRemove')).join(''):'<small>'+tr('kxTrNone')+'</small>')+'</div>'};
  return '<label class="kx-select"><span>'+tr('kxTrTarget')+'</span><select data-kx-tr-target aria-label="'+tr('kxTrTarget')+'">'+targets.map(([v,label])=>'<option value="'+esc(v)+'" '+(s.target===v?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>'+note('kxTrTargetNote')+
   list('always','kxTrAlways','kxTrAlwaysNote')+
   // «Don't offer» lists only matter while the offer is on.
   dependents('translateHint',ensure().translateHint!==false,list('never','kxTrNever','')+
   '<div class="kx-folder-row kx-tr-heading"><span>'+tr('kxTrNeverSites')+'</span></div><div class="kx-tr-chosen">'+
   (trData.neverSites.length?trData.neverSites.map(host=>trRemoveRow('<bdi dir="ltr">'+esc(host)+'</bdi>','data-kx-tr-site-remove',host,'kxTrRemove')).join(''):'<small>'+tr('kxTrNone')+'</small>')+'</div>');
 }
 function trEngineHtml(){
  const s=trData?.settings||{google:true,selection:true};
  return '<p class="kx-note kx-tr-ondevice">'+KinanIcons.svg('lock')+'<span>'+tr('kxTrOnDevice')+'</span></p>'+
   trToggle('google','kxTrGoogle',s.google)+note('kxTrGoogleNote')+trToggle('selection','kxTrSelection',s.selection)+note('kxTrSelectionNote');
 }
 function trModelsHtml(){
  if(!trModels)return '<p class="kx-note">'+tr('privacySummaryLoading')+'</p>';
  const b=trModels.builtIn,meta=parts=>'<small>'+parts.filter(Boolean).map(esc).join(' · ')+'</small>';
  const builtIn='<div class="kx-cookie-row kx-tr-model"><div><strong>'+esc(trName('ar'))+' ⇄ '+esc(trName('en'))+' <span class="kx-tr-badge">'+KinanIcons.svg('lock')+tr('kxTrBuiltIn')+'</span></strong>'+
   meta([trDirections(b.directions),b.bytes?t('kxTrSize').replace('{n}',trMB(b.bytes)):''])+'</div></div>';
  const packs=trModels.packs.map(x=>'<div class="kx-cookie-row kx-tr-model"><div><strong>'+esc(trName(x.lang))+'</strong>'+
   meta([trDirections(x.directions),x.version&&t('kxTrVersion').replace('{v}',x.version),t('kxTrSize').replace('{n}',trMB(x.bytes))])+'</div>'+
   '<span class="km-actions">'+KinanMotion.action({attrs:'data-kx-tr-delete="'+esc(x.lang)+'"',label:tr('kxTrDelete'),name:'trash',danger:true})+'</span></div>').join('');
  return '<div class="kx-tr-chosen kx-tr-models">'+builtIn+packs+'</div>'+
   '<div class="kx-folder-row kx-tr-total"><span>'+esc(t('kxTrTotal').replace('{n}',trMB(trModels.total)))+'</span><button type="button" class="kx-action" data-kx-tr-folder>'+KinanIcons.svg('folder')+'<span>'+tr('kxTrOpenFolder')+'</span></button></div>'+
   '<div class="kx-privacy-actions"><button type="button" class="kx-action" data-kx-tr-add-open aria-expanded="'+trPickerOpen+'">'+KinanIcons.svg(trPickerOpen?'chevron-down':'plus')+'<span>'+tr('kxTrAdd')+'</span></button></div>'+note('kxTrAddNote');
 }
 // The picker: Mozilla's desktop languages (Android-only models never reach here), each with what it still needs to
 // download; a language downloading shows its progress bar and Cancel.
 function trPickerHtml(){
  if(!trPickerOpen)return '';
  return '<div class="kx-tr-picker" role="region" aria-label="'+tr('kxTrAdd')+'"><label class="kx-tr-search">'+KinanIcons.svg('search')+
   '<input type="search" data-kx-tr-search value="'+esc(trQuery)+'" placeholder="'+tr('kxTrSearch')+'" aria-label="'+tr('kxTrSearch')+'"></label>'+
   '<div id="kxTrCatalog" class="kx-tr-catalog" role="list">'+trCatalogHtml()+'</div></div>';
 }
 function trCatalogHtml(){
  if(!trCatalog||trCatalog==='loading')return '<p class="kx-note">'+tr('kxTrCatalogLoading')+'</p>';
  if(!trCatalog.ok)return '<p class="kx-note">'+tr('kxTrCatalogFailed')+'</p><button type="button" class="kx-action" data-kx-tr-retry>'+KinanIcons.svg('reload')+'<span>'+tr('kxTrRetry')+'</span></button>';
  const q=trQuery.trim().toLowerCase();
  const rows=trCatalog.languages.filter(x=>!q||trName(x.lang).toLowerCase().includes(q)||x.lang.includes(q))
   .sort((a,b)=>trName(a.lang).localeCompare(trName(b.lang),getLocale())).map(x=>{
   const busy=trBusy.get(x.lang),complete=x.installed&&!x.missing.length;let side;
   if(busy){const total=busy.total||x.size,pct=total?Math.min(100,Math.round(busy.received*100/total)):0;
    side='<div class="kx-tr-progress"><small>'+esc(t('kxTrProgress').replace('{a}',trMB(busy.received)).replace('{b}',trMB(total)))+'</small>'+
     KinanMotion.progress(pct,{cls:'kx-hint-bar'})+'</div>'+
     '<button type="button" class="kx-site-remove" data-kx-tr-cancel="'+esc(x.lang)+'">'+tr('kxTrCancel')+'</button>'}
   else if(complete)side='<span class="kx-tr-badge">'+KinanIcons.svg('check-circle')+tr('kxTrInstalled')+'</span>';
   else side='<button type="button" class="kx-action" data-kx-tr-install="'+esc(x.lang)+'">'+KinanIcons.svg('download')+'<span>'+esc(t('kxTrDownload').replace('{n}',trMB(x.size)))+'</span></button>';
   return '<div class="kx-cookie-row" role="listitem"><div><strong>'+esc(trName(x.lang))+'</strong><small>'+esc(trDirections(x.directions))+'</small></div>'+side+'</div>'});
  return rows.length?rows.join(''):'<p class="kx-note">'+tr('kxTrNoMatch')+'</p>';
 }
 const trPut=(id,html)=>{const node=$(id);if(node)node.innerHTML=html};
 function drawTranslation(){trPut('kxTrPage',trPageHtml());trPut('kxTrEngine',trEngineHtml());trPut('kxTrModels',trModelsHtml());
  if(!$('kxTrCatalog')||!trPickerOpen)trPut('kxTrPicker',trPickerHtml());else trPut('kxTrCatalog',trCatalogHtml())}
 async function loadTranslation(){
  const [data,models]=await Promise.all([api.translateSettings().catch(()=>null),api.translatePacksList().catch(()=>null)]);
  if(data)trData={settings:data.settings,neverSites:Array.isArray(data.neverSites)?data.neverSites:[]};
  if(models)trModels=models;
  drawTranslation();
 }
 async function loadTranslationCatalog(){
  trCatalog='loading';trPut('kxTrCatalog',trCatalogHtml());
  trCatalog=await api.translatePacksCatalog().catch(()=>({ok:false}))||{ok:false};drawTranslation();
 }
 async function trSet(patch){
  const saved=await api.translateSettingsSet(patch).catch(()=>false);
  if(saved&&trData)trData.settings=saved;h.notify(saved?'kxSettingSaved':'kxOperationFailed');drawTranslation();
 }
 document.addEventListener('change',e=>{
  const x=e.target;if(!(x instanceof Element))return;
  if(x.matches('[data-kx-tr-target]'))void trSet({target:x.value});
  else if(x.matches('[data-kx-tr-add]')&&x.value&&trData){const which=x.dataset.kxTrAdd;void trSet({[which]:[...trData.settings[which],x.value]})}
  else if(x.matches('[data-kx-tr-toggle]'))void trSet({[x.dataset.kxTrToggle]:x.checked});
 });
 document.addEventListener('input',e=>{if(e.target instanceof Element&&e.target.matches('[data-kx-tr-search]')){trQuery=e.target.value;trPut('kxTrCatalog',trCatalogHtml())}});
 document.addEventListener('click',async e=>{
  const b=e.target.closest?.('[data-kx-tr-list-remove],[data-kx-tr-site-remove],[data-kx-tr-delete],[data-kx-tr-folder],[data-kx-tr-add-open],[data-kx-tr-install],[data-kx-tr-cancel],[data-kx-tr-retry]');
  if(!b||!trData&&!trModels)return;e.preventDefault();
  if(b.dataset.kxTrListRemove){const [which,lang]=b.dataset.kxTrListRemove.split(':');return void trSet({[which]:trData.settings[which].filter(x=>x!==lang)})}
  if(b.dataset.kxTrSiteRemove){const ok=await api.translateNeverSiteRemove(b.dataset.kxTrSiteRemove).catch(()=>false);h.notify(ok?'kxSettingSaved':'kxOperationFailed');return void loadTranslation()}
  if(b.dataset.kxTrDelete){const lang=b.dataset.kxTrDelete;
   if(!await kinanConfirm(t('kxTrDeleteAsk').replace('{l}',trName(lang)),{confirmLabel:'kxConfirmDelete'}))return;
   const ok=await api.translatePacksRemove(lang).catch(()=>false);h.notify(ok?t('kxTrDeleted').replace('{l}',trName(lang)):'kxOperationFailed');
   if(trCatalog?.ok)trCatalog=await api.translatePacksCatalog().catch(()=>trCatalog);return void loadTranslation()}
  if(b.hasAttribute('data-kx-tr-folder')){const ok=await api.translatePacksOpenFolder().catch(()=>false);if(!ok)h.notify('kxOperationFailed');return}
  if(b.hasAttribute('data-kx-tr-add-open')){trPickerOpen=!trPickerOpen;drawTranslation();if(trPickerOpen){$('kxTrPicker')?.querySelector('input')?.focus();if(!trCatalog?.ok)void loadTranslationCatalog()}return}
  if(b.hasAttribute('data-kx-tr-retry'))return void loadTranslationCatalog();
  if(b.dataset.kxTrCancel)return void api.translateHintCancel(b.dataset.kxTrCancel).catch(()=>{});
  if(b.dataset.kxTrInstall){const lang=b.dataset.kxTrInstall,entry=trCatalog?.languages?.find(x=>x.lang===lang);if(trBusy.has(lang))return;
   trBusy.set(lang,{received:0,total:entry?.size||0});trPut('kxTrCatalog',trCatalogHtml());
   const answer=await api.translatePacksInstall(lang).catch(()=>null);trBusy.delete(lang);
   if(answer?.ok)h.notify(t('kxTrAdded').replace('{l}',trName(lang)));else if(!answer?.cancelled)h.notify('kxTrFailed');
   if(trCatalog?.ok)trCatalog=await api.translatePacksCatalog().catch(()=>trCatalog);return void loadTranslation()}
 });
 api.onTranslatePackProgress?.(value=>{if(!trBusy.has(value.lang))return;trBusy.set(value.lang,{received:Number(value.received)||0,total:Number(value.total)||0});trPut('kxTrCatalog',trCatalogHtml())});
 // Sites where the user chose "Never" for saving logins, each removable.
 async function loadNeverSites(){
  const box=$('kxNeverSites');if(!box)return;
  let list=[];try{list=await api.autofillNeverList()||[]}catch{}
  if(!box.isConnected)return;
  box.innerHTML=list.length?'<div class="kx-cookie-sites">'+list.map(origin=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(origin)+'</bdi></strong></div>'+
   '<button type="button" class="kx-site-remove" data-kx-never-remove="'+esc(origin)+'">'+tr('blockReportRemove')+'</button></div>').join('')+'</div>':note('vaultNeverNone');
 }
 document.addEventListener('click',async e=>{
  const remove=e.target.closest('[data-kx-never-remove]');if(!remove)return;
  e.preventDefault();const ok=await api.autofillNeverRemove(remove.dataset.kxNeverRemove).catch(()=>false);
  h.notify(ok?'kxSettingSaved':'kxOperationFailed');void loadNeverSites();
 });
 async function loadVault(){
  const target=$('kxVaultList');if(!target)return;
  const disclosure=$('kxVaultDisclosure');if(!disclosure?.open)return;
  hideVaultPasswords();target.textContent=t('vaultLoading');
  try{
   const entries=await api.vaultList();
   if(section!=='autofill'||!target.isConnected||!disclosure.open)return;
   vaultCache=Array.isArray(entries)?entries:[];drawVault();
  }catch{if(target.isConnected)target.textContent=t('vaultLoadError')}
 }
 // The saved list: search, a type filter, and what each entry holds (secrets arrive already masked).
 function vaultDetail(item){
  const name=item.fullName||[item.firstName,item.lastName].filter(Boolean).join(' ');
  const parts={password:[item.origin,item.username],payment:[item.cardholder,item.cardNumber,item.expiry],contact:[name,item.email,item.phone,item.organization],
   address:[name,item.address,item.city,item.country],travel:[name,item.passportNumber,item.frequentFlyer]}[item.category]||[item.origin];
  return [tr(VAULT_LABELS[item.category]||'vaultPasswords'),...parts.map(x=>x&&esc(x))].filter(Boolean).join(' · ');
 }
 // Grouped like Chrome: one row per site (its icon, its name, how many accounts), opening to its
 // accounts; other kinds of data form one group per kind. Deleting asks once, in the row itself.
 const vaultHost=item=>{try{return new URL(item.origin).hostname.replace(/^www\./,'')}catch{return item.origin||''}};
 const vaultGroupKey=item=>item.category==='password'?'site:'+(vaultHost(item)||item.title||''):'kind:'+item.category;
 function vaultCount(n,category){
  if(category!=='password')return '('+n+')';
  return esc(t('vaultAccountsCount').replace('{count}',n).replace('{العدد}',n));
 }
 function maskVaultPassword(field){
  field.value='';field.type='password';
  const button=field.closest('.kx-vault-value')?.querySelector('[data-vault-reveal]');
  if(button){button.title=t('vaultShowPassword');button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed','false');button.innerHTML=KinanIcons.svg('eye')}
 }
 function hideVaultPasswords(){
  vaultSecretEpoch++;clearTimeout(vaultSecretTimer);
  document.querySelectorAll('[data-vault-password]').forEach(maskVaultPassword);
 }
 async function vaultPasswordAction(button){
  if(button.disabled)return;
  const id=button.dataset.vaultReveal||button.dataset.vaultCopy;
  const reveal=button.hasAttribute('data-vault-reveal');
  const field=button.closest('.kx-vault-value')?.querySelector('[data-vault-password]');
  if(reveal&&field?.type==='text'){maskVaultPassword(field);return}
  const epoch=vaultSecretEpoch;button.disabled=true;
  try{
   const result=await api.vaultPasswordAction(id,reveal?'reveal':button.dataset.vaultCopyField==='username'?'copy-username':'copy');
   if(result?.cancelled)return; // the person declined the confirmation: nothing to report
   if(!result?.ok)throw Error('vault-action-failed');
   if(!reveal){h.notify('vaultCopied');return}
   if(epoch!==vaultSecretEpoch||!button.isConnected||document.hidden||section!=='autofill'||$('settingsView')?.hidden||!$('kxVaultDisclosure')?.open)return;
   if(!field||typeof result.value!=='string')throw Error('vault-action-failed');
   field.type='text';field.value=result.value;
   button.title=t('vaultHidePassword');button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed','true');button.innerHTML=KinanIcons.svg('eye-off');
   clearTimeout(vaultSecretTimer);vaultSecretTimer=setTimeout(hideVaultPasswords,60000);
  }catch{if(button.isConnected)h.notify('kxOperationFailed')}
  finally{button.disabled=false}
 }
 function vaultCredentials(item){
  const id=esc(item.id),copy=(field,label)=>'<button type="button" data-vault-copy="'+id+'" data-vault-copy-field="'+field+'" title="'+tr(label)+'" aria-label="'+tr(label)+'">'+KinanIcons.svg('copy')+'</button>';
  return '<div class="kx-vault-credentials"><div class="kx-vault-credential"><span>'+tr('vaultUsername')+'</span><span class="kx-vault-value"><input type="text" readonly autocomplete="off" dir="auto" aria-label="'+tr('vaultUsername')+'" value="'+esc(item.username||'')+'">'+copy('username','vaultCopyUsername')+'</span></div>'
   +'<div class="kx-vault-credential"><span>'+tr('vaultPassword')+'</span><span class="kx-vault-value"><input type="password" data-vault-password readonly autocomplete="off" dir="ltr" aria-label="'+tr('vaultPassword')+'" placeholder="••••••••">'
   +'<button type="button" data-vault-reveal="'+id+'" title="'+tr('vaultShowPassword')+'" aria-label="'+tr('vaultShowPassword')+'" aria-pressed="false">'+KinanIcons.svg('eye')+'</button>'+copy('password','vaultCopyPassword')+'</span></div></div>';
 }
 function drawVault(){
  hideVaultPasswords();
  const target=$('kxVaultList');if(!target)return;
  const q=vaultQuery.trim().toLowerCase();
  const shown=vaultCache.filter(item=>(!vaultType||item.category===vaultType)&&(!q||[item.title,item.origin,item.username,item.fullName,item.firstName,item.lastName,item.email,item.phone,item.organization,item.address,item.city,item.cardholder,item.notes].join(' ').toLowerCase().includes(q)));
  if(!vaultCache.length){target.innerHTML=note('vaultEmpty');return}
  if(!shown.length){target.innerHTML=note('vaultNoMatch');return}
  const groups=new Map();for(const item of shown){const key=vaultGroupKey(item);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item)}
  const order=Object.keys(VAULT_LABELS);
  const sorted=[...groups.entries()].sort(([a,x],[b,y])=>order.indexOf(x[0].category)-order.indexOf(y[0].category)||a.localeCompare(b));
  const row=item=>{
   const confirming=vaultConfirm===item.id;
   const name=item.category==='password'?(item.username||tr('vaultNoUsername')):(item.title||vaultHost(item));
   const sub=item.category==='password'?esc(item.origin||''):vaultDetail(item).split(' · ').slice(1).join(' · ');
   return '<div class="kx-vault-row'+(item.category==='password'?' kx-vault-account':'')+(confirming?' confirming':'')+'" role="listitem"><div class="kx-vault-info"><strong dir="auto">'+esc(name)+'</strong><small dir="auto">'+(confirming?tr('vaultDeleteConfirm'):sub)+'</small></div>'
    +'<div class="kx-vault-row-actions">'+(confirming
     ?'<button type="button" class="kx-vault-text danger" data-vault-remove-yes="'+esc(item.id)+'">'+tr('delete')+'</button><button type="button" class="kx-vault-text" data-vault-remove-no>'+tr('cancel')+'</button>'
     :'<button type="button" data-vault-edit="'+esc(item.id)+'" title="'+tr('vaultEditEntry')+'" aria-label="'+tr('vaultEditEntry')+'">'+KinanIcons.svg('edit')+'</button>'
      +'<button type="button" data-vault-remove="'+esc(item.id)+'" title="'+tr('delete')+'" aria-label="'+tr('delete')+'">'+KinanIcons.svg('close')+'</button>')+'</div>'+(item.category==='password'&&!confirming?vaultCredentials(item):'')+'</div>';
  };
  target.innerHTML=sorted.map(([key,items])=>{
   const first=items[0],open=!!q||vaultOpenGroups.has(key)||items.some(x=>x.id===vaultConfirm);
   const title=first.category==='password'?(vaultHost(first)||first.title):tr(VAULT_LABELS[first.category]);
   return '<div class="kx-vault-site'+(open?' open':'')+'" data-vault-group="'+esc(key)+'">'
    +'<button type="button" class="kx-vault-site-head" data-vault-toggle-group="'+esc(key)+'" aria-expanded="'+open+'">'
    +'<span class="kx-vault-site-icon"'+(first.category==='password'?' data-vault-icon="'+esc(first.origin||'')+'"':'')+'>'+KinanIcons.svg(first.category==='password'?'globe':'key')+'</span>'
    +'<strong dir="ltr">'+esc(title)+'</strong><small>'+vaultCount(items.length,first.category)+'</small><span class="kx-vault-chevron" aria-hidden="true">'+KinanIcons.svg('chevron-down')+'</span></button>'
    +(open?'<div class="kx-vault-site-items" role="list">'+items.map(row).join('')+'</div>':'')+'</div>';
  }).join('');
  void loadVaultIcons(target);
 }
 // Site icons for the rows on screen, a few at a time; each site is asked once per session.
 async function loadVaultIcons(target){
  const nodes=[...target.querySelectorAll('[data-vault-icon]')].filter(n=>n.dataset.vaultIcon);
  const apply=(node,icon)=>{if(icon&&node.isConnected&&!node.querySelector('img')){const img=document.createElement('img');img.alt='';img.src=icon;img.onerror=()=>img.remove();node.replaceChildren(img)}};
  const pending=[];
  for(const node of nodes){const url=node.dataset.vaultIcon;if(vaultIcons.has(url)){vaultIcons.get(url).then(icon=>apply(node,icon));continue}pending.push(node)}
  for(let i=0;i<pending.length;i+=4){
   await Promise.all(pending.slice(i,i+4).map(node=>{const url=node.dataset.vaultIcon;
    if(!vaultIcons.has(url))vaultIcons.set(url,Promise.resolve(api.siteIcon?.(url)).then(icon=>typeof icon==='string'&&icon.startsWith('data:image/')?icon:'').catch(()=>''));
    return vaultIcons.get(url).then(icon=>apply(node,icon))}));
   if(!target.isConnected)return;
  }
 }
 async function loadDupes(){
  const box=$('kxVaultDupes');if(!box)return;
  box.hidden=false;box.textContent=t('vaultLoading');
  try{
   const groups=await api.vaultDuplicates();if(!box.isConnected)return;
   if(!groups?.length){box.innerHTML=note('vaultDupesNone');return}
   const extra=groups.reduce((n,g)=>n+g.removeIds.length,0);
   box.innerHTML='<p class="kx-note">'+esc(t('vaultDupesSummary').replace('{count}',extra).replace('{العدد}',extra).replace('{groups}',groups.length).replace('{المجموعات}',groups.length))+'</p>'
    +groups.map(g=>'<div class="kx-vault-row"><div class="kx-vault-info"><strong>'+esc(g.domain||g.label||'')+'</strong><small>'+[tr(VAULT_LABELS[g.category]||'vaultPasswords'),g.domain?esc(g.label||''):'',esc(t('vaultDupesCopies').replace('{count}',g.count).replace('{العدد}',g.count))].filter(Boolean).join(' · ')+'</small></div>'
     +'<div class="kx-vault-row-actions"><button type="button" class="kx-vault-text" data-kx-dupe-keep="'+esc(g.keepId)+'">'+esc(t('vaultDupesKeep').replace('{count}',g.removeIds.length).replace('{العدد}',g.removeIds.length))+'</button></div></div>').join('')
    +(groups.length>1?'<div class="kx-vault-actions"><button type="button" class="kx-action" data-kx-dupe-all>'+esc(t('vaultDupesAll').replace('{count}',extra).replace('{العدد}',extra))+'</button></div>':'');
  }catch{if(box.isConnected)box.textContent=t('vaultLoadError')}
 }
 function cleanDupes(keepId){
  api.vaultRemoveDuplicates(keepId||'').then(count=>{
   h.notify(count>0?'vaultDupesDone':'kxOperationFailed');if(count>0){h.refreshBrowser();void loadVault();void loadDupes()}
  }).catch(()=>h.notify('kxOperationFailed'));
 }
 // Cookie manager: sites with cookies, each opening to its cookies (names, place, expiry, size).
 let cookieSites=[],cookieQuery='',cookieOpen='',cookieList=[],cookieBusy=false,cookieGeneration=0,cookieAccount='';
 const cookieAccounts=()=>getBrowser().accounts||[];
 const cookieTarget=()=>cookieAccounts().some(a=>a.id===cookieAccount)?cookieAccount:null;
 const cookieDate=ms=>{try{return new Date(ms).toLocaleDateString(getLocale()==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-GB',{dateStyle:'medium'})}catch{return ''}};
 function drawCookies(){
  const box=$('kxCookieManager');if(!box)return;
  if(getBrowser().private){box.innerHTML=note('cookieManagerPrivate');return}
  const q=cookieQuery.trim().toLowerCase(),shown=cookieSites.filter(x=>!q||x.site.includes(q));
  const keepFocus=document.activeElement?.id==='kxCookieSearch',caret=keepFocus?document.activeElement.selectionStart:null;
  if(cookieAccount&&!cookieAccounts().some(a=>a.id===cookieAccount))cookieAccount='';
  const accountPicker=cookieAccounts().length?'<label class="kx-select kx-cookie-account">'+tr('cookieAccountLabel')+'<select id="kxCookieAccount"><option value="">'+tr('accountsMain')+'</option>'+cookieAccounts().map(a=>'<option value="'+esc(a.id)+'" '+(a.id===cookieAccount?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select></label>':'';
  box.innerHTML=accountPicker+'<div class="kx-cookie-tools"><input id="kxCookieSearch" type="search" dir="ltr" value="'+esc(cookieQuery)+'" placeholder="'+tr('cookieManagerSearch')+'" aria-label="'+tr('cookieManagerSearch')+'">'+
   '<span class="kx-note">'+esc(t('cookieManagerSummary').replace('{sites}',cookieSites.length).replace('{المواقع}',cookieSites.length).replace('{count}',cookieSites.reduce((n,x)=>n+x.count,0)).replace('{العدد}',cookieSites.reduce((n,x)=>n+x.count,0)))+'</span>'+
   '<button type="button" class="kx-site-remove" data-kx-cookie-refresh>'+tr('cookieManagerRefresh')+'</button></div>'+
   (shown.length?'<div class="kx-cookie-sites" role="list">'+shown.slice(0,300).map(x=>'<div class="kx-cookie-site'+(cookieOpen===x.site?' open':'')+'" role="listitem">'+
    '<button type="button" class="kx-cookie-head" data-kx-cookie-site="'+esc(x.site)+'" aria-expanded="'+(cookieOpen===x.site)+'"><span dir="ltr">'+esc(x.site)+'</span><small>'+esc(t('cookieManagerCount').replace('{count}',x.count).replace('{العدد}',x.count))+'</small></button>'+
    '<button type="button" class="kx-site-remove" data-kx-cookie-remove-site="'+esc(x.site)+'">'+tr('cookieManagerRemoveAll')+'</button>'+
    (cookieOpen===x.site?'<div class="kx-cookie-list">'+(cookieList.length?cookieList.map((c,i)=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(c.name||'—')+'</bdi></strong>'+
      '<small><bdi dir="ltr">'+esc(c.domain+c.path)+'</bdi></small><small>'+esc(c.expires?t('cookieManagerExpires')+' '+cookieDate(c.expires):t('cookieManagerSession'))+
      (c.secure?' · '+esc(t('cookieManagerSecure')):'')+(c.httpOnly?' · '+esc(t('cookieManagerHttpOnly')):'')+' · '+c.size+' B</small></div>'+
      '<button type="button" class="kx-site-remove" data-kx-cookie-remove="'+i+'">'+tr('blockReportRemove')+'</button></div>').join(''):note('cookieManagerNone'))+'</div>':'')+
    '</div>').join('')+'</div>':'<p class="kx-note">'+tr(cookieSites.length?'cookieManagerNoMatch':'cookieManagerEmpty')+'</p>');
  if(keepFocus){const input=$('kxCookieSearch');input?.focus();try{input?.setSelectionRange(caret,caret)}catch{}}
 }
 async function loadCookieSites(){
  const generation=++cookieGeneration;
  try{const list=await api.cookiesSites(cookieTarget());if(generation!==cookieGeneration)return;cookieSites=Array.isArray(list)?list:[]}catch{cookieSites=[]}
  if(cookieOpen&&!cookieSites.some(x=>x.site===cookieOpen))cookieOpen='';
  if(cookieOpen)await loadCookieList(cookieOpen);else drawCookies();
 }
 async function loadCookieList(site){
  try{const list=await api.cookiesForSite(site,cookieTarget());cookieList=Array.isArray(list)?list:[]}catch{cookieList=[]}
  drawCookies();
 }
 window.addEventListener('blur',hideVaultPasswords);
 window.addEventListener('pagehide',hideVaultPasswords);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hideVaultPasswords()});
 document.addEventListener('change',e=>{
  if(e.target.id!=='kxCookieAccount')return;
  cookieAccount=e.target.value;cookieOpen='';cookieList=[];cookieSites=[];void loadCookieSites();
 });
 document.addEventListener('input',e=>{if(e.target.id!=='kxCookieSearch')return;cookieQuery=e.target.value.slice(0,120);drawCookies()});
 document.addEventListener('input',e=>{if(e.target.id!=='kxVaultSearch')return;vaultQuery=e.target.value.slice(0,120);drawVault()});
 document.addEventListener('change',e=>{if(e.target.id!=='kxVaultType')return;vaultType=VAULT_LABELS[e.target.value]?e.target.value:'';drawVault()});
 document.addEventListener('click',async e=>{
  const head=e.target.closest('[data-kx-cookie-site]'),all=e.target.closest('[data-kx-cookie-remove-site]'),one=e.target.closest('[data-kx-cookie-remove]'),again=e.target.closest('[data-kx-cookie-refresh]');
  if(!head&&!all&&!one&&!again)return;
  e.preventDefault();if(cookieBusy)return;
  if(again){await loadCookieSites();return}
  if(head){const site=head.dataset.kxCookieSite;if(cookieOpen===site){cookieOpen='';cookieList=[];drawCookies();return}cookieOpen=site;cookieList=[];await loadCookieList(site);return}
  cookieBusy=true;
  try{
   if(all){
    const site=all.dataset.kxCookieRemoveSite;if(!await kinanConfirm(t('cookieManagerRemoveAllAsk').replace('{site}',site).replace('{الموقع}',site),{confirmLabel:'kxConfirmDelete'}))return;
    h.notify(await api.cookiesRemoveSite(site,cookieTarget())?'cookieManagerRemoved':'kxOperationFailed');
   }else{
    const c=cookieList[Number(one.dataset.kxCookieRemove)];if(!c)return;
    h.notify(await api.cookieRemove({name:c.name,domain:c.domain,path:c.path},cookieTarget())?'cookieManagerRemoved':'kxOperationFailed');
   }
  }catch{h.notify('kxOperationFailed')}
  finally{cookieBusy=false;await loadCookieSites()}
 });

 // Accounts (settings > profile): named sessions with their own site logins. The main account is the
 // normal session and is shown first; the others can be renamed, recolored, cleared and deleted.
 let accountState={accounts:[],colors:[],max:0,private:false},accountBusy=false,accountError='';
 const accountText=error=>({name:'accountsErrName',duplicate:'accountsErrDuplicate',limit:'accountsErrLimit'}[error]||'accountsErrFailed');
 const colorKey=c=>'accountColor'+c.charAt(0).toUpperCase()+c.slice(1);
 function drawAccounts(){
  const box=$('kxAccounts');if(!box)return;
  if(getBrowser().private||accountState.private){box.innerHTML=note('accountsPrivate');return}
  const swatches=a=>accountState.colors.map(c=>'<button type="button" class="kx-acc-swatch" data-acc-color="'+esc(c)+'" data-kx-account-color="'+esc(a.id)+'" data-color="'+esc(c)+'" aria-pressed="'+(a.color===c)+'" title="'+esc(t(colorKey(c)))+'" aria-label="'+esc(t(colorKey(c)))+'"></button>').join('');
  const full=accountState.accounts.length>=accountState.max;
  box.innerHTML='<div class="kx-acc-row kx-acc-main"><span class="kx-acc-dot" data-acc-color="main"></span><strong>'+tr('accountsMain')+'</strong><small>'+tr('accountsMainNote')+'</small></div>'+
   accountState.accounts.map(a=>'<div class="kx-acc-row" role="group" aria-label="'+esc(a.name)+'"><span class="kx-acc-dot" data-acc-color="'+esc(a.color)+'"></span>'+
    '<input class="kx-acc-name" data-kx-account-name="'+esc(a.id)+'" value="'+esc(a.name)+'" maxlength="30" autocomplete="off" aria-label="'+tr('accountsRenameLabel')+'">'+
    '<div class="kx-acc-swatches" role="group" aria-label="'+tr('accountColorLabel')+'">'+swatches(a)+'</div>'+
    '<button type="button" class="kx-site-remove" data-kx-account-clear="'+esc(a.id)+'">'+tr('accountsClear')+'</button>'+
    '<button type="button" class="kx-site-remove" data-kx-account-delete="'+esc(a.id)+'">'+tr('accountsDelete')+'</button></div>').join('')+
   '<form id="kxAccountForm" class="kx-acc-add"><input name="name" maxlength="30" required autocomplete="off" placeholder="'+tr('accountsNamePlaceholder')+'" aria-label="'+tr('accountsNamePlaceholder')+'" '+(full?'disabled':'')+'>'+
   '<button class="kx-action" type="submit" '+(full?'disabled':'')+'>'+tr('accountsAdd')+'</button></form>'+
   (accountError?'<p class="kx-note kx-warning" role="status">'+esc(t(accountError))+'</p>':'');
 }
 async function loadAccounts(){
  try{accountState={...accountState,...(await api.accountsList())}}catch{accountState={...accountState,accounts:[]}}
  drawAccounts();
 }
 async function accountAction(task,doneKey){
  if(accountBusy)return false;accountBusy=true;accountError='';
  try{
   const result=await task();
   if(result?.ok){if(result.accounts)accountState={...accountState,...result};if(doneKey)h.notify(doneKey);return true}
   accountError=accountText(result?.error);return false;
  }catch{accountError='accountsErrFailed';return false}
  finally{accountBusy=false;drawAccounts()}
 }
 document.addEventListener('submit',async e=>{
  if(e.target.id!=='kxAccountForm')return;
  e.preventDefault();const name=String(new FormData(e.target).get('name')||'');
  await accountAction(()=>api.accountCreate(name),'accountsSaved');
 });
 document.addEventListener('change',async e=>{
  const field=e.target.closest?.('[data-kx-account-name]');if(!field)return;
  const ok=await accountAction(()=>api.accountRename(field.dataset.kxAccountName,field.value),'accountsSaved');
  if(!ok)void loadAccounts().then(()=>{accountError=accountError||'accountsErrFailed';drawAccounts()});
 });
 document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.closest?.('[data-kx-account-name]')){e.preventDefault();e.target.blur()}});
 document.addEventListener('click',async e=>{
  const color=e.target.closest('[data-kx-account-color]'),clear=e.target.closest('[data-kx-account-clear]'),del=e.target.closest('[data-kx-account-delete]');
  if(!color&&!clear&&!del)return;
  e.preventDefault();
  const target=color||clear||del,id=target.dataset.kxAccountColor||target.dataset.kxAccountClear||target.dataset.kxAccountDelete;
  const account=accountState.accounts.find(a=>a.id===id);if(!account)return;
  if(color)await accountAction(()=>api.accountRecolor(id,color.dataset.color),'accountsSaved');
  else if(clear){if(!await kinanConfirm(t('accountsClearAsk').replace('{name}',account.name).replace('{الاسم}',account.name),{confirmLabel:'kxConfirmClear'}))return;await accountAction(()=>api.accountClear(id),'accountsCleared')}
  else{if(!await kinanConfirm(t('accountsDeleteAsk').replace('{name}',account.name).replace('{الاسم}',account.name),{confirmLabel:'kxConfirmDelete'}))return;await accountAction(()=>api.accountDelete(id),'accountsDeleted')}
 });
 // All sites with saved permissions, each resettable to "ask".
 async function loadSitePermissionsAll(){
  const box=$('kxSitePermissionsAll');if(!box)return;
  let list=[];try{list=await api.sitePermissionsList()||[]}catch{}
  if(!box.isConnected)return;
  const names={notifications:'sitePermissionNotifications',geolocation:'sitePermissionLocation',media:'sitePermissionMedia','clipboard-read':'sitePermissionClipboardRead',
   'clipboard-sanitized-write':'sitePermissionClipboardWrite',fullscreen:'sitePermissionFullscreen',pointerLock:'sitePermissionPointerLock',popups:'sitePermissionPopups'};
  box.innerHTML=list.length?'<div class="kx-cookie-sites">'+list.map(x=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(x.origin)+'</bdi></strong><small>'+
   Object.entries(x.permissions).map(([k,v])=>esc(k.startsWith('external:')?t('sitePermissionExternalApp').replace(/\{(?:scheme|النوع)\}/,k.slice(9)):t(names[k]||k))+': '+esc(t(v==='allow'?'sitePermissionAllow':'sitePermissionBlock'))).join(' · ')+'</small></div>'+
   '<button type="button" class="kx-site-remove" data-kx-permission-reset="'+esc(x.origin)+'">'+tr('sitePermissionsReset')+'</button></div>').join('')+'</div>':
   note('sitePermissionsNone');
 }
 document.addEventListener('click',async e=>{
  const reset=e.target.closest('[data-kx-permission-reset]');if(!reset)return;
  e.preventDefault();const ok=await api.sitePermissionsReset(reset.dataset.kxPermissionReset).catch(()=>false);
  h.notify(ok?'sitePermissionSaved':'kxOperationFailed');void loadSitePermissionsAll();
 });
 async function loadPrivacySummary(){
  const target=$('kxPrivacySummary');if(!target)return;
  try{const data=await api.privacySummary();if(!target.isConnected)return;target.innerHTML=[['privacyHistoryCount',data.history],['privacyDownloadsCount',data.downloads],['privacyCookiesCount',data.cookies]].map(([key,value])=>'<div class="kx-metric"><span>'+tr(key)+'</span><strong dir="ltr">'+esc(value)+'</strong></div>').join('')}catch{if(target.isConnected)target.textContent=t('privacySummaryUnavailable')}
 }

 // Encrypted DNS (electron/dns-privacy.js): the privacy page's card. The state comes from the main process;
 // the card only draws it and sends patches. A custom provider is saved together with its template, so
 // picking Custom only opens the field and never saves an empty template.
 let dnsInfo=null,dnsBusy=false,dnsTesting=false,dnsCustomOpen=false;
 async function loadDns(){
  const body=$('kxDns');if(!body)return;
  dnsBusy=true;drawDns();
  try{dnsInfo=await api.dnsState()}catch{dnsInfo=null}
  dnsBusy=false;dnsCustomOpen=false;drawDns();
 }
 function drawDns(){
  const body=$('kxDns');if(!body)return;
  if(dnsBusy){body.textContent=tr('privacySummaryLoading');return}
  const info=dnsInfo||{enabled:false,provider:'cloudflare',customTemplate:'',template:'',exceptions:[],effective:'off',vpnActive:false,lastTest:null,error:null};
  const statusKey=info.effective==='doh'?'kxDnsOn':info.effective==='paused-vpn'?'kxDnsPausedVpn':info.effective==='paused-vpn-unverified'?'kxDnsPausedVpnUnverified':'kxDnsOff';
  const test=info.lastTest;
  body.innerHTML=
   '<label class="kx-toggle"><span>'+tr('kxDnsEnable')+'</span><input type="checkbox" role="switch" data-kx-dns-enabled'+(info.enabled?' checked':'')+controls('dns')+'></label>'+
   note('kxDnsEnableNote')+
   dependents('dns',info.enabled,
    segmented('kxDnsProvider','data-kx-dns-provider',info.provider,[['cloudflare','kxDnsProviderCloudflare'],['google','kxDnsProviderGoogle'],['quad9','kxDnsProviderQuad9'],['custom','kxDnsProviderCustom']])+
    (info.provider==='custom'||dnsCustomOpen?'<label class="kx-select"><span>'+tr('kxDnsCustomTemplate')+'</span><input type="url" dir="ltr" data-kx-dns-template value="'+esc(info.customTemplate)+'"></label>'+note('kxDnsCustomTemplateNote'):'')+
    (info.template?'<p class="kx-note" dir="ltr">'+esc(info.template)+'</p>':''))+
   '<p class="kx-note"><strong>'+tr(statusKey)+'</strong></p>'+
   (info.error?'<p class="kx-note" dir="ltr">'+esc(info.error)+'</p>':'')+
   // «اختبار الآن» (owner 2026-12-11, item 7: the card jumped and shook): the result has its own line, always there
   // (empty before the first test), so the button never moves; a test changes that line's text only.
   '<p class="kx-note kx-dns-result" data-kx-dns-result role="status" aria-live="polite">'+(dnsTesting?tr('kxDnsTesting'):test?tr(test.ok?'kxDnsTestOk':'kxDnsTestFail'):'')+'</p>'+
   '<div class="kx-privacy-actions">'+link('dns-test','kxDnsTest')+'</div>'+
   '<h4 class="kx-sub">'+tr('kxDnsExceptions')+'</h4>'+
   '<p class="kx-note" dir="ltr">'+info.exceptions.map(value=>esc(value)).join(' · ')+'</p>'+note('kxDnsExceptionsNote');
  const enabled=body.querySelector('[data-kx-dns-enabled]');
  enabled?.addEventListener('change',()=>{void saveDns({enabled:enabled.checked})});
  for(const choice of body.querySelectorAll('[data-kx-dns-provider]'))choice.addEventListener('click',()=>{
   const provider=choice.getAttribute('data-kx-dns-provider');
   if(provider==='custom'){dnsCustomOpen=true;drawDns();body.querySelector('[data-kx-dns-template]')?.focus();return}
   dnsCustomOpen=false;void saveDns({provider});
  });
  const template=body.querySelector('[data-kx-dns-template]');
  template?.addEventListener('change',()=>{void saveDns({provider:'custom',customTemplate:template.value})});
  queueDependents();
 }
 async function saveDns(patch){
  let result=null;
  try{result=await api.dnsSet(patch)}catch{result=null}
  if(result?.error==='invalid-template')h.notify('kxDnsInvalidTemplate');
  else if(!result?.ok)h.notify('kxOperationFailed');
  else if(result.changed)h.notify('kxSettingSaved');
  await loadDns();
 }
 // The test changes the result line in place: no «loading» redraw of the card (that collapsed it to one line and back),
 // and the button stays where it is, focused, marked busy while the question is out.
 async function testDns(){
  if(dnsTesting)return;dnsTesting=true;
  const parts=()=>{const body=$('kxDns');return {line:body?.querySelector('[data-kx-dns-result]'),button:body?.querySelector('[data-kx-action="dns-test"]')}};
  {const {line,button}=parts();if(line)line.textContent=tr('kxDnsTesting');if(button){button.setAttribute('aria-busy','true');button.setAttribute('aria-disabled','true')}}
  try{await api.dnsTest()}catch{}
  let next=null;try{next=await api.dnsState()}catch{}
  dnsTesting=false;
  const before=JSON.stringify({...(dnsInfo||{}),lastTest:null}),after=next?JSON.stringify({...next,lastTest:null}):before;
  if(next)dnsInfo=next;
  // anything else that changed with the test (the status, an error) redraws the card; the result alone does not
  if(after!==before){drawDns();return}
  const {line,button}=parts(),test=dnsInfo?.lastTest;
  if(line)line.textContent=test?tr(test.ok?'kxDnsTestOk':'kxDnsTestFail'):'';
  if(button){button.removeAttribute('aria-busy');button.removeAttribute('aria-disabled')}
 }
 function loadTimingsHTML(loads){
  const metric=(label,value,cls='')=>'<div class="kx-metric'+cls+'"><span>'+label+'</span><strong dir="auto">'+esc(value)+'</strong></div>';
  if(!loads||!loads.count)return note('kxLoadNone');
  const sec=ms=>unit('unitSeconds',(ms/1000).toFixed(2));
  // 0.9.84: the slowest sites are short rows in two columns (kx-perf-compact), the figures above them tiles.
  return metric(tr('kxLoadCount'),loads.count)+metric(tr('kxLoadMedian'),sec(loads.medianMs))+
   (loads.last?metric(tr('kxLoadLast')+' · <bdi dir="ltr">'+esc(loads.last.host)+'</bdi>',sec(loads.last.ms),' kx-metric-wide'):'')+
   (loads.slowest.length?note('kxLoadSlowest')+loads.slowest.map(s=>metric('<bdi dir="ltr">'+esc(s.host)+'</bdi>',sec(s.ms),' kx-metric-row')).join(''):'');
 }
  const feedSize=bytes=>{const mb=Number(bytes)/1048576;return Number.isFinite(mb)&&mb>0?unit('unitMB',mb.toFixed(1)):''};
  function feedErrorKey(code){
   const value=String(code||'');
   if(value==='update-feed-url')return 'kxUpdateErrorUrl';
   if(value==='update-feed-signature'||value==='update-feed-key')return 'kxUpdateErrorSignature';
   if(value==='update-feed-hash')return 'kxUpdateErrorHash';
   return 'kxUpdateError';
  }
  function feedMarkup(feed){
   if(!feed)return note('kxSystemNotAvailable');
   const button=(action,key)=>'<button type="button" data-kx-action="'+action+'">'+tr(key)+'</button>';
   const phase=String(feed.phase||'idle'),available=feed.available||null,version=available?esc(available.version):'';
   let status;
   if(feed.safeMode)status=tr('kxUpdateSafe');
   else if(phase==='checking')status=tr('kxUpdateChecking');
   else if(phase==='downloading')status=esc(t('kxUpdateDownloading').replace('{v}',version))+' · '+Math.max(0,Math.min(100,Math.round(Number(feed.progress)||0)))+'%';
   else if(phase==='ready')status=esc(t('kxUpdateReady').replace('{v}',version));
   else if(phase==='available')status=esc(t('kxUpdateAvailable').replace('{v}',version));
   else if(phase==='error'&&String(feed.error||'')==='update-feed-older')status=tr('kxUpdateLatest');
   else if(phase==='error')status=tr(feedErrorKey(feed.error));
   else status=tr('kxUpdateIdle');
   const canCheck=!feed.safeMode&&phase!=='downloading'&&feed.canCheck!==false;
   const canDownload=!feed.safeMode&&!!available&&(phase==='available'||feed.canDownload===true)&&phase!=='downloading';
   const canInstall=!feed.safeMode&&(phase==='ready'||feed.canInstall===true);
   const actions=(canDownload?button('update-feed-download','kxUpdateDownload'):'')+
    (phase==='downloading'?button('update-feed-show','kxUpdateShowProgress')+button('update-feed-cancel','kxUpdateCancel'):'')+
    (canInstall?button('update-feed-install','kxUpdateInstall'):'')+
    (canCheck?button('update-feed-check','kxUpdateCheck'):'');
   return note('kxUpdateFeedNote')+
    (feed.safeMode?'':toggle('autoUpdate','kxUpdateAuto',feed.auto!==false)+note('kxUpdateAutoNote'))+
    '<div class="kx-metric"><span>'+tr('kxSystemVersion')+'</span><strong dir="ltr">'+esc(feed.current||'')+'</strong></div>'+
    '<div class="kx-metric"><span>'+tr('kxUpdateChannel')+'</span><strong dir="ltr">'+esc(feed.channel||'stable')+'</strong></div>'+
    (available?'<div class="kx-metric"><span>'+tr('kxUpdateSize')+'</span><strong dir="auto">'+esc(feedSize(available.size))+'</strong></div>':'')+
    '<p class="kx-note" role="status">'+status+'</p>'+
    (available&&available.notes?'<p class="kx-note">'+esc(String(available.notes).slice(0,600))+'</p>':'')+
    // No empty row: it showed as a blank tinted box under the pointer while a check was running.
    (actions?'<div class="kx-folder-row">'+actions+'</div>':'');
  }
  if(typeof api.onUpdateFeedState==='function'){
   api.onUpdateFeedState(state=>{const target=$('kxUpdateFeedStatus');if(target&&target.isConnected)target.innerHTML=feedMarkup(state)});
  }
  // Opening the Updates card checks at once, as Chrome's About page does, and downloads what it finds while the
  // automatic download is on. At most once a minute; errors stay in the card's status line, with no notice.
  let lastUpdateAutoCheck=0;
  async function loadUpdateInfo(options){
   const feedTarget=$('kxUpdateFeedStatus');
   if(!feedTarget)return;
   let feed=null;
   try{feed=await api.updateFeedState()}catch{}
   if(feedTarget.isConnected)feedTarget.innerHTML=feedMarkup(feed);
   const phase=String(feed?.phase||'idle');
   if(!options?.auto||!feed||feed.safeMode||feed.canCheck===false||!['idle','error','available'].includes(phase)||Date.now()-lastUpdateAutoCheck<60000)return;
   lastUpdateAutoCheck=Date.now();
   try{
    const found=phase==='available'?{ok:true}:await api.updateFeedCheck({userInitiated:true});
    if(found?.ok&&feed.auto!==false)await api.updateFeedDownload({userInitiated:true});
   }catch{}
  }
 async function loadSystemInfo(){
  const target=$('kxSystemMetrics')||$('kxPerformanceMetrics');
  if(!target)return;
  try{
   const info=await api.systemInfo();
   if(!target.isConnected)return;
   // The performance card sits on Downloads now, so the target itself decides the metrics, not the section id.
   const perf=target.id==='kxPerformanceMetrics'||section==='performance';
   const fields=perf?
    [['kxPerfMemory',unit('unitMB',info.memoryMB)],['kxPerfProcesses',info.processCount]]:
    [['kxSystemVersion',info.version],['kxSystemPlatform',info.platform],
     ['kxSystemArchitecture',info.arch],['kxSystemProcessors',info.logicalProcessors],
     ['kxPerfMemory',unit('unitMB',info.memoryMB)]];
   target.innerHTML=fields.map(([label,value])=>
    '<div class="kx-metric"><span>'+tr(label)+'</span><strong dir="auto">'+esc(value)+'</strong></div>').join('');
   target.classList.toggle('kx-perf-compact',perf);
   if(perf)target.insertAdjacentHTML('beforeend',loadTimingsHTML(info.loads));
  }catch{if(target.isConnected)target.textContent=t('kxSystemNotAvailable')}
 }
 function drawKinanVpn(){
  queueMicrotask(paintVpnChip);
  const status=$('kxKinanVpnStatus'),target=$('kxKinanVpnProfiles');if(!status||!target)return;
  if(kinanVpnBusy){status.textContent=t('kxKinanVpnLoading');target.replaceChildren();return}
  const info=kinanVpnInfo||{};
  if(kinanVpnError){status.textContent=t(kinanVpnError);target.replaceChildren();return}
  if(!info.supported){status.textContent=t('kxKinanVpnWindowsOnly');target.replaceChildren();return}
  if(!info.protectionAvailable){status.textContent=t('kxKinanVpnProtectionUnavailable');target.replaceChildren();return}
  if(!info.runtimeAvailable){status.textContent=t('kxKinanVpnEngineMissing');target.innerHTML=note('kxKinanVpnEngineNote');return}
  status.textContent=t('kxKinanVpnReady');
  const profiles=Array.isArray(info.profiles)?info.profiles:[];
  target.innerHTML=profiles.length?profiles.map(item=>'<div class="kx-vpn-row"><div class="kx-vpn-info"><strong>'+esc(item.name)+'</strong><small>'+tr(item.status==='connected'?(item.verified?'kxKinanVpnVerified':'kxKinanVpnServiceActive'):item.status==='connecting'?'kxKinanVpnConnecting':item.status==='disconnected'?'kxKinanVpnDisconnected':'kxKinanVpnUnavailable')+' · <span dir="ltr">'+esc(item.endpoint)+'</span></small></div><div class="kx-inline-actions"><button type="button" data-kx-vpn-select="'+esc(item.id)+'">'+tr('kxVpnUseIcon')+'</button><button type="button" data-kx-kinan-vpn="'+(item.status==='connected'?'disconnect':'connect')+':'+esc(item.id)+'">'+tr(item.status==='connected'?'kxKinanVpnDisconnect':'kxKinanVpnConnect')+'</button><button type="button" data-kx-kinan-vpn="remove:'+esc(item.id)+'" title="'+tr('delete')+'" aria-label="'+tr('delete')+("\">"+KinanIcons.svg("close")+"</button></div></div>")).join(''):note('kxKinanVpnEmpty');
 }
 async function loadKinanVpn(){
  const generation=++kinanVpnGeneration;kinanVpnBusy=true;kinanVpnError='';drawKinanVpn();
  try{const result=await api.kinanVpnState();if(generation!==kinanVpnGeneration)return;kinanVpnInfo=result||null}
  catch{if(generation!==kinanVpnGeneration)return;kinanVpnInfo=null;kinanVpnError='kxKinanVpnUnavailable'}
  finally{if(generation===kinanVpnGeneration){kinanVpnBusy=false;drawKinanVpn()}}
 }
 async function changeKinanVpn(action,id){
  if(kinanVpnBusy)return;kinanVpnBusy=true;kinanVpnError='';drawKinanVpn();
  try{const result=action==='remove'?await api.kinanVpnRemove(id):await api.kinanVpnAction(action,id);if(!result?.ok)kinanVpnError=result?.error==='engine-missing'?'kxKinanVpnEngineMissing':result?.error==='protection'?'kxKinanVpnProtectionUnavailable':'kxKinanVpnActionFailed'}catch{kinanVpnError='kxKinanVpnActionFailed'}
  finally{const failed=kinanVpnError;kinanVpnBusy=false;await loadKinanVpn();if(failed){kinanVpnError=failed;drawKinanVpn()}}
 }
 let browserVpnInfo=null,browserVpnBusy=false,browserVpnError='';
 const BROWSER_VPN_ERRORS={'registration-failed':'kxBrowserVpnRegFailed','engine-missing':'kxBrowserVpnEngineMissing','engine-failed':'kxBrowserVpnEngineFailed',
  'browser-unreachable':'kxWarpBrowserFailed','protection':'kxKinanVpnProtectionUnavailable','other-provider-active':'kxBrowserVpnOtherActive','tunnel-stopped':'kxBrowserVpnStopped','split-quarantined':'kxVpnSplitQuarantined','split-route-unknown':'kxVpnSplitRouteUnknown'};
 function drawBrowserVpn(){
  queueMicrotask(paintVpnChip);
  const status=$('kxBrowserVpnStatus'),actions=$('kxBrowserVpnActions');if(!status||!actions)return;
  if(browserVpnBusy){status.textContent=t('kxWarpLoading');actions.replaceChildren();return}
  const info=browserVpnInfo||{};
  if(!info.available){status.textContent=t('kxBrowserVpnEngineMissing');actions.replaceChildren();return}
  const key=info.status==='connected'?(info.verified===true?'kxBrowserVpnOn':'kxBrowserVpnStopped'):
   info.status==='connecting'?'kxWarpConnecting':info.status==='disconnecting'?'kxBrowserVpnDisconnecting':'kxBrowserVpnOff';
  const problem=browserVpnError||info.error;
  status.innerHTML='<strong>'+tr(key)+'</strong>'+(problem&&BROWSER_VPN_ERRORS[problem]&&problem!=='tunnel-stopped'?'<p class="kx-note">'+tr(BROWSER_VPN_ERRORS[problem])+'</p>':'')+
   '<p class="kx-note">'+tr(info.selected?'kxBrowserVpnSelected':'kxBrowserVpnNotSelected')+'</p>';
  actions.innerHTML=(info.selected?'':link('browser-vpn-use','kxBrowserVpnUse'))+
   link('browser-vpn-toggle',info.status==='connected'?'kxBrowserVpnDisconnect':'kxBrowserVpnConnect')+
   (info.registered&&info.status==='disconnected'?link('browser-vpn-reset','kxBrowserVpnReset'):'');
 }
 async function loadBrowserVpn(){
  browserVpnBusy=true;drawBrowserVpn();
  try{browserVpnInfo=await api.browserVpnState()}catch{browserVpnInfo=null}finally{browserVpnBusy=false;drawBrowserVpn()}
 }
 // Split tunnelling: the sites that go direct while the KINAN in-browser VPN
 // is connected. The list is the profile's vpnSplitRules; WARP and Windows
 // VPN never see it, and a private window cannot change it.
 let vpnSplitInfo=null,vpnSplitBusy=false,vpnSplitError='',vpnSplitGeneration=0;
 const VPN_SPLIT_ERRORS={'invalid-host':'kxVpnSplitInvalid','trace-host':'kxVpnSplitTraceHost','too-many':'kxVpnSplitTooMany','invalid-route':'kxVpnSplitInvalid','busy':'kxVpnSplitBusy','unsupported':'kxVpnSplitUnavailable','persist-failed':'kxOperationFailed','apply-failed':'kxOperationFailed','split-quarantined':'kxVpnSplitQuarantined','split-route-unknown':'kxVpnSplitRouteUnknown'};
 function drawVpnSplit(){
  const status=$('kxVpnSplitStatus'),list=$('kxVpnSplitList');if(!status||!list)return;
  if(vpnSplitBusy){status.textContent=t('kxVpnSplitLoading');return}
  if(vpnSplitError||vpnSplitInfo?.splitSafety){status.textContent=t(vpnSplitError||VPN_SPLIT_ERRORS[vpnSplitInfo.splitSafety]||'kxOperationFailed');list.replaceChildren();return}
  const rules=Array.isArray(vpnSplitInfo?.rules)?vpnSplitInfo.rules:[];
  status.textContent='';
  list.innerHTML=rules.length?rules.map(rule=>'<div class="kx-vpn-row"><div class="kx-vpn-info"><strong dir="ltr">'+esc(rule.host)+'</strong><small>'+tr('kxVpnSplitDirect')+'</small></div><div class="kx-inline-actions"><button type="button" data-kx-vpn-split-remove="'+esc(rule.host)+'" title="'+tr('delete')+'" aria-label="'+tr('delete')+'">'+KinanIcons.svg('close')+'</button></div></div>').join(''):note('kxVpnSplitEmpty');
 }
 async function loadVpnSplit(){
  const generation=++vpnSplitGeneration;vpnSplitBusy=true;vpnSplitError='';drawVpnSplit();
  try{const result=await api.vpnSplitState();if(generation!==vpnSplitGeneration)return;vpnSplitInfo=result||null}
  catch{if(generation!==vpnSplitGeneration)return;vpnSplitInfo=null;vpnSplitError='kxOperationFailed'}
  finally{if(generation===vpnSplitGeneration){vpnSplitBusy=false;drawVpnSplit()}}
 }
 async function changeVpnSplit(host,route){
  if(vpnSplitBusy)return false;vpnSplitBusy=true;vpnSplitError='';drawVpnSplit();
  try{const result=await api.vpnSplitSet(host,route);if(!result?.ok){vpnSplitError=VPN_SPLIT_ERRORS[result?.error]||'kxOperationFailed';return false}return true}
  catch{vpnSplitError='kxOperationFailed';return false}
  finally{const failed=vpnSplitError;vpnSplitBusy=false;await loadVpnSplit();if(failed){vpnSplitError=failed;drawVpnSplit()}}
 }
 async function addVpnSplit(){
  const input=$('kxVpnSplitInput');if(!input)return;
  const host=input.value.trim();if(!host)return;
  if(await changeVpnSplit(host,'direct'))input.value='';
 }
 async function changeBrowserVpn(action){
  if(browserVpnBusy)return;browserVpnError='';
  try{
   if(action==='use'||action==='toggle'){
    if(!browserVpnInfo?.selected&&!(await api.encryptedSelect('kinan'))){browserVpnError='other-provider-active';return}
   }
   if(action==='toggle'){
    browserVpnBusy=true;drawBrowserVpn();
    const result=await api.encryptedToggle();
    if(!result?.ok&&result?.error!=='cancelled')browserVpnError=result?.error||'engine-failed';
   }
   if(action==='reset'){const result=await api.browserVpnReset();if(!result?.ok)browserVpnError='engine-failed'}
  }catch{browserVpnError='engine-failed'}
  finally{browserVpnBusy=false;await loadBrowserVpn();h.refreshVpnToolbar?.()}
 }
 function drawWarp(){
  queueMicrotask(paintVpnChip);
  const status=$('kxWarpStatus'),actions=$('kxWarpActions');
  if(!status||!actions)return;
  if(warpBusy){status.textContent=t('kxWarpLoading');actions.replaceChildren();return}
  if(warpError&&warpError!=='cancelled'){
   status.textContent=t(warpError==='registration-required'?'kxWarpRegistrationRequired':warpError==='browser-unreachable'?'kxWarpBrowserFailed':'kxWarpFailure');
  }else if(!warpInfo?.supported){
   status.textContent=t('kxWarpUnsupported');
  }else if(!warpInfo?.installed){
   status.textContent=t('kxWarpMissing')+' '+t('kxWarpGettingStarted');
  }else{
   const key=warpInfo.status==='connected'?'kxWarpConnected':
    warpInfo.status==='disconnected'?'kxWarpDisconnected':
    warpInfo.status==='connecting'?'kxWarpConnecting':'kxWarpUnknown';
   status.innerHTML='<strong>'+tr(key)+'</strong>'+
    '<p class="kx-note">'+tr(
      warpInfo.status==='connected'?
       warpInfo.verified===true?'kxWarpVerified':
       warpInfo.verified===false?'kxWarpUnverified':'kxWarpVerificationUnavailable':
       'kxWarpNotPrivate')+'</p>';
  }
  if(!warpInfo?.supported){actions.replaceChildren();return}
  const links=[];
  if(!warpInfo.installed){
   links.push(link('warp-download','kxWarpInstall'));
   links.push(link('warp-refresh','kxWarpRefresh'));
  }
  else{
   links.push(link('encrypted-warp','kxVpnUseIcon'));
   links.push(link('warp-open','kxWarpOpen'));
   if(warpInfo.status==='connected')links.push(link('warp-disconnect','kxWarpDisconnect'));
   else if(warpInfo.status==='disconnected')links.push(link('warp-connect','kxWarpConnect'));
   links.push(link('warp-refresh','kxWarpRefresh'));
  }
  actions.innerHTML=links.join('');
 }
 async function loadWarp(){
  const generation=++warpGeneration;
  warpBusy=true;warpError='';drawWarp();
  try{
   const state=await api.warpStatus();
   if(generation!==warpGeneration)return;
   warpInfo=state;
  }catch{
   if(generation!==warpGeneration)return;
   warpInfo={supported:false,installed:false,status:'unknown',verified:null};
   warpError='failed';
  }finally{if(generation===warpGeneration){warpBusy=false;drawWarp()}}
 }
 async function changeWarp(action){
  if(warpBusy||!['connect','disconnect'].includes(action)||!warpInfo?.installed)return;
  warpBusy=true;warpError='';drawWarp();
  try{
   const result=await api.warpAction(action);
   if(!result?.ok&&result?.error!=='cancelled')warpError=['browser-unreachable','registration-required'].includes(result?.error)?result.error:'failed';
  }catch{warpError='failed'}
  finally{
   const failed=warpError;
   await loadWarp();
   if(failed){warpError=failed;drawWarp()}
  }
 }
 // The KINAN VPN card's chip: connected when any of its four ways is connected now.
 function paintVpnChip(){
  const chip=$('kxVpnChip');if(!chip)return;
  const statuses=[browserVpnInfo?.status,warpInfo?.status,
   ...(Array.isArray(kinanVpnInfo?.profiles)?kinanVpnInfo.profiles.map(x=>x.status):[]),
   ...vpnProfiles.map(x=>x.status)];
  const on=statuses.includes('connected');
  chip.hidden=false;chip.classList.toggle('on',on);
  chip.textContent=t(on?'kxChipConnected':statuses.includes('connecting')?'kxWarpConnecting':
   statuses.includes('disconnecting')?'kxBrowserVpnDisconnecting':'kxChipDisconnected');
 }
 function drawVpn(){
  queueMicrotask(paintVpnChip);
  const target=$('kxVpnProfiles');if(!target)return;
  if(vpnBusy){target.textContent=t('kxVpnLoading');return}
  if(!vpnSupported){target.textContent=t('kxVpnUnsupported');return}
  if(vpnError&&!vpnProfiles.length){target.textContent=t('kxVpnError');return}
  if(!vpnProfiles.length){target.textContent=t('kxVpnNoProfiles');return}
  target.innerHTML=(vpnError?'<p role="alert" class="kx-note">'+tr('kxVpnFailed')+'</p>':'')+
   vpnProfiles.map((item,i)=>'<div class="kx-vpn-row"><div class="kx-vpn-info"><strong>'+
    '<bdi>'+esc(item.name)+'</bdi></strong><small>'+
    // Each part isolated (the name and type are often Latin inside Arabic text) and joined by a spaced dot.
    [tr(item.status==='connected'?'kxVpnConnected':item.status==='connecting'?'kxWarpConnecting':item.status==='disconnecting'?'kxBrowserVpnDisconnecting':'kxVpnDisconnected'),esc(item.type||''),tr(item.split?'kxVpnSplit':'kxVpnFull')]
     .filter(Boolean).map(part=>'<bdi>'+part+'</bdi>').join('<span class="kx-vpn-sep" aria-hidden="true"> · </span>')+'</small></div>'+
    '<button type="button"'+(item.status==='connecting'||item.status==='disconnecting'?' disabled':'')+' data-kx-vpn="'+(item.status==='connected'?'disconnect':'connect')+
    ':'+i+'">'+tr(item.status==='connected'?'kxVpnDisconnect':item.status==='connecting'?'kxWarpConnecting':item.status==='disconnecting'?'kxBrowserVpnDisconnecting':'kxVpnConnect')+'</button></div>').join('');
 }
 async function loadVpn(){
  const generation=++vpnGeneration;vpnBusy=true;vpnError='';drawVpn();
  try{
   const result=await api.vpnProfiles();
   if(generation!==vpnGeneration)return;
   vpnSupported=!!result?.supported;vpnProfiles=Array.isArray(result?.profiles)?result.profiles:[];
   vpnError=result?.error||'';
  }catch{if(generation!==vpnGeneration)return;vpnSupported=true;vpnProfiles=[];vpnError='failed'}
  finally{if(generation===vpnGeneration){vpnBusy=false;drawVpn()}}
 }
 async function changeVpn(action,index){
  if(vpnBusy||!['connect','disconnect'].includes(action)||!Number.isInteger(index)||!vpnProfiles[index])return;
  const name=vpnProfiles[index].name;vpnBusy=true;vpnError='';drawVpn();
  try{const result=await api.vpnAction(action,name);if(!result?.ok&&result?.error!=='busy')vpnError='failed'}
  catch{vpnError='failed'}
  finally{const failed=vpnError;await loadVpn();if(failed){vpnError=failed;drawVpn()}}
 }
 function drawAdBlock(){
  const actions=$('kxAdBlockActions');if(!actions)return;
  const status=$('kxAdBlockStatus'),sw=$('kxAdBlockSwitch'),chip=$('kxAdBlockChip'),card=actions.closest('section.kx-group');
  const advanced=actions.dataset.kxAdvanced==='1';
  if(adBlockBusy){if(status)status.textContent=t('adBlockLoading');card?.querySelectorAll('input,.kx-action,.kx-site-remove').forEach(node=>{node.disabled=true});return}
  const on=!!adBlockInfo.enabled;
  if(status)status.textContent=t(on?adBlockInfo.ready?'adBlockActive':'adBlockFallbackActive':'adBlockInactive')+
   ' · '+t('adBlockRules')+': '+Number(adBlockInfo.rules||0).toLocaleString();
  if(!advanced){
   // The main switch is in the card heading; the card keeps only the essential option and the way to the rest.
   if(sw)sw.innerHTML='<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('adBlocker')+'</span><input type="checkbox" role="switch" data-kx-adblock-toggle '+(on?'checked':'')+'></label>';
   if(chip){chip.hidden=false;chip.classList.toggle('on',on);chip.textContent=on?Number(adBlockInfo.rules||0).toLocaleString()+' '+t('kxChipRules'):t('kxChipOff')}
   card?.classList.toggle('kx-card-off',!on);
   actions.innerHTML='<label class="kx-toggle"><span>'+tr('adBlockCookies')+'</span><input type="checkbox" role="switch" data-kx-adblock-cookies '+(adBlockInfo.cookies?'checked':'')+(on&&!browser.private?'':' disabled')+'></label>';
   const adv=card?.querySelector('.kx-adv-row');if(adv)adv.disabled=!on;
   return;
  }
  actions.innerHTML='<h4 class="kx-sub">'+tr('adBlockRules')+'</h4>'+
   '<p class="kx-note">'+tr(adBlockInfo.scriptlets?'adBlockScriptletsOn':'adBlockScriptletsOff')+'</p>'+
   '<div class="kx-inline-actions">'+link('adblock-refresh','adBlockRefresh')+'</div>'+
   '<h4 class="kx-sub">'+tr('blockReportManage')+'</h4><div class="kx-excluded-sites">'+
   (adBlockSites.length?adBlockSites.map(site=>'<div class="kx-toggle"><span dir="ltr">'+esc(site)+'</span>'+
    '<button type="button" class="kx-site-remove" data-kx-adblock-site="'+esc(site)+'">'+tr('blockReportRemove')+'</button></div>').join(''):
    note('blockReportExcludedNone'))+'</div>';
 }
 async function loadAdBlock(){
  adBlockBusy=true;drawAdBlock();
  try{adBlockInfo=await api.adblockStatus()||adBlockInfo}
  catch{}
  try{const sites=await api.adblockAllowedSites();adBlockSites=Array.isArray(sites)?sites.filter(x=>typeof x==='string'):[]}
  catch{adBlockSites=[]}
  finally{adBlockBusy=false;drawAdBlock()}
 }
 async function toggleAdBlock(){
  if(adBlockBusy)return;adBlockBusy=true;drawAdBlock();
  try{
   const ok=await api.adblockSetEnabled(!adBlockInfo.enabled);
   if(!ok)h.notify('kxOperationFailed');
  }catch{h.notify('kxOperationFailed')}
  finally{adBlockBusy=false;await loadAdBlock();h.refreshBrowser()}
 }
 async function toggleAdBlockCookies(){
  if(adBlockBusy)return;adBlockBusy=true;drawAdBlock();
  try{if(!await api.adblockSetCookies(!adBlockInfo.cookies))h.notify('kxOperationFailed');else h.notify('kxSettingSaved')}
  catch{h.notify('kxOperationFailed')}
  finally{adBlockBusy=false;await loadAdBlock()}
 }
 async function refreshAdBlock(){
  if(adBlockBusy)return;adBlockBusy=true;drawAdBlock();
  try{
   const result=await api.adblockRefresh();
   h.notify(result?.ok?'adBlockUpdated':'adBlockUpdateFailed');
  }catch{h.notify('adBlockUpdateFailed')}
  finally{adBlockBusy=false;await loadAdBlock()}
 }
 const VIDEO_CATEGORY_LABELS={
  sponsor:'videoSkipSponsor',intro:'videoSkipIntro',outro:'videoSkipOutro',
  selfpromo:'videoSkipSelfpromo',interaction:'videoSkipInteraction',preview:'videoSkipPreview',
  hook:'videoSkipHook',filler:'videoSkipFiller',music_offtopic:'videoSkipMusic',poi_highlight:'videoSkipHighlight'
 };
 const VIDEO_MODE_OPTIONS=[['auto','videoSkipAutomatic'],['manual','videoSkipManual'],['marker','videoSkipMarker'],['off','videoSkipOff']];
 function drawExtensions(){
  const target=$('kxExtensionList');if(!target)return;
  // (status, not note: the page's own note() draws the cards' descriptions below; shadowing it left «undefined» there)
  const status=key=>{target.innerHTML='<p class="kx-note">'+tr(key)+'</p>'};
  if(extBusy){status('kxExtLoading');return}
  if(extError){status('videoSkipError');return}
  const cfg=videoConfig;
  if(!cfg){status('kxExtLoading');return}
  const bool=(field,key,checked,owns)=>'<label class="kx-toggle"><span>'+tr(key)+'</span><input type="checkbox" role="switch" data-kx-video-bool="'+field+'" '+(checked?'checked':'')+(owns?controls(owns):'')+'></label>';
  const select=([category,label])=>'<label class="kx-select"><span>'+tr(label)+'</span><select data-kx-video-mode="'+category+'">'+VIDEO_MODE_OPTIONS.map(([value,key])=>'<option value="'+value+'"'+(cfg.modes?.[category]===value?' selected':'')+'>'+tr(key)+'</option>').join('')+'</select></label>';
  const toolbarVisible=ensure().toolbarItems.includes('videoSkip');
  const iconToggle='<label class="kx-toggle"><span>'+tr('videoSkipIcon')+'</span><input type="checkbox" role="switch" data-kx-video-icon '+(toolbarVisible?'checked':'')+'></label>';
  if(extAdvanced==='video'){
   // The video-skip «Advanced settings» page: the ten segment kinds, notifications, excluded channels and statistics.
   target.innerHTML=advPage('video-adv','<div class="kx-internal-addon">'+
    '<h4 class="kx-sub">'+tr('videoSkipMode')+'</h4>'+Object.entries(VIDEO_CATEGORY_LABELS).map(select).join('')+
    '<h4 class="kx-sub">'+tr('videoSkipNotifySection')+'</h4>'+bool('notify','videoSkipNotifications',cfg.notify)+bool('markers','videoSkipMarkers',cfg.markers)+
     '<label class="kx-select"><span>'+tr('videoSkipNotifyDuration')+'</span><select data-kx-video-duration>'+[2,4,6,8].map(n=>'<option value="'+n+'"'+(cfg.notificationSeconds===n?' selected':'')+'>'+(n===2?tr('videoSkipSeconds2'):unit('videoSkipSecondsN',n))+'</option>').join('')+'</select></label>'+
    '<h4 class="kx-sub">'+tr('videoSkipExclusions')+'</h4>'+'<form id="kxVideoChannelForm" class="editrow"><input name="channel" dir="ltr" pattern="UC[A-Za-z0-9_-]{22}" maxlength="24" required placeholder="'+tr('videoSkipChannelId')+'" aria-label="'+tr('videoSkipChannelId')+'"><button type="submit">'+tr('videoSkipAddChannel')+'</button></form>'+
     cfg.excludedChannels.map(id=>'<div class="kx-vpn-row"><span dir="ltr">'+esc(id)+'</span><button type="button" data-kx-video-channel-remove="'+esc(id)+'">'+tr('videoSkipRemoveChannel')+'</button></div>').join('')+
     '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-video-action="clearExclusions">'+tr('videoSkipClearExclusions')+'</button></div>'+
    '<h4 class="kx-sub">'+tr('videoSkipStats')+'</h4>'+'<div class="kx-stat"><span>'+tr('videoSkipSavedSegments')+'</span><strong data-kx-video-stat="segments">'+Number(cfg.stats?.segments||0)+'</strong></div>'+
     '<div class="kx-stat"><span>'+tr('videoSkipSavedSeconds')+'</span><strong data-kx-video-stat="seconds">'+Number(cfg.stats?.seconds||0)+'</strong></div>'+
     '<div class="kx-inline-actions"><button type="button" class="kx-action" data-kx-video-action="clearStats">'+tr('videoSkipClearStats')+'</button>'+
     '<button type="button" class="kx-action" data-kx-video-action="reset">'+tr('videoSkipReset')+'</button></div>'+
    '</div>');
  }else{
   // The video-skip card keeps only the essentials; the rest is on its «Advanced settings» page.
   const segments=Number(cfg.stats?.segments||0);
   target.innerHTML=addonCard('video','videoSkipTitle','<div class="kx-internal-addon">'+iconToggle+'</div>'+advRow('video'),{
     chip:segments?'<span class="kx-card-chip'+(cfg.enabled?' on':'')+'">'+esc(t('kxChipSkips').replace('{n}',segments.toLocaleString()))+'</span>':'',
     sw:'<label class="kx-toggle"><span class="kx-visually-hidden">'+tr('videoSkipEnabled')+'</span><input type="checkbox" role="switch" data-kx-video-bool="enabled" '+(cfg.enabled?'checked':'')+'></label>',
     off:!cfg.enabled});
   paintVideoOff();
  }
  if(getBrowser().private){
    target.insertAdjacentHTML('afterbegin',note('videoSkipPrivate'));
    target.querySelectorAll('input,select,button:not(.kx-group-toggle)').forEach(node=>{node.disabled=true});
  }
  // These cards are drawn after the page-level foldGroups(section) has run, so fold them here with the ad blocker,
  // folded by default like every other page; each card keeps its open state by its own id across redraws.
  foldGroups('extensions',[$('kxAdBlockActions')?.closest('section.kx-group'),...target.children]);
 }
 // A switched-off video skip fades its options and disables them (the main switch in the heading stays usable).
 function paintVideoOff(){
  const card=document.querySelector('#kxExtensionList section[data-kx-addon="video"]');if(!card||!videoConfig)return;
  const off=!videoConfig.enabled;card.classList.toggle('kx-card-off',off);
  if(getBrowser().private)return;
  card.querySelectorAll(':scope>:not(h3) :is(input,select,button),:scope>.kx-adv-row').forEach(node=>{node.disabled=off});
 }
 async function loadExtensions(){
  const generation=++extGeneration;extBusy=true;extError='';drawExtensions();
  try{
   const [config,current]=await Promise.all([api.videoSkipSettings(),api.videoSkipCurrent()]);
   if(generation!==extGeneration)return;
   videoConfig=config;videoCurrent=current;
  }catch{if(generation!==extGeneration)return;extError='failed'}
  finally{if(generation===extGeneration){extBusy=false;drawExtensions()}}
 }
 let videoSettingsQueue=Promise.resolve(),videoMutationVersion=0;
 function patchVideoControls(){
  const target=$('kxExtensionList');if(!target||!videoConfig)return;
  for(const node of target.querySelectorAll('[data-kx-video-bool]'))node.checked=!!videoConfig[node.dataset.kxVideoBool];
  for(const node of target.querySelectorAll('[data-kx-video-mode]'))node.value=videoConfig.modes[node.dataset.kxVideoMode];
  const duration=target.querySelector('[data-kx-video-duration]');if(duration)duration.value=String(videoConfig.notificationSeconds);
  for(const node of target.querySelectorAll('[data-kx-video-stat]'))node.textContent=String(videoConfig.stats?.[node.dataset.kxVideoStat]||0);
  paintVideoOff();
 }
 function redrawVideoSettingsInPlace(){
  const page=$('settingsView'),top=page.scrollTop,active=document.activeElement;
  const attrs=active?.getAttributeNames?.().filter(name=>name.startsWith('data-kx-video-')).map(name=>[name,active.getAttribute(name)])||[];
  drawExtensions();
  for(const [name,value] of attrs){const found=[...page.querySelectorAll('['+name+']')].find(node=>node.getAttribute(name)===value);if(found){found.focus({preventScroll:true});break}}
  page.scrollTop=top;
 }
 function updateVideoSettings(patch){
  const version=++videoMutationVersion;
  videoSettingsQueue=videoSettingsQueue.catch(()=>{}).then(async()=>{
   try{
    const result=await api.videoSkipSet(patch);
    if(!result?.ok)throw Error('not-saved');
    if(version!==videoMutationVersion)return;
    videoConfig=result.settings;
    if(patch.reset||patch.excludeChannel||patch.includeChannel||patch.clearExclusions)redrawVideoSettingsInPlace();
    else patchVideoControls();
    h.refreshBrowser();
    h.notify('kxSettingSaved');
   }catch{h.notify('videoSkipError');if(version===videoMutationVersion)void loadExtensions()}
  });
  return videoSettingsQueue;
 }
 function vaultForm(seed={}){
  const categories=[['password','vaultPasswords'],['payment','vaultPayment'],['contact','vaultContact'],['address','vaultAddress'],['travel','vaultTravel']];
  const field=(name,label,type='text',value='',hint='')=>'<label class="kx-vault-field" data-vault-category-field="'+name+'"><span>'+tr(label)+'</span><input name="'+name+'" type="'+type+'" value="'+esc(value||'')+'" maxlength="512"'+(hint?' placeholder="'+tr(hint)+'"':'')+'></label>';
  return '<form id="vaultForm" class="kx-vault-form"><h3>'+tr(seed.id?'vaultEdit':'vaultAdd')+'</h3>'
   +'<label class="kx-select"><span>'+tr('vaultCategory')+'</span><select name="category" id="vaultCategory">'+categories.map(([id,label])=>'<option value="'+id+'" '+(seed.category===id?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select></label>'
   +field('title','vaultName','text',seed.title)+field('origin','vaultWebsite','url',seed.origin)+field('username','vaultUsername','text',seed.username)+field('password','vaultPassword','password',seed.password,seed.id?'vaultKeepPassword':'')
   +field('cardholder','vaultCardholder','text',seed.cardholder)+field('cardNumber','vaultCardNumber','text',seed.cardNumber)+field('expiry','vaultExpiry','text',seed.expiry)
   +field('fullName','vaultFullName','text',seed.fullName)+field('firstName','vaultFirstName','text',seed.firstName)+field('lastName','vaultLastName','text',seed.lastName)
   +field('email','vaultEmail','email',seed.email)+field('phone','vaultPhone','tel',seed.phone)+field('organization','vaultOrganization','text',seed.organization)
   +field('address','vaultAddressLine','text',seed.address)+field('address2','vaultAddressLine2','text',seed.address2)+field('city','vaultCity','text',seed.city)
   +field('region','vaultRegion','text',seed.region)+field('postalCode','vaultPostalCode','text',seed.postalCode)+field('country','vaultCountry','text',seed.country)
   +field('passportNumber','vaultPassportNumber','text',seed.passportNumber)+field('frequentFlyer','vaultFrequentFlyer','text',seed.frequentFlyer)+field('notes','vaultNotes','text',seed.notes)
   +'<input type="hidden" name="id" value="'+esc(seed.id||'')+'"><div class="modalactions"><button type="submit" class="primary">'+tr('save')+'</button><button type="button" data-close-dialog>'+tr('cancel')+'</button></div></form>';
 }
 function refreshVaultFields(){
  const category=$('vaultCategory')?.value||'password';
  const map={password:['title','origin','username','password','notes'],payment:['title','cardholder','cardNumber','expiry','notes'],contact:['title','fullName','firstName','lastName','email','phone','organization','notes'],address:['title','fullName','address','address2','city','region','postalCode','country','notes'],travel:['title','fullName','passportNumber','frequentFlyer','country','notes']};
  const shown=new Set(map[category]||map.password);
  document.querySelectorAll('[data-vault-category-field]').forEach(row=>{row.hidden=!shown.has(row.dataset.vaultCategoryField)});
 }
 function openSettings(which='profile'){
  const raw=which;
  which=SECTION_ALIAS[which]||which;
  // A saved link to the notes opens the notes page.
  if(raw==='priceWatch')groupState.set('extensions:priceWatch',true);
  // The gear on the editor's start page opens its card (Sami's design 2026-12-12).
  if(raw==='pdfEditor')groupState.set('extensions:pdfEditor',true);
  section=nav.some(x=>x[0]===which)?which:'profile';extAdvanced=null;hideMenu();revealSettingsNav=true;
  const found=getBrowser().tabs.find(x=>x.url==='kinan://settings');
  Promise.resolve(found?api.activate(found.id):api.newTab('kinan://settings'))
   .then(()=>{drawSettings();if(raw==='pdfEditor')document.querySelector('#settingsView [data-kx-addon="pdfEditor"]')?.scrollIntoView({block:'start'})}).catch(()=>{});
 }
 // Appearance & customization: the Customize window (#customizeModal, showDialog(...,'kinan-customize')), opened by
 // openCustomize from Home's customize button, the commands and Settings → Appearance (never a tab of its own and never
 // inside Settings). Design v2: the sections are split by what they change, in this order: Modes (brightness and
 // dark tone), Colors, Wallpaper, Fonts, then Tabs and Bars & side panel, then Home and Cards, and My themes and
 // Reset under «Advanced». [id, title, icon, group]. Old page ids (themes, presets…) stay as aliases.
 const CUSTOM_GROUPS=[['look','kxCustomGroupLook'],['shell','kxCustomGroupShell'],['home','kxCustomGroupHome']];
 // sami, 2026-11-29: two layers only (the list, then a page). «Appearance», «Tabs and bars» (and the snap layouts switch
 // right in the list), «Home page», then My themes (reset at its end). Every setting has one place.
 const CUSTOM_PAGES=[['modes','kxStudioModes','appearance','look'],['colors','kxStudioColors','customize','look'],
  ['background','kxBackgroundTitle','home-layout','look'],['layout','kxStudioType','edit','look'],
  ['corners','kxStudioCorners','crop','look'],['motion','kxStudioMotion','eye','look'],
  ['tabs','kxTabsTitle','tab-search','shell'],['sidebar','kxStudioToolbar','extensions','shell'],
  ['bookmarkbar','kxBookmarkBarName','bookmarks','shell'],['sidepanel','kxSidePanelTitle','sidebar','shell'],
  ['homesearch','kxStudioHomeSearch','search','home'],['home','hbVisible','grid','home'],['cards','hbCardStyle','appearance','home'],
  ['studio','kxThemeStudio','save','footer']];
 // A Home card's old page id opens the Cards page with that card's settings open.
 const CUSTOM_CARDS=new Set(HOME_CARDS.map(card=>card[3]).filter(Boolean));
 const CUSTOM_ALIAS={looks:'modes',appearance:'modes',theme:'modes',themes:'modes',presets:'modes','my-themes':'studio',reset:'studio',font:'layout',fonts:'layout',
  radius:'corners',density:'corners',hints:'motion',customize:'home',quick:'home',widgets:'home',daily:'day',clock:'day',search:'homesearch',shortcuts:'homesearch',
  bars:'list',interface:'list',shell:'list',toolbar:'sidebar','side-panel':'sidepanel',quicksidebar:'sidepanel'};
 // What «Default» puts back for each section, and nothing else: the look keys, the brightness, the wallpaper.
 const SECTION_RESET={modes:{theme:true,look:['darkTone']},colors:{look:['accent','customColor','customAccent','customGradient','gradientHarmony','tint','accentGradient','loadingGradient','homeGradient']},
  background:{wallpaper:true,look:['homeGradient']},layout:{look:['font','fontLocal','fontWeight','iconStroke'],prefs:{fontScale:'normal'}},
  corners:{look:['radius','density']},motion:{prefs:{reducedMotion:false,showHints:true}},
  tabs:{prefs:{tabSearchButton:true,tabHoverPreview:false,tabPreviewImages:true,verticalTabs:false,verticalTabsIcons:false,verticalTabsHoverExpand:false,verticalTabsSavedButton:true}},
  bookmarkbar:{prefs:{bookmarkBarVisible:true}},sidepanel:{prefs:{sidebarVisible:false,sidebarAutoHide:false,sidebarSide:'auto'}},
  // Toolbar: the extension icons (undefined lets ensure() put back the default icons and sides).
  sidebar:{prefs:{toolbarItems:undefined,toolbarSides:undefined}},
  // UX audit 2026-12-11 (item 7): Search and shortcuts had no «الافتراضي». It puts back the Home search box, Google and the two
  // shortcut rows (shown); the user's own sites stay.
  homesearch:{homeSearch:true}};
 const STUDIO_PREF_KEYS=[...new Set(Object.values(SECTION_RESET).flatMap(rule=>Object.keys(rule.prefs||{})))];
 let studioUndo=null;
 const studioRoot=()=>document.querySelector('#customizeModal .kx-studio');
 const studioScroll=()=>document.querySelector('#customizeModal .kx-studio-body');
 function studioSnapshot(){
  const x=ensure();
  return JSON.parse(JSON.stringify({theme:p().theme,look:x.look,wallpaper:p().wallpaper,
   prefs:Object.fromEntries(STUDIO_PREF_KEYS.map(key=>[key,x[key]]))}));
 }
 function studioRestore(snap){
  const x=ensure();
  x.look=window.KINAN_THEME.normalizeLook(snap.look);
  p().wallpaper=window.KINAN_HOME_APPEARANCE.normalize(snap.wallpaper);
  Object.assign(x,snap.prefs||{});ensure();
  if(snap.homeSearch){const home=p().home;home.searchVisible=snap.homeSearch.searchVisible;home.sections.sites=snap.homeSearch.sites;home.sections.apps=snap.homeSearch.apps;setSearchEngine(snap.homeSearch.engine)}
  setTheme(snap.theme);save();appearance();refresh();h.refreshBrowser();
  if(typeof updateInterfaceDirection==='function')updateInterfaceDirection();
 }
 // The Home search engine lives in the browser state (main process), like the engine buttons' own handler.
 function setSearchEngine(id){
  if((getBrowser().searchEngine||'google')===id)return;
  getBrowser().searchEngine=id;
  api.browserPreference('searchEngine',id).then(ok=>{if(!ok)h.notify('kxOperationFailed');h.refreshBrowser();render();if(studioRoot())openCustomize('homesearch')}).catch(()=>h.notify('kxOperationFailed'));
 }
 function resetStudioSection(id){
  const rule=SECTION_RESET[id];if(!rule)return;
  const before=studioSnapshot(),x=ensure(),fresh=window.KINAN_THEME.normalizeLook({});
  if(rule.homeSearch){
   const home=p().home;before.homeSearch={searchVisible:home.searchVisible,sites:home.sections.sites,apps:home.sections.apps,engine:getBrowser().searchEngine||'google'};
   home.searchVisible=true;home.sections.sites=true;home.sections.apps=true;setSearchEngine('google');
  }
  for(const key of rule.look||[])x.look[key]=fresh[key];
  x.look=window.KINAN_THEME.normalizeLook(x.look);
  if(rule.wallpaper)p().wallpaper=window.KINAN_HOME_APPEARANCE.normalize({});
  Object.assign(x,rule.prefs||{});ensure();
  studioUndo={section:id,snap:before};
  if(rule.theme)setTheme('soft');
  save();appearance();refresh();h.refreshBrowser();
  if(rule.prefs&&typeof updateInterfaceDirection==='function')updateInterfaceDirection();
  openCustomize(id);h.notify('kxStudioSectionResetDone');
  document.querySelector('#customizeModal [data-kx-studio-undo]')?.focus({preventScroll:true});
 }
 // Zen-style drill-down: the panel opens on the list of sections (each with an arrow); a section opens in the same panel
 // and its back arrow returns to the list. zen-sheet.css shows one of the two by [data-kx-view].
 let studioView='page';
 // Back returns to the list of pages.
 function studioBack(){
  studioView='list';drawStudio();
  document.querySelector('#customizeModal .kx-studio-nav [aria-current="page"]')?.focus({preventScroll:true});
 }
 document.addEventListener('click',e=>{
  if(!e.target.closest?.('[data-kx-studio-back]'))return;
  e.preventDefault();e.stopPropagation();studioBack();
 },true);
 // A card row (or its arrow) opens that card's settings under the list, and a second press closes them; its switch stays a switch.
 document.addEventListener('click',e=>{
  const x=e.target.closest?.('#customizeModal [data-kx-sub]');if(!x)return;
  e.preventDefault();e.stopPropagation();const card=x.dataset.kxSub;
  if(openCard===card){openCard='';openCustomize('home')}else openCustomize(card);
  const row=document.querySelector('#customizeModal button.kx-home-open[data-kx-sub="'+card+'"]');row?.focus({preventScroll:true});
  if(openCard)row?.scrollIntoView({block:'nearest'});
 },true);
 document.addEventListener('click',e=>{
  const reset=e.target.closest?.('[data-kx-studio-default]'),undo=e.target.closest?.('[data-kx-studio-undo]');
  if(!reset&&!undo)return;
  e.preventDefault();e.stopPropagation();
  if(reset)return resetStudioSection(reset.dataset.kxStudioDefault);
  if(!studioUndo)return;
  const {section:id,snap}=studioUndo;studioUndo=null;studioRestore(snap);openCustomize(id);h.notify('kxStudioUndone');
  document.querySelector('#customizeModal [data-kx-studio-default]')?.focus({preventScroll:true});
 },true);
 // The section list moves with the arrow keys (up/down, Home/End), the same in Arabic and English.
 document.addEventListener('keydown',e=>{
  const item=e.target instanceof Element?e.target.closest('#customizeModal .kx-studio-nav [data-kx-custom]'):null;
  if(!item||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();
  const items=[...document.querySelectorAll('#customizeModal .kx-studio-nav [data-kx-custom]')],at=items.indexOf(item);
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
  // In the list view the arrows only move focus (Enter or a click drills in); every row is tabbable there.
  items[next].focus({preventScroll:true});
 });
 // Escape inside an open section goes back to the list before it closes the sheet.
 document.addEventListener('keydown',e=>{
  // Focus may have fallen to the body (a choice redraws its card and the pressed control leaves the DOM): the open
  // Customize window still owns this Esc (Windows feedback bug 8).
  if(e.key!=='Escape'||studioView!=='page')return;
  // Only while the window is really open (owner 2026-12-06): #customizeModal is an always-present portal (it has client
  // rects when empty) and studioView keeps 'page' after the window closes, so this test used to pass on Home or under any
  // popup, and studioBack() then DREW the window: Escape opened Customize. A layer above the window (a confirm question,
  // the open font list) closes first through its own handler.
  const modal=document.getElementById('customizeModal');
  if(!studioRoot()||(typeof activeModal!=='undefined'&&activeModal!=='kinan-customize'))return;
  if(document.getElementById('confirmRoot')?.firstChild||modal.querySelector('[data-kx-font-pick] [data-kx-font-panel]:not([hidden])'))return;
  const t=e.target;if(!(modal.contains(t)||t===document.body||t===document.documentElement))return;
  e.preventDefault();e.stopImmediatePropagation();studioBack();
 },true);
 // Each section's cards: the essentials open, the rest folded under their own heading («more»).
 function studioCards(id){
  return {modes:modesSection,colors:colorsSection,background:wallpaperGroups,layout:layoutSection,corners:cornersSection,motion:motionSection,
   tabs:tabSettings,sidebar:sidebarSettings,bookmarkbar:bookmarkBarSection,sidepanel:sidePanelSettings,
   homesearch:homeSearchAndShortcuts,home:homeCards,cards:cardLook,studio:()=>studioSection()+resetSection()}[id]();
 }
 // The cards with titles and controls only (no subtitle, note or tip; see studioDraw).
 // A card named like its page has no heading of its own (the page title names it, as on an add-on's page).
 function studioCardsBare(id,titleKey){studioDraw=true;studioTitleKey=titleKey||'';try{return studioCards(id)}finally{studioDraw=false;studioTitleKey=''}}
 // Redrawing the open window patches the nodes that changed instead of replacing the whole window: pictures, switches and
 // the scroll stay where they are, so a choice never flickers (sami, 2026-11-25). Nodes are matched by position and tag;
 // the Flow indicator placeFlow adds is not in the markup and is kept, and so is the highlight pill of the motion system (a
 // .km-hl child): counted as a row, it shifted every row onto its neighbour's node. The window's highlight hosts are marked
 // again after each patch (KinanMotion.adopt): the patch strips the marks the markup does not carry, and a node it reuses
 // for another card must not keep the old card's mark (2026-12-22: lists lost their hover glide and choice cards their
 // kept chosen look after the first pick or page change).
 function morphNode(from,to){
  for(const a of [...from.attributes])if(!to.hasAttribute(a.name))from.removeAttribute(a.name);
  for(const a of [...to.attributes])if(from.getAttribute(a.name)!==a.value)from.setAttribute(a.name,a.value);
  morphChildren(from,to);
  if(from.tagName==='INPUT'){
   if(from.type==='checkbox'||from.type==='radio')from.checked=to.hasAttribute('checked');
   else if(from!==document.activeElement)from.value=to.getAttribute('value')??'';
  }else if(from.tagName==='SELECT'){const at=[...to.options].findIndex(o=>o.hasAttribute('selected'));from.selectedIndex=Math.max(0,at)}
 }
 function morphChildren(from,to){
  const old=[...from.childNodes].filter(n=>!n.classList?.contains('kx-flow')&&!n.classList?.contains('km-hl')),next=[...to.childNodes];
  next.forEach((n,i)=>{
   const o=old[i];
   if(!o)return from.appendChild(n);
   if(o.nodeType!==n.nodeType||o.nodeName!==n.nodeName)return from.replaceChild(n,o);
   if(o.nodeType===1)morphNode(o,n);else if(o.nodeValue!==n.nodeValue)o.nodeValue=n.nodeValue;
  });
  for(const o of old.slice(next.length))o.remove();
 }
 // The list rows say what each section holds now (sami, 2026-11-25, after the appearance mockup): a line with the current
 // value, and a small picture where one helps (the wallpaper, the colour, the font, the card look).
 function studioSummary(id){
  const x=ensure(),l=x.look,home=p().home,d=home.sections,of=(a,b)=>esc(t('kxShownOf').replace('{a}',a).replace('{b}',b));
  if(id==='modes')return tr((THEME_CHOICES.find(([key])=>key===p().theme)||THEME_CHOICES[0])[1]);
  if(id==='colors')return tr('kxLookAccent_'+l.accent)+' · '+tr({none:'kxTintNone',soft:'kxTintSoft',medium:'kxTintMedium',strong:'kxTintStrong'}[l.tint]||'kxTintNone');
  if(id==='background'){const w=p().wallpaper;return tr({gradient:'kxWallGradient',color:'kxWallMute',folder:'kxWallFolder',gallery:'hxOnlineGallery',online:'hxOnlineGallery',image:'hxYourImage'}[w.mode]||'kxWallAuto')}
  if(id==='layout')return l.font==='local'&&l.fontLocal?esc(l.fontLocal):tr('kxLookFont'+(l.font==='plex'?'Plex':l.font.charAt(0).toUpperCase()+l.font.slice(1)));
  if(id==='corners')return tr({sharp:'kxLookSharp',soft:'kxLookSoft',round:'kxLookRound'}[l.radius]||'kxLookSoft')+' · '+tr({compact:'kxLookCompact',normal:'kxLookNormal',comfortable:'kxLookComfortable'}[l.density]||'kxLookNormal');
  if(id==='motion')return tr(x.reducedMotion?'kxMotionReduced':'kxMotionFull')+' · '+tr(x.showHints===false?'kxHintsOff':'kxHintsOn');
  if(id==='tabs')return tr(x.verticalTabs===true?'kxTabPositionSide':'kxTabPositionTop');
  if(id==='sidebar')return esc(t('kxIconsOnBar').replace('{n}',x.toolbarItems.filter(item=>x.toolbarSides[item]!=='pack').length));
  if(id==='bookmarkbar')return tr(x.bookmarkBarVisible?'kxStateShown':'kxStateHidden');
  if(id==='sidepanel')return tr(!x.sidebarVisible?'kxSidePanelHidden':x.sidebarAutoHide?'kxSidePanelHover':'kxSidePanelAlways');
  if(id==='snap')return tr(x.snapLayoutsHover?'kxStateOn':'kxStateOff');
  if(id==='homesearch'){const engine={google:'Google',brave:'Brave Search',duckduckgo:'DuckDuckGo',bing:'Bing',startpage:'Startpage',qwant:'Qwant'}[getBrowser().searchEngine||'google']||'Google';
   return '<bdi>'+esc(engine)+'</bdi> · '+tr(d.sites||d.apps?'kxShortcutsShown':'kxShortcutsHidden')}
  if(id==='home')return of(HOME_CARDS.filter(card=>cardShownOnHome(card[0])).length,HOME_CARDS.length);
  if(id==='cards')return tr({dark:'hbCardDark',light:'hbCardLight',solid:'hbCardSolid',solidDark:'hbCardSolidDark'}[home.cards.style]||'hbCardDark');
  if(id==='studio')return x.savedThemes.length?esc(t('kxSavedThemesCount').replace('{n}',x.savedThemes.length)):tr('kxNoThemesYet');
  return '';
 }
 function studioThumb(id){
  const l=ensure().look;
  if(id==='colors'){const c=window.KINAN_THEME.colorsOf(l);return '<span class="kx-thumb-dot" style="background:linear-gradient(135deg,'+esc(c.seed)+','+esc(c.accent)+')"></span>'}
  // The picture Home shows: its background layer, whose ::before paints the wallpaper (the element itself only when an image is set).
  if(id==='background'){const bg=document.querySelector('#homeView .background');let cs=bg?getComputedStyle(bg):null;
   if(bg&&(!cs||cs.backgroundImage==='none'))cs=getComputedStyle(bg,'::before');
   return '<span class="kx-thumb-wall" style="background-color:'+esc(cs?.backgroundColor||'transparent')+';background-image:'+esc(cs?.backgroundImage||'none').replace(/&quot;/g,"'")+'"></span>'}
  if(id==='layout')return '<span class="kx-thumb-font" aria-hidden="true">أب Aa</span>';
  if(id==='cards'){const fill={dark:'rgba(9,12,16,.6)',light:'rgba(255,255,255,.75)',solid:'var(--surface)',solidDark:'#14181c'}[p().home.cards.style]||'rgba(9,12,16,.6)';
   return '<span class="kx-thumb-cards"><i style="background:'+fill+'"></i></span>'}
  return '';
 }
 // Words each section answers to in the list search (labels drawn on its page and its pages under it).
 const STUDIO_WORDS={modes:['kxThemeTitle','kxThemeLight','kxThemeDark','kxThemeSystem','kxDarkTone'],colors:['kxColorsSuggested','kxColorTint','kxGradientsTitle','kxGradAccent','kxGradLoading','kxGradPicker','kxLookAccent_custom'],
  background:['kxHomeColor','kxWallpapers','kxWallGradient','kxWallMute','kxWallFolder','hxOnlineGallery','hxYourImage','hxDimming','wallBlur'],layout:['kxLookFont','kxFontWeight','kxIconStroke','kxAccessibilityScale','kxLookFontLocal'],
  corners:['kxLookRadius','kxLookDensity'],motion:['kxReducedMotion','kxShowHints'],
  tabs:['kxTabBehavior','kxVerticalTabs','kxTabPosition','kxTabSearchButton','kxTabHoverPreview'],sidebar:['kxIconsTitle','kxToolbarBookmarksOpen','kxIconsPack'],bookmarkbar:['kxBookmarkBarShow'],sidepanel:['kxSidePanelShow','kxSidePanelPosition'],snap:['snapLayoutsTitle'],
  homesearch:['kxSearch','kxSearchOnHome','hbShortcuts','sites','apps'],home:['hbDailyCard','weather','kxPlaceMode','knTitle','hbSportsCard','hbWallCardName','kxPrayerShort'],cards:['hbCardStyle','hbCardVeil'],
  studio:['kxStudioSaveTitle','kxStudioPacks','kxThemeImport','kxThemeExport','kxResetTitle','kxResetAppearance']};
 let studioQuery='';
 function filterStudioList(){
  const nav=document.querySelector('#customizeModal .kx-studio-nav');if(!nav)return;
  const q=normalizeSettingsSearch(studioQuery);let shown=0;
  for(const row of nav.querySelectorAll('[data-kx-custom],[data-kx-custom-switch]')){
   const words=[row.textContent,...(STUDIO_WORDS[row.dataset.kxCustom||row.dataset.kxCustomSwitch]||[]).map(k=>t(k))].map(normalizeSettingsSearch).join(' ');
   row.hidden=!!q&&!words.includes(q);if(!row.hidden)shown++;
  }
  for(const block of nav.querySelectorAll('.kx-custom-group,.kx-custom-footer'))block.hidden=!block.querySelector('[data-kx-custom]:not([hidden]),[data-kx-custom-switch]:not([hidden])');
  const empty=nav.querySelector('.kx-custom-empty');if(empty)empty.hidden=!q||shown>0;
 }
 document.addEventListener('input',e=>{if(!e.target.matches?.('#customizeModal [data-kx-studio-search]'))return;studioQuery=e.target.value;filterStudioList()});
 document.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!e.target.matches?.('#customizeModal [data-kx-studio-search]'))return;
  e.preventDefault();document.querySelector('#customizeModal .kx-studio-nav [data-kx-custom]:not([hidden])')?.click();
 });
 function drawStudio(){
  const page=CUSTOM_PAGES.find(x=>x[0]===custom)||CUSTOM_PAGES[0],current=custom;
  const item=([id,label,icon])=>{const summary=studioSummary(id),thumb=studioThumb(id);
   return '<button type="button" data-kx-custom="'+id+'" aria-current="'+(id===current?'page':'false')+'" class="'+(id===current?'selected':'')+'"'+'>'+
   '<span class="kx-custom-nav-icon">'+KinanIcons.svg(icon)+'</span><span class="kx-custom-row-text"><span>'+tr(label)+'</span>'+(summary?'<small>'+summary+'</small>':'')+'</span>'+
   (thumb?'<span class="kx-custom-thumb" aria-hidden="true">'+thumb+'</span>':'')+'</button>'};
  // Snap layouts is one choice: its switch sits in the list itself, with no page to open.
  const snapRow='<label class="kx-custom-switch-row" data-kx-custom-switch="snap"><span class="kx-custom-nav-icon">'+KinanIcons.svg('grid')+'</span><span class="kx-custom-row-text"><span>'+tr('snapLayoutsTitle')+'</span><small>'+studioSummary('snap')+'</small></span><span class="kx-toggle"><input type="checkbox" role="switch" data-kx-pref="snapLayoutsHover"'+(ensure().snapLayoutsHover?' checked':'')+' aria-label="'+tr('snapLayoutsTitle')+'"></span></label>';
  const nav=CUSTOM_GROUPS.map(([gid,label])=>'<div class="kx-custom-group" role="group" aria-labelledby="kxStudioGroup_'+gid+'"><div class="kx-custom-heading" id="kxStudioGroup_'+gid+'">'+tr(label)+'</div><div class="kx-custom-card">'+
   CUSTOM_PAGES.filter(x=>x[3]===gid).map(item).join('')+(gid==='shell'?snapRow:'')+'</div></div>').join('')+
   '<div class="kx-custom-footer" role="group" aria-label="'+tr('kxThemeStudio')+'"><div class="kx-custom-card">'+CUSTOM_PAGES.filter(x=>x[3]==='footer').map(item).join('')+'</div></div>';
  const undo=studioUndo&&studioUndo.section===custom;
  const action=SECTION_RESET[custom]?(undo?'<button type="button" class="kx-action kx-studio-reset" data-kx-studio-undo><span class="kx-action-icon" aria-hidden="true">'+(getLocale()==='en'?KinanIcons.svg('arrow-left'):KinanIcons.svg('arrow-right'))+'</span><span>'+tr('kxStudioSectionUndo')+'</span></button>':
   '<button type="button" class="kx-action kx-studio-reset" data-kx-studio-default="'+custom+'" title="'+tr('kxStudioSectionDefaultTip')+'"><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('reset')+'</span><span>'+tr('kxStudioSectionDefault')+'</span></button>'):'';
  const html='<div class="kx-customizer kx-studio" data-kx-view="'+studioView+'" data-kx-studio-page="'+custom+'">'+
   '<nav class="kx-studio-nav" aria-label="'+tr('kxCustomization')+'"><div class="kx-custom-title"><span>'+tr('kxCustomization')+'</span><button data-close-dialog type="button" class="kx-custom-close" aria-label="'+tr('close')+'">'+KinanIcons.svg('close')+'</button></div>'+
   '<label class="kx-custom-search">'+KinanIcons.svg('search')+'<input type="search" data-kx-studio-search value="'+esc(studioQuery)+'" placeholder="'+tr('kxCustomSearch')+'" aria-label="'+tr('kxCustomSearch')+'" autocomplete="off" spellcheck="false"></label>'+
   nav+'<p class="kx-custom-empty" hidden>'+tr('kxCustomNoResults')+'</p></nav>'+
   '<section class="kx-custom-content kx-studio-main"><header class="kx-studio-head"><button type="button" class="kx-studio-back" data-kx-studio-back aria-label="'+tr('back')+'">'+KinanIcons.svg('chevron-right')+'</button><h2><small class="kx-crumb">'+tr('kxCustomization')+'</small>'+tr(page[1])+'</h2>'+action+
   '<button data-close-dialog type="button" class="kx-custom-close" aria-label="'+tr('close')+'">'+KinanIcons.svg('close')+'</button></header>'+
   '<div class="kx-studio-body"><div class="kx-custom-scroll kx-studio-cards">'+studioCardsBare(custom,page[1])+'</div></div></section></div>';
  const root=studioRoot();
  if(root){morphNode(root,document.createRange().createContextualFragment(html).firstElementChild);window.KinanMotion?.adopt?.(root)}
  else showDialog(html,'kinan-customize');
  const cards=document.querySelector('#customizeModal .kx-studio-cards');
  attachHints(cards);
  // Only the cards marked collapsible fold («more»); their state is kept per card.
  foldGroups('custom-'+custom,cards,false,true);
  queueDependents();
  placeFlow(document.querySelector('#customizeModal .kx-studio-nav'),'custom');
  filterStudioList();
 }
 function openCustomize(...args){
  let which=args[0]||'modes';
  // «list» is the window's main page: the list of sections, none of them opened.
  const toList=which==='list';
  which=CUSTOM_ALIAS[which]||which;
  // A card's id means the Cards page with that card open. Moving to another page closes it.
  const card=CUSTOM_CARDS.has(which)?which:'';
  const next=card?'home':CUSTOM_PAGES.some(([id])=>id===which)?which:'modes';
  const open=!!studioRoot();
  const same=open&&custom===next;
  if(card)openCard=card;else if(!same)openCard='';
  studioView=toList||args[0]&&CUSTOM_ALIAS[args[0]]==='list'?'list':'page'; // otherwise it opens on a section (Modes by default); the back arrow reaches the list
  // Choosing an option redraws this window. Redrawing the section already shown keeps the scroll position and the
  // focused control; another section starts at its top.
  const top=same?studioScroll()?.scrollTop||0:0;
  const focus=same&&document.activeElement instanceof HTMLElement&&studioRoot().contains(document.activeElement)?Array.from(document.activeElement.attributes).find(a=>/^data-(kx|home|wall|hb)/.test(a.name)&&!/^data-kx-fold/.test(a.name)):null;
  if(!same&&studioUndo&&studioUndo.section!==next)studioUndo=null;
  if(next==='background'&&!same)void loadFolderInfo(true);
  if(!open&&localFontState==='idle'&&typeof window.queryLocalFonts==='function')setTimeout(()=>{if(localFontState==='idle')void loadLocalFonts(true)},400);
  custom=next;
  // Redrawing the open window is not opening it: no fade or scale replays, so a choice never makes it jump or flash.
  // Another section is not a redraw: its content slide and the indicator's glide play now, never 300ms later.
  if(same){document.body.classList.add('kx-theme-switching');clearTimeout(openCustomize.timer);openCustomize.timer=setTimeout(()=>document.body.classList.remove('kx-theme-switching'),300)}
  drawStudio();
  const scroll=studioScroll();
  if(scroll&&!same){scroll.scrollTop=0;flowEnter(scroll);if(card)scroll.querySelector('button.kx-home-open[aria-expanded="true"]')?.scrollIntoView({block:'start'})}
  if(scroll&&same){scroll.scrollTop=top;requestAnimationFrame(()=>{if(scroll.isConnected&&Math.abs(scroll.scrollTop-top)>1)scroll.scrollTop=top})}
  // UI audit B6: opening the window puts focus on its first control (focus-return.js); a redraw keeps the section's place.
  if(toList)(open?studioRoot().querySelector('.kx-studio-nav [aria-current="page"]'):KinanFocus.first(studioRoot().closest('.modal')||studioRoot()))?.focus({preventScroll:true});
  if(focus){const again=[...studioRoot().querySelectorAll('button,input,select,[data-kx-grad-field]')].find(el=>el.getAttribute(focus.name)===focus.value);again?.focus({preventScroll:true})}
 }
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
 // Wallpaper folder: the main process lists and scales the images; the shell keeps which one is shown and when it
 // changed (in the wallpaper preference), shows a new one at each launch or after the chosen minutes.
 let folderInfo=null,folderTimer=0,folderStarted=false;
 function loadFolderInfo(redraw){
  return Promise.resolve(api.wallpaperFolderState?.()).then(info=>{
   const changed=JSON.stringify(info||null)!==JSON.stringify(folderInfo);folderInfo=info||null;
   if(redraw&&changed&&custom==='background'&&studioRoot())openCustomize('background');
   return folderInfo;
  }).catch(()=>null);
 }
 // Only one window turns the folder wallpaper: the one holding the rotation lease (renewed at each turn, taken over
 // when its holder closed or stopped renewing). Its save reaches the other windows through the storage event
 // (app.js), which show the same image without saving again; before, every open window advanced the folder and
 // saved its whole preference copy at each turn.
 const ROTATION_KEY='kinan-wallpaper-rotation-v1',rotationId=Math.random().toString(36).slice(2);
 function leadsRotation(){
  if(getBrowser().private)return false;
  const ttl=Math.max(1,p().wallpaper.every||60)*90000+10000;let lease=null;
  try{lease=JSON.parse(localStorage.getItem(ROTATION_KEY)||'null')}catch{}
  if(lease&&lease.id!==rotationId&&lease.until>Date.now())return false;
  try{localStorage.setItem(ROTATION_KEY,JSON.stringify({id:rotationId,until:Date.now()+ttl}))}catch{}
  return true;
 }
 window.addEventListener('pagehide',()=>{try{if(JSON.parse(localStorage.getItem(ROTATION_KEY)||'null')?.id===rotationId)localStorage.removeItem(ROTATION_KEY)}catch{}});
 // Choosing another folder can leave the wallpaper preference as it was (same mode, index and time), so the other
 // windows are told apart from it: their Home card and folder wallpaper start again on the new folder.
 const FOLDER_KEY='kinan-wallpaper-folder-v1';
 function announceFolder(){if(getBrowser().private)return;try{localStorage.setItem(FOLDER_KEY,Date.now()+':'+Math.random().toString(36).slice(2))}catch{}}
 function showNewFolder(){
  wallResetFolderThumbs();void loadFolderInfo(true);
  if(p().wallpaper.mode==='folder'&&folderStarted)void showFolderImage(p().wallpaper.folderIndex,false);
 }
 // A folder chosen from the Home card (home-board.js).
 window.KINAN_WALLPAPER_FOLDER_CHANGED=()=>{leaveHomeColour();announceFolder();showNewFolder()};
 window.addEventListener('storage',event=>{
  if(event.key!==FOLDER_KEY)return;
  showNewFolder();homeBoard.wallStart();
 });
 // A corrupt or oversized picture gives nothing: the ones after it are tried (20 a turn at most; when all of those
 // fail, the turning window keeps its place at the last one, so the next turn carries on from there).
 let folderTurn=0; // a newer picture drops the answer of a search still running
 async function showFolderImage(index,persist=true){
  const turn=++folderTurn;
  try{
   let result=await api.wallpaperFolderImage?.(index),tried=index;
   if(!result?.data){
    const info=await api.wallpaperFolderState?.(),tries=Math.min(Number(info?.count)||0,20);
    while(!result?.data&&tried-index<tries-1&&turn===folderTurn&&p().wallpaper.mode==='folder')result=await api.wallpaperFolderImage?.(++tried);
   }
   if(turn!==folderTurn||p().wallpaper.mode!=='folder')return;
   if(persist){p().wallpaper.folderIndex=result?.data?result.index:tried;p().wallpaper.folderChanged=Date.now();save()}
   if(!result?.data)return;
   window.KINAN_HOME_APPEARANCE.setFolderImage(result.data);applyWallpaper();
  }catch{}
 }
 // The Home wallpaper card picks one of the folder images for KINAN itself. It never touches the Windows desktop
 // wallpaper: the whole browser background changes, here and in every other open KINAN window.
 function setFolderWallpaper(index){
  const wanted=Math.max(0,Math.trunc(Number(index)||0)),w=p().wallpaper;
  return Promise.resolve(api.wallpaperFolderImage?.(wanted)).then(result=>{
   if(!result?.data)return false;
   folderTurn++;w.mode='folder';w.folderIndex=Number(result.index)||wanted;w.folderChanged=Date.now();leaveHomeColour();
   save();folderStarted=true;
   window.KINAN_HOME_APPEARANCE.setFolderImage(result.data);applyWallpaper();
   scheduleFolder();
   if(studioRoot())redrawLook('background');
   return true;
  }).catch(()=>false);
 }
 window.KINAN_FOLDER_WALLPAPER_SET=setFolderWallpaper;
 function scheduleFolder(){
  clearInterval(folderTimer);folderTimer=0;
  const w=p().wallpaper;if(w.mode!=='folder'||!w.every)return;
  folderTimer=setInterval(()=>{if(leadsRotation())void showFolderImage(p().wallpaper.folderIndex+1)},w.every*60000);
 }
 function syncFolder(){
  const w=p().wallpaper;
  if(w.mode!=='folder'){if(folderStarted){folderStarted=false;clearInterval(folderTimer);window.KINAN_HOME_APPEARANCE.setFolderImage('')}return}
  if(folderStarted)return;
  folderStarted=true;
  // At launch: the next image when the folder changes at each launch or the interval has passed, else the same one.
  // A second window opened meanwhile shows the current image (only the rotating window advances it).
  const due=!w.every||Date.now()-w.folderChanged>=w.every*60000;
  if(due&&w.folderChanged&&leadsRotation())void showFolderImage(w.folderIndex+1);else void showFolderImage(w.folderIndex,false);
  scheduleFolder();
 }
 // Another window changed the wallpaper preference (app.js storage event): show its image, never save it again.
 window.KINAN_FOLDER_WALLPAPER_SYNC=()=>{
  if(p().wallpaper.mode!=='folder'||!folderStarted)return syncFolder();
  void showFolderImage(p().wallpaper.folderIndex,false);scheduleFolder();
 };
 // A custom color recolors the window while the picker moves; it is saved and the page redrawn when the choice is made.
 // A custom gradient recolours the window while the picker moves; it is saved (and the chips redrawn) when the choice is made.
 // The points are the whole choice: KINAN_THEME.uiColors takes the accent from the first and the buttons from all.
 // A new colour makes a generated wallpaper follow it, except under «my colour on Home»: the saved wallpaper stays as it was.
 // Since 2026-12-04 Home's theme gradient and calm colour follow a new colour by themselves (home-appearance.js): nothing to reset.
 function followPickedColour(){}
 function setCustomGradient(stops,commit){
  stops=(stops||[]).filter(x=>/^#[0-9a-f]{6}$/i.test(x)).map(x=>x.toLowerCase()).slice(0,3);if(!stops.length)return;
  const look=ensure().look,T=window.KINAN_THEME;
  look.accent='custom';
  look.customGradient=stops;look.customColor=stops[0];look.customAccent='';
  T.apply(document.body,look,document.body.classList.contains('dark'));document.body.dataset.lookAccent='custom';
  if(look.homeGradient)window.KINAN_HOME_APPEARANCE.apply(p()); // Home follows the picker while it moves
  if(!commit)return;
  followPickedColour();
  save();appearance();
  for(const chip of document.querySelectorAll('.kx-gchip[data-kx-look-accent]')){const on=chip.dataset.kxLookAccent==='custom';chip.classList.toggle('selected',on);chip.setAttribute('aria-pressed',String(on))}
  const dot=document.querySelector('.kx-gchip[data-kx-look-accent="custom"] .kx-gchip-dot');if(dot)dot.style.background=gradCss(stops);
 }
 // One application path for imports and runtime checks: validate through KINAN_THEME_PACKS, then use the same
 // setTheme/save/appearance pipeline as a hand-picked theme. Returns false instead of applying a partial document.
 function applyThemePack(pack,options={}){
  const x=ensure(),label=getLocale()==='ar'?(pack?.name?.ar||pack?.name?.en):(pack?.name?.en||pack?.name?.ar);
  const applied=window.KINAN_THEME_PACKS?.apply(pack,x.look,label);
  if(!applied){
   if(options.notify!==false)h.notify('kxThemeImportFailed');
   return false;
  }
  Object.assign(x.look,applied.look);
  // v2 packs also carry the card style.
  if(applied.cards)x.cardMode=applied.cards;
  setTheme(applied.theme);
  appearance();
  if(studioRoot())openCustomize(custom);
  else if($('settingsView')&&!$('settingsView').hidden)drawSettings();
  if(options.notify!==false)h.notify(options.format==='chrome'?'kxThemeImportedChrome':'kxThemeImported');
  return true;
 }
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
 document.addEventListener('click',async event=>{if(event.target.closest('[data-kx-download-folder]')){const ok=await api.downloadFolderChoose().catch(()=>false);if(ok)h.notify('kxSettingSaved');return}const target=event.target.closest('[data-kx-multi-remove]');if(!target)return;const origin=target.dataset.kxMultiRemove;
  const ok=await api.multiDownloadRemove(origin).catch(()=>false);if(ok){const b=getBrowser();b.multiDownloadAllowed=(b.multiDownloadAllowed||[]).filter(x=>x!==origin);const box=document.getElementById('kxMultiDownloadSites');if(box)box.outerHTML=multiDownloadSites(b)}h.notify(ok?'kxSettingSaved':'kxOperationFailed')});
 document.addEventListener('click',async event=>{const target=event.target.closest('[data-kx-vpn-select]');if(!target)return;const ok=await api.encryptedSelect('wireguard:'+target.dataset.kxVpnSelect);h.notify(ok?'kxSettingSaved':'kxVpnSelectBlocked');});
 document.addEventListener('click',async event=>{const target=event.target.closest('[data-kx-vpn-split-remove]');if(!target)return;await changeVpnSplit(target.dataset.kxVpnSplitRemove,'tunnel')});
 document.addEventListener('keydown',event=>{if(event.target?.id==='kxVpnSplitInput'&&event.key==='Enter'){event.preventDefault();void addVpnSplit()}});
 function feedErrorNotice(result){
  const error=String(result?.error||'');
  if(error==='update-feed-cancelled')return;
  h.notify(error==='update-feed-url'?'kxUpdateErrorUrl':error==='update-feed-signature'||error==='update-feed-key'?'kxUpdateErrorSignature':error==='update-feed-hash'?'kxUpdateErrorHash':'kxUpdateError');
 }
 // «Clear selected site data»: the sites open in tabs now, one row per origin, to pick from; KINAN asks once more
 // (kinanConfirm) and then clears that site only, in every account it is open with.
 function openSites(){
  const sites=new Map();
  for(const tab of getBrowser().tabs||[]){
   let origin;try{const url=new URL(tab.url);if(!/^https?:$/.test(url.protocol))continue;origin=url.origin}catch{continue}
   const site=sites.get(origin)||{origin,host:new URL(origin).host,title:tab.title||'',accounts:new Set()};
   site.accounts.add(tab.accountId||null);sites.set(origin,site);
  }
  return [...sites.values()];
 }
 function pickSiteToClear(){
  const sites=openSites();
  if(!sites.length)return h.notify('kxClearSiteNone');
  showDialog('<h2>'+tr('kxClearSitePick')+'</h2><p class="kx-note">'+tr('kxClearSiteOpenNow')+'</p><div class="tab-search-results kx-clear-site-list">'+
   sites.map(site=>'<button type="button" class="tab-search-result" data-kx-clear-site="'+esc(site.origin)+'"><strong dir="ltr">'+esc(site.host)+'</strong>'+
    (site.title?'<small>'+esc(site.title)+'</small>':'')+'</button>').join('')+'</div>','kinan-clear-site');
 }
 async function clearPickedSite(origin){
  const site=openSites().find(item=>item.origin===origin);closeDialog();
  if(!site)return h.notify('kxOperationFailed');
  if(!await kinanConfirm(t('kxClearSiteAsk'),{confirmLabel:'kxConfirmClear',detail:site.host}))return;
  try{
   let ok=true;for(const account of site.accounts)ok=await api.clearSiteData(site.origin,null,account)&&ok;
   h.notify(ok?'siteDataCleared':'kxOperationFailed');if(ok)loadPrivacySummary();
  }catch{h.notify('kxOperationFailed')}
 }
 document.addEventListener('click',event=>{const row=event.target.closest('[data-kx-clear-site]');if(row)void clearPickedSite(row.dataset.kxClearSite)});
 // Default browser. Windows 10/11 let no program make itself the default (the choice is signed), so KINAN reads the
 // https UserChoice (default-browser.js), asks with kinanConfirm, opens Windows' default apps page, and tells the
 // user what happened once Windows Settings has been used. A first-run bar offers the same. The bar goes away only on
 // «Dismiss» (remembered, and every open window drops it through the storage event) or once KINAN is confirmed default.
 let defaultState=null,defaultWatch=0,defaultFocus=null;
 const DEFAULT_BAR_DISMISSED='kinan-default-bar-dismissed-v1';
 const defaultRow=()=>defaultState?.isDefault?
  '<div class="kx-folder-row kx-default-row kx-default-on"><span><span class="kx-action-icon" aria-hidden="true">'+KinanIcons.svg('check-circle')+'</span>'+tr('kxDefaultIsKinan')+'</span></div>':
  '<div class="kx-folder-row kx-default-row"><span>'+tr(defaultState&&!defaultState.supported?'kxDefaultNotWindows':'kxDefaultNotKinan')+'</span>'+
  '<button type="button" class="primary" data-kx-action="default-apps">'+tr('kxDefaultSet')+'</button></div>';
 async function loadDefaultState(){
  try{defaultState=await api.defaultBrowserState()}catch{defaultState=null}
  const box=$('kxDefaultStatus');if(box)box.innerHTML=defaultRow();
  if(defaultState?.isDefault)$('defaultBrowserBar')?.remove();
  return defaultState;
 }
 async function askDefaultBrowser(){
  if(!await kinanConfirm(t('kxDefaultAsk'),{confirmLabel:'kxDefaultOpenSettings',detail:t('kxDefaultAskDetail'),danger:false,dismissOnShade:false}))return;
  let opened=false;try{opened=await api.systemDefaultApps()}catch{}
  if(!opened)return h.notify('kxDefaultNotWindows');
  h.notify('kxDefaultOpened');
  // Back from Windows Settings: KINAN became the default (checked every 2 s for 3 minutes), or the window got
  // focus again without it.
  clearInterval(defaultWatch);if(defaultFocus)removeEventListener('focus',defaultFocus);
  const started=Date.now();let away=false,done=false;
  const stop=()=>{done=true;clearInterval(defaultWatch);removeEventListener('focus',defaultFocus)};
  const finish=async focused=>{if(done)return;const state=await loadDefaultState();if(done)return;
   if(state?.isDefault){stop();h.notify('kxDefaultNowDefault');return}
   if(focused||Date.now()-started>180000){stop();h.notify('kxDefaultUnchanged')}};
  defaultFocus=()=>{if(away)void finish(true)};
  addEventListener('blur',()=>{away=true},{once:true});addEventListener('focus',defaultFocus);
  defaultWatch=setInterval(()=>void finish(false),2000);
 }
 async function defaultBar(force){
  if(getBrowser().private||$('defaultBrowserBar')||$('organizeBookmarksBar')||window.KINAN_SETUP?.isOpen?.())return;
  try{if(!force&&localStorage.getItem(DEFAULT_BAR_DISMISSED))return}catch{}
  const state=force?{supported:true,isDefault:false}:await loadDefaultState();
  if(!state?.supported||state.isDefault)return;
  const bar=document.createElement('div');bar.id='defaultBrowserBar';bar.className='kx-default-bar';bar.setAttribute('role','region');bar.dataset.i18nAria='kxDefaultBarText';bar.setAttribute('aria-label',t('kxDefaultBarText'));
  bar.innerHTML='<span class="kx-default-bar-icon" aria-hidden="true">'+KinanIcons.svg('check-circle')+'</span><span class="kx-default-bar-text" data-i18n="kxDefaultBarText">'+tr('kxDefaultBarText')+'</span>'+
   '<span class="modalactions"><button type="button" class="primary" data-kx-default-bar="set" data-i18n="kxDefaultSet">'+tr('kxDefaultSet')+'</button>'+
   '<button type="button" data-kx-default-bar="dismiss" data-i18n="kxDefaultBarDismiss">'+tr('kxDefaultBarDismiss')+'</button></span>';
  if($('defaultBrowserBar')||$('organizeBookmarksBar'))return;
  $('bookmarkBar')?.after(bar);
 }
 // Bookmark import from the other browsers on this computer (electron/browser-import.js), opened from the Bookmarks
 // page. The picker is a kinanConfirm with choices.
 const BROWSER_KEY={chrome:'browserChrome',edge:'browserEdge',brave:'browserBrave',vivaldi:'browserVivaldi',opera:'browserOpera',operaGx:'browserOperaGx',chromium:'browserChromium',firefox:'browserFirefox'};
 const browserName=id=>t(BROWSER_KEY[id]||'browserChromium');
 // Placeholders are Latin in English and Arabic in Arabic ({n} / {العدد}), like the other counted strings.
 const AR_NAME={n:'العدد',browsers:'المتصفحات',browser:'المتصفح'};
 const fill=(key,values)=>Object.entries(values).reduce((text,[k,v])=>text.split('{'+k+'}').join(String(v)).split('{'+(AR_NAME[k]||k)+'}').join(String(v)),t(key));
 const profileName=name=>{const m=String(name||'').match(/^(?:Person|Profile|Default)\s*(\d*)$/i);return m?(m[1]?fill('importProfileN',{n:m[1]}):''):String(name||'')};
 let importSources=null;
 async function loadImportSources(){try{importSources=await api.browserImportSources()}catch{importSources=[]}return importSources||[]}
 async function openImport(){
  const sources=importSources&&importSources.length?importSources:await loadImportSources();
  if(!sources.length){h.notify('importNone');const r=await api.bookmarkImport().catch(()=>({status:'failed'}));return importFileResult(r)}
  const choices=sources.map((s,i)=>({id:s.id,label:browserName(s.browser),detail:profileName(s.profile),meta:fill('importCount',{n:s.count}),icon:s.icon||'globe',checked:i===0||sources.length<=3}));
  const answer=await kinanConfirm(t('importPickTitle'),{detail:t('importPickDetail'),danger:false,choices,choicesLabel:t('importPickTitle'),
   confirmLabel:'importBarAction',extraLabel:'importPickFile',dismissOnShade:true});
  if(!answer)return false;
  if(answer.action==='extra'){const r=await api.bookmarkImport().catch(()=>({status:'failed'}));return importFileResult(r)}
  const folders={};for(const s of sources)if(answer.choices.includes(s.id))folders[s.id]=fill('importFolder',{browser:browserName(s.browser)+(profileName(s.profile)?' · '+profileName(s.profile):'')});
  let result;try{result=await api.browserImportRun(answer.choices,folders)}catch{result={status:'failed'}}
  if(result?.status!=='imported'){h.notify('bookmarkImportFailed');return false}
  h.notify(result.added?fill('importDone',{n:result.added}):'importNothingNew');
  if(result.added)organizeBar();else void defaultBar();
  return true;
 }
 function importFileResult(r){
  if(['saved','imported'].includes(r?.status)){h.notify('bookmarkImported');organizeBar();return true}
  if(!['canceled','cancelled'].includes(r?.status))h.notify('bookmarkImportFailed');return false;
 }
 // Right after an import: one bar offering to tidy the new bookmarks. «Yes» opens the Bookmarks page; either answer
 // closes it and lets the default-browser bar take its turn.
 function organizeBar(){
  if(getBrowser().private||$('organizeBookmarksBar'))return;
  $('defaultBrowserBar')?.remove();
  const bar=document.createElement('div');bar.id='organizeBookmarksBar';bar.className='kx-default-bar kx-organize-bar';bar.setAttribute('role','region');bar.setAttribute('aria-label',t('importOrganizeText'));
  bar.innerHTML='<span class="kx-default-bar-icon kx-default-bar-emoji" aria-hidden="true">🗂️</span><span class="kx-default-bar-text">'+tr('importOrganizeText')+'</span>'+
   '<span class="modalactions"><button type="button" class="primary" data-kx-organize-bar="yes">'+tr('importOrganizeYes')+'</button>'+
   '<button type="button" data-kx-organize-bar="dismiss">'+tr('kxDefaultBarDismiss')+'</button></span>';
  $('bookmarkBar')?.after(bar);
 }
 document.addEventListener('click',event=>{const button=event.target.closest('[data-kx-organize-bar]');if(!button)return;
  $('organizeBookmarksBar')?.remove();
  if(button.dataset.kxOrganizeBar==='yes')h.openBookmarks?.();
  void defaultBar()});
 document.addEventListener('click',event=>{const button=event.target.closest('[data-kx-default-bar]');if(!button)return;
  if(button.dataset.kxDefaultBar==='set'){void askDefaultBrowser();return}
  try{localStorage.setItem(DEFAULT_BAR_DISMISSED,'1')}catch{}
  $('defaultBrowserBar')?.remove();h.notify('kxDefaultBarDismissed')});
 addEventListener('storage',event=>{if(event.key===DEFAULT_BAR_DISMISSED&&event.newValue)$('defaultBrowserBar')?.remove()});
 function smallAction(name,el){
  if(name==='setup-start')return window.KINAN_SETUP?.open({replay:true});
  if(name.startsWith('legal-')){legalPage=['privacy','terms','licenses'].includes(name.slice(6))?name.slice(6):'privacy';section='legal';return drawSettings()}
  if(name==='shortcuts-reset')return setShortcut('reset','');
  if(name==='refresh-app-icons')return api.appIconRefresh().then(()=>{h.refreshBrowser();h.notify('kxSettingSaved')}).catch(()=>h.notify('kxOperationFailed'));
  if(name==='league-customize')return window.leagueCustomizeOpen?.();
  if(name==='vpn-refresh')return loadVpn();
  if(name==='dns-test')return testDns();
  if(name==='browser-vpn-use')return changeBrowserVpn('use');
  if(name==='browser-vpn-toggle')return changeBrowserVpn('toggle');
  if(name==='browser-vpn-reset')return changeBrowserVpn('reset');
  if(name==='vpn-split-add')return addVpnSplit();
  if(name==='kinan-vpn-free-config')return api.kinanVpnFreeConfig().catch(()=>h.notify('kxOperationFailed'));
  if(name==='encrypted-warp')return api.encryptedSelect('warp').then(ok=>{if(!ok)h.notify('kxVpnSelectBlocked');else h.notify('kxSettingSaved')});
  if(name==='kinan-vpn-refresh')return loadKinanVpn();
  if(name==='kinan-vpn-import')return api.kinanVpnImport().then(result=>{if(result?.ok){h.notify('kxKinanVpnImported');loadKinanVpn()}else if(result?.error!=='cancelled')h.notify(result?.error==='protection'?'kxKinanVpnProtectionUnavailable':'kxKinanVpnImportFailed')}).catch(()=>h.notify('kxKinanVpnImportFailed'));
  if(name==='warp-refresh')return loadWarp();
  if(name==='warp-connect')return changeWarp('connect');
  if(name==='warp-disconnect')return changeWarp('disconnect');
  if(name==='warp-download')return api.warpOpenDownload().catch(()=>h.notify('kxWarpFailure'));
  if(name==='warp-open')return api.warpOpenClient().then(ok=>{
    if(!ok)h.notify('kxWarpFailure');
  }).catch(()=>h.notify('kxWarpFailure'));
  if(name==='refresh-metrics')return Promise.resolve(loadSystemInfo()).then(()=>h.notify('noticeRefreshed'));
  if(name==='update-feed-check')return api.updateFeedCheck({userInitiated:true}).then(r=>{if(!r?.ok&&r?.error!=='update-feed-older')feedErrorNotice(r);return loadUpdateInfo()}).catch(()=>h.notify('kxUpdateError'));
  // Starting the download opens the update window (ui/app-boot.js openUpdateDialog), which follows it to the end.
  if(name==='update-feed-show'){if(typeof openUpdateDialog==='function')openUpdateDialog();return}
  if(name==='update-feed-download'){if(typeof openUpdateDialog==='function')openUpdateDialog()}
  if(name==='update-feed-download')return api.updateFeedDownload({userInitiated:true}).then(r=>{if(!r?.ok)feedErrorNotice(r);return loadUpdateInfo()}).catch(()=>h.notify('kxUpdateError'));
  if(name==='update-feed-cancel')return api.updateFeedCancel({userInitiated:true}).then(loadUpdateInfo).catch(()=>h.notify('kxUpdateError'));
  if(name==='update-feed-install')return api.updateFeedInstall({userInitiated:true}).then(r=>{if(!r?.ok)feedErrorNotice(r);return loadUpdateInfo()}).catch(()=>h.notify('kxUpdateError'));
  if(name==='feedback-email')return api.feedbackEmail().then(r=>{if(!r?.ok)h.notify('feedbackFailed')}).catch(()=>h.notify('feedbackFailed'));
  if(name==='network-diagnostics')return runNetworkDiagnostics(el);
  if(name==='diagnostics-export')return api.diagnosticsExport().then(r=>h.notify(r?.status==='saved'?'diagnosticsSaved':r?.status==='cancelled'?'diagnosticsCancelled':'diagnosticsFailed')).catch(()=>h.notify('diagnosticsFailed'));
  if(name==='default-apps')return askDefaultBrowser();
  if(name==='reset-browser')return api.browserSettingsReset().then(ok=>{
   h.notify(ok?'kxResetDone':'kxResetCanceled');
   if(ok){h.refreshBrowser();drawSettings()}
  }).catch(()=>h.notify('kxOperationFailed'));
  // Site styles «مظهر الموقع» (feat/site-styles): the rules live in the shell store, the UI module owns the list and the files.
  if(name==='site-styles-export')return window.KinanSiteStyles?.exportFile();
  if(name==='site-styles-import')return window.KinanSiteStyles?.importFile();
  if(name==='site-styles-delete-all')return window.KinanSiteStyles?.deleteAll();
  if(name==='vpn-open-settings')return api.vpnOpenSettings().catch(()=>{});
  if(name==='ext-adv-video'||name==='ext-adv-adblock'){extAdvanced=name.slice(8);return drawSettings()}
  if(name==='ext-adv-back'){extAdvanced=null;return drawSettings()}
  if(name==='vault-add'){showDialog(vaultForm(),'vault-editor');setTimeout(refreshVaultFields,0);return}
  if(name==='vault-import-passwords')return api.vaultImportPasswords().then(result=>{h.notify(result?.status==='imported'?'vaultImported':result?.status==='canceled'?'vaultImportCanceled':'vaultImportFailed');if(result?.status==='imported'){h.refreshBrowser();drawSettings()}}).catch(()=>h.notify('vaultImportFailed'));
  if(name==='backup-export')return api.backupExport().then(r=>{if(r?.status==='saved')h.notify('backupSaved');else if(r?.status!=='cancelled')h.notify('kxOperationFailed')}).catch(()=>h.notify('kxOperationFailed'));
  if(name==='backup-import')return api.backupImport().then(r=>{
   if(r?.status==='restored'){h.notify('backupRestored');h.refreshBrowser()}
   else if(r?.status==='nothing')h.notify('backupNothing');
   else if(r?.status==='invalid')h.notify('backupInvalid');
   else if(r?.status!=='cancelled')h.notify('kxOperationFailed');
  }).catch(()=>h.notify('kxOperationFailed'));
  if(name==='clear-site-data-current')return pickSiteToClear();
  if(name==='clear-site-data-all'){
   return kinanConfirm(t('allSiteDataAsk'),{confirmLabel:'kxConfirmClear'}).then(ok=>ok&&api.clearAllSiteData().then(ok=>{h.notify(ok?'allSiteDataCleared':'kxOperationFailed');if(ok)loadPrivacySummary()}).catch(()=>h.notify('kxOperationFailed')));
  }
  if(name==='adblock-refresh')return refreshAdBlock();
  if(name==='customize')return openCustomize();
  if(name==='customize-tabs')return openCustomize('tabs');if(name==='customize-motion')return openCustomize('motion');
  if(name==='tabs-top'||name==='tabs-side'){
   const on=name==='tabs-side';ensure().verticalTabs=on;save();appearance();refresh();h.refreshBrowser();
   // In place, so the page keeps its scroll: the two choices and the vertical list's options under them.
   for(const b of document.querySelectorAll('[data-kx-action="tabs-top"],[data-kx-action="tabs-side"]')){const picked=b.dataset.kxAction===name;b.classList.toggle('selected',picked);b.setAttribute('aria-checked',String(picked))}
   for(const wrap of document.querySelectorAll('[data-kx-depends="tabPosition"]')){wrap.classList.toggle('kx-dep-off',!on);wrap.inert=!on;wrap.toggleAttribute('aria-hidden',!on)}
   return;
  }
  if(name==='price-watch-icons')return openCustomize('sidebar');
  if(name==='open-shortcuts')return openSettings('shortcuts');
  if(name==='open-accessibility'){closeDialog();return openSettings('accessibility')}
  if(name==='choose-wallpaper')return $('wallInput').click();
  // Appearance only: bookmarks, tasks, the vault, sessions and a chosen wallpaper image stay.
  // Theme studio actions: the native dialog lives in the main process; validation and application stay in the
  // renderer's normal theme pipeline. A canceled or invalid file leaves the current look untouched.
  if(name==='theme-import'){
   if(typeof api.themeImport!=='function'){h.notify('kxThemeImportFailed');return}
   return api.themeImport().then(result=>{
    if(result?.status==='imported')applyThemePack(result.pack,{format:result.format});
    else h.notify(result?.status==='canceled'?'kxThemeImportCanceled':'kxThemeImportFailed');
   }).catch(()=>h.notify('kxThemeImportFailed'));
  }
  if(name==='theme-export'){
   if(typeof api.themeExport!=='function'){h.notify('kxThemeExportFailed');return}
   const x=ensure(),nameAr=window.KINAN_I18N.t('ar','kxThemeExportName'),nameEn=window.KINAN_I18N.t('en','kxThemeExportName');
   const pack=window.KINAN_THEME_PACKS?.fromState({theme:p().theme,look:x.look,cards:x.cardMode,wallpaper:p().wallpaper,
    name:{ar:x.look.themeName||nameAr,en:x.look.themeName||nameEn}});
   if(!pack){h.notify('kxThemeExportFailed');return}
   return api.themeExport(pack).then(result=>{
    h.notify(result?.status==='saved'?'kxThemeExportSaved':result?.status==='canceled'?'kxThemeExportCanceled':'kxThemeExportFailed');
   }).catch(()=>h.notify('kxThemeExportFailed'));
  }
  if(name==='reset-appearance-ask'){
   // The first press arms the button; a second press within five seconds resets.
   if(el?.dataset.kxArmed!=='1'){el.dataset.kxArmed='1';const label=el.querySelector('span:last-child'),before=label?.textContent;if(label)label.textContent=t('kxResetAppearanceConfirm');
    setTimeout(()=>{if(el.isConnected&&el.dataset.kxArmed==='1'){delete el.dataset.kxArmed;if(label)label.textContent=before}},5000);return}
   name='reset-appearance';
  }
  if(name==='theme-save'){
   if(getBrowser().private){h.notify('kxStudioPrivate');return}
   const field=$('kxStudioName'),label=window.KINAN_THEME.cleanLabel(field?.value);
   if(!label){h.notify('kxStudioNameMissing');field?.focus();return}
   const x=ensure();
   if(x.savedThemes.length>=SAVED_THEMES_MAX){h.notify('kxStudioFull');return}
   const item=savedThemeOf({id:'t'+Date.now().toString(36),name:label,theme:p().theme,look:x.look,cardMode:x.cardMode,wallpaper:p().wallpaper});
   x.savedThemes=[...x.savedThemes,item];save();redrawLook('studio');h.notify('kxStudioSaved');return;
  }
  if(name==='studio-apply'||name==='studio-delete'){
   const x=ensure(),item=x.savedThemes.find(entry=>entry.id===el?.dataset.kxStudio);if(!item)return;
   if(name==='studio-delete'){
    if(getBrowser().private){h.notify('kxStudioPrivate');return}
    x.savedThemes=x.savedThemes.filter(entry=>entry!==item);save();redrawLook('studio');h.notify('kxStudioDeleted');return;
   }
   x.look=window.KINAN_THEME.normalizeLook(item.look);x.cardMode=item.cardMode;
   Object.assign(p().wallpaper,item.wallpaper);setTheme(item.theme);save();appearance();refresh();redrawLook('studio');h.notify('kxStudioApplied');return;
  }
  if(name==='reset-appearance'){
   const x=ensure();x.look=window.KINAN_THEME.normalizeLook({});x.cardMode='solid';
   p().wallpaper=window.KINAN_HOME_APPEARANCE.normalize({});p().home.cards=window.KINAN_HOME.defaultCards();
   setTheme('soft');appearance();refresh();redrawLook(custom);h.notify('kxResetAppearanceDone');return;
  }
  if(name==='wallpaper-folder-choose')return Promise.resolve(api.wallpaperFolderChoose?.()).then(info=>{
   wallResetFolderThumbs();folderInfo=info||folderInfo;if(info?.chosen){p().wallpaper.mode='folder';p().wallpaper.folderIndex=0;p().wallpaper.folderChanged=0;leaveHomeColour();save();folderStarted=false;appearance();homeBoard.wallStart();announceFolder();h.notify('kxSettingSaved')}redrawLook(custom);
  }).catch(()=>h.notify('kxOperationFailed'));
  if(name==='wall-gallery')return showGalleryCard();
  if(name==='wallpaper-folder-next')return showFolderImage(p().wallpaper.folderIndex+1).then(scheduleFolder);
  if(name==='wallpaper-folder-clear')return Promise.resolve(api.wallpaperFolderClear?.()).then(()=>{
   wallResetFolderThumbs();folderInfo=null;p().wallpaper.mode='gradient';save();announceFolder();appearance();redrawLook(custom);void loadFolderInfo(true);h.notify('wallRemoved');
  }).catch(()=>h.notify('kxOperationFailed'));
  if(name==='remove-wallpaper'){
   try{localStorage.removeItem('kinan-wallpaper-v1')}catch{}
   window.KINAN_HOME_APPEARANCE.setImage('');p().wallpaper.mode='gradient';save();appearance();redrawLook(custom);return;
  }
  if(name==='add-app'){closeDialog();return api.addApp().then(()=>h.refreshBrowser()).catch(()=>h.notify('kxOperationFailed')).finally(()=>openCustomize('shortcuts'))} // back to Customize (Windows feedback bug 7)
  if(name==='bookmarks'){closeDialog();return h.openBookmarks()}
  if(name==='downloads')return h.openDownloads();
  if(name==='privacy')return h.openLegacyPrivacy();
  if(['clear-history','clear-cache','clear-cookies','clear-all'].includes(name))return h.legacyAction(name);
  if(name==='find-clear'){api.pageFind('');closeDialog()}
 }
 // WAI-ARIA vertical tabs: focus travels with arrow keys in both RTL and LTR.
 document.addEventListener('keydown',e=>{
  const capture=e.target?.dataset?.shortcutCapture;
  if(capture){
   if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(e.key==='Escape'){e.target.blur();return}
   if(['Control','Shift','Alt','Meta'].includes(e.key))return;
   const key=window.KINAN_SHORTCUTS.fromEvent(e);
   if(!key){if($('shortcutStatus'))$('shortcutStatus').textContent=t('shortcutReserved');return}
   void setShortcut(capture,key);return;
  }
  if(e.target?.id==='kxSettingsFilter'){
   if(e.key==='Enter'){
    const first=$('kxSettingsNav')?.querySelector('[role="tab"]:not([hidden])');
    if(first){
     e.preventDefault();section=first.dataset.kxSection;drawSettings();
     $('kx-tab-'+section)?.focus({preventScroll:true});
    }
   }else if(e.key==='Escape'&&e.target.value){
    e.preventDefault();e.target.value='';filterSettingsNav('');
   }
   return;
  }
  const selected=e.target instanceof Element?e.target.closest('#kxSettingsNav [role="tab"]'):null;
  if(!selected||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  const visible=nav.filter(([id])=>!$('kx-tab-'+id)?.hidden);
  if(!visible.length)return;
  const current=visible.findIndex(([id])=>id===selected.dataset.kxSection);
  const next=e.key==='Home'?0:e.key==='End'?visible.length-1:
   (current+(e.key==='ArrowDown'?1:-1)+visible.length)%visible.length;
  section=visible[next][0];drawSettings();$('kx-tab-'+section)?.focus();
 },true);
 document.addEventListener('click',e=>{
  const legalLink=e.target.closest('.legal-document a');if(legalLink){e.preventDefault();e.stopImmediatePropagation();api.newTab(legalLink.href);return}
  const navToggle=e.target.closest('[data-kx-nav-toggle]');
  if(navToggle){e.preventDefault();e.stopPropagation();advancedNavOpen=!advancedNavOpen;filterSettingsNav($('kxSettingsFilter')?.value||'');
   navToggle.setAttribute('aria-expanded',String(advancedNavOpen));if(advancedNavOpen)revealAdvancedNav(navToggle.closest('#kxSettingsNav')||$('kxSettingsNav'),navToggle);return}
  const reset=e.target.closest('[data-shortcut-reset]'),clear=e.target.closest('[data-shortcut-clear]');
  if(reset||clear){e.preventDefault();e.stopImmediatePropagation();const id=(reset||clear).dataset[reset?'shortcutReset':'shortcutClear'];void setShortcut(id,reset?window.KINAN_SHORTCUTS.defaults()[id]:'');return}
  const x=e.target.closest('[data-kx-section],[data-kx-custom],[data-kx-menu],[data-kx-sidebar],'+
   'button[data-home-tone],[data-kx-look-accent],[data-kx-look-tint],[data-kx-look-font],[data-kx-look-font-weight],[data-kx-look-icon-stroke],[data-kx-look-density],[data-kx-look-radius],[data-kx-look-dark-tone],[data-kx-wall-mode],[data-home-engine],[data-home-remove-app],[data-wall-image],[data-kx-zoom],[data-kx-theme],button[data-kx-card],[data-kx-lang],[data-kx-clock],[data-kx-date],[data-kx-action],button[data-kx-vpn],button[data-kx-kinan-vpn],button[data-kx-video-channel-remove],button[data-kx-video-remove-local],button[data-kx-video-action],button[data-kx-toolbar-move],button[data-kx-toolbar-side],button[data-kx-screenshot-folder]');
  const removeExcluded=e.target.closest('[data-kx-adblock-site]');
  if(removeExcluded){api.adblockAllowedRemove(removeExcluded.dataset.kxAdblockSite).then(ok=>{h.notify(ok?'blockReportSiteOnNotice':'kxOperationFailed');void loadAdBlock()}).catch(()=>h.notify('kxOperationFailed'));return}
  const vaultSecret=e.target.closest('[data-vault-reveal],[data-vault-copy]');
  if(vaultSecret){e.preventDefault();void vaultPasswordAction(vaultSecret);return}
  const editVault=e.target.closest('[data-vault-edit]');
  if(editVault){hideVaultPasswords();const seed=vaultCache.find(x=>x.id===editVault.dataset.vaultEdit);if(seed){showDialog(vaultForm(seed),'vault-editor');setTimeout(refreshVaultFields,0)}return}
  if(e.target.closest('[data-kx-vault-dupes]')){void loadDupes();return}
  const dupe=e.target.closest('[data-kx-dupe-keep],[data-kx-dupe-all]');
  if(dupe){cleanDupes(dupe.dataset.kxDupeKeep||'');return}
  const groupToggle=e.target.closest('[data-vault-toggle-group]');
  if(groupToggle){const key=groupToggle.dataset.vaultToggleGroup;if(vaultOpenGroups.has(key))vaultOpenGroups.delete(key);else vaultOpenGroups.add(key);drawVault();return}
  const removeVault=e.target.closest('[data-vault-remove]');
  if(removeVault){vaultConfirm=removeVault.dataset.vaultRemove;drawVault();$('kxVaultList')?.querySelector('[data-vault-remove-yes]')?.focus();return}
  if(e.target.closest('[data-vault-remove-no]')){vaultConfirm='';drawVault();return}
  const removeYes=e.target.closest('[data-vault-remove-yes]');
  if(removeYes){
   const id=removeYes.dataset.vaultRemoveYes;removeYes.disabled=true;
   api.vaultRemove(id).then(ok=>{
    vaultConfirm='';h.notify(ok?'vaultRemoved':'kxOperationFailed');
    // Removed in place: the list, its open sites and the search stay as they were.
    if(ok){vaultCache=vaultCache.filter(x=>x.id!==id);drawVault();h.refreshBrowser();if($('kxVaultDupes')&&!$('kxVaultDupes').hidden)void loadDupes()}else drawVault();
   }).catch(()=>{vaultConfirm='';drawVault();h.notify('kxOperationFailed')});return}
  if(!x)return;
  e.preventDefault();e.stopPropagation();
  if(x.dataset.homeEngine){
   api.browserPreference('searchEngine',x.dataset.homeEngine).then(ok=>{if(ok){getBrowser().searchEngine=x.dataset.homeEngine;h.refreshBrowser();
    // The home page's engine mark is drawn by render(), not by a state update, so it only changed on the next
    // page draw. Draw it now, so the choice shows the moment it is made.
    render();
    if(x.closest('#settingsView'))drawSettings();else redrawLook('search')}else h.notify('kxOperationFailed')}).catch(()=>h.notify('kxOperationFailed'));
  }
  else if(x.dataset.homeRemoveApp){api.removeApp(x.dataset.homeRemoveApp).then(()=>{h.refreshBrowser();getBrowser().apps=getBrowser().apps.filter(a=>a.id!==x.dataset.homeRemoveApp);render();redrawLook('shortcuts')}).catch(()=>h.notify('kxOperationFailed'))}
  else if(x.dataset.kxWallMode){
   p().wallpaper.mode=x.dataset.kxWallMode;if(x.dataset.kxWallMode==='folder')wallBrowse='folder';leaveHomeColour();save();appearance();redrawLook(custom);
   if(x.dataset.kxWallMode==='folder')void loadFolderInfo(true).then(info=>{if(info&&!info.chosen)smallAction('wallpaper-folder-choose')});
  }
  else if(x.hasAttribute('data-wall-image')){p().wallpaper.mode='image';leaveHomeColour();save();appearance();redrawLook(custom)}
  else if(x.dataset.kxVideoChannelRemove){void updateVideoSettings({includeChannel:x.dataset.kxVideoChannelRemove})}
  else if(x.dataset.kxVideoRemoveLocal!==undefined&&videoCurrent?.videoId){void updateVideoSettings({removeLocal:{videoId:videoCurrent.videoId,index:Number(x.dataset.kxVideoRemoveLocal)}})}
  else if(x.dataset.kxVideoAction){const action=x.dataset.kxVideoAction;if(action==='reset'){void kinanConfirm(t('videoSkipReset')+(getLocale()==='ar'?'؟':'?'),{confirmLabel:'kxConfirmReset'}).then(ok=>{if(ok)void updateVideoSettings({reset:true})});return}void updateVideoSettings({[action]:true})}
  else if(x.hasAttribute('data-kx-screenshot-folder')){void api.captureFolderOpen?.()}
  else if(x.dataset.kxVpn){const [action,index]=x.dataset.kxVpn.split(':');changeVpn(action,Number(index))}
  else if(x.dataset.kxKinanVpn){const [action,id]=x.dataset.kxKinanVpn.split(':');changeKinanVpn(action,id)}
  else if(x.dataset.kxSection){section=x.dataset.kxSection;extAdvanced=null;drawSettings()}
  else if(x.dataset.kxCustom)openCustomize(x.dataset.kxCustom,'parent');
  else if(x.dataset.kxMenu)action(x.dataset.kxMenu);
  else if(x.dataset.kxSidebar){
   // «اللوح المكاني»: the same toggle as #canvasToolbar and the canvas command. Any other button leaves the canvas first.
   if(x.dataset.kxSidebar==='canvas')return void window.KinanCanvas?.toggle();
   if(document.body.classList.contains('kinan-canvas-open'))window.KinanCanvas?.toggle();
   if(x.dataset.kxSidebar==='home')api.home();else action(x.dataset.kxSidebar)}
  else if(x.dataset.kxToolbarSide){
   const cfg=ensure(),id=x.dataset.kxToolbarSide;
   cfg.toolbarSides[id]={nav:'menu',menu:'pack',pack:'nav'}[cfg.toolbarSides[id]]||'nav';save();h.refreshBrowser();openCustomize('sidebar');
  }
  else if(x.dataset.kxToolbarMove){
   const [id,delta]=x.dataset.kxToolbarMove.split(':'),cfg=ensure(),list=cfg.toolbarItems;
   const mates=list.filter(item=>cfg.toolbarSides[item]===cfg.toolbarSides[id]),at=mates.indexOf(id),neighbor=mates[at+Number(delta)];
   if(at>=0&&neighbor){const a=list.indexOf(id),b=list.indexOf(neighbor);[list[a],list[b]]=[list[b],list[a]];save();h.refreshBrowser();openCustomize('sidebar')}
  }  else if(x.dataset.kxZoom){
   // The next Chrome level (25%–500%, electron/browser-zoom.js), as Ctrl + / − and the zoom bubble.
   api.pageZoomStep(Number(x.dataset.kxZoom)<0?-1:1).then(ok=>{
    if(Number.isFinite(ok))zoom=ok;if($('kxZoomOutput'))$('kxZoomOutput').textContent=Math.round(zoom*100)+'%';
   }).catch(()=>{});
  }else if(x.dataset.kxLookFont==='local'){
   const picker=document.querySelector('[data-kx-font-pick]');
   if(picker)openFontPicker(picker);
   else{localFontPicking=true;fontOpen=true;redrawLook(custom);void loadLocalFonts();requestAnimationFrame(()=>document.querySelector('[data-kx-font-search]')?.focus())}
  }else if(Object.keys(x.dataset).some(k=>/^kxLook(Accent|Tint|Font|FontWeight|IconStroke|Density|Radius|DarkTone)$/.test(k))){
   const key=Object.keys(x.dataset).find(k=>/^kxLook(Accent|Tint|Font|FontWeight|IconStroke|Density|Radius|DarkTone)$/.test(k)),name=key.slice(6,7).toLowerCase()+key.slice(7);
   if(name==='font')localFontPicking=false;
   // Home's theme gradient and calm colour follow the colour you pick by themselves.
   if(LOOK[name]?.[0].includes(x.dataset[key])){ensure().look[name]=x.dataset[key];save();appearance();redrawLook(custom)}
  }else if(x.dataset.kxTheme){setTheme(x.dataset.kxTheme);refresh();redrawLook(custom)}
  else if(x.dataset.kxCard){ensure().cardMode=x.dataset.kxCard;save();refresh();redrawLook('home')}
  else if(x.dataset.kxLang){setLanguage(x.dataset.kxLang);refresh()}
  else if(x.dataset.kxAction)smallAction(x.dataset.kxAction,x);
 },true);
 // The gradient picker: press a dot to select it and drag it to move it (the main one moves its harmony with it); a press
 // alone moves nothing. The remove button, Delete or a right-click removes a dot; arrows move the selected dot (left/right the
 // hue, up/down the saturation) and the colour is saved once the presses stop; + and - add or remove a dot.
 function fieldPoint(field,ev){const r=field.getBoundingClientRect(),x=(ev.clientX-r.left)/r.width*2-1,y=(ev.clientY-r.top)/r.height*2-1;
  return{h:(Math.atan2(y,x)*180/Math.PI+360)%360,s:Math.min(1,Math.hypot(x,y))}}
 document.addEventListener('pointerdown',e=>{
  const field=e.target.closest?.('[data-kx-grad-field]');if(!field||e.button!==0)return;
  e.preventDefault();field.focus();
  const el=field.closest('[data-kx-grad]'),dotEl=e.target.closest('.kx-grad-dot');if(!dotEl)return;
  field.setPointerCapture?.(e.pointerId);
  const st=gradState(el),i=Number(dotEl.dataset.i),box=dotEl.getBoundingClientRect();
  // The dot keeps the place under the hand: the pointer's distance from its centre travels with the drag.
  const off={x:box.left+box.width/2-e.clientX,y:box.top+box.height/2-e.clientY};
  st.sel=i;el.dataset.sel=String(i);paintGrad(el);dotEl.focus({preventScroll:true});
  let moved=false;
  const move=ev=>{
   if(!moved&&Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<4)return; // a hand's tremor on a click is not a drag
   moved=true;field.classList.add('kx-grad-drag');
   if(i>0)st.harmony='free'; // moving a follower by hand frees it
   st.dots[i]={...st.dots[i],...fieldPoint(field,{clientX:ev.clientX+off.x,clientY:ev.clientY+off.y})};
   if(i===0)applyHarmony(st);gradCommit(el,st,false);
  };
  // The release is heard on the window: the circle may be gone by then (the window closed or redrew under the hand).
  const up=()=>{field.removeEventListener('pointermove',move);for(const type of ['pointerup','pointercancel'])window.removeEventListener(type,up,true);
   field.classList.remove('kx-grad-drag');gradFlush()};
  field.addEventListener('pointermove',move);for(const type of ['pointerup','pointercancel'])window.addEventListener(type,up,true);
 });
 document.addEventListener('contextmenu',e=>{
  const dotEl=e.target.closest?.('[data-kx-grad] .kx-grad-dot');if(!dotEl)return;
  e.preventDefault();gradRemove(dotEl.closest('[data-kx-grad]'),Number(dotEl.dataset.i));
 });
 function gradAdd(el){
  const st=gradState(el);if(st.dots.length>=3)return;
  // «free», once there are two points, stays free: a new point must not move the others.
  const rules=HARMONY[st.dots.length+1],rule=st.dots.length>1&&st.harmony==='free'?rules[0]:rules[1]||rules[0];st.dots.push({...st.dots[0],h:(st.dots[0].h+60)%360});st.sel=st.dots.length-1;
  st.harmony=rule[0];applyHarmony(st);gradCommit(el,st,true);
 }
 // Removes one dot (the selected one unless told which) and moves no other.
 function gradRemove(el,at){
  const st=gradState(el);if(st.dots.length<2)return;
  const i=at??st.sel;st.dots.splice(i,1);st.sel=Math.min(i,st.dots.length-1);st.harmony=(HARMONY[st.dots.length]||HARMONY[1])[0][0];gradCommit(el,st,true);
 }
 // Reaching a dot with the keyboard selects it.
 document.addEventListener('focusin',e=>{
  const dotEl=e.target.closest?.('[data-kx-grad] .kx-grad-dot');if(!dotEl)return;
  const el=dotEl.closest('[data-kx-grad]');el.dataset.sel=dotEl.dataset.i;paintGrad(el);
 });
 document.addEventListener('keydown',e=>{
  const field=e.target.closest?.('[data-kx-grad-field]');if(!field)return;
  const el=field.closest('[data-kx-grad]');
  if(e.key==='+'||e.key==='='){e.preventDefault();return gradKeepFocus(el,()=>gradAdd(el))}
  if(e.key==='-'||e.key==='Delete'){e.preventDefault();return gradKeepFocus(el,()=>gradRemove(el))}
  const big=e.shiftKey?5:1,d={ArrowRight:[3*big,0],ArrowLeft:[-3*big,0],ArrowUp:[0,.02*big],ArrowDown:[0,-.02*big]}[e.key];if(!d)return;
  e.preventDefault();const st=gradState(el),i=st.sel,dot=st.dots[i];
  if(i>0)st.harmony='free'; // moving a follower by hand frees it
  st.dots[i]={...dot,h:(dot.h+d[0]+360)%360,s:Math.min(1,Math.max(0,dot.s+d[1]))};if(i===0)applyHarmony(st);
  gradCommit(el,st,false);clearTimeout(gradIdle);gradIdle=setTimeout(gradFlush,500);
 });
 document.addEventListener('change',e=>{
  const key=e.target.dataset?.kxHomeColour!==undefined?'homeGradient':e.target.dataset?.kxLookSwitch;if(key!=='homeGradient'&&!window.KINAN_THEME.GRADIENTS.includes(key))return;
  ensure().look[key]=e.target.checked;save();appearance();
 });
 document.addEventListener('input',e=>{
  const r=e.target.closest?.('[data-kx-grad-v]');if(!r)return;
  const el=r.closest('[data-kx-grad]'),st=gradState(el);st.dots[st.sel].v=r.value/100;gradCommit(el,st,false);
 });
 document.addEventListener('change',e=>{
  const r=e.target.closest?.('[data-kx-grad-v]');if(!r)return;
  const el=r.closest('[data-kx-grad]'),st=gradState(el);
  // A released slider that stands where the point already is leaves its exact colour (the slider counts whole percents).
  if(Math.round(st.dots[st.sel].v*100)!==Number(r.value))st.dots[st.sel].v=r.value/100;
  gradCommit(el,st,true);
 });
 document.addEventListener('click',e=>{
  const op=e.target.closest?.('[data-kx-grad-op]'),saved=e.target.closest?.('[data-kx-grad-saved]'),unsave=e.target.closest?.('[data-kx-grad-unsave]');
  if(!op&&!saved&&!unsave)return;
  e.preventDefault();const look=ensure().look;
  if(saved){look.gradientHarmony='free';setCustomGradient(look.savedGradients[Number(saved.dataset.kxGradSaved)],true);redrawLook(custom);return}
  if(unsave)return gradUnsave(Number(unsave.dataset.kxGradUnsave));
  const el=op.closest('[data-kx-grad]'),kind=op.dataset.kxGradOp;
  if(kind==='add')return gradAdd(el);
  if(kind==='remove')return gradRemove(el);
  if(kind==='harmony'){const st=gradState(el),rules=HARMONY[st.dots.length]||HARMONY[1],at=rules.findIndex(([k])=>k===st.harmony);
   st.harmony=rules[(at+1)%rules.length][0];applyHarmony(st);return gradCommit(el,st,true)}
  if(kind==='save'){const stops=gradStops(gradState(el)),others=(look.savedGradients||[]).filter(g=>g.join()!==stops.join());
   // A full list says so: the oldest is never dropped to make room.
   if(others.length>=SAVED_GRADIENTS_MAX)return h.notify('kxGradSavedFull');
   look.savedGradients=[stops,...others];setCustomGradient(stops,true);redrawLook(custom);h.notify('kxGradSavedDone')}
 });
 const SAVED_GRADIENTS_MAX=8; // the same cap normalizeLook applies
 function gradUnsave(at){
  const [removed]=ensure().look.savedGradients.splice(at,1);if(!removed)return;
  save();redrawLook(custom);
  h.notify('kxGradDeleted',{label:'kxStudioSectionUndo',run:()=>{
   const list=ensure().look.savedGradients;if(list.some(g=>g.join()===removed.join()))return;
   if(list.length>=SAVED_GRADIENTS_MAX)return h.notify('kxGradSavedFull');
   list.splice(at,0,removed);save();redrawLook(custom);
  }});
  document.querySelector('#notice .notice-action')?.focus({preventScroll:true});
 }
 // Ctrl + mouse wheel zooms Home and Settings (the shell itself) as it zooms a website; the menu buttons do the same.
// A surface that took the wheel first (the canvas board zooms its cards with Ctrl + wheel) keeps it: a consumed wheel
// event must not zoom the shell as well, or the whole window grew and shrank around the board.
 document.addEventListener('wheel',e=>{
  if(!e.ctrlKey||!e.deltaY||e.defaultPrevented||document.body.classList.contains('kinan-canvas-open'))return;
  e.preventDefault();
  // The next Chrome level (25%–500%), the same list a website's Ctrl + wheel steps through.
  api.pageZoomStep(e.deltaY<0?1:-1).then(ok=>{if(Number.isFinite(ok)){zoom=ok;if($('kxZoomOutput'))$('kxZoomOutput').textContent=Math.round(zoom*100)+'%';if(typeof showZoomBubble==='function')showZoomBubble(zoom)}}).catch(()=>{});
 },{passive:false});
 api.onPageZoom?.(level=>{if(Number.isFinite(level)){zoom=level;if($('kxZoomOutput'))$('kxZoomOutput').textContent=Math.round(zoom*100)+'%'}});
 document.addEventListener('toggle',e=>{
  const fold=e.target.dataset?.kxFold;
  if(fold){if(e.target.open)openFolds.add(fold);else openFolds.delete(fold);return}
  if(e.target.id!=='kxVaultDisclosure')return;
  vaultListOpen=e.target.open; // the list stays open when the page redraws (after a delete or an edit)
  if(e.target.open)void loadVault();else {hideVaultPasswords();$('kxVaultList')?.replaceChildren()}
 },true);
 document.addEventListener('change',e=>{
  const x=e.target;
  if(x.dataset.kxVideoBool){void updateVideoSettings({[x.dataset.kxVideoBool]:x.checked});return}
  if(x.hasAttribute('data-kx-theme-select')){setTheme(x.value);refresh();redrawLook(custom);return}
  if(x.hasAttribute('data-kx-video-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('videoSkip');else list.delete('videoSkip');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.hasAttribute('data-kx-screenshot-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('screenshot');else list.delete('screenshot');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.hasAttribute('data-kx-pdf-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('pdfEditor');else list.delete('pdfEditor');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.hasAttribute('data-kx-price-icon')){
    const list=new Set(ensure().toolbarItems);
    if(x.checked)list.add('priceWatch');else list.delete('priceWatch');
    ensure().toolbarItems=[...list];save();h.refreshBrowser();return;
  }
  if(x.dataset.kxVideoMode){void updateVideoSettings({modes:{[x.dataset.kxVideoMode]:x.value}});return}
  if(x.hasAttribute('data-kx-video-duration')){void updateVideoSettings({notificationSeconds:Number(x.value)});return}
  if(x.dataset.kxToolbarToggle){
   const id=x.dataset.kxToolbarToggle,current=new Set(ensure().toolbarItems);
   if(x.checked)current.add(id);else current.delete(id);
   ensure().toolbarItems=[...current];save();h.refreshBrowser();openCustomize('sidebar');return;
  }
  if(x.hasAttribute('data-kx-adblock-toggle')){void toggleAdBlock();return}
  if(x.hasAttribute('data-kx-adblock-cookies')){void toggleAdBlockCookies();return}
  if(x.hasAttribute('data-login-session-toggle')){api.loginSessionPreference(x.checked).then(()=>h.refreshBrowser()).catch(()=>h.notify('kxOperationFailed'));return}
  if(x.dataset.vaultToggle){api.autofillSettings({[x.dataset.vaultToggle]:x.checked}).then(()=>{h.refreshBrowser();loadVault()}).catch(()=>h.notify('kxOperationFailed'));return}
  if(x.id==='vaultCategory'){refreshVaultFields();return}
  if(x.hasAttribute('data-kx-site-select')){
    permissionSite.select(x.value);drawSettings();return;
  }
  if(x.dataset.kxSize){
   const v=Number(x.value);
   if([4,6,12].includes(v)){p().sizes[x.dataset.kxSize]=v;save();render()}
  }
  if(x.hasAttribute('data-kx-position')){
   if(['center center','top center','bottom center','left center','right center'].includes(x.value)){
    p().wallpaper.position=x.value;save();appearance();
   }
  }
  if(x.hasAttribute('data-kx-font-scale')){
   if(['small','normal','large','xl'].includes(x.value)){
    p().fontScale=x.value;save();appearance()
   }
  }
  if(x.hasAttribute('data-kx-sleep-never')){
   api.performancePreference('tabSleepNever',x.value.split(/[\s,]+/).filter(Boolean)).then(ok=>{
    h.notify(ok?'kxSettingSaved':'kxOperationFailed');
   }).catch(()=>h.notify('kxOperationFailed'));
  }
  if(x.dataset.kxPerformance){
   api.performancePreference(x.dataset.kxPerformance,Number(x.value)).then(ok=>{
    h.notify(ok?'kxSettingSaved':'kxOperationFailed');
   }).catch(()=>h.notify('kxOperationFailed'));
  }
  if(x.hasAttribute('data-kx-copy-global')){
   const requested=x.checked;x.disabled=true;
   api.pageBehaviorSet('global-copy',requested).then(result=>{
    if(result?.ok){getBrowser().pageBehavior={...(getBrowser().pageBehavior||{}),allowCopy:requested};h.notify('kxSettingSaved')}
    else{x.checked=!requested;h.notify('kxOperationFailed')}
   }).catch(()=>{x.checked=!requested;h.notify('kxOperationFailed')})
    .finally(()=>{x.disabled=false});
   return;
  }
  if(x.hasAttribute('data-kx-autoplay-global')){
   const requested=x.value;x.disabled=true;
   api.pageBehaviorSet('global-autoplay',requested).then(result=>{
    if(result?.ok){getBrowser().pageBehavior={...(getBrowser().pageBehavior||{}),autoplay:requested};h.notify('kxSettingSaved')}
    else{x.value=requested==='block'?'default':'block';h.notify('kxOperationFailed')}
   }).catch(()=>{x.value=requested==='block'?'default':'block';h.notify('kxOperationFailed')})
    .finally(()=>{x.disabled=false});
   return;
  }
  if(x.dataset.kxSitePermission){
   api.sitePermissionSet(x.dataset.kxSiteUrl,x.dataset.kxSitePermission,x.value).then(ok=>{
    h.notify(ok?'sitePermissionSaved':'kxOperationFailed');
   }).catch(()=>h.notify('kxOperationFailed'));
  }
  if(x.hasAttribute('data-home-search')){p().home.searchVisible=x.checked;save();refresh()}
  if(x.hasAttribute('data-wall-color')){p().wallpaper.mode='color';p().wallpaper.colorSource='custom';p().wallpaper.color=x.value;leaveHomeColour();save();appearance()}
  if(x.hasAttribute('data-wall-fit')){p().wallpaper.fit=x.value;save();appearance()}
  if(x.hasAttribute('data-kx-wall-on')){const w=p().wallpaper;
   // Off shows the theme gradient (the bars' own fabric), never a plain beige; on brings back the wallpaper it replaced.
   if(x.checked){w.off=false;if(wallPrevMode&&wallPrevMode!=='gradient')w.mode=wallPrevMode}else{if(w.mode!=='gradient')wallPrevMode=w.mode;w.mode='gradient';w.off=true}leaveHomeColour();save();appearance();redrawLook(custom)}
  if(x.hasAttribute('data-kx-wall-every')){const v=Number(x.value);if([0,15,60,1440].includes(v)){p().wallpaper.every=v;save();scheduleFolder()}}
  if(x.dataset.kxPref){
   if(x.dataset.kxPref==='downloadAskLocation')api.downloadPreference(x.checked).catch(()=>{});
   else if(x.dataset.kxPref==='httpsFirst'||x.dataset.kxPref==='downloadScan'||x.dataset.kxPref==='stripTracking'||x.dataset.kxPref==='pipKeepPlaying'||x.dataset.kxPref==='quickPeekNoHistory'||x.dataset.kxPref==='windowsPrintDialog'){const key=x.dataset.kxPref,requested=x.checked;api.browserPreference(key,requested).then(ok=>{if(ok){getBrowser()[key]=requested;h.notify('kxSettingSaved')}else{x.checked=!requested;h.notify('kxOperationFailed')}}).catch(()=>{x.checked=!requested})}
   else if(x.dataset.kxPref==='fastDownloadEnabled'||x.dataset.kxPref==='linkPrefetchEnabled'){const key=x.dataset.kxPref,requested=x.checked;api.uiPreferencesSet({[key]:requested}).then(ok=>{if(ok)getBrowser()[key]=requested;else x.checked=!requested}).catch(()=>{x.checked=!requested})}
   else if(x.dataset.kxPref==='autoUpdate'){const requested=x.checked;x.disabled=true;api.uiPreferencesSet({autoUpdate:requested}).then(ok=>{if(!ok)x.checked=!requested;return loadUpdateInfo()}).catch(()=>{x.checked=!requested}).finally(()=>{x.disabled=false})}
   else if(x.dataset.kxPref==='floatingBrowserEnabled'){const requested=x.checked;x.disabled=true;api.floatingToggle?.(requested).then(ok=>{if(ok){ensure().floatingBrowserEnabled=requested;save()}else x.checked=!requested;refresh()}).catch(()=>{x.checked=!requested}).finally(()=>{x.disabled=false})}else{ensure()[x.dataset.kxPref]=x.checked;save();refresh();h.refreshBrowser();if(!x.checked&&['tabHoverPreview','tabPreviewImages'].includes(x.dataset.kxPref))api.tabPreview?.(null).catch(()=>{})}
  }
  if(x.dataset.kxBrowser)api.browserPreference(x.dataset.kxBrowser,x.value).then(ok=>{
   h.notify(ok?'kxSettingSaved':'kxOperationFailed');h.refreshBrowser();
  }).catch(()=>h.notify('kxOperationFailed'));
 },true);
 document.addEventListener('input',e=>{
  const x=e.target;
  if(x.id==='kxSettingsFilter'){filterSettingsNav(x.value);clearTimeout(searchJumpTimer);searchJumpTimer=setTimeout(()=>jumpToSearch(x.value),250)}
  if(x.dataset.kxWall){
   const key=x.dataset.kxWall,v=Number(x.value);
   p().wallpaper[key]=key==='blur'?v:v/100;
   const output=x.parentElement.querySelector('output');if(output)output.textContent=key==='blur'?unit('unitPx',v):v+'%';
   save();appearance();
  }
 },true);
 document.addEventListener('submit',e=>{
  if(e.target.id==='kxVideoChannelForm'){
    e.preventDefault();e.stopPropagation();
    const value=String(e.target.elements.namedItem('channel')?.value||'').trim();
    if(/^UC[A-Za-z0-9_-]{22}$/.test(value))void updateVideoSettings({excludeChannel:value});
    else h.notify('videoSkipError');
    return;
  }
  if(e.target.id==='kxVideoLocalForm'){
    e.preventDefault();e.stopPropagation();
    if(!videoCurrent?.videoId)return;
    const start=Number(e.target.elements.namedItem('start')?.value),end=Number(e.target.elements.namedItem('end')?.value);
    if(!(end>start&&start>=0))return h.notify('videoSkipError');
    void updateVideoSettings({addLocal:{videoId:videoCurrent.videoId,start,end,category:'sponsor'}});
    return;
  }
  if(e.target.id==='kxProfileForm'){
   e.preventDefault();e.stopPropagation();
   const name=String(e.target.elements.namedItem('name')?.value||'').trim();
   if(!name||name.length>48){h.notify('kxProfileInvalid');return}
   api.profileUpdate(name).then(ok=>{
    h.notify(ok?'kxProfileSaved':'kxOperationFailed');
    if(ok){
     const nameEl=$('kxSettingsContent')?.querySelector('.kx-profile-preview strong');
     const iconEl=$('kxSettingsContent')?.querySelector('.kx-profile-avatar');
     if(nameEl)nameEl.textContent=name;
     if(iconEl)iconEl.textContent=Array.from(name)[0]||'K';
    }
   }).catch(()=>h.notify('kxOperationFailed'));
   return;
  }
  // getAttribute: the form has a field named "id", which hides form.id.
  if(e.target.getAttribute?.('id')==='vaultForm'){
   e.preventDefault();e.stopPropagation();
   const form=e.target,data={};for(const field of form.elements){if(field.name)data[field.name]=field.value}
   if(data.category==='password'&&!data.origin){h.notify('vaultMissingWebsite');return}
   api.vaultSave(data).then(ok=>{h.notify(ok?'vaultSaved':'vaultSaveFailed');if(ok){closeDialog();h.refreshBrowser();if($('kxVaultDisclosure')?.open)void loadVault();else drawSettings()}}).catch(()=>h.notify('vaultSaveFailed'));return;
  }
  if(e.target.id!=='kxFindForm')return;
  e.preventDefault();e.stopPropagation();
  api.pageFind($('kxFindInput').value).then(()=>closeDialog()).catch(()=>{});
 },true);
 ensure();appearance();
 // sections(): the settings pages by id and label key, so the command bar can open any of them (app-commands.js).
 return{modeTiles,flushGradient:gradFlush,placeFlow,defaultBar,organizeBar,openImport,askDefaultBrowser,openMenu,openSettings,openCustomize,sync,refresh,appearance,applyThemePack,wallColors,useWallColors,openFind:()=>action('find'),sections:()=>nav.map(([id,label])=>({id,label}))};
};
