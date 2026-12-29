'use strict';
// Native backing regression with GPU enabled: 20 minimize/restore cycles per theme.
// Taskbar thumbnail composition remains a separate Windows visual acceptance gate.
// Run: npm run check:window-background
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-window-background-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',uiPreferences:{theme:'light',dashboardLayout:{look:{accent:'goldenHour'}}}}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL window background deadline');app.exit(1)},120000);
// Since owner 2026-12-12 (minimise flash) the backing is the measured average of what the window shows
// (window-backing.js, check:window-backing), no longer the theme's neutral colour: here it must settle and then
// stay exactly as it is through every minimise and restore.
async function same(label){
 let last=null,still=0;
 await until(label+': settled native backing',async()=>{const now=win.getBackgroundColor();still=now===last?still+1:0;last=now;await pause(250);return still>=6},15000);
 const before=win.getBackgroundColor();console.log('INFO '+label+' backing '+before);
 for(let i=0;i<20;i++){
  win.minimize();await pause(100);assert.equal(win.getBackgroundColor(),before,'minimize must not repaint');
  win.restore();await pause(100);assert.equal(win.getBackgroundColor(),before,'restore must not repaint');
 }
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&homeActive()')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(1200);
 await same('golden hour, light (as saved)');console.log('OK window background at start');
 for(const [label,code] of [['meadow, light (changed live)',`pref.look.accent='meadow'`],['meadow, dark (changed live)',`pref.theme='midnight'`]]){
  await js(code+';save();applyTheme();applyWallpaper();render();1');await pause(900);
  await same(label);console.log('OK window background '+label);
 }
 console.log('PASS window background runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
