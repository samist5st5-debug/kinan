'use strict';
// Live check (Electron), owner 2026-12-12 (screenshot image-2492ab0a7a9a.webp: in full screen the banner says «للخروج
// من وضع "ملء الشاشة"، اضغط مع الاستمرار على Esc», yet Esc did nothing in KINAN's main window after F11).
// Real key presses (webContents.sendInputEvent) in a real KINAN window, Arabic shell:
//  1. focus in the page: F11 enters full screen, one Esc leaves it;
//  2. focus in the shell (Home, nothing open): F11 enters, one Esc leaves it;
//  3. focus in the shell with a popup open (main menu): the first Esc closes only the popup and the window stays in
//     full screen, the next Esc leaves full screen;
//  4. holding Esc (keyDown, then auto-repeated keyDowns for 1.6 s, then keyUp) leaves full screen too, so the
//     banner's «اضغط مع الاستمرار» is true as well as a plain press;
//  5. a page's own full screen (a video, requestFullscreen) without F11: one Esc leaves it and the window;
//  6. F11 first, then the page's video full screen: the first Esc leaves only the video (the window stays in full
//     screen), the next Esc leaves F11;
//  7. outside full screen Esc still reaches the page (sites keep Esc for their own dialogs), and a site's Esc is not
//     turned into anything by KINAN.
// KINAN_FS_SHOTS=dir keeps window pictures (capturePage) of each step and, where the X display can be read (Linux,
// `import`), the whole screen with any banner Chromium might draw. Run: npm run check:fullscreen-esc
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-fullscreen-esc-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const SHOTS=process.env.KINAN_FS_SHOTS||'';
const PAGE='<!doctype html><meta charset=utf-8><title>FS</title><style>html,body{margin:0;height:100%;background:#2d5d8a;color:#fff;font:20px sans-serif}'+
 '#v{width:320px;height:180px;background:#111;margin:40px}</style><h1>Fullscreen fixture</h1><div id=v></div>'+
 '<script>window.escs=0;addEventListener("keydown",e=>{if(e.key==="Escape")window.escs++})</script>';
let win,server,page;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(fn,ms=4000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return true}catch{}await pause(50)}return false}
const check=(ok,msg)=>{if(ok){passed++;console.log('ok   '+msg)}else{failures.push(msg);console.log('FAIL '+msg)}};
const deadline=setTimeout(()=>{console.error('FAIL fullscreen esc deadline');app.exit(1)},150000);
function press(wc,keyCode){wc.sendInputEvent({type:'keyDown',keyCode});wc.sendInputEvent({type:'char',keyCode});wc.sendInputEvent({type:'keyUp',keyCode})}
function escDown(wc,repeat){wc.sendInputEvent({type:'keyDown',keyCode:'Escape',modifiers:repeat?['isAutoRepeat']:[]})}
async function shot(name){
 if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});
 try{const image=await win.capturePage();fs.writeFileSync(path.join(SHOTS,'fullscreen-esc-'+name+'.png'),image.toPNG())}catch(e){console.log('INFO capturePage '+name+': '+e.message)}
 // The whole X screen: a banner Chromium drew in a widget of its own would only show here (Linux test machines).
 if(process.platform==='linux'&&process.env.DISPLAY){try{require('node:child_process').spawnSync('import',['-window','root',path.join(SHOTS,'fullscreen-esc-'+name+'-screen.png')],{timeout:8000})}catch{}}
}
async function leaveAll(){
 if(page&&!page.isDestroyed())await page.executeJavaScript('document.fullscreenElement?document.exitFullscreen():0',true).catch(()=>{});
 if(win.isFullScreen()){win.setFullScreen(false);await until(()=>!win.isFullScreen(),3000)}
 await js('(()=>{try{closeAllPopups(true)}catch{};return 1})()');await pause(500);
}
const focusPage=async()=>{win.focus();page.focus();await until(()=>page.isFocused(),2000)};
const focusShell=async()=>{win.focus();win.webContents.focus();await js('(()=>{document.activeElement?.blur?.();return 1})()');await pause(150)};
const videoFull=()=>page.executeJavaScript('document.getElementById("v").requestFullscreen().then(()=>1,()=>0)',true);
const videoOn=()=>page.executeJavaScript('!!document.fullscreenElement');
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(PAGE)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until(async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')},30000);
 win.setBounds({x:0,y:0,width:1200,height:800});await pause(400);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 await js('kinan.setLanguage("ar");1');await pause(500);
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 await until(()=>{page=webContents.getAllWebContents().find(w=>w.getURL()===url);return page&&!page.isLoading()},10000);await pause(600);

 // 7 first: outside full screen Esc reaches the page and does nothing to the window.
 await focusPage();await page.executeJavaScript('window.escs=0');press(page,'Escape');await pause(400);
 check(await page.executeJavaScript('window.escs')===1&&!win.isFullScreen(),'outside full screen Esc reaches the page (sites keep it) and changes nothing');

 // 1. page focus.
 await focusPage();press(page,'F11');
 check(await until(()=>win.isFullScreen()),'focus in the page: F11 enters full screen');
 await pause(700);await shot('page-f11');
 press(page,'Escape');
 check(await until(()=>!win.isFullScreen(),2500),'focus in the page: one Esc leaves F11 full screen');
 await shot('page-after-esc');await leaveAll();

 // 2. shell focus, nothing open (Home shows the shell's own page).
 await js('kinan.newTab("kinan://home");1').catch(()=>{});await pause(800);
 await focusShell();press(win.webContents,'F11');
 check(await until(()=>win.isFullScreen()),'focus in the shell: F11 enters full screen');
 await pause(700);await shot('shell-f11');
 press(win.webContents,'Escape');
 check(await until(()=>!win.isFullScreen(),2500),'focus in the shell, nothing open: one Esc leaves F11 full screen');
 await leaveAll();

 // 3. shell focus with a popup open: Esc closes the popup first.
 await focusShell();press(win.webContents,'F11');await until(()=>win.isFullScreen());await pause(500);
 await js("document.getElementById('mainmenu').click();1");
 const menuOpen=()=>js("!document.getElementById('menu').hidden");
 check(await until(menuOpen,2000),'full screen: the main menu opens');
 await pause(300);await shot('shell-menu-open');
 win.webContents.focus();press(win.webContents,'Escape');await pause(900);
 check(!(await menuOpen())&&win.isFullScreen(),'full screen with the menu open: the first Esc closes only the menu (still full screen: '+win.isFullScreen()+')');
 press(win.webContents,'Escape');
 check(await until(()=>!win.isFullScreen(),2500),'then the next Esc leaves full screen');
 await leaveAll();

 // 4. holding Esc.
 await focusPage();press(page,'F11');await until(()=>win.isFullScreen());await pause(500);
 escDown(page,false);for(let t=0;t<1600;t+=100){await pause(100);escDown(page,true)}page.sendInputEvent({type:'keyUp',keyCode:'Escape'});
 check(await until(()=>!win.isFullScreen(),2500),'holding Esc (1.6 s, auto-repeat) leaves full screen');
 await pause(500);check(!win.isFullScreen(),'the held Esc does not bring full screen back');
 await leaveAll();

 // 5. the page's own full screen without F11.
 await focusPage();check(await videoFull()===1&&await until(videoOn,2000)&&await until(()=>win.isFullScreen()),'the page\'s video enters full screen');
 await pause(500);await shot('video');
 await focusPage();press(page,'Escape');
 check(await until(async()=>!(await videoOn())&&!win.isFullScreen(),2500),'video full screen without F11: one Esc leaves the video and the window\'s full screen');
 await leaveAll();

 // 6. F11, then the video: first Esc leaves the video only, the next leaves F11.
 await focusPage();press(page,'F11');await until(()=>win.isFullScreen());await pause(500);
 check(await videoFull()===1&&await until(videoOn,2000),'F11 then the video enters full screen');
 await pause(500);await focusPage();press(page,'Escape');await pause(1200);
 check(!(await videoOn())&&win.isFullScreen(),'F11 + video: the first Esc leaves only the video (window still full screen: '+win.isFullScreen()+')');
 await focusPage();press(page,'Escape');
 check(await until(()=>!win.isFullScreen(),2500),'F11 + video: the next Esc leaves F11');
 await leaveAll();

 console.log(`fullscreen esc: ${passed} passed, ${failures.length} failed`);
 clearTimeout(deadline);server.close();app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
