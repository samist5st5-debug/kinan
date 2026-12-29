'use strict';
// Zoom bubble, Chrome-style group menu and Ctrl/Shift tab selection: wiring checks (the live behaviour is in the app).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {appSource}=require('./ui-source.js'),src=appSource(),root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const main=read('electron/page-channels-ipc.js')+read('electron/context-menus.js');
// The bubble is sent by the shared zoom level (electron/browser-zoom.js) to the window the wheel or shortcut came from.
assert(read('electron/browser-zoom.js').includes("'kinan:page-zoom-bubble'")&&/ZOOM\.step\(payload\.direction,owner\.p\)/.test(main)&&/ZOOM\.reset\(p\)/.test(main),'wheel and shortcut zoom tell the shell to show the bubble');
assert(read('electron/preload.js').includes('onPageZoomBubble')&&src.includes('api.onPageZoomBubble?.(showZoomBubble)'),'bubble event is wired through the preload');
assert(src.includes("'zoomBubble','groupPopover'"),'bubble and group menu lift the shell above the page');
const colors=require('../electron/group-colors.js');
assert.equal(colors.GROUP_COLORS.length,9);assert(colors.validGroupColor('teal')&&colors.validGroupColor('orange')&&!colors.validGroupColor('x"y'));
for(let n=0;n<30;n++)assert(colors.GROUP_COLORS.includes(colors.nextGroupColor(n))&&colors.nextGroupColor(n)!=='grey');
const css=read('ui/tab-management.css');
for(const c of colors.GROUP_COLORS)assert(css.includes('.gp-color.tab-group-'+c),'swatch colour '+c);
assert(src.includes('selectedTabs.has(tab.id)?\'multi-selected \'')&&src.includes('function selectTabs(id,range)')&&src.includes('e.ctrlKey||e.metaKey||e.shiftKey'),'Ctrl and Shift select tabs');
assert(src.includes('function multiTabAction')&&src.includes("api.moveTabWindow(ids)"),'selected tabs act together');
const i18n=require('../ui/i18n.js');
for(const k of ['zoomBubbleReset','groupNewTab','groupToWindow','groupDelete','tabsSelected','tabsCloseSelected','tabColor_red'])for(const l of ['ar','en'])assert(i18n.translations[l][k],k+' '+l);
console.log('PASS zoom bubble, tab group menu and tab selection are wired.');