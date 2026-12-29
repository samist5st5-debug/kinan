'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),pre=read('electron/preload.js'),page=read('electron/page-preload.js'),app=appSource(),
 html=read('ui/index.html'),ui=read('ui/kinan-experience.js'),css=read('ui/experience-v2.css'),
 preview=read('web-preview/preview-bridge.js'),build=read('scripts/build-web-preview.js');
const locales=require(path.join(dir,'ui/i18n.js')).translations;
for(const f of ['electron/main.js','electron/preload.js','ui/app.js','ui/kinan-experience.js','web-preview/preview-bridge.js'])new Function(read(f));
assert(main.includes("const SETTINGS = 'kinan://settings'")&&main.includes('url===SETTINGS'),'First-party Settings tab missing');
assert(html.includes('id="settingsView"')&&html.includes('id="quickSidebar"'),'Settings/sidebar roots missing');
assert(html.includes('experience-v2.css'),'Rebuilt experience stylesheet must be loaded');
for(const legacy of ['styles.css','design.css','bilingual.css','window-shell.css','kinan-experience.css','visual-redesign.css','home-compact.css'])
 assert(!html.includes('href="'+legacy+'"'),'Legacy visual CSS returned: '+legacy);
assert(app.includes('const kex=window.KINAN_EXPERIENCE(')&&app.includes('kex.sync()'),'Experience controller must be active');
assert(ui.includes('const menuSections=')&&ui.includes('function openMenu()')&&ui.includes("['extensions','kxExtensions','',\"extensions\"]"),
 'Main browser menu must use the rebuilt dense grouped experience and expose extensions');
assert(css.includes('.kinan-main-menu')&&css.includes('left:8px!important')&&css.includes('html[dir="ltr"] .kinan-main-menu'),
 'Browser menu must anchor physically like the reference in RTL/LTR');
{
 // The Customize window (#customizeModal), regrouped by sami (2026-11-29): «Appearance», «Tabs and bars» (the snap layouts
 // switch sits in that group's list), «Home page», then My themes. Two layers only: the list, then a page.
 const table=ui.slice(ui.indexOf('const CUSTOM_PAGES=['),ui.indexOf('];',ui.indexOf('const CUSTOM_PAGES=[')));
 const pages=[...table.matchAll(/\['([a-z]+)','(\w+)','[\w-]+','(look|home|shell|footer)'\]/g)].map(m=>[m[1],m[3],m[2]]);
 assert.deepEqual(pages.map(x=>x[0]),['modes','colors','background','layout','corners','motion','tabs','sidebar','bookmarkbar','sidepanel','homesearch','home','cards','studio'],
  'Customize pages: theme, colours, wallpaper, fonts, corners, motion | tabs, toolbar, bookmarks bar, sidebar | search and shortcuts, cards, card look | My themes');
 assert.deepEqual(pages.map(x=>x[1]).join(),'look,look,look,look,look,look,shell,shell,shell,shell,home,home,home,footer','Customize pages sit in their groups');
 assert(!ui.includes('CUSTOM_SUB')&&!ui.includes('shellElements')&&!ui.includes('homeElements'),'No page under a page: the in-between lists are gone');
 // Snap layouts is a switch in the list itself.
 assert(ui.includes('data-kx-custom-switch="snap"')&&ui.includes('data-kx-pref="snapLayoutsHover"')&&ui.includes("(gid==='shell'?snapRow:'')"),'Snap layouts is switched right in the list');
 // Cards: one row per card; its switch shows it, the row opens its settings in place.
 {const list=ui.slice(ui.indexOf('const HOME_CARDS=['),ui.indexOf(' function homeSearchAndShortcuts('));
  for(const id of ['daily','weather','notes','league','wallpaperPreview'])assert(list.includes("['"+id+"',"),id+' has one row in Cards');
  assert(list.includes("id==='notes'?'data-kn-pref=\"visible\"':'data-hb-visible=\"'+id+'\"'")&&list.includes('data-hb-layout-reset'),'Each row carries its show switch; the default order sits under the list');
  for(const id of ['daily','weather','league'])assert.equal(ui.split('data-hb-visible="'+id+'"').length-1,0,id+' is shown or hidden from its row alone');
  assert(!/manage-sites/.test(ui.slice(ui.indexOf(' function shortcutsGroup('),ui.indexOf(' function siteUrl(')))&&ui.includes('data-kx-site-add'),'My sites are edited in the panel, not in a second window');}
 // A redraw of the open window patches it in place (no flicker) and marks its highlight hosts again; only the first open goes through showDialog.
 assert(ui.includes("if(root){morphNode(root,document.createRange().createContextualFragment(html).firstElementChild);window.KinanMotion?.adopt?.(root)}")&&ui.includes("else showDialog(html,'kinan-customize');"),'The open Customize window is patched, not replaced');
 assert(!/'\w+Note'\]/.test(table)&&!ui.includes('kx-studio-nav-text')&&!/<h2>'\+tr\(page\[1\]\)\+'<\/h2><p>/.test(ui),'Section names carry no subtitle line');
 // No subtitle, note or «?» tip anywhere in the window (sami, 2026-11-18): the cards are drawn with studioDraw on.
 assert(ui.includes("function studioCardsBare(id,titleKey){studioDraw=true;studioTitleKey=titleKey||'';try{return studioCards(id)}finally{studioDraw=false;studioTitleKey=''}}")&&ui.includes("+studioCardsBare(custom,page[1])+")&&
  ui.includes("'>'+(key===studioTitleKey?'':groupHead(key,o))+content+'</section>';")&&
  ui.includes("const note=key=>studioDraw||NOTE_DROP.has(key)?'':")&&ui.includes("(studioDraw?'':'<small>'+tr(caption)+'</small>')"),'The Customize window draws titles and controls only');
 const i18n=read('ui/i18n.js'),{translations:T}=require('../ui/i18n.js');
 for(const key of ['kxSub_kxLookTabs','kxSub_kxBarsTitle','kxSub_kxSidePanelTitle','kxSub_kxLookDensity','kxSub_kxLookRadius','kxTabGradientNote','kxSidebar','snapLayoutsNote','kxSidePanelContents','hbCardSizesHint','kxLookPresets','kxPreset_ocean','kxTabGradient','kxLookPill'])
  assert(!(key in T.ar)&&!(key in T.en),'Unused string '+key+' is deleted');
 // Corners and spacing moved out of Tabs to their own page.
 const corners=ui.slice(ui.indexOf(' function cornersSection('),ui.indexOf(' function motionSection('));
 const order=['kxLookRadius','kxLookDensity'].map(k=>corners.indexOf("group('"+k+"'"));
 assert(order.every((at,i)=>at>0&&(!i||at>order[i-1])),'Corners and spacing: corners, then density');
 const motion=ui.slice(ui.indexOf(' function motionSection('),ui.indexOf(' function bookmarkBarSection('));
 for(const key of ['reducedMotion','showHints'])assert(motion.includes("toggle('"+key+"'")&&(ui.match(new RegExp("toggle\\('"+key+"'",'g'))||[]).length===1,key+' is drawn once, in Motion and tooltips');
 assert(!/data-kx-look-tabs|data-kx-look-tab-gradient|PRESETS|presetMatches/.test(ui),'No tab shape, gradient, ready-made theme control is left');
 // The tab behaviour and vertical tabs moved to Customize › Interface › Tabs (sami, 2026-11-25), drawn once; Settings links there.
 const appearancePage=ui.slice(ui.indexOf(' function appearanceSettings('),ui.indexOf(' function tabSettings('));
 const tabPage=ui.slice(ui.indexOf(' function tabSettings('),ui.indexOf(' const SAVED_THEMES_MAX'));
 assert(ui.includes('tabs:tabSettings,')&&appearancePage.includes("linkRow('kxTabsTitle','kxTabsNote','customize-tabs','kxOpenWindow')")&&ui.includes("if(name==='customize-tabs')return openCustomize('tabs');"),'Settings opens the Tabs page of the appearance window');
 assert(tabPage.includes("segmented('kxTabPosition','data-kx-action'")&&ui.includes("if(name==='tabs-top'||name==='tabs-side')"),'Tab position: horizontal or vertical');
 for(const key of ['tabSearchButton','tabHoverPreview','tabPreviewImages','verticalTabsIcons','verticalTabsHoverExpand','verticalTabsSavedButton'])assert(tabPage.includes("toggle('"+key+"'")&&!appearancePage.includes("'"+key+"'")&&(ui.match(new RegExp("toggle\\('"+key+"'",'g'))||[]).length===1,key+' is drawn once, in Customize › Tabs');
 assert(pages.some(x=>x[0]==='corners')&&T.ar.kxLookDensity==='كثافة الواجهة'&&T.en.kxLookDensity==='Interface density','Density is a card of Corners and spacing');
 const layout=ui.slice(ui.indexOf(' function layoutSection('),ui.indexOf(' function searchSettings('));
 assert(!/density|radius/.test(layout)&&T.ar.kxStudioType==='الخطوط والأيقونات'&&T.en.kxStudioType==='Fonts and icons'&&T.ar.kxLookFont==='نوع الخط','Font holds the font only, and its card name differs from the section');
 // Toolbar (sami, 2026-11-18): «Bars» (bookmarks bar, snap layouts), then «Sidebar» (visibility Always/On hover/Hidden,
 // position Right/Left; no on/off switch), then «Extensions». No separate side panel section; old ids open Toolbar.
 {const bars=ui.slice(ui.indexOf(' function sidebarSettings('),ui.indexOf(' function autofillBody('));
  // sami, 2026-11-25: Bars, Sidebar and Toolbar (the icons) are three sections of the Interface group.
  assert(ui.includes('tabs:tabSettings,sidebar:sidebarSettings,bookmarkbar:bookmarkBarSection,sidepanel:sidePanelSettings,'),'Tabs, Toolbar, Bookmarks bar and Sidebar pages');
  const at=['kxIconsTitle','kxSidePanelTitle'].map(k=>bars.indexOf("group('"+k+"'"));
  assert(at.every((x,i)=>x>0&&(!i||x>at[i-1])),'Toolbar icons and sidebar each have their card');
  assert(bars.includes("tr('kxIconsDragHint')")&&bars.includes("group('kxIconsTitle',hint+list())"),'The toolbar icons page says how to drag and drop');
  assert(!bars.includes("toggle('sidebarVisible'")&&bars.includes("[['always','kxSidePanelAlways'],['hover','kxSidePanelHover'],['hidden','kxSidePanelHidden']]")&&
   bars.includes("x.sidebarVisible=m!=='hidden';if(m!=='hidden')x.sidebarAutoHide=m==='hover'")&&bars.includes("[['right','kxSideRight'],['left','kxSideLeft']]")&&bars.includes("openCustomize('sidepanel')"),
   'The sidebar card holds its visibility and position; the old show switch is gone');
  assert(T.ar.kxSidePanelTitle==='الشريط الجانبي'&&T.en.kxSidePanelTitle==='Sidebar'&&!/اللوحة الجانبية/.test(i18n)&&!('kxBarsTitle' in T.ar)&&T.ar.kxStudioToolbar==='شريط الأدوات','Sidebar wording; the old Bars card is gone');
  const alias=ui.slice(ui.indexOf('const CUSTOM_ALIAS={'),ui.indexOf('};',ui.indexOf('const CUSTOM_ALIAS={')));
  assert(alias.includes("bars:'list'")&&alias.includes("toolbar:'sidebar'")&&alias.includes("'side-panel':'sidepanel'")&&alias.includes("quicksidebar:'sidepanel'"),'Old ids open Toolbar or Sidebar');
  // Section Default resets everything in the section, the sidebar and the extension icons included; Undo brings it back.
  assert(ui.includes("corners:{look:['radius','density']},motion:{prefs:{reducedMotion:false,showHints:true}},")&&
   ui.includes("tabs:{prefs:{tabSearchButton:true,tabHoverPreview:false,tabPreviewImages:true,verticalTabs:false,verticalTabsIcons:false,verticalTabsHoverExpand:false,verticalTabsSavedButton:true}},")&&
   ui.includes("bookmarkbar:{prefs:{bookmarkBarVisible:true}},sidepanel:{prefs:{sidebarVisible:false,sidebarAutoHide:false,sidebarSide:'auto'}},")&&
   ui.includes("sidebar:{prefs:{toolbarItems:undefined,toolbarSides:undefined}}")&&
   ui.includes("prefs:Object.fromEntries(STUDIO_PREF_KEYS.map(key=>[key,x[key]]))"),'Section Default covers every option of Tabs and Toolbar');
  assert(ui.includes("if(!['auto','left','right'].includes(x.sidebarSide))x.sidebarSide='auto';")&&ui.includes("const sidebarEdge=()=>{const side=p().sidebarSide;")&&
   app.includes("function sidebarSideFor(language){const side=pref?.sidebarSide;")&&read('electron/ui-preferences.js').includes("'sidebarSide'")&&read('electron/ui-preferences.js').includes("['auto','left','right'].includes(layout.sidebarSide)"),
   'The sidebar side is one persisted pref used by the shell and the page view bounds');
  const v2=read('ui/experience-v2.css')+read('ui/sticky-notes.css');
  assert(!/html\[dir="(?:rtl|ltr)"\] \.(?:home-customize-floating|hark-home-button|home-notes-floating)/.test(v2)&&v2.includes('body[data-kx-side="left"] .home-customize-floating')&&v2.includes('body[data-kx-side="right"] .hark-home-button'),
   'Home floating buttons follow the sidebar side, not the language');
  assert(v2.includes('body[data-kx-side="left"] #homeView .dashboard-main.hb-main{left:var(--kx-sidebar-reserve)}')&&v2.includes('body[data-kx-side="right"] #homeView .dashboard-main.hb-main{right:var(--kx-sidebar-reserve)}'),
   'Home board cards stop at the sidebar on its actual side');
  const studioCss=read('ui/customize-studio.css');
  assert(studioCss.includes('#customizeModal .modal{width:min(760px,92vw);height:min(720px,88vh)')&&!/kx-studio-preview|\.sp-/.test(studioCss)&&studioCss.includes('scrollbar-gutter:stable'),
   'The Customize window is the L dialog (760px), with no live preview (sami: the shell itself shows every choice) and a steady scrollbar gutter');}
 // No option is drawn by two controls in the window: each look attribute and pref key is written once.
 for(const attr of ['data-kx-look-radius','data-kx-look-density','data-kx-look-font','data-kx-look-font-weight','data-kx-sidebar-mode','data-kx-sidebar-side'])
  assert.equal((ui.match(new RegExp("'"+attr+"'",'g'))||[]).length+(ui.match(new RegExp("'"+attr+"=",'g'))||[]).length,1,attr+' has one control');
 for(const key of ['tabSearchButton','tabHoverPreview','tabPreviewImages'])
  assert.equal((ui.match(new RegExp("toggle\\('"+key+"'",'g'))||[]).length,1,key+' has one switch');
 for(const key of ['bookmarkBarVisible','snapLayoutsHover'])
  assert.equal((ui.match(new RegExp("toggle\\('"+key+"'|data-kx-pref=\"\\'?"+key,'g'))||[]).length,1,key+' has one switch');
 assert(ui.includes("const next=card?'home':CUSTOM_PAGES.some(([id])=>id===which)?which:'modes';")&&ui.includes("const CUSTOM_ALIAS={looks:'modes',appearance:'modes',theme:'modes',"),
  'Older callers of appearance and themes open Modes, and unknown sections fall back to it');
 const alias=ui.slice(ui.indexOf('const CUSTOM_ALIAS={'),ui.indexOf('};',ui.indexOf('const CUSTOM_ALIAS={')));
 for(const [from,to] of [['customize','home'],['quick','home'],['widgets','home'],['daily','day'],['clock','day'],['presets','modes'],['my-themes','studio']])
  assert(new RegExp("[{,\\s]'?"+from+"'?:'"+to+"'").test(alias),from+' opens '+to);
 // The same Customize window as main (showDialog into #customizeModal), never a tab page and never inside Settings.
 assert(ui.includes("const html='<div class=\"kx-customizer kx-studio\"")&&ui.includes("'kinan-customize');")&&!ui.includes('kinan://customize')&&
  !html.includes('id="customizeView"')&&!main.includes('kinan://customize'),'Customization is the Customize window, not a tab page');
 // Only the cards marked «more» fold; their state is kept per card.
 assert(ui.includes("foldGroups('custom-'+custom,cards,false,true)"),'Only the «more» cards fold in the Customize window');
 assert(ui.includes("const id=group.dataset.kxAddon||group.dataset.kxGroup||String(index)"),'Fold state is kept by card key, not position');
 // Per-section Default with Undo; the live preview is gone (sami, 2026-11-23: the shell changes at once anyway).
 assert(ui.includes('data-kx-studio-default')&&ui.includes('data-kx-studio-undo')&&!ui.includes('studioPreview')&&!ui.includes('kx-studio-preview'),
  'Every section has a Default/Undo pair where it applies, and no live preview');
}
assert(css.includes('#customizeModal .shade')&&css.includes('.kx-customizer')&&css.includes('.kx-wall-controls'),
 'Customizer visual system missing');
assert(ui.includes("profile:['kxProfile','profile']")&&
 ui.includes("appearance:['kxAppearance','appearance']")&&
 ui.includes("extensions:['kxExtensions','extensions']")&&
 ['kxNavGroupPersonal','kxNavGroupBrowsing'].every(key=>ui.includes("['"+key+"',["))&&
 ui.includes('[ADVANCED_NAV,[')&&ui.includes("const ADVANCED_NAV='kxAdvancedSettings'")&&
 ui.includes('kx-settings-nav-toggle'),
 'Settings navigation must use icon-labelled categories, with the advanced group folded behind a click');
assert(css.includes('.kx-settings-layout')&&css.includes('.kx-settings-nav')&&css.includes('.kx-settings-main'),
 'Settings must be a full-page sidebar/content experience');
assert(ui.includes('data-home-chip')&&ui.includes('p().home.sections'),'Home card visibility must persist (the day card parts are chips since 0.9.151)');
assert(app.includes('function restoreNativeUiPreferences()')&&app.includes('uiPreferencesSet(layoutPreferences())'),
 'User settings must persist safely');
assert(main.includes("handle('sidebar-layout'")&&pre.includes("'sidebar-layout'"),'Native webpage bounds must follow rebuilt chrome/sidebar');
assert(preview.includes('settingsPage')&&preview.includes('sidebarLayout:async'),'Preview bridge must preserve the real UI interfaces');
assert(build.includes("'experience-v2.css'")&&!build.includes("'kinan-experience.css'"),
 'Web preview must bundle the fresh visual system only');
for(const ipc of ['warp-status','warp-action','kinan-vpn-state','kinan-vpn-import','kinan-vpn-action','kinan-vpn-remove','adblock-status','adblock-set-enabled','video-skip-settings','video-skip-set']){
 assert(pre.includes("'"+ipc+"'"),'Protected integration preload contract missing: '+ipc);
}
assert(main.includes("createCloudflareWarpBridge")&&main.includes("createAdBlocker")&&main.includes('registerSponsorBlock(services,')&&!main.includes('VIDEO_SKIP.createClient(')&&main.includes('registerVideoSkipIpc(')&&!main.includes("handle('extensions-list'")&&!pre.includes("'extensions-list'"),
 'VPN and ad blocker remain intact alongside the trusted internal add-on registry');
assert(!main.includes('createExtensionManager')&&!main.includes("handle('extension-add'")&&!pre.includes("'extension-add'"),
 'Retired external extension installation cannot be re-enabled through the old bridge');
assert(main.includes('createKinanVpnBridge')&&ui.includes('kxKinanVpnTitle')&&ui.includes('kinan-vpn-import'),
 'Personal KINAN VPN controls must coexist with WARP and Windows VPN bridges');
assert(page.includes('payment')&&page.includes('passportNumber')&&page.includes('kinan-adblock-style'),
 'Page helper must support explicit payment/travel autofill and video-ad visuals');
assert(main.includes("kinan:page-adblock-request")&&main.includes("kinan:page-adblock-state"),
 'Page ad-block state must be authenticated and synchronized with the native blocker');
assert(app.includes("vaultSavePromptPayment")&&app.includes("candidate.category"),
 'Autofill save prompt must preserve non-password categories');
assert(pre.includes('clear-all-site-data')&&main.includes("handle('clear-all-site-data'")&&ui.includes("clear-site-data-all"),
 'Privacy settings must expose an explicit all-site-data clear action');
assert(main.includes("vaultProtectionAvailable")&&main.includes("encoded.method==='unavailable'")&&
  read('electron/vault/secure-vault.js').includes("process.platform==='win32'"),
 'Windows vault must fail closed when OS encryption is unavailable');
assert(read('ui/index.html').includes('downloadsToolbar')&&app.includes('syncDownloadButton')&&
  css.includes('.nav-downloads.has-active'),
 'Toolbar must expose a live downloads indicator and keep its active state visible');
for(const key of ['kxCustomization','kxAppearance','kxPrivacy','kxExtensions','kxVpn','kxSearchSettings']){
 assert(locales.ar[key]&&locales.en[key],'Missing paired settings label '+key);
}
// A bare «return» followed by a comment and a newline returns undefined (0.9.133 drew «undefined» on Add-ons).
for(const f of [...fs.readdirSync(path.join(__dirname,'..','ui')),...fs.readdirSync(path.join(path.join(__dirname,'..','ui'),'features')).map(f=>'features/'+f)] /* + split plan phase 3 parts */.filter(x=>x.endsWith('.js')))
 assert(!/\breturn[ \t]*\/\/[^\n]*\n/.test(fs.readFileSync(path.join(__dirname,'..','ui',f),'utf8')),'ui/'+f+': a return followed by a line comment returns undefined');
console.log('OK rebuilt KINAN experience: fresh shell, dense menu, full Settings, centered Customizer and protected security integrations.');
