'use strict';
const {appSource}=require('./ui-source.js');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js');
const ui=appSource(),html=read('ui/index.html');
const css=read('ui/tab-management.css'),visual=read('ui/experience-v2.css'),preview=read('web-preview/preview-bridge.js');
const i18n=require(path.join(root,'ui/i18n.js'));
for(const pathName of ['electron/main.js','electron/preload.js','ui/app.js','web-preview/preview-bridge.js']){
  new Function(read(pathName));
}
const labels=['tabMenuTitle','tabReload','tabDuplicate','tabPin','tabUnpin','tabMute',
  'tabUnmute','tabMoveWindow','tabCloseOthers','tabCloseAfter','tabCloseBefore',
  'tabSavePage','tabGroupNew','tabGroupRemove','tabLoading',
  'tabNewBeside','tabSaved','tabSaveFailed'];
for(const key of labels){
  if(key==='tabLoading')continue;
  assert(i18n.translations.ar[key]&&i18n.translations.en[key],'Missing paired translation '+key);
  assert(!/[\u0600-\u06ff]/.test(i18n.translations.en[key]),'Arabic leaked into English context: '+key);
  assert(!/[A-Za-z]{2,}/.test(i18n.translations.ar[key]),'English leaked into Arabic context: '+key);
}
const shortcuts=read('ui/shortcuts.js');
assert(shortcuts.includes("['bookmarkMenu','bookmarks',"),'Bookmark menu shortcut must use the live bookmarks label');
for(const lang of ['ar','en'])assert(i18n.translations[lang].bookmarks,lang+' bookmarks shortcut label');
for(const method of ['reorder-tab','duplicate-tab','reload-tab','pin-tab',
  'mute-tab','close-tabs','move-tab-window','group-tab','save-page']){
  assert(main.includes("handle('"+method+"'"),'Main IPC handler missing: '+method);
  assert(preload.includes("'"+method+"'"),'Context-isolated preload missing: '+method);
}
assert(main.includes('on(\'page-title-updated\''),'Website title must come from actual Chromium page');
assert(main.includes('on(\'page-favicon-updated\''),'Real site favicon event missing');
// Stale since 0.9.149 (sami): the spinner and the progress line are gone; a loading tab (current or not) is outlined by its own sweeping gradient ring.
assert(ui.includes('tab-loading-ring')&&!ui.includes('tab-loading-wheel')&&!ui.includes('tab-loading-bar')&&read('ui/zen-sheet.css').includes('@keyframes kx-ring-turn'),'Tab loading outline missing');
{const a=read('ui/tab-anatomy.css');assert(/\.site-group:not\(\.split-group\):not\(\.accounts-open\) \.site-symbol::after\{[^}]*background:var\(--segs\)/.test(a)&&/\.tab-account-bar\.is-segmented\{[^}]*background:var\(--segs-v\)/.test(a)&&!/tab-loading-ring/.test(a.slice(a.indexOf('Account arcs'),a.indexOf('Account arcs')+1600)),'A multi-account site tile shows its account arcs (--segs) and list bar (--segs-v), with no change to the loading ring')}
// 0.9.162 (sami, asked more than once): two old rules still drew a line under a loading tab in the horizontal strip only.
for(const file of ['ui/design-tabs.css','ui/design-settings.css','ui/zen-sheet.css','ui/tab-management.css','ui/experience-v2.css'])
  assert(!/\.is-loading(?::not\([^)]*\))*::after\s*(?:,|\{(?!display:none))/.test(read(file)),'a loading tab must have no progress line, only its ring: '+file);
// Scope the loading check to the actual tabs controller and to the body of its finish handler.
{const source=read('electron/tabs-controller.js');
 const finish=/const finishLoading=\(\)=>\{([\s\S]*?)\r?\n    \};/.exec(source)?.[1];
 assert(finish&&source.includes("on('did-start-navigation'")&&source.includes("wc.on('did-finish-load',finishLoading)")&&
   source.includes("wc.on('did-stop-loading',finishLoading)")&&!/isLoadingMainFrame|isMainFrameLoading/.test(finish)&&
   !/on\('did-stop-loading'[^\n]*(isLoadingMainFrame|isMainFrameLoading)/.test(source),
   'Tab loading state must follow Chromium navigation/start/finish events without stale spinner retention');}
assert(ui.includes('e.target.closest(\'[data-activate]\')'),'Tab controls should bind to a real tab');
assert(ui.includes('showTabContext(+tab.dataset.activate,e.clientX,e.clientY)'),
  'Right-click tab must open a contextual menu at the mouse position');
assert(ui.includes("data-tab-action="),'Tab menu must be actionable');
assert(!ui.includes('data-tab-options')&&!css.includes('.tab-options'),
  'Per-tab ellipsis menu must stay removed; tab options open with right-click only');
assert(ui.includes("addEventListener('contextmenu'")&&ui.includes('showTabContext(+tab.dataset.activate'),
  'Right-click on a real tab must open its context menu');
assert(ui.includes('e.dataTransfer.setData'),'Tab dragging must use desktop drag events');
// Round 8: the drop slot comes from dropSlot() (pointer position among the tiles), not from the element under the pointer.
assert(ui.includes('api.reorderTab(moved,slot.target,slot.after)')&&ui.includes('function dropSlot'),'Dragging must invoke native reordering');
assert(ui.includes("popupMenu('bookmarks')"),'Ctrl+K should access bookmarks');
assert(ui.includes('api.savePage(tab.id)'), 'Ctrl+S should save current website');
assert(main.includes("SHORTCUTS.match(store.shortcuts,input)")&&main.includes("runCommand(p,command,t.id)"),
  'Website WebContents must intercept shortcuts');
assert(main.includes("dialog.showSaveDialog"),'Saving must allow users to choose a local destination');
assert(main.includes("savePage(output.filePath,'HTMLComplete')"),
  'Native save must include current HTML and linked assets');
assert(main.includes("app.getFileIcon(resolved,{size:'large'})"), 'Application icon should be extracted by Windows');
assert(main.includes('refreshMissingAppIcons()'), 'Preexisting application shortcuts need icon backfill');
assert(ui.includes('windows-app-icon'), 'App widget should display original PNG icon');
assert(ui.includes('app.icon?.length||0'),'Icon load must refresh app widget in dashboard');
assert(preview.includes('reorderTab:async') && preview.includes('savePage:async'),
  'Web UI preview needs realistic safe tab adapter without fake webpage saving');
assert(html.includes('id="tabContext"')&&html.includes('tab-management.css'),
  'Context menu and stylesheet must be linked from actual browser HTML');
assert(html.includes('role="tablist"')&&html.includes('aria-orientation="horizontal"'),
  'Tabs container must expose a horizontal semantic tablist');
assert(html.indexOf('id="tabs"')<html.indexOf('id="tabSearchButton"')&&html.indexOf('id="tabSearchButton"')<html.indexOf('id="newtab"'),
  'Sami (review 6): tab search follows the last tab, the new-tab button directly after it');
{const win=fs.readFileSync(path.join(__dirname,'..','electron','window-controller.js'),'utf8'),menus=fs.readFileSync(path.join(__dirname,'..','electron','context-menus.js'),'utf8');
 const managers=require('./ui-source.js').partSource('app-managers.js');
 assert(win.includes("win.on('system-context-menu',e=>{e.preventDefault();showTabStripMenu(p)})")&&/function showTabStripMenu\(p\)\{[\s\S]*?getCursorScreenPoint[\s\S]*?showTabStripContext\(/.test(menus)&&
  /function showTabStripContext\([\s\S]*?row\('newTab'[\s\S]*?row\('restoreTab'[\s\S]*?'tabStripHorizontal':'tabStripVertical'[\s\S]*?row\('tabSettings'[\s\S]*?placeAtPointer\(el,clientX,clientY\)/.test(managers)&&
  ui.includes("if(id==='verticalTabs'){pref.verticalTabs=pref.verticalTabs!==true;save();refresh();return}")&&ui.includes("if(id==='tabSettings')return kex.openCustomize('tabs');")&&
  i18n.translations.ar.tabStripVertical&&i18n.translations.ar.tabStripHorizontal&&i18n.translations.en.tabStripVertical&&i18n.translations.en.tabStripHorizontal,
  'Tab-strip menu opens where the right-click happened in both layouts, and labels its next layout in both languages');}
assert(ui.includes('window.KINAN_TAB_STRIP.layout(')&&ui.includes('tabOverflowItems=stripLayout.overflow'),
  'First tabs stay visible; overflow uses a separate menu');
assert(visual.includes('-webkit-app-region:drag')&&visual.includes('-webkit-app-region:no-drag')&&
  visual.includes('.tabstrip .brand,.tabstrip .tabs,.tabstrip .tab,.tabstrip button')&&
  visual.includes('.window-drag-spacer'),
  'Empty title-strip space must drag the native window while brand/tabs/buttons remain interactive');
assert(visual.includes('.tabs{')&&visual.includes('flex:1;max-width:none;overflow:hidden;direction:inherit')&&
  visual.includes('.tab-action{')&&
  visual.includes('html[dir="ltr"] .tabstrip{direction:ltr;padding:3px 158px 0 10px')&&
  visual.includes('html[dir="rtl"] .tabstrip{direction:rtl;padding:3px 10px 0 158px'),
  'Tabs must leave room for native drag space, follow the UI direction and keep + beside the tab strip');
{const flow=read('ui/tab-flow.js'),flowCss=read('ui/design-tabs.css');
 assert(html.indexOf('<script src="app-commands.js"></script>')<html.indexOf('<script src="tab-flow.js"></script>')&&read('scripts/build-web-preview.js').includes("'tab-flow.js'"),
  'Design v2 Flow: tab-flow.js loads after app-commands.js and ships in the web preview');
 assert(flow.includes("observe(tabs,{childList:true")&&flow.includes("const M=KinanMotion,still=M.reduced,time=()=>M.ms('--t-med');")&&flow.includes("easing:M.spring()")&&flow.includes("scaleX(1.06)")&&flow.includes("scaleY(1.06)"),
  'Design v2 Flow: one indicator glides with the spring easing and a 1.06 stretch on the travel axis, and stills under reduced motion');
 assert(flow.includes("fill.className='tab-flow-fill'")&&/\.tab-flow\{[^}]*width:0;height:0/.test(flowCss),
  'the indicator holder takes no width, so the strip width app-toolbar.js sums from #tabs children stays right');}
assert(css.includes('.tab.pinned')&&css.includes('.tab-group-dot'),
  'Pinned tabs and groups must have visible styles');
console.log('OK KINAN tab UX: real page titles, loading, drag, context, saved pages, bookmarks, icon extraction and preview.');
