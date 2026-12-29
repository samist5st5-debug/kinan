'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// A cold taskbar launch creates only the floating card; the ordinary icon can still open the main browser.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-launch-'));app.setPath('userData',dir);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(dir,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:false}));
process.argv.push('--kinan-floating-window');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn){const end=Date.now()+15000;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout '+label)}
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating launch deadline\n');app.exit(1)},50000);
(async()=>{try{
 await app.whenReady();let bar;
 await until('cold floating',()=>{bar=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html'));return bar&&!bar.webContents.isLoading()});
 assert(!BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 app.emit('second-instance',{},['kinan.exe'],dir,{});let normal;
 await until('main opens while floating',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&normal.webContents.executeJavaScript('typeof kinan!=="undefined"&&kinan.state().then(s=>!!s.activeId)')});
 assert(!bar.isDestroyed());
 void bar.webContents.executeJavaScript('void floating.action("close")').catch(()=>{});await until('closed card',()=>bar.isDestroyed());
 assert.equal((await readFixtureProfile(dir)).floatingBrowserEnabled,false);
 app.emit('second-instance',{},['kinan.exe'],dir,{});await pause(250);
 assert(!BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html')));
 app.emit('second-instance',{},['kinan.exe','--kinan-floating-window'],dir,{});await until('explicit taskbar reopen',()=>BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html')));
 fs.writeSync(1,'PASS floating launch Electron: cold floating-only flag, normal icon creates main independently, X persists off, normal icon does not revive card, explicit floating flag reopens it. Windows shell integration remains a native acceptance gate.\n');clearTimeout(deadline);app.exit(0);
}catch(e){fs.writeSync(2,'FAIL floating launch '+e.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
