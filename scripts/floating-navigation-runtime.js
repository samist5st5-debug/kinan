'use strict';
// Actual mouse/keyboard input through the bar, not direct calls to the navigation API.
const {app,BrowserWindow,session,webContents,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {ENGINES}=require('../electron/floating/floating-search.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-float-navigation-'));
app.setPath('userData',dir);app.setPath('downloads',dir);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(dir,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true,searchEngine:'bing'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
dialog.showSaveDialog=async()=>({canceled:false,filePath:path.join(dir,'navigation-download.txt')});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=(win,code)=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout '+label)}
let bar,normal,page,host,loads=0,broken=true;
const nativeWM=process.platform==='win32'||!app.commandLine.hasSwitch('headless');
const fullRequested=()=>js(bar,'document.querySelector("[data-action=fullscreen]").getAttribute("aria-pressed")==="true"');
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating navigation deadline\n');app.exit(1)},100000);
async function click(action){
 await until('enabled '+action,()=>js(bar,'!document.querySelector("[data-action='+action+']").disabled'));
 const p=await js(bar,'(()=>{const r=document.querySelector("[data-action='+action+']").getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
 bar.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...p});
 bar.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...p});
}
function key(wc,keyCode){wc.sendInputEvent({type:'keyDown',keyCode});if(keyCode==='Enter')wc.sendInputEvent({type:'char',keyCode});wc.sendInputEvent({type:'keyUp',keyCode})}
function view(){return host.contentView.children.find(v=>v.webContents?.id===page.id)}
(async()=>{try{
 await app.whenReady();await session.defaultSession.protocol.handle('https',req=>{
  if(req.url.includes('broken.fixture')&&broken)return Response.error();
  if(req.url.includes('/download-file'))return new Response('floating file',{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="navigation-download.txt"'}});
  loads++;return new Response('<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:rgb(17,90,190)}</style><h1>Visible fixture</h1><button id="video-fullscreen">Fullscreen</button><script>document.getElementById("video-fullscreen").onclick=()=>document.documentElement.requestFullscreen()</script>',{headers:{'content-type':'text/html'}});
 });
 await until('normal ready',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&js(normal,'typeof kinan!=="undefined"&&kinan.state().then(s=>s.activeId)')});
 await until('bar ready',()=>{bar=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html'));return bar&&js(bar,'document.querySelector("#q").placeholder.includes("بينج")')});
 await click('home');await until('Bing home',()=>{page=webContents.getAllWebContents().find(w=>w.getURL()===ENGINES.bing.home);host=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/electron/floating/floating-page.html'));return page&&host&&!page.isLoading()&&view()?.getVisible()});
 await until('painted non-white child frame',async()=>{const pixels=(await page.capturePage()).toBitmap();return pixels.length>4&&pixels[0]===190&&pixels[1]===90&&pixels[2]===17});
 const initial=loads;await click('reload');await until('real reload',()=>loads>initial&&!page.isLoading());
 fs.writeSync(1,'CHECK visible child frame and Reload click\n');
 for(const [id,config] of Object.entries(ENGINES)){
  assert.equal(await js(normal,'kinan.browserPreference("searchEngine",'+JSON.stringify(id)+')'),true);
  await js(bar,'floating.action("status")');
  await until('selected engine '+id,()=>js(bar,'document.querySelector("#q").placeholder.includes('+JSON.stringify(require('../ui/i18n.js').t('ar','kxFloatEngine_'+id))+')'));
  await click('home');await until('home follows '+id,()=>page.getURL()===config.home&&!page.isLoading());
  bar.focus();bar.webContents.focus();await js(bar,'document.querySelector("#q").focus();document.querySelector("#q").value="chosen engine query";document.querySelector("#q").dispatchEvent(new Event("input"))');key(bar.webContents,'Enter');
  await until('Enter search follows '+id,()=>page.getURL()===config.search+'chosen%20engine%20query'&&!page.isLoading());
 }
 fs.writeSync(1,'CHECK all selected-engine home/search URLs\n');
 assert.equal(await js(bar,'floating.navigate("https://fixture.test/one")'),true);assert.equal(await js(bar,'floating.navigate("https://fixture.test/two")'),true);
 await click('back');await until('Back click',()=>page.getURL()==='https://fixture.test/one');await click('forward');await until('Forward click',()=>page.getURL()==='https://fixture.test/two');
 await click('collapse');await until('collapse click',()=>!host.isVisible());assert(bar.isVisible());await click('collapse');await until('expand click',()=>host.isVisible());
 fs.writeSync(1,'CHECK Back/Forward and collapse/expand clicks\n');
 async function checkFullSize(source){
  if(!nativeWM)return;
  await pause(400);
  const screenBounds=require('electron').screen.getDisplayMatching(host.getBounds()).bounds;
  const content=host.getContentBounds(),child=view().getBounds(),zoom=page.getZoomFactor();
  const viewport=await page.executeJavaScript('[innerWidth,innerHeight]');
  console.log('full-size',source,JSON.stringify({screenBounds,content,child,viewport,zoom}));
  for(const k of ['x','y','width','height'])assert(Math.abs(screenBounds[k]-content[k])<=1,source+' host '+k);
  assert.equal(child.x,0);assert.equal(child.y,0);
  for(const [i,k] of ['width','height'].entries()){
   assert.equal(child[k],content[k],source+' view '+k);
   assert(Math.abs(viewport[i]*zoom-content[k])<=2,source+' document '+k);
  }
 }
 const fullscreenCalls=[],nativeFull=host.setFullScreen.bind(host);host.setFullScreen=value=>{fullscreenCalls.push(value);return nativeFull(value)};
 await click('fullscreen');await until('fullscreen click',async()=>!bar.isVisible()&&await fullRequested()&&(!nativeWM||host.isFullScreen()));assert(fullscreenCalls.includes(true));
 if(!nativeWM)fs.writeSync(1,'SKIP native window-manager fullscreen geometry: headless backend has no desktop window manager; real API calls and controller/HTML transitions are tested.\n');
 await until('fullscreen view fills content',()=>{const b=view().getBounds(),s=host.getContentSize();return b.width===s[0]&&b.height===s[1]});
 await checkFullSize('button');key(page,'Escape');await until('Escape exits fullscreen',()=>!host.isFullScreen()&&bar.isVisible()&&host.isVisible());
 key(page,'F11');await until('F11 enters',async()=>await fullRequested()&&(!nativeWM||host.isFullScreen()));await checkFullSize('F11');key(page,'F11');await until('F11 exits',()=>!host.isFullScreen()&&bar.isVisible());
 const pos=await page.executeJavaScript('(()=>{const r=document.querySelector("#video-fullscreen").getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
 page.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...pos});page.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...pos});
 await until('HTML fullscreen',async()=>!bar.isVisible()&&await fullRequested()&&await page.executeJavaScript('!!document.fullscreenElement')&&(!nativeWM||host.isFullScreen()));await checkFullSize('HTML');await page.executeJavaScript('document.exitFullscreen()');await until('HTML fullscreen exit',()=>!host.isFullScreen()&&bar.isVisible());
 assert.equal(await js(bar,'floating.navigate("https://broken.fixture/")'),false);
 await until('error replaces blank',()=>js(host,'document.querySelector("#title").textContent.includes("تعذر")'));
 assert(!view().getVisible());assert(host.isVisible());broken=false;
 await click('reload');await until('retry restores content',()=>page.getURL()==='https://broken.fixture/'&&!page.isLoading()&&view().getVisible());
 const attachment=await js(bar,'floating.navigate("https://fixture.test/download-file")');assert.equal(attachment,true);
 await until('attachment downloaded without navigation failure',()=>fs.existsSync(path.join(dir,'navigation-download.txt')));
 assert(await js(bar,'!document.querySelector("#status").textContent'));
 fs.writeSync(1,'PASS floating navigation Electron: actual right-button mouse input; six selected-engine home/Enter searches; Back/Forward/Reload/collapse/expand; fullscreen API/button/F11/Escape/HTML transitions and viewport fit (native WM assertion only on desktop); non-white rendered fixture; explicit load-error UI/retry; download abort treated as a download. Windows display and live engines remain unverified.\n');
 clearTimeout(deadline);app.exit(0);
}catch(e){try{fs.writeSync(2,JSON.stringify({hostFull:host?.isFullScreen(),hostVisible:host?.isVisible(),barVisible:bar?.isVisible(),bounds:host?.getBounds(),aria:bar?await js(bar,'document.querySelector("[data-action=fullscreen]").getAttribute("aria-pressed")'):null})+'\n')}catch{}fs.writeSync(2,'FAIL floating navigation '+e.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
