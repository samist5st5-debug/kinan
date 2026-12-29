'use strict';
// window.close() and KINAN's «unexpected error» box (Node only; the live check is scripts/window-close-runtime.js,
// npm run check:window-close, under Electron).
// Cause (2026-12-04, signing in to hark.com): the sign-in ends on a page that calls window.close(). Electron lets any
// script close its page (Chromium's «only windows a script opened» rule is off), so the tab's page was destroyed while
// the tab still pointed at it: a grey empty tab, and the next state push read `t.view.webContents.isDestroyed()` on a
// page whose webContents was gone, threw in the main process and raised «حدث خطأ غير متوقع في كنان».
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const preload=read('electron/page-preload.js'),main=read('electron/main.js'),tabs=read('electron/tabs-controller.js');
const {POLICY}=require('../electron/channel-policy.js');
let n=0;const ok=(cond,label)=>{assert(cond,label);n++};

// 1) Chrome's rule, in one place.
const {mayScriptClose}=require('../electron/script-close.js');
ok(mayScriptClose({openedByScript:true,historyLength:5})===true,'a window a script opened may close itself');
ok(mayScriptClose({openedByScript:false,historyLength:1})===true,'a one-page tab may close itself');
ok(mayScriptClose({openedByScript:false,historyLength:0})===true,'a tab with no committed entry may close itself');
ok(mayScriptClose({openedByScript:false,historyLength:3})===false,'a tab with history stays (Chrome ignores window.close there)');
ok(mayScriptClose({})===false&&mayScriptClose()===false,'unknown: the tab stays');

// 2) The page's window.close() asks KINAN instead of destroying the page (top frame only), with a guarded channel.
ok(/kinan:page-close-request/.test(preload),'page-preload sends kinan:page-close-request');
ok(/window===window\.top[^\n]*page-close-request|page-close-request[^\n]*window===window\.top/.test(preload),'only the top frame replaces window.close');
const handler=main.slice(main.indexOf("ipcMain.on('kinan:page-close-request'"));
ok(main.includes("ipcMain.on('kinan:page-close-request'"),'main listens for kinan:page-close-request');
ok(/findPageOwner\(event\.sender\)/.test(handler.slice(0,600))&&/senderFrame/.test(handler.slice(0,600))&&/mainFrame/.test(handler.slice(0,600)),'sender check: a tab\'s own page, its top frame');
ok(/mayScriptClose\(/.test(handler.slice(0,900)),'main applies Chrome\'s rule');
ok(POLICY['page-close-request']&&POLICY['page-close-request'].private==='session'&&POLICY['page-close-request'].writes==='none','channel policy for page-close-request');

// 3) A page destroyed anyway (a frame that bypassed the guard) closes its tab cleanly instead of leaving a dead tab.
const destroyed=tabs.slice(tabs.indexOf("wc.once('destroyed'"),tabs.indexOf("wc.once('destroyed'")+700);
ok(/t\.view===view&&p\.tabs\.includes\(t\)/.test(destroyed)&&!/if\(t\.nativePopup&&t\.view===view/.test(destroyed),'any tab whose page is destroyed under it closes (not only popups)');

// 4) The state snapshot never reads a gone page's webContents.
ok(!/t\.view&&!t\.view\.webContents\.isDestroyed\(\)/.test(main),'state(): siteDark reads liveContents(t), not t.view.webContents');

// 5) A non-fatal error (touching a page Chromium already destroyed) is logged without the scary box.
const {isNonFatal}=require('../electron/uncaught-policy.js');
ok(isNonFatal(new TypeError("Cannot read properties of undefined (reading 'isDestroyed')")),'reading a gone page is non-fatal');
ok(isNonFatal(new Error('Object has been destroyed')),'Electron\'s destroyed-object error is non-fatal');
ok(isNonFatal(Object.assign(new Error('write EPIPE'),{code:'EPIPE'})),'EPIPE is non-fatal');
ok(!isNonFatal(new TypeError("Cannot read properties of undefined (reading 'bookmarks')")),'other errors still suggest a restart');
ok(!isNonFatal(new RangeError('Maximum call stack size exceeded'))&&!isNonFatal(null),'other errors and nothing at all are not waved through');
const uncaught=main.slice(main.indexOf("process.on('uncaughtException'"),main.indexOf("process.on('uncaughtException'")+500);
ok(/isNonFatal\(error\)/.test(uncaught)&&uncaught.indexOf('isNonFatal(error)')<uncaught.indexOf('recoverFromUncaught()'),'main logs a non-fatal error and returns before the restart box');

console.log('window-close-qa: '+n+' checks passed');
