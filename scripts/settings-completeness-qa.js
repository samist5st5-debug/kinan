'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(base,file),'utf8');
const mainOnly=read('electron/main.js'),main=mainOnly+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),
 kx=read('ui/kinan-experience.js'),styles=read('ui/experience-v2.css'),visual=styles,
 app=appSource(),preview=read('web-preview/preview-bridge.js'),html=read('ui/index.html'),build=read('scripts/build-web-preview.js'),
 prefs=read('electron/ui-preferences.js');
const translations=require(path.join(base,'ui/i18n.js')).translations;
const {parseHosts,hostBlocked}=require(path.join(base,'electron/adblock/ad-blocker.js'));
const adRules=parseHosts('0.0.0.0 ads.example.test\n0.0.0 tracker.example.test\n');
assert(hostBlocked(adRules,'cdn.ads.example.test'),'Ad-block rules must cover subdomains');
assert(!hostBlocked(adRules,'content.example.test'),'Ad-block rules must not block unrelated hosts');
for(const script of [mainOnly,preload,kx,app,preview,prefs])new Function(script); // each file on its own: two files may both declare a constant
const nav=['profile','search','startup','language','downloads','printing',
 'privacy','vpn','performance','accessibility','default','system','extensions','reset','about'];
for(const section of nav){
 assert(kx.includes(section+":['kx")&&kx.includes("'"+section+"'"),'Missing visible settings section: '+section);
 assert(kx.includes("key==='"+section+"'")||
   section==='about','Section is not wired to actual content: '+section);
}
const labels=[
 'kxPerformance','kxSystem','kxDefaultBrowser','kxResetSettings','kxResetWarning',
 'kxLocalProfileName','kxSaveProfile','kxProfileSaved','kxPerfRestore',
 'kxPerfMemory','kxPerfProcesses','kxPrivacyForSite','kxPrivacySelectSite',
 'kxWallpaperPosition','kxHomeColor','kxCardShape','kxHighContrast',
 'kxAccessibilityScale','kxOpenDefaultApps','kxSystemVersion','kxSystemArchitecture',
 'kxRestoreTen','kxRestoreTwenty','kxRestoreThirtyFive','hbVisible','kxNavGroupPersonal','kxNavGroupBrowsing','kxAdvancedSettings',
 'kxStudioHomeSearch','kxSearchOnHome','kxClockShort','kxGregorian','kxHijri','kxPrayerShort',
];
for(const label of labels){
 assert(translations.ar[label]&&translations.en[label],'Missing Arabic or English label: '+label);
 assert(!/[a-z]{2}/i.test(translations.ar[label]),'Non-localized Arabic UI: '+label);
 assert(!/[\u0600-\u06ff]/.test(translations.en[label]),'Arabic in English UI: '+label);
}
for(const [id,label] of [['clock','kxClockShort'],['gregorianDate','kxGregorian'],['hijriDate','kxHijri'],['prayer','kxPrayerShort']]){
 assert(kx.includes("chip('"+id+"','"+label+"',"),'Day card chip translation is not wired: '+id);
}
for(const snippet of ["['home','hbVisible'", "['homesearch','kxStudioHomeSearch'", "['kxNavGroupPersonal'", "['kxNavGroupBrowsing'", "ADVANCED_NAV='kxAdvancedSettings'", "tr('kxSearchOnHome')","tr('kxHomeColor')","data-kx-home-colour", `segmented('kxCardShape','data-hb-card-size="daily"`,  `segmented('kxCardShape','data-hb-card-size="weather"`]){
 assert(kx.includes(snippet),'Missing live Settings/Home label or control: '+snippet);
}
for(const ipc of ['profile-update','system-info','system-default-apps','performance-preference',
 'browser-settings-reset','site-permission-get','site-permission-set','ui-preferences-set']){
 assert(main.includes("handle('"+ipc+"'"),'Missing native handler: '+ipc);
 assert(preload.includes("'"+ipc+"'"),'Missing preload bridge: '+ipc);
}
assert(main.includes('s.localProfile={name:normalized}'),'Profile should persist locally');
assert(main.includes('apply:s=>{s.restoreTabLimit=value}'),'Tab limit must actually save');
assert(main.includes('dialog.showMessageBox(p.win'),'Reset must require native confirmation');
assert(main.includes('s.sitePermissions={}'),'Reset permission overrides safely');
assert(main.includes("s.searchEngine='google'"),'Reset search provider to default');
assert(main.includes('store.bookmarks'),'Bookmark data required');
assert(!main.slice(main.indexOf("handle('browser-settings-reset'"),
  main.indexOf("handle('browser-preference'")).includes('store.bookmarks=[]'),
 'Reset must never erase bookmarks');
for(const id of ['kxProfileForm','data-kx-performance','kxSystemMetrics','data-kx-site-permission',
 'data-home-chip','data-kx-font-scale','data-kx-position']){
 assert(kx.includes(id),'Unwired settings input: '+id);
}
for(const action of ['profileUpdate','performancePreference','systemDefaultApps','systemInfo',
 'browserSettingsReset','sitePermissionSet','sitePermissionGet']){
 assert(kx.includes('api.'+action+'('),'Action is only decorative: '+action);
 assert(preview.includes(action+':async'),'Web preview missing interface: '+action);
}
assert(kx.includes('p().wallpaper.mode'),'Wallpaper preference missing');
assert(styles.includes('kx-profile-avatar')&&
 styles.includes('kx-permission')&&styles.includes('kx-system-metrics'),
 'New settings components need readable styles');
const savedLayout=require('../electron/ui-preferences.js').projectUiPreferences({
 fontScale:'xl',highContrast:true,home:{searchVisible:false}
}).dashboardLayout;
assert(savedLayout.fontScale==='xl'&&savedLayout.highContrast===true&&savedLayout.home?.searchVisible===false,
 'Native whitelisted preferences must preserve accessibility and customization');
assert(app.includes('fontScale:pref.fontScale')&&app.includes('home:pref.home'),
 'Renderer must mirror approved accessibility preferences');
assert(main.includes("'brave'")&&main.includes("'startpage'")&&main.includes("'qwant'"),
 'Search provider selection must have matching native implementation');
assert(kx.includes('focusState')&&kx.includes('lastDrawnSection')&&
 kx.includes('filterSettingsNav')&&kx.includes('normalizeSettingsSearch')&&
 kx.includes("e.key==='Enter'")&&kx.includes("e.key==='Escape'"),
 'Settings redraw must preserve focus/scroll and keyboard search must open/clear results');
assert(kx.includes(".normalize('NFKC')")&&kx.includes("replace(/[أإآ]/g,'ا')")&&
 kx.includes("replace(/ى/g,'ي')"),
 'Arabic settings search must normalize Unicode, alef variants and alif maqsura');
assert(html.includes('experience-v2.css')&&build.includes("'experience-v2.css'")&&
 visual.includes('#settingsView')&&visual.includes('#quickSidebar')&&visual.includes('.bookmark-bar')&&
 !html.includes('visual-redesign.css')&&!html.includes('kinan-experience.css'),
 'Fresh experience layer must exclusively own Settings/sidebar/bookmarks shell presentation');
assert(!kx.includes("if(key==='home')"),'General Settings must not duplicate Home');
// Settings > Appearance: the shortcut to the appearance window, which holds every theme control.
assert(kx.includes("if(key==='appearance')return appearanceSettings()")&&
 // The shortcut first, then the mode and command-bar options in the same card (review, 2026-11-13), then every tab
 // option in its own cards under it (sami, 2026-11-21): behaviour and vertical tabs.
 /function appearanceSettings\(\)\{[\s\S]{0,900}?return group\('kxAppearance',linkRow\('kxCustomization','kxAppearanceNote','customize','kxOpenWindow'\)\+[\s\S]*?group\('kxTabBehavior',[\s\S]*?group\('kxVerticalTabs',[^;]*;\r?\n \}/.test(kx)&&
 kx.includes("appearance:['kxAppearance','appearance']"),
 'Settings > Appearance: the appearance window shortcut, the mode, Say it, then the tab options');
// Startup and Accessibility are one group each, nothing folds. Downloads holds the download settings only; Performance
// and the Default browser are pages of their own right after it in the Browsing group (their ids stay aliases too).
for(const page of ['startup','accessibility']){
 const start=kx.indexOf("if(key==='"+page+"')return group("),end=kx.indexOf("\n  if(key==='",start+10);
 assert(start>0&&end>start,'Settings page '+page+' starts with one group');
 assert.equal((kx.slice(start,end).match(/(?<![.\w])group\(/g)||[]).length,1,'Settings page '+page+' is a single group');
}
assert(kx.includes("if(key==='downloads')return group('kxDownloads'")&&
 kx.includes("multiDownloadSites(b)+link('downloads','downloadShow'));")&&
 !kx.includes('multiDownloadSites(b)+link(\'downloads\',\'downloadShow\'))+performanceBody()+defaultBody()'),
 'Downloads must hold the download settings only');
assert(kx.includes("['kxNavGroupBrowsing',['privacy','autofill','search','startup','downloads','printing','performance','siteApps','default']]"),
 'Printing follows Downloads; Performance and the Default browser follow it in the Browsing navigation');
for(const body of ['performanceBody','defaultBody']){
 const start=kx.indexOf(' function '+body+'('),end=kx.indexOf('\n }',start+10);
 assert(start>0&&end>start,body+' must exist');
 assert.equal((kx.slice(start,end).match(/(?<![.\w])group\(/g)||[]).length,1,body+' must be one group');
}
assert(kx.includes("const ADVANCED_NAV='kxAdvancedSettings'")&&kx.includes('kx-settings-nav-toggle')&&
 kx.includes("if(navGroupOf[section]===ADVANCED_NAV)advancedNavOpen=true"),
 'The advanced settings group must fold behind a clickable heading and open for a saved advanced page');
assert(!/\[ADVANCED_NAV,\[[^\]]*'performance'/.test(kx)&&!/\[ADVANCED_NAV,\[[^\]]*'default'/.test(kx),
 'Performance and Default browser must not remain in the advanced navigation group');
{
 const table=kx.slice(kx.indexOf('const CUSTOM_PAGES=['),kx.indexOf('];',kx.indexOf('const CUSTOM_PAGES=[')));
 const ids=[...table.matchAll(/\['([a-z]+)','\w+','[\w-]+','(?:look|home|shell|footer)'\]/g)].map(m=>m[1]);
 assert.deepEqual(ids,['modes','colors','background','layout','corners','motion','tabs','sidebar','bookmarkbar','sidepanel','homesearch','home','cards','studio'],
  'All look and Home controls have one owner section each in the Customize window (design v2)');
 // Brightness and the dark tone live only in Modes; Colors holds the accent and the tint.
 assert(kx.includes('return {modes:modesSection,colors:colorsSection,')&&!kx.slice(kx.indexOf(' function colorsSection('),kx.indexOf(' function ',kx.indexOf(' function colorsSection(')+10)).includes('data-kx-theme'),'Colors holds no brightness control');
 {const colorsFn=kx.slice(kx.indexOf(' function colorsSection('),kx.indexOf(' function ',kx.indexOf(' function colorsSection(')+10));
  assert(colorsFn.includes("group('kxColorTint',segmented('kxTintAmount','data-kx-look-tint'")&&['kxTintNone','kxTintSoft','kxTintMedium','kxTintStrong'].every(k=>colorsFn.includes(k)),'Colors holds the Surface tint control (none, soft, medium, strong)')}
 {const modes=kx.slice(kx.indexOf(' function modesSection('),kx.indexOf(' function placeFlow('));
  const tiles=kx.slice(kx.indexOf(' function modeTiles('),kx.indexOf(' function modesSection('));
  assert(tiles.includes("'data-kx-theme'")&&modes.includes('modeTiles(current)')&&modes.includes("dependents('darkTone',current!=='soft'")&&!modes.includes('kxReducedMotion'),'Theme owns the brightness tiles and the dark tone; Reduce motion has its own page');
 }
 // «Corners and spacing» owns the corners and the density; each appears once in the whole app.
 const corners=kx.slice(kx.indexOf(' function cornersSection('),kx.indexOf(' function motionSection('));
 for(const owned of ['data-kx-look-radius','data-kx-look-density']){
  assert(corners.includes(owned),'Corners and spacing owns '+owned);
  // Any of the shared drawers (the old chips pick(), the segmented track segmented()/segStrip() since UX item 7) counts as a control.
  assert.equal((kx.match(new RegExp("\\b(?:pick|segmented|segStrip)\\((?:'\\w+',)?'"+owned+"'",'g'))||[]).length,1,'Only one control draws '+owned)}
 const layout=kx.slice(kx.indexOf(' function layoutSection('),kx.indexOf(' function searchSettings('));
 assert(!layout.includes('density')&&!layout.includes('radius'),'Fonts holds no density or corners');
 assert(layout.includes('interfaceSize()')&&layout.includes("'data-kx-look-font-weight'")&&!kx.includes('data-kx-look-font-scale'),'Fonts: family, the existing interface size and the weight (no second size control)');
 assert.equal((kx.match(/<select data-kx-font-scale>/g)||[]).length,1,'The interface size is one control, drawn by one helper');
}
assert(kx.includes('data-home-engine')&&kx.includes('data-home-chip')&&prefs.includes('approved.home'),
 'Search logos and section visibility must be connected to persisted preferences');

assert(kx.includes("if(name==='customize')return openCustomize()"),
 'Customization settings action must not be decorative');
assert(kx.includes("if(name==='print')return h.printPage()")&&app.includes('function printCurrentPage()')&&
 app.includes('function saveCurrentPage()'),
 'Print and Save Page As must use responsive real-page helpers with feedback');
assert(kx.includes('api.videoSkipSet(patch)')&&!kx.includes('api.extensionAdd()')&&!kx.includes('chromeExtensionsList')&&!kx.includes('extensionAddChrome')&&
 !main.includes('discoverChromeExtensions')&&!preview.includes('extensionAddChrome')&&!main.includes("handle('extension-add'"),
 'Internal add-on settings remain functional while external installation and Chrome import stay disabled');
assert(kx.includes('api.adblockStatus()')&&kx.includes('api.adblockSetEnabled(')&&
 preload.includes("'adblock-status'")&&main.includes("handle('adblock-refresh'"),
 'Privacy settings ad blocker controls must be functional');
assert(kx.includes('const needsMount=')&&kx.includes("page.dataset.kxLocale!==localeNow")&&
 kx.includes('if(needsMount){')&&kx.includes('page.replaceChildren(source.content.cloneNode(true))'),
 'Settings shell must stay mounted between ordinary section redraws to avoid visible shake');
assert(kx.includes("const sidebarEdge=()=>{const side=p().sidebarSide;return side==='left'||side==='right'?side:getLocale()==='en'?'right':'left'};")&&kx.includes('b.dataset.kxSide=sidebarEdge()')&&kx.includes('side=sidebarEdge()')&&kx.includes("api.sidebarLayout(visible,side,auto)")&&
 styles.includes('#quickSidebar')&&styles.includes('left:0')&&styles.includes('body[data-kx-side="right"] #quickSidebar'),
 'Settings/sidebar integration keeps the quick rail left in Arabic and mirrors it right in English (unless Side panel picks a side)');
assert((visual.match(/{/g)||[]).length===(visual.match(/}/g)||[]).length,
 'Final visual CSS braces must remain structurally balanced');
console.log('OK complete KINAN settings: live controls, fresh sidebar UI, single-owner Home customization, protected integrations and native parity.');
