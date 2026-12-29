'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Live check (owner, Windows, 2026-12-11 item 4): «سلوك الصفحة» in the site information popover on a site that blocks
// copying and the right-click (www.recipes-site.com, served in-browser). The
// autoplay choice and «السماح بالنسخ والنقر الأيمن دائماً» show the saved state, a change is saved, the page reloads
// and obeys it, and turning it back restores the site's own behaviour. Copy/right-click is on by default for every site
// (owner decision 2026-12-11), a site can turn it off, and Settings has the global switch. A web app with right-click
// menus of its own (youtube.com, page-behavior.js OWN_MENU_APPS) keeps its menu and its own copy by default, the popover
// says why, the switch forces KINAN's menu there, and Shift+right-click opens KINAN's menu whatever the switch says.
// Run: npm run check:page-behavior
const {app,BrowserWindow,webContents,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-behavior-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
// One second of silence (8 kHz, 8-bit mono WAV), looped. Played by a muted <video>: Chromium lets muted autoplay start
// only for a video element (youtube.com is also on its preloaded media list, which an ordinary site is not).
const wav=(()=>{const n=8000,b=Buffer.alloc(44+n);b.write('RIFF',0);b.writeUInt32LE(36+n,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
 b.writeUInt32LE(8000,24);b.writeUInt32LE(8000,28);b.writeUInt16LE(1,32);b.writeUInt16LE(8,34);b.write('data',36);b.writeUInt32LE(n,40);b.fill(128,44);return b})();
const PAGE='<!doctype html><meta charset=utf-8><title>Recipes</title><style>body{user-select:none;-webkit-user-select:none}</style>'+
 '<p id=t>Some text the site does not let you copy</p><video id=a src="/a.wav" autoplay muted loop></video>'+
 '<script>window.__menus=0;document.addEventListener("contextmenu",e=>{window.__menus++;e.preventDefault()});document.addEventListener("copy",e=>e.preventDefault())</script>';
// A web app that shows its own menu at the pointer and copies through its own handler (as Docs/Sheets do).
const APP_PAGE='<!doctype html><meta charset=utf-8><title>YouTube</title><style>body{user-select:none;-webkit-user-select:none}#m{position:fixed;background:#fff;border:1px solid #888;padding:6px}</style>'+
 '<p id=t>A web app with its own menu</p><audio id=a src="/a.wav" autoplay muted loop></audio>'+
 '<script>window.__menus=0;document.addEventListener("contextmenu",e=>{window.__menus++;e.preventDefault();let m=document.getElementById("m");'+
 'if(!m){m=document.createElement("div");m.id="m";m.textContent="App menu";document.body.append(m)}m.style.left=e.clientX+"px";m.style.top=e.clientY+"px"})</script>';
let win;const ORIGIN='https://www.recipes-site.com',APP='https://www.youtube.com';let host=ORIGIN;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=12000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL page behavior: deadline');app.exit(1)},260000);
const site=()=>webContents.getAllWebContents().find(w=>w.getURL().startsWith(host+'/'));
// Every time the browser's own right-click menu is asked for on a page (Electron's context-menu event).
const browserMenus=new Map();
function countMenus(wc){if(browserMenus.has(wc.id))return;browserMenus.set(wc.id,0);wc.on('context-menu',()=>browserMenus.set(wc.id,browserMenus.get(wc.id)+1))}
async function pageState(shift=false){
 let wc;await until('page loaded',()=>{wc=site();return wc&&!wc.isLoading()});await pause(700);countMenus(wc);const kinanBefore=browserMenus.get(wc.id);
 const modifiers=shift?['shift']:[];
 const view=win.contentView.children.find(v=>v.webContents===wc),b=view.getBounds(),x=Math.round(b.width/2),y=40;
 const before=await wc.executeJavaScript('window.__menus');
 wc.focus();if(shift){wc.sendInputEvent({type:'keyDown',keyCode:'Shift',modifiers});await pause(50)}
 wc.sendInputEvent({type:'mouseDown',button:'right',x,y,clickCount:1,modifiers});wc.sendInputEvent({type:'mouseUp',button:'right',x,y,clickCount:1,modifiers});
 if(shift)wc.sendInputEvent({type:'keyUp',keyCode:'Shift'});
 await pause(500);const kinanMenus=browserMenus.get(wc.id)-kinanBefore;
 await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));closeAllPopups(true);1`);
 return{kinanMenus,...await wc.executeJavaScript(`({menusSeen:window.__menus-${before},select:getComputedStyle(document.getElementById('t')).userSelect,paused:document.getElementById('a').paused})`)};
}
const POP=`(()=>{const p=$('siteInfoPopover'),a=p.querySelector('[data-page-behavior-autoplay]'),c=p.querySelector('[data-page-behavior-copy]');return{open:!p.hidden,autoplay:a?a.value:null,copy:c?c.checked:null,ownMenus:!!p.querySelector('[data-page-behavior-own-menus]')}})()`;
async function popover(){await js('closeAllPopups(true);1');await js('openSiteInfo("settings");1');await until('popover',async()=>(await js(POP)).copy!==null);await pause(600);return js(POP)}
async function change(kind,value){
 const wc=site(),id=wc.id,nav=new Promise(r=>wc.once('did-finish-load',r));
 await js(`(()=>{const p=$('siteInfoPopover'),el=p.querySelector('[data-page-behavior-${kind}]');${kind==='copy'?'el.click()':'el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("change",{bubbles:true}))'};return 1})()`);
 await Promise.race([nav,pause(6000).then(()=>{throw Error(kind+' '+value+': the page did not reload')})]);assert.equal(site().id,id);
}
(async()=>{try{
 await app.whenReady();
 // youtube.com is HSTS-preloaded: the page is answered for https inside the browser, nothing leaves the machine.
 await session.defaultSession.protocol.handle('https',request=>{const u=new URL(request.url);
  if(u.hostname==='news.example.org')return new Response('<!doctype html><title>News</title><p>news',{headers:{'content-type':'text/html; charset=utf-8'}});
  if(u.hostname!=='www.recipes-site.com'&&u.hostname!=='www.youtube.com')return new Response('',{status:404});
  if(u.pathname==='/a.wav')return new Response(wav,{headers:{'content-type':'audio/wav'}});
  return new Response(u.hostname==='www.youtube.com'?APP_PAGE:PAGE,{headers:{'content-type':'text/html; charset=utf-8'}})});
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(300);
 await js('kinan.newTab('+JSON.stringify(ORIGIN+'/watch')+');1');
 // 1. Default: copy and right-click allowed on every site (the site's blockers do not run), autoplay as the browser does.
 let s=await pageState(),pop=await popover();
 console.log('INFO default',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(pop.copy,true,'the switch shows copy/right-click allowed by default');
 assert.equal(pop.autoplay,'default','autoplay shows Default');
 assert.equal(s.menusSeen,0,'by default the site cannot cancel the right-click');assert.equal(s.kinanMenus,1,'by default KINAN\'s menu opens');
 assert.equal(pop.ownMenus,false,'an ordinary site has no own-menus note');assert.equal(s.select,'text','by default text can be selected');
 assert.equal(s.paused,false,'by default the muted media plays as the browser allows');
 // 2. Off for this site: the site's own handlers and styles return, after the reload.
 await change('copy');s=await pageState();pop=await popover();console.log('INFO copy off',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(pop.copy,false,'the switch shows off after turning it off');assert.equal(s.menusSeen,1,'off: the site handles its right-click');assert.equal(s.select,'none','off: the site keeps text unselectable');
 // 3. On again.
 await change('copy');s=await pageState();pop=await popover();console.log('INFO copy on',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(pop.copy,true,'the switch shows on again');assert.equal(s.menusSeen,0,'on again: right-click allowed');
 // 4. Autoplay: block holds the muted media back; back to Default lets it play.
 await change('autoplay','block');s=await pageState();pop=await popover();console.log('INFO autoplay block',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(pop.autoplay,'block','the select shows Always block');assert.equal(s.paused,true,'block: the media waits');
 await change('autoplay','allow');s=await pageState();pop=await popover();console.log('INFO autoplay allow',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(pop.autoplay,'allow','the select shows Allow');assert.equal(s.paused,false,'allow: the media plays');
 // Arriving from another site: the new page gets youtube.com's choice, not the page it leaves (the tab's stored address
 // still named the old page while the new document asked).
 await change('autoplay','block');await js('closeAllPopups(true);1');
 await js('navigate("https://news.example.org/")');await until('other site',()=>js(`(browser.tabs.find(t=>t.id===browser.activeId)?.url||'').includes('news.example.org')`));await pause(500);
 await js('navigate('+JSON.stringify(ORIGIN+'/watch?v=2')+')');s=await pageState();console.log('INFO arrived from another site',JSON.stringify(s));
 assert.equal(s.paused,true,'arriving from another site: the site\'s block applies at once');
 pop=await popover();await change('autoplay','default');pop=await popover();assert.equal(pop.autoplay,'default','the select shows Default again');
 // 5. Saved in the profile, and the global switch in Settings.
 await js('closeAllPopups(true);1');
 const saved=(await readFixtureProfile(profile)).pageBehavior||{};
 console.log('INFO saved',JSON.stringify(saved));
 assert.equal(saved.sites?.['recipes-site.com']?.allowCopy,undefined,'on again matches the default: nothing left saved for the site');
 // 6. A web app with its own right-click menu (youtube.com): by default its menu opens and KINAN's does not; the popover
 // shows the switch off with the reason; Shift+right-click opens KINAN's menu; the switch forces KINAN's menu (saved),
 // and off again is the app default (nothing saved).
 host=APP;await js('kinan.newTab('+JSON.stringify(APP+'/watch')+');1');
 s=await pageState();pop=await popover();console.log('INFO app default',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(s.menusSeen,1,'the app shows its own menu');assert.equal(s.kinanMenus,0,'KINAN\'s menu does not cover the app\'s');
 assert.equal(s.select,'none','the app\'s own selection styles stay');
 assert.equal(pop.copy,false,'the switch shows off for the app');assert.equal(pop.ownMenus,true,'the popover says the app keeps its menus');
 await js('closeAllPopups(true);1');
 s=await pageState(true);console.log('INFO app shift',JSON.stringify(s));
 assert.equal(s.menusSeen,0,'Shift+right-click: the app does not see the press');assert.equal(s.kinanMenus,1,'Shift+right-click opens KINAN\'s menu');
 await popover();await change('copy');s=await pageState();pop=await popover();console.log('INFO app forced',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(pop.copy,true,'the switch shows on');assert.equal(pop.ownMenus,false,'no note once the person chose');
 assert.equal(s.menusSeen,0,'forced: the app does not see the right-click');assert.equal(s.kinanMenus,1,'forced: KINAN\'s menu');
 assert.equal((await readFixtureProfile(profile)).pageBehavior?.sites?.['youtube.com']?.allowCopy,true,'forcing the app is saved');
 await change('copy');s=await pageState();pop=await popover();console.log('INFO app default again',JSON.stringify(s),JSON.stringify(pop));
 assert.equal(s.menusSeen,1,'off again: the app\'s menu');assert.equal(pop.ownMenus,true);
 assert.equal((await readFixtureProfile(profile)).pageBehavior?.sites?.['youtube.com'],undefined,'off again is the app default: nothing saved');
 // On an ordinary site turned off, Shift+right-click still opens KINAN's menu.
 await js('closeAllPopups(true);1');host=ORIGIN+'/page';await js('kinan.newTab('+JSON.stringify(ORIGIN+'/page/x')+');1');
 await popover();await change('copy');await js('closeAllPopups(true);1');s=await pageState(true);console.log('INFO off site shift',JSON.stringify(s));
 assert.equal(s.kinanMenus,1,'a site turned off: Shift+right-click opens KINAN\'s menu');assert.equal(s.menusSeen,0);
 await popover();await change('copy');await js('closeAllPopups(true);1');
 await js('kex.openSettings("privacy");1');
 await until('global copy switch',()=>js(`!!document.querySelector('[data-kx-copy-global]')`),8000);
 assert.equal(await js(`document.querySelector('[data-kx-copy-global]').checked`),true,'Settings shows the global switch on');
 console.log('PASS page behavior: autoplay and copy/right-click show, save, reload, apply and restore; copy on by default; web apps keep their own menus unless forced; Shift+right-click opens KINAN\'s menu');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL page behavior',e.stack||e);app.exit(1)}})();
