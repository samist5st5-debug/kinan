'use strict';
// window.open popups (hark/popups), without Electron: the requested size is the page area, the window is built with
// the popup minimum before it is sized (a normal window's 560 minimum clamped a 420-wide sign-in popup), and the shell
// knows a popup window so it can show only the read-only address bar and the window buttons.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const POLICY=require('../electron/popup-policy.js');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/\r\n/g,'\n');
assert.deepEqual(POLICY.popupBox('popup,width=420,height=330'),{width:420,height:330,x:undefined,y:undefined},'features are read as before');
assert.equal(typeof POLICY.popupWindowSize,'function','popup-policy.js sizes the window from the page area');
assert.deepEqual(POLICY.POPUP_MIN,{width:360,height:300},'the popup minimum is the smallest page area popupBox gives');
assert.deepEqual(POLICY.popupWindowSize({width:420,height:330},41),{width:420,height:371},'the chrome is added on top of the requested page height');
assert.deepEqual(POLICY.popupWindowSize({width:800,height:600},40.6),{width:800,height:641},'device pixels round up, the page is never shorter than asked');
assert.deepEqual(POLICY.popupWindowSize({width:420,height:330},-5),{width:420,height:330},'a bad chrome height adds nothing');
assert.deepEqual(POLICY.popupWindowSize({width:420,height:330},999),{width:420,height:330+POLICY.POPUP_CHROME_MAX},'the chrome allowance is capped');
const win=read('electron/window-controller.js');
const ctor=win.slice(win.indexOf('const win=new BrowserWindow({'),win.indexOf('const ui=new WebContentsView('));
assert(/minWidth:box\?POPUP_MIN\.width:WINDOW_MIN\.width,minHeight:box\?POPUP_MIN\.height:WINDOW_MIN\.height/.test(ctor),'a popup gets its minimum in the constructor, before its size applies');
assert(/useContentSize:!!box/.test(ctor),'a popup sizes its content, not its frame');
assert(read('electron/main.js').includes('popupWindow:!!p.popupWindow'),'the shell state says whether the window is a popup');
const css=read('ui/popup-window.css'),html=read('ui/index.html');
assert(html.includes('<link rel="stylesheet" href="popup-window.css">'),'the popup chrome style is loaded');
assert(html.indexOf('popup-window.css')>html.indexOf('canvas.css')&&html.indexOf('popup-window.css')<html.indexOf('design-v2.css'),'and loaded after the other chrome styles, just before the design files (which stay last, design-v2-qa.js)');
assert(!/#[0-9a-f]{3,8}\b|rgb\(|https?:/i.test(css),'theme variables only, no colours or remote assets');
for(const rule of ['html[dir="rtl"] body.popup-window','html[dir="ltr"] body.popup-window'])assert(css.includes(rule),'both directions laid out: '+rule);
// The popup bar is a drag region that comes after .window-controls in the document, so it must end where the buttons begin:
// room reserved with padding keeps the drag box under close, maximize and minimize and the OS swallows real clicks on them
// (popup close fix 2026-12-14; scripts/popup-window-runtime.js checks the laid-out boxes and a real click).
{const nav=css.match(/body\.popup-window \.navigation\{[^}]*\}/);assert(nav&&nav[0].includes('-webkit-app-region:drag'),'the popup bar is the window drag area');
 for(const [dir,side,other] of [['rtl','left','right'],['ltr','right','left']]){
  const m=css.match(new RegExp('html\\[dir="'+dir+'"\\] body\\.popup-window \\.navigation\\{([^}]*)\\}'));assert(m,dir+': the popup bar rule exists');
  assert(new RegExp('(^|;)margin-'+side+':144px(;|$)').test(m[1]),dir+': the room for the window buttons (3 x 48px) is a margin-'+side+', outside the drag box: '+m[1]);
  assert(!new RegExp('padding-'+side+':(1[0-9]{2}|[2-9][0-9]{2})px').test(m[1]),dir+': no wide padding-'+side+' (the drag box would cover the window buttons): '+m[1]);
  assert(new RegExp('padding-'+other+':8px').test(m[1])&&new RegExp('padding-'+side+':8px').test(m[1]),dir+': 8px inner padding both sides, so the address keeps its place (144 + 8 = 152)');
 }}
assert(require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n').includes("document.body.classList.toggle('popup-window',popup)"),'the shell marks a popup window');
assert(require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n').includes("const popup=browser.popupWindow===true&&browser.tabs.length<2;"),'a popup that gains a second tab shows the full chrome again, or that tab could not be reached');
console.log('PASS popup window: page-area sizing math, popup minimum before sizing, shell knows popup windows, chrome styled with theme variables in both directions, window buttons outside the popup bar drag box.');
