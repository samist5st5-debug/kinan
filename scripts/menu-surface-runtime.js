'use strict';
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-surface-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
if(process.env.KINAN_MENU_DSF)app.commandLine.appendSwitch('force-device-scale-factor',process.env.KINAN_MENU_DSF);
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});require('../electron/main.js');
let win,server;
const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(30)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),90000).unref();
const inspect=id=>`(()=>{const e=document.getElementById(${JSON.stringify(id)});if(!e||e.hidden||!e.getClientRects().length)return null;const r=e.getBoundingClientRect(),s=getComputedStyle(e),b=e.querySelector("button"),t=b&&getComputedStyle(b);return{x:r.x,y:r.y,width:r.width,height:r.height,radius:s.borderTopLeftRadius,background:s.backgroundColor,color:s.color,font:t?.fontSize,family:t?.fontFamily,buttonCount:e.querySelectorAll("button").length,cssWidth:s.width,cssHeight:s.height,scale:s.scale,translate:s.translate,animation:s.animation,anims:e.getAnimations().map(a=>({time:a.currentTime,state:a.playState}))}})()`;
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Fixture</title><style>html,body{margin:0;height:100%;background:#28456c}.glass{backdrop-filter:blur(18px);background:#ffffff33}</style><main class=glass>Fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.show();win.focus();win.webContents.setBackgroundThrottling(false);await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=false;save();kex.appearance();refresh();1');
 const url='http://hark.com:'+server.address().port+'/';await sh('kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(600);
 let surfaceId,surfacePid;
 for(const lang of ['ar','en'])for(const [id,open,close] of [['menu','document.getElementById("mainmenu").focus();popupMenu("main")','hideMenu()'],['downloadsPopover','document.getElementById("downloadsToolbar").focus();openDownloadsPopover()','closeDownloadsPopover()']]){
  await sh('kinan.setLanguage('+JSON.stringify(lang)+');1');await delay(450);const before=page.getBounds(),radius=page.kinanRadius;
  win.focus();win.webContents.focus();await until('shell actually focused',()=>sh('document.hasFocus()'));const started=performance.now();await sh(open+';1');
  const surface=await until('detached '+id,()=>win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true));
  if(surfaceId)assert.equal(surface.webContents.id,surfaceId,'one reusable menu surface');surfaceId=surface.webContents.id;
  if(surfacePid)assert.equal(surface.webContents.getOSProcessId(),surfacePid,'same renderer process');surfacePid=surface.webContents.getOSProcessId();
  console.log('MENU_METRIC',JSON.stringify({lang,id,readyMs:Math.round(performance.now()-started),pid:surfacePid,metric:app.getAppMetrics().find(m=>m.pid===surfacePid)?.memory}));
  await until('panel mirror',()=>surface.webContents.executeJavaScript(inspect(id)));await until('mirrored animation settles',()=>surface.webContents.executeJavaScript('document.getElementById('+JSON.stringify(id)+').getAnimations().every(a=>a.playState==="finished")'));
  const a=await sh(inspect(id)),b=await surface.webContents.executeJavaScript(inspect(id)),bound=surface.getBounds(),k=surface.webContents.getZoomFactor();
  console.log(JSON.stringify({lang,id,source:a,mirror:b,native:page.kinanRadius,bounds:bound,zoom:k}));
  assert.equal(await surface.webContents.executeJavaScript('typeof api'),'undefined','no privileged preload');
  assert.equal(page.kinanRadius,radius,'native page radius invariant');assert.deepEqual(page.getBounds(),before);
  assert(win.contentView.children.indexOf(win.contentView.children.find(v=>v.webContents===win.webContents))<win.contentView.children.indexOf(page),'shell stays below page');
  assert.equal(a.buttonCount,b.buttonCount);assert.equal(a.radius,b.radius);assert.equal(a.background,b.background);assert.equal(a.color,b.color);assert.equal(a.font,b.font);assert.equal(a.family,b.family);
  assert(Math.abs(a.width-b.width)<1.5&&Math.abs(a.height-b.height)<1.5,'panel dimensions match');
  assert(Math.abs(a.x-(bound.x/k+b.x))<1.5&&Math.abs(a.y-(bound.y/k+b.y))<1.5,'same position');
  if(id==='menu'){
   const active=()=>sh('document.activeElement?.outerHTML.slice(0,120)||""');
   const first=await active();surface.webContents.focus();surface.webContents.sendInputEvent({type:'keyDown',keyCode:'Down'});surface.webContents.sendInputEvent({type:'keyUp',keyCode:'Down'});
   await until('keyboard arrow forwarded',async()=>(await active())!==first);
   const cascade=await surface.webContents.executeJavaScript('(()=>{const e=document.querySelector(".kx-cascade-trigger");if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
   if(cascade){
    console.log('CASCADE_COORD',cascade,'source',await sh('(()=>{const r=document.querySelector(".kx-cascade-trigger").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()'),'hit',await sh('document.elementFromPoint('+Math.round(bound.x/k+cascade.x)+','+Math.round(bound.y/k+cascade.y)+')?.outerHTML.slice(0,160)'));
    await sh('window.fixturePointer=[];document.getElementById("menu").addEventListener("pointerover",e=>fixturePointer.push([e.target.className,e.clientX,e.clientY]),true);document.getElementById("menu").addEventListener("pointermove",e=>fixturePointer.push(["move",e.clientX,e.clientY]),true);1');
    for(let i=0;i<3;i++){win.focus();surface.webContents.focus();surface.webContents.sendInputEvent({type:'mouseMove',x:30,y:30});await delay(70);surface.webContents.sendInputEvent({type:'mouseMove',x:Math.round(cascade.x*k),y:Math.round(cascade.y*k)});await delay(250);if(await sh('!!document.getElementById("kxSubmenu")&&!document.getElementById("kxSubmenu").hidden'))break;}
    await delay(700);console.log('SOURCE_POINTER_EVENTS',await sh('fixturePointer'));await until('source cascade opens',()=>sh('!!document.getElementById("kxSubmenu")&&!document.getElementById("kxSubmenu").hidden'));
    await until('mirrored cascade',()=>surface.webContents.executeJavaScript('!!document.getElementById("kxSubmenu")'));
    assert.equal(surface.webContents.id,surfaceId);
    // Esc closes the nested layer first, then the menu.
    surface.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});surface.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
    await until('source cascade closes',()=>sh('!document.getElementById("kxSubmenu")||document.getElementById("kxSubmenu").hidden'));
   }
  }
  if(id==='downloadsPopover'){
   const rect=await surface.webContents.executeJavaScript('(()=>{const r=document.querySelector("[data-download-popover-close]").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
   surface.webContents.focus();surface.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:Math.round(rect.x*k),y:Math.round(rect.y*k)});surface.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:Math.round(rect.x*k),y:Math.round(rect.y*k)});
   await until('native popup close action forwarded',()=>sh('document.getElementById("downloadsPopover").hidden'));
  }else{
   surface.webContents.focus();surface.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});surface.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
   await until('native popup Escape forwarded',()=>sh('document.getElementById("menu").hidden'));
  }
  await until('popup hidden',()=>!surface.getVisible());assert.equal(page.kinanRadius,radius);
  await until('focus returned to opener',()=>sh('document.activeElement?.id==='+JSON.stringify(id==='menu'?'mainmenu':'downloadsToolbar')));console.log('FOCUS_RETURN',id,await sh('document.activeElement.id'));
  await sh(close+';1');await delay(200);
  await sh(open+';1');await until('popup reopened',()=>surface.getVisible());await delay(400);
  await page.webContents.executeJavaScript('window.fixtureClicks=0;window.onpointerdown=()=>fixtureClicks++;1');
  page.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:800,y:500});page.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:800,y:500});
  await until('outside panel closes source',()=>sh('document.getElementById('+JSON.stringify(id)+').hidden'));
  await until('outside popup hidden',()=>!surface.getVisible());
  assert.equal(await page.webContents.executeJavaScript('fixtureClicks'),1,'outside click reaches page exactly once like original raised shell');
 }
 await delay(1000);console.log('HIDDEN_METRIC',JSON.stringify(app.getAppMetrics().find(m=>m.pid===surfacePid)));
 console.log('PASS reusable bounded popup main+downloads; original geometry, ownership, pointer/Escape, native radius');
 finish();
})().catch(finish);
