'use strict';
// Live check (owner, Windows 0.9.166, bug 6): opening a popup (tab search, the main menu) made the tab strip / address bar
// and the bookmarks bar shake. Raising the shell above the page for a popup took the shell's view out of the window and
// put it back (restack in electron/view-layout.js); for that moment the bars, which the shell draws, were gone and
// Windows repainted them (the same shake sami saw on the tab hover card, fixed by moving the shell alone). Opening and
// closing a popup must keep the shell in the window (only its order changes) and keep the bars where they are.
// Run: npm run check:popup-steady
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-popup-steady-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL popup steady deadline');app.exit(1)},120000);
const BARS=`(()=>{const q=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r?[r.top,r.left,r.width,r.height].map(n=>Math.round(n*10)/10).join(','):''};
 return [q('.tabstrip'),q('#address'),q('#bookmarkBar')].join('|')})()`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(500);
 // Every time the shell's view leaves the window.
 const shellOut=[],root=win.contentView,remove=root.removeChildView.bind(root);
 root.removeChildView=view=>{if(view?.webContents===win.webContents)shellOut.push(new Error().stack.split('\n')[2]?.trim());return remove(view)};
 const raised=()=>{const kids=root.children;return kids.length&&kids[kids.length-1].webContents===win.webContents};
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(400);
  for(const [name,open,close,shown] of [
   ['tab search','openTabOverflow()','closeTabOverflow()',`!document.getElementById('tabOverflowMenu').hidden`],
   ['main menu',`document.getElementById('mainmenu').click()`,'hideMenu()',`!document.getElementById('menu').hidden`]]){
   const before=await js(BARS);shellOut.length=0;
   await js(open+';1');await until(lang+' '+name+' open',()=>js(shown));await until(lang+' '+name+': shell raised',()=>raised(),3000);await pause(200);
   const during=await js(BARS);
   await js(close+';1');await until(lang+' '+name+' closed',async()=>!(await js(shown)));await pause(300);
   assert.deepEqual(shellOut,[],lang+' '+name+': the shell stays in the window while the popup opens and closes (taken out at '+shellOut.join(' / ')+')');
   assert.equal(during,before,lang+' '+name+': the bars do not move while the popup is open');
   assert.equal(await js(BARS),before,lang+' '+name+': the bars are where they were after it closes');
   console.log('OK popup steady '+lang+' '+name);
  }
 }
 console.log('PASS popup steady runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
