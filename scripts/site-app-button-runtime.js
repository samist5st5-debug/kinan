'use strict';
// Live check (owner 2026-12-11): site apps are part of the browser, not an add-on. The address bar offers
// «تثبيت {site} كتطبيق» / "Install {site} as an app" on an http(s) page, before the translate button; pressing it
// installs the site, and every window then shows «فتح في التطبيق» / "Open in app" for that origin, which opens the
// app window. No button on KINAN's own pages; Settings has its own «تطبيقات المواقع» page in the Browsing group.
// Run: npm run check:site-app-button
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-site-app-button-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const LANG=process.env.KINAN_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:LANG}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const ORIGIN='https://www.mail-site.com';
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=12000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL site app button: deadline');app.exit(1)},120000);
const BTN=`(()=>{const b=document.getElementById('siteAppButton'),tr=document.getElementById('translateButton');if(!b)return {exists:false};
 const kids=[...b.parentElement.children];return {exists:true,hidden:b.hidden||getComputedStyle(b).display==='none',state:b.dataset.siteApp||'',title:b.dataset.kTip||'',aria:b.getAttribute('aria-label'),
 icon:[...(b.querySelector('svg.ki')?.classList||[])].find(c=>c.startsWith('ki-')&&c!=='ki-flip')?.slice(3)||'',beforeTranslate:kids.indexOf(b)<kids.indexOf(tr),cls:b.className}})()`;
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>{const u=new URL(request.url);
  if(u.hostname!=='www.mail-site.com')return new Response('',{status:404});
  return new Response('<!doctype html><meta charset=utf-8><title>Mail</title><p>inbox',{headers:{'content-type':'text/html; charset=utf-8'}})});
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(300);
 // KINAN's home page: no button.
 let b=await js(BTN);assert(b.exists,'#siteAppButton exists in the address bar');assert(b.hidden,'no site-app button on KINAN\'s home page');
 await js('kinan.newTab('+JSON.stringify(ORIGIN+'/inbox')+');1');
 await until('install offered',async()=>{const x=await js(BTN);return !x.hidden&&x.state==='install'});
 b=await js(BTN);console.log('INFO install',JSON.stringify(b));
 const want=LANG==='en'?'Install mail-site.com as an app':'تثبيت mail-site.com كتطبيق';
 assert.equal(b.title,want,'install tooltip names the site');assert.equal(b.aria,want);assert.equal(b.icon,'app-install');
 assert(b.beforeTranslate,'the button sits before the translate button');assert(/\bconnection-button\b/.test(b.cls),'the address bar\'s own button style');
 const before=BrowserWindow.getAllWindows().length;
 await js(`document.getElementById('siteAppButton').click();1`);
 await until('open offered',async()=>(await js(BTN)).state==='open');
 b=await js(BTN);console.log('INFO open',JSON.stringify(b));
 const openWant=LANG==='en'?'Open in app':'فتح في التطبيق';
 assert.equal(b.title,openWant);assert.equal(b.aria,openWant);assert.equal(b.icon,'app-open');
 const apps=await js('kinan.siteAppsList()');assert.equal(apps.apps.length,1,'one app installed');assert.equal(new URL(apps.apps[0].url).origin,ORIGIN);
 // Same origin, another page: still «open».
 await js('kinan.newTab('+JSON.stringify(ORIGIN+'/settings/x')+');1');await pause(800);
 await until('open on another page of the site',async()=>(await js(BTN)).state==='open');
 const appWin=()=>BrowserWindow.getAllWindows().find(w=>w!==win&&!w.isDestroyed()&&w.webContents.getURL().startsWith(ORIGIN));
 assert(!appWin(),'installing does not open the app window by itself');
 await js(`document.getElementById('siteAppButton').click();1`);
 await until('app window',()=>!!appWin());assert(BrowserWindow.getAllWindows().length>before,'the app window opened');
 // Uninstalling from Settings brings «install» back.
 await js('kinan.siteAppsUninstall({id:'+JSON.stringify(apps.apps[0].id)+',clearData:false});1');
 await until('install again after uninstall',async()=>(await js(BTN)).state==='install');
 // Settings: «تطبيقات المواقع» is a page of its own in the Browsing group, not an add-on card.
 await js(`kex.openSettings('siteApps');1`);
 await until('site apps page',()=>js(`!!document.getElementById('kxSiteAppsInstallCurrent')`),8000);
 const page=await js(`(()=>{const body=document.getElementById('kxSiteAppsBody');const card=body?.closest('.kx-group');return {body:!!body,addon:!!card?.closest('[data-addon],.kx-addon')||!!card?.dataset.addon||!!card?.classList.contains('kx-addon'),
  install:!!document.getElementById('kxSiteAppsInstallCurrent')}})()`);
 console.log('INFO settings',JSON.stringify(page));
 assert(page.body,'Settings › site apps shows the apps');assert(!page.addon,'the site apps card is not an add-on card');assert(page.install,'install current site from Settings is kept');
 console.log('PASS site app button ('+LANG+'): install on an http(s) page before translate, «open in app» for the installed origin in every tab, opens the app window, uninstall brings install back, own Settings page');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL site app button:',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
