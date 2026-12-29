'use strict';
const {appSource}=require('./ui-source.js');
// Focused source-contract regression checks for common KINAN Windows UX defects.
// Browser/OS integration is still confirmed with PREVIEW.cmd on Windows.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=pathName=>fs.readFileSync(path.join(root,pathName),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js');
const preload=read('electron/preload.js');
const ui=appSource();
const html=read('ui/index.html');
const experience=read('ui/experience-v2.css');
// Panels draw over the real, running page: the shell is a transparent WebContentsView stacked above
// the page views, expanded to the whole window while a panel is open. Nothing is screenshotted.
assert(main.includes("const ui=new WebContentsView(")&&main.includes("Object.defineProperty(win,'webContents',{get:()=>ui.webContents"),'The shell must be its own view so it can sit above the page');
assert(main.includes("ui.setBackgroundColor('#00000000')")&&main.includes("view.setBackgroundColor('#ffffffff')"),'Transparent shell over opaque page views');
assert(main.includes('place(p.ui,{x:0,y:0,width:uiWidth,height:uiHeight})')&&!main.includes('uiHeight:top'),'The shell is always as large as the window, so panels never measure a short viewport');
// The second pane of a split view (2026-11-13) stacks right under the page in both orders.
assert(/if\(p\.overlayOpen\)\{\s*if\(partner\)desired\.push\(partner\.view\);\s*if\(page\)desired\.push\(page\);[\s\S]*?desired\.push\([^)]*p\.ui\);\s*\}else\{\s*desired\.push\(p\.ui\);/.test(main),'Panel open: [page, card, shell]; otherwise [shell, page, card]');
assert(main.includes('(typeof p.win.isMinimized===\'function\'&&p.win.isMinimized())')&&main.includes('size[0]<2||size[1]<2'),'A minimized (0x0) window must not squash the views');
assert(/handle\('ui-overlay',\(p,open\)=>\{\s*(?:const wasModal=[^;]*;\s*)?(?:const generation=p\.overlayFocusGeneration=\(p\.overlayFocusGeneration\|\|0\)\+1;\s*)?p\.overlayOpen=!!open;p\.overlayPassive=open==='passive';\s*resizeView\(p\)/.test(main),'Opening a panel must expand the shell instantly');
for(const dead of ['toPNG()','toJPEG(','capturePage','beginFrameSubscription','holdOverlayCapture','incrementCapturerCount','removeChildView(target.view)'])assert(!main.slice(main.indexOf("handle('ui-overlay'"),main.indexOf("handle('sidebar-layout'")).includes(dead),'The panel path must not mirror or detach the page: '+dead);
assert(ui.includes("html.site-live")||ui.includes("classList.toggle('site-live',siteLive)"),'The shell must turn transparent while a website shows');
assert(read('ui/browser-management.css').includes('html.site-live,body.site-live{background:transparent!important}'),'Transparent shell rule must live in a loaded stylesheet');
assert(ui.includes('const widthChanged=innerWidth!==resizeWidth'),'Only a real width change dismisses panels');
assert(ui.includes("if(!e.target.closest('#downloadsPopover,#downloadsToolbar'))closeDownloadsPopover();"),'The downloads popover closes with a click anywhere outside it');const tabCSS=read('ui/tab-management.css');
assert(tabCSS.includes('backdrop-filter:none'),'Tab options should not blur the open webpage');
assert(experience.includes('backdrop-filter:none!important')||experience.includes('backdrop-filter:none'),
  'Browser option menus must preserve webpage sharpness');

assert(ui.includes('hideMenu(destinationOpensPanel)'),'Submenus and settings must preserve the open overlay');
assert(ui.includes('function hideMenu(keepOverlay=false)'),'Transition must not restore webpages over settings');
assert(ui.includes('hideMenu(true);')&&ui.includes("activeModal=kind;$('dialogRoot').dataset.dialogKind=kind;if(!redraw)overlay(true);")&&
  ui.includes("kind==='kinan-customize'?$('customizeModal'):$('dialogRoot')"),
  'Opening a dialog must preserve overlay and route customization to isolated portal');
assert(ui.includes('const wasHome=!'), 'Dashboard needs a visibility transition check');
assert(ui.includes('!dashboardMounted||appsFingerprint!==lastDashboardApps'),
  'Background tab notifications must not redraw task inputs');
assert(ui.includes("return raw || t(fallback)"),
  'Website titles and user content must retain their original script');
assert(!ui.includes("if(locale==='en'&&/[\\u0600-\\u06FF]/"),
  'Browser must not erase real Arabic page names in English interface');
assert(ui.includes('class="tab-favicon"') && ui.includes('referrerpolicy="no-referrer"'),
  'Tabbed browsing should render safe optional website favicons');
for(const key of ["'next-tab'","'previous-tab'","'new-window'"]){
  assert(preload.includes(key),'Missing restricted native action '+key);
}
assert(ui.includes('api.nextTab()')&&ui.includes('api.previousTab()'),
  'Browser chrome must allow Ctrl+Tab and Ctrl+Shift+Tab');
assert(main.includes("activateRelativeTab(p,id==='nextTab'?1:-1)"),
  'Website views must support changing tabs with keyboard shortcuts');
assert(main.includes("id==='newWindow'||id==='privateWindow'") && main.includes("createWindow(id==='privateWindow')"),
  'Websites must support Ctrl+N and Ctrl+Shift+N');
assert(!html.includes('id="settingsShortcut"')&&!html.includes('id="languageToggle"'), 'Settings and language must live in the browser menu/settings experience, not crowd the tab strip');
assert(html.includes('id="bookmarkBar"')&&ui.includes('renderBookmarkBar()'),
  'Requested bookmarks bar must reuse the saved bookmarks store below navigation');
assert(experience.includes('.tabstrip .tab-favicon'), 'Tab favicon geometry must be consistent');
assert(ui.includes('getBoundingClientRect().bottom')&&ui.includes('viewportWidth:innerWidth')&&experience.includes('height:auto;'),'Native page inset must follow measured chrome geometry');
const locales=require(path.join(root,'ui/i18n.js'));
assert.deepEqual(Object.keys(locales.translations.ar).sort(),
  Object.keys(locales.translations.en).sort());
assert(fs.readFileSync(path.join(root,'ui/kinan-experience.js'),'utf8').includes('if(!s.key||name!==t(s.key)){s.key=null;s.name=name}'),
  'Built-in favorite labels stay bilingual until renamed in My shortcuts');
assert(read('electron/page-state.js').includes('navigationHistory?.canGoBack()')&&read('electron/navigation.js').includes('h.goToIndex(index)')&&main.includes('traverseHistory'),
  'Use supported Electron navigationHistory instead of deprecated direct methods');
assert(main.includes("handle('app-version'")&&preload.includes("'app-version'"),
  'About panel must obtain the actual packaged version');
assert(ui.includes("api.appVersion().then(version=>"),
  'About panel should show the actual installed version');
const visual=experience;
const homeCss=experience;
const blocker=read('electron/adblock/ad-blocker.js');
assert(main.includes("wc.on('did-finish-load',finishLoading)")&&main.includes("wc.on('did-stop-loading',finishLoading)")&&
  !main.includes("if(typeof wc.isLoadingMainFrame==='function'&&wc.isLoadingMainFrame())"),
  'Tab loading indicator must follow Chromium stop/finish events without a stale loading recheck');
// By default the mirror of the language; a side chosen in Customize → Side panel (pref.sidebarSide) wins.
assert(ui.includes("function sidebarSideFor(language){const side=pref?.sidebarSide;return side==='left'||side==='right'?side:language==='en'?'right':'left'}")&&ui.includes('const side=sidebarSideFor(locale)')&&
  visual.includes('#quickSidebar')&&visual.includes('left:0')&&visual.includes('body[data-kx-side="right"] #quickSidebar{left:auto;right:0'),
  'Quick sidebar sits on the physical left in Arabic and mirrors to the right in English unless a side is chosen');
assert(visual.includes('body.private-mode')&&main.includes("if(isPrivate)return'#090d14';")&&main.includes('backgroundColor:windowBackground(isPrivate)')&&
  visual.includes('body.private-mode{'),
  'Private windows need a dark native/renderer shell that stays dark after theme synchronization');
assert(ui.includes('image.hidden=false')&&ui.includes("isIcon?'hidden':''"),
  'Dashboard site and application icons must become visible without a late redraw dependency');
assert(homeCss.includes('.home-center-stage')&&homeCss.includes('.home-center-stage{position:relative;top:auto;left:auto;transform:none;grid-column:2;grid-row:2;')&&
  homeCss.includes('.home-daily{')&&homeCss.includes('.home-right-rail{'),
  'Home must match the supplied experience: centered floating search, corner daily module and bottom utility panels');
assert(blocker.includes('hagezi/dns-blocklists')&&blocker.includes("line.startsWith('||')"),
  'Ad blocker must combine maintained lists and understand common domain blocking syntax');
console.log('OK KINAN shell: race-safe menus, focus-preserving dashboard, tab shortcuts, native navigation, original website titles, built-in favorite translations and Windows layout.');
assert(main.includes("permission==='clipboard-sanitized-write'"),'Site Copy buttons must be allowed by default (reading stays opt-in)');
assert(/tabOverflowMenu'\)\.onkeydown/.test(appSource())&&appSource().includes("e.key==='ArrowDown')go(i+1)"),'Tab list supports Arrow keys, Home/End and Escape');
