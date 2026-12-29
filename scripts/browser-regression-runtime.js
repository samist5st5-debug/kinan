'use strict';
// Isolated regression fixtures do not need public APIs or location transmission.
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
// Real Electron regression checks. Uses a fresh temporary profile and local
// fixture server. Never reads the installed KINAN profile or changes a VPN.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,dialog,BrowserWindow,nativeImage}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-ui-regression-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
// Run just the local username picker with electron scripts/browser-regression-runtime.js --field-suggestions-only.
const pickerOnly=process.argv.includes('--field-suggestions-only');
if(pickerOnly)app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
let win,server,done=false;const failures=[];
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 if(server)server.close();
 if(error)console.error('KINAN UI REGRESSION FAILED:',error.stack||error);
 else if(pickerOnly)console.log('PICKER PASS local username suggestions');
 else console.log('PASS real Electron: username/webAuthn, Next/Enter, clicked autofill/readonly save-update, form isolation, exact overlay geometry at 1x/1.25x, direct media link, website sidebar hidden/internal restored, recent downloads/progress, adjacent plus, page edges/fullscreen, nine-tab overflow/pinning, manager deletion, SVG/ICO, real Chromium agent.');
 // Keep failed fixture data for diagnosis; nothing in it belongs to the user.
 if(!error){try{fs.rmSync(profile,{recursive:true,force:true})}catch{}}
 app.exit(error?1:0);
}
const deadline=setTimeout(()=>finish(Error('Native UI verification timed out')),120000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
app.on('browser-window-created',(_event,created)=>{
 if(win)return;win=created;
 win.webContents.on('preload-error',(_event,_file,error)=>failures.push(error.message));
 win.webContents.on('render-process-gone',(_event,details)=>failures.push(JSON.stringify(details)));
});
// Every page's main-frame load failures, so a timeout tells a load that never failed from an error page that never drew.
const loadFailures=[];
app.on('web-contents-created',(_event,contents)=>contents.on('did-fail-load',(_e,code,description,url,isMainFrame)=>{if(isMainFrame)loadFailures.push({code,description,url})}));
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
// The shell page forbids eval (CSP), so fixtures run through the DevTools protocol, which is not subject to it
// and keeps eval's meaning: the value of the last statement, awaited if it is a promise.
const js=async code=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const result=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(result.exceptionDetails)throw Error((result.exceptionDetails.exception?.description||result.exceptionDetails.text)+'\nFixture: '+code);
 return result.result.value;
};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(label,test,detail){
 for(let i=0;i<80;i++){if(await test())return;await sleep(100)}
 throw Error('Timed out: '+label+(detail?' | '+await detail().catch(error=>'unreadable: '+error.message):''));
}
// A value that arrives asynchronously (view bounds after a resize, zoom or bar change): read it once it holds still for
// three reads in a row, instead of after a fixed wait that is too short on a busy machine.
async function settled(read){let last,same=0,text;for(let i=0;i<60;i++){const v=await read(),t=JSON.stringify(v);if(t===text){if(++same>=3)return v}else{same=0;text=t;last=v}await sleep(50)}return last}
const tabDetail=async()=>'tab: '+JSON.stringify(await js('window.kinan.state().then(s=>{const t=s.tabs.find(t=>t.id===s.activeId);return t&&{id:t.id,url:t.url,loading:t.loading,loadFailed:t.loadFailed,asleep:t.asleep}})'))+' | did-fail-load: '+JSON.stringify(loadFailures.slice(-3));
const pageView=()=>win.contentView.children.find(view=>view.webContents&&view.webContents!==win.webContents);
// Under a panel the shell view (transparent, always window-sized) is raised above the page; the live page never moves.
const shellView=()=>win.contentView.children.find(view=>view.webContents===win.webContents);
const overlayActive=()=>{const shell=shellView();return !!shell&&win.contentView.children.at(-1)===shell};
const pageHidden=async()=>overlayActive();
const pageShown=async()=>!!pageView()&&!overlayActive();
async function capture(name){
 const folder=process.env.KINAN_QA_SCREENSHOTS;if(!folder)return;
 await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,name+'.png'),(await win.webContents.capturePage()).toPNG());
}
(async()=>{
 await until('initial UI',async()=>win&&await js('!!window.kinan && !!document.querySelector("#quickSites .site")'));
 server=http.createServer((req,res)=>{
  if(req.url==='/fail'){req.socket.destroy();return}
  // Sent in two parts like a large file still arriving: the media document hands the stream to its video element.
  if(req.url==='/clip.webm'){const clip=fs.readFileSync(path.join(__dirname,'fixtures','media','video.webm'));res.setHeader('Content-Type','video/webm');res.write(clip.subarray(0,4096));setTimeout(()=>res.end(clip.subarray(4096)),1500);return}
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><title>Local KINAN fixture</title><style>html,body{margin:0;width:100%;height:100%;background:#fff}</style><a href="/next">Next</a><video controls></video>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 // The shell draws Home before its first state reply lands; until then browser.activeId is null and every
 // navigate below would name no tab.
 await until('first tab state',()=>js('!!browser.activeId'));
 const active=await js('browser.activeId');
 if(pickerOnly){
  await js('kinan.navigate('+active+','+JSON.stringify(url)+')');
  await until('local fixture',()=>pageView()&&!pageView().webContents.isLoading()&&pageView().webContents.getURL()===url+'/');
  await fieldSuggestions(pageView().webContents);
  assert.deepEqual(failures,[]);return finish();
 }
 for(let i=0;i<6;i++){
  await js(`window.kinan.navigate(${active},${JSON.stringify(url+'/fail')})`);
  await js(`window.kinan.home()`);
  const state=await js('window.kinan.state()');assert.equal(state.tabs.find(t=>t.id===state.activeId).url,'kinan://home');
 }
 await js(`window.kinan.navigate(${active},${JSON.stringify(url+'/fail')})`);
 await until('network error page',()=>js('window.kinan.state().then(s=>s.tabs.find(t=>t.id===s.activeId).loadFailed)'),tabDetail);
 await js(`window.kinan.navigate(${active},${JSON.stringify(url)})`);
 await until('website loaded',()=>js('window.kinan.state().then(s=>!s.tabs.find(t=>t.id===s.activeId).loading)'),tabDetail);
 // A media file opened directly commits and plays even though Electron rejects its loadURL with ERR_FAILED:
 // the tab keeps the video, never KINAN's failure page.
 await js(`window.kinan.navigate(${active},${JSON.stringify(url+'/clip.webm')})`);
 await until('direct media loaded',async()=>pageView()&&pageView().webContents.getURL().endsWith('/clip.webm')&&!pageView().webContents.isLoading(),tabDetail);
 await sleep(800);
 assert(!(await js('window.kinan.state().then(s=>s.tabs.find(t=>t.id===s.activeId).loadFailed)')),'A direct media link never shows the failure page');
 assert(pageView().webContents.getURL().endsWith('/clip.webm')&&await pageView().webContents.executeJavaScript('!!document.querySelector("video")'),'The direct media document stays on screen');
 win.unmaximize();
 for(const language of ['ar','en'])for(const sidebar of [false,true])for(const width of [900,1366,1920]){
  win.setSize(width,800);
  await js(`setLanguage('${language}');pref.sidebarVisible=${sidebar};save();renderBrowser();sendBounds()`);
  // «الشريط الجانبي» «دائماً» on every page (owner, 2026-12-04): the website sits beside its 48px column on the sidebar's side.
  // The resize and the new bounds arrive asynchronously (a fixed 120ms wait failed on slow or busy machines): wait for them.
  const right=language==='en';let bounds,contentWidth,column;
  const measure=async()=>{bounds=pageView().getBounds();[contentWidth]=win.getContentSize();column=sidebar?Math.round(48*contentWidth/await js('innerWidth')):0;
   return bounds.x+bounds.width===contentWidth-(right?column:0)&&bounds.x===(right?0:column)};
  for(let i=0;i<40&&!await measure();i++)await sleep(50);
  assert.equal(bounds.x+bounds.width,contentWidth-(right?column:0),'The page reaches the far edge (or the column on the right)');
  assert.equal(bounds.x,right?0:column,'A website sits beside the «Always» sidebar column');
  assert.equal(await js('document.getElementById("quickSidebar").hidden'),!sidebar,'The website shows the quick sidebar exactly when it is on');
 }
 await js('api.home()');await until('internal rail restored',()=>js('!document.getElementById("quickSidebar").hidden&&pref.sidebarVisible'));
 await js('api.navigate(browser.activeId,'+JSON.stringify(url)+')');await until('website restored',async()=>pageView()&&!pageView().webContents.isLoading());
 const shownTop=pageView().getBounds().y;
 await js('pref.sidebarVisible=false;pref.bookmarkBarVisible=false;save();renderBrowser();sendBounds()');
 // The bounds arrive asynchronously: read the top once it holds still, then wait for the bar to push it down (a fixed 100ms
 // wait failed on busy machines). The hidden-bar top can take ~300ms to arrive, longer than settled()'s 150ms of
 // stillness, so first wait for the page to rise (when the bar was showing), then let it settle.
 for(let i=0;i<40&&pageView().getBounds().y>shownTop-30;i++)await sleep(50);
 const compactTop=await settled(()=>pageView().getBounds().y);
 await js('pref.bookmarkBarVisible=true;save();renderBrowser();sendBounds()');
 for(let i=0;i<40&&pageView().getBounds().y<compactTop+30;i++)await sleep(50);
 assert(pageView().getBounds().y>=compactTop+30,'Bookmarks bar updates the native top inset');
 const page=pageView().webContents;
 assert(!/Electron\/|kinan-browser\//i.test(page.getUserAgent()),'Application product tokens must not reach website compatibility checks');
 assert(page.getUserAgent().includes('Chrome/'+process.versions.chrome),'Preserve the actual Chromium version');
 assert.equal(await page.executeJavaScript('navigator.userAgent'),page.getUserAgent());
 // A picker timeout must still fail the suite, but not prevent independent scenarios from running.
 const login=await fieldSuggestions(page).catch(error=>{
  failures.push('Local field suggestions failed');console.error('PICKER FAILED',error.name);return null;
 });
 async function fieldSuggestions(page){
 const {fixture,picker}=require('./autofill-picker-fixture.js'),ui=picker(win);
 const secure=await fixture(()=>'<html><title>Local KINAN fixture</title><body><a href="/next">Next</a><video controls></video></body></html>',page.session);
 await page.loadURL(secure+'/');
 // Real pointer/keyboard input; synthetic DOM events cannot request secrets.
 const saved=await js('api.vaultSave({category:"password",origin:'+JSON.stringify(secure)+',username:"saved@example.test",password:" saved-secret "})').catch(()=>false);
 assert.equal(saved,true,'The synthetic login was saved');
 assert.equal(page.getURL(),secure+'/','The fixture is still on its own page');
 await page.executeJavaScript('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify('<form id="qaLogin" onsubmit="event.preventDefault();window.__qaLoginSubmits=(window.__qaLoginSubmits||0)+1" style="position:absolute;left:80px;top:90px"><input id="qaUser" autocomplete="section-login username webauthn"><input id="qaPassword" type="password" autocomplete="current-password"><button id="qaSubmit">Sign in</button></form><form id="qaOther" style="position:absolute;top:180px"><input id="otherUser" autocomplete="username"><input type="password"></form><textarea id="qaChat" style="position:absolute;top:250px"></textarea>')+')');
 const clickPage=async selector=>{
  win.focus();page.focus();
  await until('fixture page focus',async()=>await pageShown()&&page.isFocused()&&await page.executeJavaScript('document.hasFocus()'));
  await page.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const point=await page.executeJavaScript('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  page.sendInputEvent({type:'mouseMove',...point});await sleep(65);
  page.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});await sleep(40);page.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
  await page.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 };
 await page.executeJavaScript('document.getElementById("qaUser").addEventListener("pointerdown",e=>{window.__qaUserHit=e.isTrusted},{once:true})');
 const status=async()=>{
  const state=await page.executeJavaScript('({hit:!!window.__qaUserHit,focused:document.hasFocus()&&document.activeElement===document.getElementById("qaUser")})');
  const popup=ui.child();
  const rows=popup?await popup.webContents.executeJavaScript('document.querySelectorAll("button").length'):0;
  return {saved,...state,rows};
 };
 try{
  await clickPage('#qaUser');
  await until('field suggestions',async()=>{const {hit,focused,rows}=await status();return hit&&focused&&rows===1});
 }finally{console.log('PICKER',await status().catch(()=>({saved,unavailable:true})))}
 return {ui,clickPage};
 }
 if(login){
 const {ui,clickPage}=login;
 assert.equal(await page.executeJavaScript('document.querySelector("#qaLogin").querySelectorAll("button").length'),1,'No inline key buttons are injected');
 assert.equal(await page.executeJavaScript('document.querySelector("#qaLogin").style.position'),'absolute','Parent layout is unchanged');
 if(process.env.KINAN_QA_SCREENSHOTS){fs.mkdirSync(process.env.KINAN_QA_SCREENSHOTS,{recursive:true});fs.writeFileSync(path.join(process.env.KINAN_QA_SCREENSHOTS,'autofill-field.png'),(await ui.child().webContents.capturePage()).toPNG())}
 await ui.click();
 await until('selected saved password filled',()=>page.executeJavaScript('document.getElementById("qaPassword").value===" saved-secret "'));
 assert.equal(await page.executeJavaScript('document.getElementById("qaUser").value'),'saved@example.test');
 assert.equal(await page.executeJavaScript('document.getElementById("otherUser").value'),'','Autofill cannot cross forms');
 await clickPage('#qaUser');await until('login suggestions reopened',()=>ui.visible());
 await page.executeJavaScript('document.getElementById("qaSubmit").focus()');
 await until('Moving focus to Next closes stale suggestions',async()=>!await ui.visible());
 page.sendInputEvent({type:'keyDown',keyCode:'Enter'});page.sendInputEvent({type:'char',keyCode:'Enter'});page.sendInputEvent({type:'keyUp',keyCode:'Enter'});
 await until('Next remains usable with Enter',()=>page.executeJavaScript('window.__qaLoginSubmits===1'));
 await clickPage('#qaChat');await sleep(100);
 assert(!await ui.visible(),'Ordinary message fields never get a password UI');
 await js('setLanguage("ar")');
 await clickPage('#qaPassword');
 await page.executeJavaScript('document.getElementById("qaPassword").select()');await page.insertText(' saved-secret updated');
 assert.equal(await page.executeJavaScript('document.getElementById("qaPassword").value'),' saved-secret updated','Trusted replacement reaches the focused password field');
 // Saving is offered only after the sign-in worked (the password box goes away, 0.9.115). This form keeps it, as a
 // refused password does: no offer.
 await clickPage('#qaSubmit');await sleep(2500);
 assert(await js('document.getElementById("autofillSaveBubble").hidden'),'a sign-in that left the password box offers nothing');
 // Now the site accepts it: every password box on the page goes away (this page has a second one in qaOther).
 await page.executeJavaScript('document.getElementById("qaLogin").addEventListener("submit",()=>{for(const x of document.querySelectorAll("input[type=password]"))x.style.display="none"},{once:true})');
 await clickPage('#qaSubmit');
 await until('readonly update bubble',()=>js('!document.getElementById("autofillSaveBubble").hidden')).catch(async error=>{
  console.error('PICKER', {focused:page.isFocused(),visible:await ui.visible()});
  throw error;
 });
 assert.equal(await js('document.querySelectorAll("#autofillSaveBubble input,#autofillSaveBubble textarea").length'),0);
 assert(await js('document.getElementById("autofillSaveBubble").textContent.includes(t("vaultSavePromptUpdate"))'));
 await until('save bubble snapshot painted',pageHidden);await capture('save-update');
 await js('document.querySelector("[data-vault-response=save]").click()');await until('page after save',pageShown);
 await page.executeJavaScript('for(const x of document.querySelectorAll("input[type=password]"))x.style.display="";document.getElementById("qaPassword").value=""');
 await clickPage('#qaUser');await until('updated suggestions',()=>ui.visible());
 page.sendInputEvent({type:'keyDown',keyCode:'Down'});page.sendInputEvent({type:'keyUp',keyCode:'Down'});
 await until('arrow deliberately chooses a suggestion',ui.selected);
 page.sendInputEvent({type:'keyDown',keyCode:'Enter'});page.sendInputEvent({type:'keyUp',keyCode:'Enter'});
 await until('updated password restored',()=>page.executeJavaScript('document.getElementById("qaPassword").value===" saved-secret updated"')).catch(async error=>{
  console.error('PICKER', {focused:page.isFocused(),visible:await ui.visible()});
  throw error;
 });
 await js('api.vaultSave({category:"contact",fullName:"Fixture Contact",email:"contact@example.test",phone:"123456"})');
 await page.executeJavaScript('document.body.insertAdjacentHTML("beforeend",'+JSON.stringify('<form id="qaContact" style="position:absolute;left:90px;top:360px"><input id="qaName" autocomplete="name"><input id="qaEmail" autocomplete="email"><input id="qaPhone" autocomplete="tel"></form>')+')');
 await clickPage('#qaEmail');await until('contact suggestions',()=>ui.visible());
 await ui.click();
 await until('selected contact filled',()=>page.executeJavaScript('document.getElementById("qaName").value==="Fixture Contact"&&document.getElementById("qaEmail").value==="contact@example.test"&&document.getElementById("qaPhone").value==="123456"'));
 assert.equal(await page.executeJavaScript('document.getElementById("qaUser").value'),'saved@example.test','Contact fill cannot overwrite a login');
 }else await js('setLanguage("ar")');
 await page.loadURL(url);
 // Ctrl + mouse wheel zooms the website (Electron has no built-in wheel zoom).
 page.setZoomFactor(1);
 page.sendInputEvent({type:'mouseWheel',x:200,y:200,deltaX:0,deltaY:120,wheelTicksY:1,modifiers:['control']});
 await until('Ctrl+wheel zooms in',async()=>Math.abs(page.getZoomFactor()-1.1)<.001);
 page.sendInputEvent({type:'mouseWheel',x:200,y:200,deltaX:0,deltaY:-120,wheelTicksY:-1,modifiers:['control']});
 await until('Ctrl+wheel zooms out',async()=>Math.abs(page.getZoomFactor()-1)<.001);
 // Overlay geometry is exact even when shell zoom differs from the web page.
 for(const zoom of [1,1.25]){
  win.webContents.setZoomFactor(zoom);await js('sendBounds()');
  const before=await settled(()=>pageView().getBounds()),factor=page.getZoomFactor();
  const viewport=await page.executeJavaScript('[innerWidth,innerHeight]');
  await js('document.getElementById("tabSearchButton").click()');
  await until('shell expands over the page',pageHidden);
  assert.deepEqual(pageView().getBounds(),before,'The live page does not move under the dropdown');
  {const ticks=()=>page.executeJavaScript('new Promise(r=>{let n=0;const end=performance.now()+400;(function f(){n++;performance.now()<end?requestAnimationFrame(f):r(n)})()})');assert((await ticks())>8,'Page keeps rendering under the dropdown');}
  assert.equal(page.getZoomFactor(),factor);assert.deepEqual(await page.executeJavaScript('[innerWidth,innerHeight]'),viewport);
  await capture('tabs-dropdown-zoom-'+zoom);
  await js('closeTabOverflow()');await until('page after dropdown',pageShown);
 }
 win.webContents.setZoomFactor(1);await js('sendBounds()');await sleep(100);
 await js('document.getElementById("downloadsToolbar").click()');await until('recent download popover',pageHidden);
 assert(await js('!document.getElementById("downloadsPopover").hidden&&document.getElementById("downloadsPopover").getBoundingClientRect().width<=352'));
 await js('browser.downloads=[{id:"qa-progress",filename:"Test archive.zip",status:"progressing",received:512,total:2048,at:Date.now()},{id:"qa-complete",filename:"Image.png",status:"completed",total:2048,at:Date.now()}];drawRecentDownloads()');
 assert.equal(await js('document.querySelector("#downloadsPopover progress").value'),25);
 // Progress ticks must patch the row, not replace it: a replaced button loses the user's click.
 assert(await js('(()=>{const pauseButton=document.querySelector("[data-recent-download=pause]");browser.downloads=browser.downloads.map(d=>d.id==="qa-progress"?{...d,received:1024,speed:2048}:d);drawRecentDownloads();return pauseButton===document.querySelector("[data-recent-download=pause]")&&pauseButton.isConnected})()'),'Pause button survives a progress update');
 assert.equal(await js('document.querySelector("#downloadsPopover progress").value'),50);
 assert(await js('document.querySelector("[data-dl-row=qa-progress] [data-dl-detail]").textContent.includes("50%")'),'Percentage is shown in the recent list');
 await capture('recent-downloads');
 await js('document.querySelector("[data-download-history]").click()');
 assert(await js('activeModal==="download-manager"&&document.getElementById("downloadsPopover").hidden'));
 await js('closeDialog()');await until('page after downloads',pageShown);
 // Address-bar lock opens site information with this site's permissions.
 await js('document.getElementById("secure").click()');
 await until('site info open',()=>js('!document.getElementById("siteInfoPopover").hidden'));
 // «معلومات الموقع» (2026-12-12): the connection on its first row, the permissions on «إعدادات الموقع».
 assert(await js('!!document.querySelector("#siteInfoPopover .site-info-status")'),'Connection status is shown');
 await js('document.querySelector("#siteInfoPopover [data-site-info-go=settings]").click()');
 await until('site settings page',()=>js('document.querySelectorAll("#siteInfoPopover [data-site-info-permission]").length===6'));
 await js('document.querySelector("[data-site-info-close]").click()');
 await until('site info closed',()=>js('document.getElementById("siteInfoPopover").hidden'));
 await page.executeJavaScript('document.querySelector("video").requestFullscreen()',true);
 await until('fullscreen chrome hidden',()=>js('document.body.classList.contains("website-fullscreen")'));
 const full=pageView().getBounds(),[fw,fh]=win.getContentSize();assert.deepEqual(full,{x:0,y:0,width:fw,height:fh});
 await page.executeJavaScript('document.exitFullscreen()',true);
 await until('fullscreen exited',()=>js('!document.body.classList.contains("website-fullscreen")'));
 // This measures chrome geometry, so the downloads popover a finished download opens must not be up.
 await js('closeDownloadsPopover()');
 await until('native page below restored chrome',async()=>{
  const height=await js('document.getElementById("browserChrome").getBoundingClientRect().height');
  // Three whole bars; at a fractional display scale their sum reads a hair under (129.97 at 104%).
  return Math.round(height)>=130&&Math.abs(pageView().getBounds().y-height)<=1;
 });
 assert(await js('getComputedStyle(document.getElementById("tabs")).display!=="none"'));
 assert(await js('document.getElementById("home").closest("#toolbarNavigation")!==null'));
 assert(await js('document.getElementById("bookmark").closest("#toolbarNavigation")!==null'));
 await js(`(async()=>{const root=await api.bookmarkFolderCreate('Pinned folder',null);window.__folderId=root.id;await api.bookmarkSave({url:${JSON.stringify(url+'/one')},title:'Folder item',folderId:root.id});for(let i=0;i<25;i++)await api.bookmarkSave({url:${JSON.stringify(url)}+'/saved/'+i,title:'Bookmark item '+i})})()`);
 await until('bookmark overflow',()=>js('!document.querySelector("[data-bookmark-more]").hidden'));
 // The last save's state message must have arrived: a later redraw of the bar closes an open folder menu.
 await until('all bookmarks on the bar',()=>js('document.querySelectorAll("#bookmarkBar .bookmark-bar-entry").length>=26'));
 await js('document.querySelector("[data-bookmark-folder]").click()');
 assert(await js('document.querySelector("#bookmarkBarMenu").textContent.includes("Folder item")'));
 assert(await js('(()=>{const r=document.getElementById("bookmarkBarMenu").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()'));
 await until('bookmark menu above native page',pageHidden);
 await js('closeBookmarkBarMenu();kex.openCustomize("shell")');
 // The Customize window (2026-12): «Interface elements» is a group in the section list; the bookmarks bar is one of its
 // rows (with its own page) and snap layouts a switch row in the same card; the side panel has its own page (one
 // three-way visibility, no on/off pref); the toolbar icons are placed by dragging between four places.
 await until('interface group',()=>js('!!document.querySelector("#customizeModal #kxStudioGroup_shell")'));
 assert(await js('(()=>{const card=document.querySelector("#customizeModal #kxStudioGroup_shell").closest(".kx-custom-group");return !document.querySelector("#customizeModal [data-kx-pref=sidebarVisible]")&&!!card.querySelector("[data-kx-custom=bookmarkbar]")&&!!card.querySelector("[data-kx-pref=snapLayoutsHover]")})()'),'Interface holds the bookmarks bar and snap layouts in one card');
 await js('kex.openCustomize("bookmarkbar")');
 await until('bookmarks bar page',()=>js('!!document.querySelector("#customizeModal [data-kx-pref=bookmarkBarVisible]")'));
 await js('kex.openCustomize("sidepanel")');
 await until('side panel page',()=>js('document.querySelectorAll("#customizeModal [data-kx-sidebar-mode]").length===3'));
 await js('kex.openCustomize("sidebar")');
 await until('toolbar icons page',()=>js('!!document.querySelector("#customizeModal [data-kx-zone] [data-kx-icon]")'));
 const navZone=await js('locale==="en"?"left":"right"'),menuZone=navZone==='left'?'right':'left';
 const inZone=zone=>js('[...document.querySelectorAll("#customizeModal [data-kx-zone='+zone+'] [data-kx-icon]")].map(n=>n.dataset.kxIcon)');
 assert.deepEqual((await js('[...document.querySelectorAll("#customizeModal [data-kx-zone]")].map(z=>z.dataset.kxZone)')),['pool',navZone,menuZone,'pack'],'the place next to back/forward comes first');
 const placed=await js('[...document.querySelectorAll("#customizeModal [data-kx-icon]")].map(n=>n.dataset.kxIcon)');
 assert(placed.length>=11&&new Set(placed).size===placed.length,'every toolbar icon has exactly one tile: '+placed);
 for(const id of ['home','hark'])assert((await inZone(navZone)).includes(id),id+' is next to back/forward');
 assert((await inZone(menuZone)).includes('downloads'),'downloads is on the menu side');
 // The drag the window handles, as DOM events (the OS drag loop cannot be driven): onto a place, before a tile or at its end.
 const drag=async(id,zone,before='')=>{await js('(()=>{const tile=document.querySelector("#customizeModal [data-kx-icon='+id+']"),to=document.querySelector("#customizeModal [data-kx-zone='+zone+']"),ref='+(before?'document.querySelector("#customizeModal [data-kx-zone='+zone+'] [data-kx-icon='+before+']")':'null')+',dt=new DataTransfer(),r=(ref||to).getBoundingClientRect(),x=ref?r.left+r.width/2+(getComputedStyle(to).direction==="rtl"?3:-3):(getComputedStyle(to).direction==="rtl"?r.left+3:r.right-3),y=ref?r.top+r.height/2:r.bottom-3;const fire=(n,type)=>n.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:y}));fire(tile,"dragstart");fire(to,"dragover");fire(to,"drop");fire(tile,"dragend")})()');await sleep(250)};
 // Moving an icon to the other side re-parents the real toolbar button.
 await drag('downloads',navZone);
 assert.equal(await js('pref.toolbarSides.downloads'),'nav');
 assert.equal(await js('document.getElementById("downloadsToolbar").parentElement.id'),'toolbarNavigation');
 await drag('downloads',menuZone);
 assert.equal(await js('document.getElementById("downloadsToolbar").parentElement.id'),'toolbarOptional');
 await drag('downloads','pool');
 assert.equal(await js('pref.toolbarItems.includes("downloads")'),false);
 await drag('history',menuZone);
 assert.equal(await js('pref.toolbarItems.includes("history")'),true);
 const before=await js('pref.toolbarItems.indexOf("history")');
 const first=(await inZone(menuZone))[0];assert.notEqual(first,'history');
 await drag('history',menuZone,first);
 assert(await js('pref.toolbarItems.indexOf("history")')<before,'Order changes within the same side');
 assert.equal((await inZone(menuZone))[0],'history');
 await js('closeDialog()');
 await until('native preferences persisted',()=>js('api.uiPreferences().then(p=>p.ui.dashboardLayout.toolbarItems.includes("history"))'));
 // The destructive fixture acts only on this temporary profile. KINAN-owned
 // storage must survive, including manually uploaded site icons.
 await js('pref.sites.push({name:"Custom icon fixture",url:"https://example.com",icon:"data:image/png;base64,fixture"});save()');
 const saved=await js('localStorage.getItem("kinan-home-v1")');
 assert.equal(await js('api.clearAllSiteData()'),true);
 assert.equal(await js('localStorage.getItem("kinan-home-v1")'),saved);
 assert.equal(await js('migrate(JSON.parse(localStorage.getItem("kinan-home-v1"))).sites.at(-1).icon'),'data:image/png;base64,fixture');
 // Real layout checks for the management page and its destructive action UI.
 await js('openBookmarksExplorer()');
 await until('bookmarks page',()=>js('!document.getElementById("bookmarkExplorerView").hidden'));
 assert(await js('(()=>{const root=document.getElementById("bookmarkExplorerView"),top=document.getElementById("browserChrome").getBoundingClientRect().bottom;return root.getBoundingClientRect().top>=top-1&&!root.querySelector(".bm-properties")&&!root.querySelector(".bm-site-url")})()'));
 await capture('manager');
 await js('setLanguage("ar")');
 await until('Arabic manager',()=>js('document.getElementById("bookmarkExplorerView").dir==="rtl"'));
 await capture('manager-ar');
 await js(`document.querySelector('[data-bm-action="folder-menu"][data-folder-id="'+window.__folderId+'"]').click();document.querySelector('[data-bm-action="remove-folder"]').click()`);
 assert(await js('(()=>{const button=document.querySelector("#bmEditor button[type=submit]"),r=button.getBoundingClientRect();return r.width>0&&r.bottom<=innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("button")===button})()'),'Delete confirmation is visible and clickable');
 await capture('delete-confirmation');
 await js(`document.querySelector('#bmEditor [data-bm-action="cancel"]').click()`);
 const initialDownloads=await js('downloadManager();document.querySelector("#dialogRoot .modal").getBoundingClientRect().height');
 await js('browser.downloads=Array.from({length:20},(_,i)=>({id:"fixture"+i,filename:"Download "+i,status:"completed",url:"https://example.com/file"}));drawDownloads()');
 assert.equal(await js('document.querySelector("#dialogRoot .modal").getBoundingClientRect().height'),initialDownloads,'Download list cannot resize its dialog');
 await capture('downloads');
 await js('closeDialog()');
 // Chrome's order (0.9.124): the last tab, then the tab search button (past its separator), then +, side by side.
 assert(await js('(()=>{const rtl=document.dir==="rtl",R=e=>e.getBoundingClientRect(),last=R([...document.querySelectorAll("#tabs [data-activate]")].at(-1)),search=R(document.getElementById("tabSearchButton")),plus=R(document.getElementById("newtab"));const gap=(a,b)=>rtl?a.left-b.right:b.left-a.right,one=gap(last,search),two=gap(search,plus);return one>=-1&&one<=24&&two>=-1&&two<=13||JSON.stringify({rtl,one,two,search:search.width,plus:plus.width})})()')===true,'The tab search button and then + sit directly after the last visible tab: '+await js('(()=>{const rtl=document.dir==="rtl",R=e=>e.getBoundingClientRect(),last=R([...document.querySelectorAll("#tabs [data-activate]")].at(-1)),search=R(document.getElementById("tabSearchButton")),plus=R(document.getElementById("newtab"));const box=document.getElementById(\"tabs\"),c=R(box);return JSON.stringify({rtl,last:[last.left,last.right],search:[search.left,search.right],plus:[plus.left,plus.right],tabs:[c.left,c.right,box.scrollWidth,box.clientWidth,box.scrollLeft],n:document.querySelectorAll(\"#tabs [data-activate]\").length,w:innerWidth,strip:[...box.parentElement.children].map(e=>e.id+\"/\"+e.className.slice(0,20)+\":\"+Math.round(R(e).left)+\"-\"+Math.round(R(e).right)).join(\" \"),st:box.getAttribute(\"style\"),each:[...document.querySelectorAll(\"#tabs [data-activate]\")].map(e=>e.className.slice(0,40)+\"@\"+e.parentElement.className.slice(0,20)+\":\"+Math.round(R(e).left)+\"-\"+Math.round(R(e).right)+\":\"+e.getAttribute(\"style\"))})})()'));
 win.setSize(1920,900);
 await js('(async()=>{for(let i=0;i<13;i++)await api.newTab("kinan://home")})()');
 // Chrome-style: every tab stays in the strip and they shrink to share it; nothing goes to a separate list.
 await until('every tab in the strip',()=>js('document.querySelectorAll("#tabs [data-activate]").length===browser.tabs.length&&!tabOverflowItems.length'));
 // The final container must include the pill gap too, including after a live density switch.
 const savedTabLook=await js('({density:pref.look.density,lang:locale})');
 for(const width of [1280,1920])for(const lang of ['ar','en'])for(const style of ['comfortable','compact']){
  win.setSize(width,900);
  await js('setLanguage('+JSON.stringify(lang)+');pref.look.density='+JSON.stringify(style)+';kex.appearance();renderBrowser()');
  // The close button shows on the tab under the pointer, as a badge on its corner: it is whole there, inside the
  // window (nothing above y=0 is drawn) and inside the strip that clips it.
  await sleep(250);
  const spots=await js('(()=>{const all=[...document.querySelectorAll("#tabs .tabs-scroll .tab:not(.pinned)")].filter(n=>{const r=n.getBoundingClientRect(),a=document.querySelector("#tabs .tabs-scroll").getBoundingClientRect();return r.left>=a.left&&r.right<=a.right});return[all.find(n=>n.classList.contains("current")),all.find(n=>!n.classList.contains("current")),all.filter(n=>!n.classList.contains("current")).at(-1)].filter(Boolean).map(n=>{const r=n.getBoundingClientRect();return{id:n.dataset.activate,current:n.classList.contains("current"),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})})()');
  assert(spots.length>=2,'tabs to hover '+width+'/'+lang+'/'+style);
  for(const spot of spots){
   win.webContents.sendInputEvent({type:'mouseMove',x:spot.x+2,y:spot.y});await sleep(40);win.webContents.sendInputEvent({type:'mouseMove',x:spot.x,y:spot.y});
   // Background tiles in the horizontal strip are icon tiles with no × (tab-anatomy, 0.9.165; check:tab-anatomy «an icon
   // tile has no ×»): hovering one shows no close button. Only the current tab carries the ×, whole and inside the strip.
   if(!spot.current){await sleep(120);assert.equal(await js('(()=>{const b=document.querySelector("#tabs .tabs-scroll [data-activate=\\"'+spot.id+'\\"]")?.closest(".tab")?.querySelector(".tabclose");return !!b&&getComputedStyle(b).display!=="none"})()'),false,'a hovered icon tile shows no × '+width+'/'+lang+'/'+style);continue}
   let seen=null;
   await until('complete close buttons '+width+'/'+lang+'/'+style,async()=>{seen=await js('(()=>{const b=document.querySelector("#tabs .tabs-scroll [data-activate=\\"'+spot.id+'\\"]")?.closest(".tab")?.querySelector(".tabclose");if(!b||getComputedStyle(b).display==="none")return null;const r=b.getBoundingClientRect(),a=document.querySelector("#tabs .tabs-scroll").getBoundingClientRect();return{top:r.top,left:r.left,right:r.right,bottom:r.bottom,w:r.width,al:a.left,ar:a.right,at:a.top,ab:a.bottom}})()');
    return !!seen&&seen.w>0&&seen.top>=-0.5&&seen.top>=seen.at-0.5&&seen.bottom<=seen.ab+0.5&&seen.left>=seen.al-0.5&&seen.right<=seen.ar+0.5},async()=>JSON.stringify(seen));
  }
 }
 await js('setLanguage('+JSON.stringify(savedTabLook.lang)+');pref.look.density='+JSON.stringify(savedTabLook.density)+';kex.appearance();renderBrowser()');
 const firstVisible=await js('[...document.querySelectorAll("#tabs [data-activate]")].map(n=>Number(n.dataset.activate))');
 await js('api.activate(browser.tabs.at(-1).id)');
 assert.deepEqual(await js('[...document.querySelectorAll("#tabs [data-activate]")].map(n=>Number(n.dataset.activate))'),firstVisible,'Activating overflow preserves the first tabs');
 await js('document.getElementById("tabSearchButton").click()');assert(await js('!document.getElementById("tabOverflowMenu").hidden'));
 await js('closeTabOverflow();(async()=>{for(const t of browser.tabs.slice(0,3))await api.pinTab(t.id,true)})()');
 await until('more pinned capacity',()=>js('document.querySelectorAll("#tabs [data-activate]").length>9'));
 assert(await js('document.querySelector(".window-controls").getBoundingClientRect().left===0&&!document.querySelector(".tabstrip .brand")'));
 assert(await js('(()=>{const previous=toolbarWarpState;toolbarWarpState={supported:true,installed:true,status:"connected",verified:true};applyWarpToolbar();const glyph=id=>getComputedStyle(document.getElementById(id).querySelector("svg.ki")).color,probe=document.body.appendChild(document.createElement("i"));probe.style.color="var(--accent-text)";const a=glyph("vpn"),b=glyph("adblock"),want=getComputedStyle(probe).color;probe.remove();toolbarWarpState=previous;applyWarpToolbar();return a===b&&a===want})()'),'Active VPN/adblock icons share one theme color without calling VPN commands');
 await capture('tabs');
 const {createIconDecoder}=require('../electron/icon-decoder.js');
 const png=await createIconDecoder(BrowserWindow)(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#095ac0"/></svg>'),'image/svg+xml');
 assert(png.startsWith('data:image/png;base64,'),'SVG must decode into a cached PNG');
 assert.equal(nativeImage.createFromDataURL(png).getSize().width,48);
 const pngBytes=Buffer.from(png.split(',')[1],'base64'),header=Buffer.alloc(22);
 header.writeUInt16LE(1,2);header.writeUInt16LE(1,4);header[6]=48;header[7]=48;header.writeUInt16LE(1,10);header.writeUInt16LE(32,12);header.writeUInt32LE(pngBytes.length,14);header.writeUInt32LE(22,18);
 const ico=await createIconDecoder(BrowserWindow)(Buffer.concat([header,pngBytes]),'image/x-icon');
 assert(ico.startsWith('data:image/png;base64,'),'ICO must decode into a cached PNG');
 assert.deepEqual(failures,[]);finish();
})().catch(finish);
