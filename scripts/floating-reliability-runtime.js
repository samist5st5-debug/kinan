'use strict';
// Message boxes are stubbed on Electron's dialog below, so KINAN's own in-shell boxes are switched off here.
process.env.KINAN_NATIVE_MESSAGE_BOXES='1';
// Regression cases from the 0.9.38 audit, including native popup guests and live close isolation.
const {app,BrowserWindow,webContents,session,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-floating-reliability-'));
app.setPath('userData',dir);app.setPath('downloads',dir);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(dir,'kinan-data.json'),JSON.stringify({floatingBrowserEnabled:true,startupMode:'home',adBlockAllowedSites:['allowed.fixture']}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let scriptRequests=0,cosmeticRequests=0,offChecks=0,closePrompts=0,releaseDownload,postBody='';
// Exercise the real page-channel ownership and exception resolution with deterministic filter output.
require('../electron/adblock/ad-blocker.js').createAdBlocker=options=>{
 let enabled=true;return{initialize:async()=>{},attach:()=>{},setEnabled:v=>{enabled=v},setCookieBlocking:()=>{},status:()=>({enabled,ready:true}),isBlocked:()=>false,
  cosmetics:(_url,tokens)=>{cosmeticRequests++;return tokens?.classes?.includes('late-ad')?'.late-ad{display:none!important}':'.advert{display:none!important}'},
  scripts:()=>{scriptRequests++;return['(()=>{const mark=()=>document.documentElement.setAttribute("data-floating-scriptlet","yes");if(document.documentElement)mark();else document.addEventListener("DOMContentLoaded",mark,{once:true})})()']},
  pageAllowed:options.pageAllowed};
};
let blocker;
const factory=require('../electron/adblock/ad-blocker.js').createAdBlocker;
require('../electron/adblock/ad-blocker.js').createAdBlocker=options=>{blocker=factory(options);return blocker};
dialog.showMessageBoxSync=()=>{closePrompts++;return 0};

require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=(w,code)=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout '+label)}
function click(wc,x,y){wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x,y});wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x,y})}
async function clickElement(wc,selector){const p=await wc.executeJavaScript('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');click(wc,p.x,p.y)}
function key(wc,keyCode,modifiers=[]){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating reliability deadline\n');app.exit(1)},85000);
let bar,normal,page,host;
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',async req=>{
  const u=new URL(req.url);
  if(u.pathname==='/pending-image')return new Promise(()=>{});
  if(u.pathname==='/frame-redirect')return new Response('',{status:302,headers:{Location:'https://frame.fixture/frame-final'}});
  if(u.pathname==='/active-file')return new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(1024));releaseDownload=()=>{controller.enqueue(new Uint8Array(1024));controller.close()}}}),{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="independent.txt"','content-length':'2048'}});
  if(u.pathname==='/post'){if(req.method==='POST')postBody=await req.text();return new Response('<!doctype html><title>Native POST</title><script>if(window.opener)window.opener.postMessage("post-preserved","https://fixture.test")</script>',{headers:{'content-type':'text/html'}})}
  const body=u.pathname==='/slow'?'<h1 id="ready">Ready before image</h1><img src="/pending-image">':u.pathname==='/frames'?'<iframe src="https://frame.fixture/frame-redirect"></iframe>':u.pathname==='/auth'?'<script>window.opener.postMessage("auth-ready","https://fixture.test")</script>':'<h1 id="ready">Fixture</h1><div class="advert">Ad</div><button id="login" onclick="window.open(\'/auth\',\'auth\')">Login</button><form method="POST" action="/post" target="post"><input name="proof" value="preserved"><button id="post">Send</button></form><script>window.addEventListener("message",e=>{if(e.origin==="https://fixture.test")window.result=e.data});document.addEventListener("keydown",e=>{if(e.key==="Escape")window.siteEscape=true})</script>';
  return new Response('<!doctype html><title>Floating fixture</title><style>body{background:#175abe}</style>'+body,{headers:{'content-type':'text/html'}});
 });
 await until('normal',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&js(normal,'typeof kinan!=="undefined"&&kinan.state().then(s=>s.activeId)')});
 await until('bar',()=>{bar=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-bar.html'));return bar&&js(bar,'typeof floating!=="undefined"')});
 await js(bar,'void floating.navigate("https://fixture.test/slow")');
 await until('committed slow page',()=>{page=webContents.getAllWebContents().find(w=>w.getURL()==='https://fixture.test/slow');host=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-page.html'));return page&&host});
 page.debugger.attach('1.3');const evaluate=async expression=>(await page.debugger.sendCommand('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 await until('readable DOM shown before image completes',async()=>await evaluate('!!document.getElementById("ready")')&&host.contentView.children.find(v=>v.webContents?.id===page.id)?.getVisible());
 assert(page.isLoading());fs.writeSync(1,'CHECK readable content while a resource hangs\n');
 await js(bar,'floating.navigate("https://fixture.test/frames")');page.forcefullyCrashRenderer();await until('renderer error',()=>js(host,'document.getElementById("code").textContent==="ERR_RENDERER_FAILED"'));
 await js(bar,'floating.action("reload")');assert.equal(page.getURL(),'https://fixture.test/frames');
 await js(bar,'floating.navigate("https://fixture.test/start")');await until('scriptlet applied',()=>page.executeJavaScript('document.documentElement.getAttribute("data-floating-scriptlet")==="yes"'));assert(scriptRequests>0);
 const n=cosmeticRequests;await page.executeJavaScript('const d=document.createElement("div");d.className="late-ad";d.textContent="late";document.body.append(d)');
 await until('dynamic adblock on floating owner',async()=>cosmeticRequests>n&&await page.executeJavaScript('getComputedStyle(document.querySelector(".late-ad")).display==="none"'));
 assert.equal(blocker.pageAllowed({webContentsId:page.id}),false);
 const before=scriptRequests;await js(bar,'floating.navigate("https://allowed.fixture/start")');assert.equal(blocker.pageAllowed({webContentsId:page.id}),true);offChecks++;
 assert.equal(scriptRequests,before);assert.equal(await page.executeJavaScript('getComputedStyle(document.querySelector(".advert")).display'),'block');
 await js(bar,'floating.navigate("https://fixture.test/start")');
 host.focus();page.focus();key(page,'L',['control']);await until('Ctrl+L targets floating address',()=>js(bar,'document.activeElement===document.getElementById("q")'));
 host.focus();page.focus();key(page,'Escape');await until('Escape reaches site',()=>page.executeJavaScript('window.siteEscape===true'));assert(host.isVisible());
 page.emit('context-menu',{}, {x:25,y:42,isEditable:true,editFlags:{canCopy:true,canPaste:true}});
 let editMenu;
 await until('edit menu inside floating page',()=>{
  editMenu=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-tabmenu.html'));
  return editMenu?.isVisible()&&js(editMenu,'[...document.querySelectorAll("button:enabled")].some(b=>b.textContent==="\\u0646\\u0633\\u062e")');
 });
 const bounds=editMenu.getBounds(),frame=host.getBounds();
 assert(bounds.x>=frame.x&&bounds.y>=frame.y&&bounds.x+bounds.width<=frame.x+frame.width+1&&bounds.y+bounds.height<=frame.y+frame.height+1);
 key(editMenu.webContents,'Escape');await until('edit menu closed',()=>editMenu.isDestroyed());
 assert.equal(await page.executeJavaScript('window.open("https://fixture.test/unsolicited")==null'),true);
 await clickElement(page,'#login');await until('native popup opener message',()=>page.executeJavaScript('window.result==="auth-ready"'));
 const auth=webContents.getAllWebContents().find(w=>w.getURL()==='https://fixture.test/auth');assert(auth);assert.notEqual(auth.id,page.id);assert.equal(page.getURL(),'https://fixture.test/start');
 assert(await auth.executeJavaScript('!!window.opener'));await auth.executeJavaScript('window.close()').catch(()=>{});await until('popup close disposes guest',()=>auth.isDestroyed());
 await clickElement(page,'#post');await until('POST preserved with opener',()=>postBody==='proof=preserved'&&page.executeJavaScript('window.result==="post-preserved"'));
 fs.writeSync(1,'CHECK native popup guest/opener/POST and page-owned Escape; scoped scriptlets/cosmetics/exclusions\n');
 await js(bar,'floating.action("history")');let history;
 await until('surface history',()=>{history=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-history.html'));return history&&js(history,'!!document.querySelector(".visit")')});
 await pause(100);fs.writeFileSync(path.join(dir,'history-ar.png'),(await history.capturePage()).toPNG());
 assert.equal(await js(history,'floating.action("vpn")'),false);assert.equal(await js(history,'floating.action("downloads-state")'),false);
 // Glassline: the card's grey glass sheet is body::before (a body background would square the window's corners).
 assert(await js(history,'getComputedStyle(document.body,"::before").backgroundColor.startsWith("rgba(")&&getComputedStyle(document.body).backgroundColor==="rgba(0, 0, 0, 0)"'));
 assert(!await js(history,'document.querySelector(".visit").innerText.includes("https://")'));
 await js(history,'document.getElementById("query").value="no-such-visit";document.getElementById("query").dispatchEvent(new Event("input"))');await until('history search empty state',()=>js(history,'!!document.querySelector(".empty")'));
 key(history.webContents,'Escape');await until('history Escape closes',()=>history.isDestroyed());
 await js(bar,'floating.action("history")');await until('history visit ready',()=>{history=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-history.html'));return history&&js(history,'!!document.querySelector(".visit")')});
 const selected=(await js(history,'floating.action("history-state",{})')).items[0].url;
 // Floating tabs (2026-12-16): the visit opens in the floating window's current tab (the popups above became tabs).
 const shownPage=()=>(host.contentView.children||[]).find(v=>v.getVisible?.()!==false&&v.webContents&&!v.webContents.isDestroyed())?.webContents;
 await clickElement(history.webContents,'.visit');await until('visit opens in the floating owner',()=>history.isDestroyed()&&shownPage()?.getURL()===selected&&!shownPage().isLoading());assert(!normal.isDestroyed());
 await js(bar,'floating.action("history")');await until('history reopened',()=>{history=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-history.html'));return history&&history.isVisible()&&!history.webContents.isLoading()});history.focus();await pause(80);normal.focus();await pause(150);if(!history.isDestroyed()&&app.commandLine.hasSwitch('headless')){history.emit('blur');fs.writeSync(1,'SKIP desktop focus transfer: headless backend; blur dismissal policy exercised directly.\n')}await until('outside focus closes history',()=>history.isDestroyed());
 await js(bar,'floating.action("downloads")');let downloads;
 await until('surface downloads',()=>{downloads=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-downloads.html'));return downloads&&!downloads.webContents.isLoading()});
 assert(await js(downloads,'getComputedStyle(document.body,"::before").backgroundColor.startsWith("rgba(")'),'Glassline sheet');
 await js(downloads,'void floating.action("downloads-close")');await until('downloads closed',()=>downloads.isDestroyed());
 await page.executeJavaScript('window.independentMarker="unchanged"');const id=page.id,url=page.getURL();
 page.downloadURL('https://fixture.test/active-file');await until('active download',async()=>releaseDownload&&(await js(bar,'floating.action("downloads-state")')).items.some(x=>x.status==='progressing'));
 normal.close();await until('main closed with floating transfer',()=>normal.isDestroyed());assert.equal(closePrompts,0);assert(!page.isDestroyed());assert.equal(page.id,id);assert.equal(page.getURL(),url);releaseDownload();
 await until('download completed without main',()=>fs.existsSync(path.join(dir,'independent.txt')));
 app.emit('second-instance',{},['kinan.exe'],dir,{});await until('main reopened independently',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&!normal.webContents.isLoading()});
 assert.equal(page.id,id);assert.equal(await page.executeJavaScript('window.independentMarker'),'unchanged');
 await js(normal,'kinan.setLanguage("en")');await js(bar,'floating.action("history")');await until('English history',()=>{history=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/floating-history.html'));return history&&js(history,'document.documentElement.dir==="ltr"')});
 fs.writeFileSync(path.join(dir,'history-en.png'),(await history.capturePage()).toPNG());
 await js(history,'void floating.action("history-close")');await until('history X closes',()=>history.isDestroyed());
 // Floating tabs (2026-12-16): the page's popups are tabs of the one floating window, never a second bar.
 const bars=BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('/floating-bar.html'));assert.equal(bars.length,1,'popups are tabs, not bars');
 await js(bar,'void floating.action("close")');await until('family disposed',()=>bars.every(w=>w.isDestroyed())&&page.isDestroyed());assert(page.isDestroyed());
 assert.equal(session.defaultSession.listenerCount('will-download'),1,'only the shared download manager remains');assert.equal(offChecks,1);
 fs.writeSync(1,'CHECK visual artifacts '+dir+'\n');
 fs.writeSync(1,'PASS floating reliability Electron: early content, subframe-safe renderer recovery, exact adblock ownership/scriptlets/cosmetics/exceptions, Ctrl+L/edit menu/site Escape, native popup opener+POST+close, surface history/downloads with AR/EN/search/icon/title and restricted IPC, outside/Escape/X dismissal, active downloads and unchanged page across main close/reopen, family cleanup. Native Windows and real VPN remain unverified.\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL floating reliability '+JSON.stringify({scriptRequests,cosmeticRequests,postBody})+' '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
