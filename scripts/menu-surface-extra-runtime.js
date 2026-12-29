'use strict';
// Real KINAN/Electron layout, synthetic profile kept hidden; no foreground or system pointer.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-extra-'));app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
BrowserWindow.prototype.show=function(){};BrowserWindow.prototype.focus=function(){};BrowserWindow.prototype.maximize=function(){};
require('../electron/main.js');
let win,server;const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=18000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(30)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),100000).unref();
const detached=()=>win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true);
const inspect=id=>`(()=>{const e=document.getElementById(${JSON.stringify(id)});if(!e||e.hidden||!e.getClientRects().length)return null;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return{x:r.x,y:r.y,width:r.width,height:r.height,radius:s.borderTopLeftRadius,bg:s.backgroundColor,buttons:[...e.querySelectorAll('button')].map(b=>b.textContent.trim())}})()`;
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Fixture</title><style>html,body{background:#28456c}</style><main>Fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 await app.whenReady();win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));win.webContents.setBackgroundThrottling(false);
 assert.equal(win.isVisible(),false,'test never opens a foreground window');
 const url='http://hark.com:'+server.address().port+'/';
 await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(1200);
 let surfaceId;
 for(const lang of ['ar','en']){
  await sh('kinan.setLanguage('+JSON.stringify(lang)+');1');await delay(350);
  const samples=[
   ['tabContext','showTabContext(browser.activeId,700,100)','closeTabContext()'],
   ['toolbarMoreMenu','toolbarOverflowItems=["downloads","history","settings"];document.getElementById("toolbarMore").hidden=false;openToolbarMore()','closeToolbarMore()'],
   ['bookmarkBarMenu','document.getElementById("bookmarkBar").hidden=false;openBookmarkBarMenu("<button type=button data-bookmark-menu-url=\\"https://fixture.invalid/\\"><span>Fixture bookmark</span></button>",document.getElementById("bookmarkBar"))','closeBookmarkBarMenu()']
  ];
  for(const [id,open,close] of samples){
   const before=page.getBounds(),radius=page.kinanRadius;
   await sh(open.replace('https://fixture.invalid/',url+'bookmark-'+lang)+';1');
   let popup=await until(id+' detached',detached);popup.webContents.setBackgroundThrottling(false);
   if(surfaceId)assert.equal(popup.webContents.id,surfaceId);surfaceId=popup.webContents.id;
   await until(id+' mirror rendered',()=>popup.webContents.executeJavaScript(inspect(id)));await delay(450);await until(id+" animation finished",()=>popup.webContents.executeJavaScript("document.getElementById("+JSON.stringify(id)+").getAnimations().every(a=>a.playState===\"finished\")"));
   await sh("document.getElementById("+JSON.stringify(id)+").getAnimations().forEach(a=>a.finish())");
   const a=await sh(inspect(id)),b=await popup.webContents.executeJavaScript(inspect(id)),bounds=popup.getBounds(),z=popup.webContents.getZoomFactor();
   console.log(JSON.stringify({lang,id,a,b,bounds,z,nativeRadius:page.kinanRadius}));
   assert.deepEqual(a.buttons,b.buttons);assert.equal(a.bg,b.bg);assert.equal(a.radius,b.radius);
   assert(Math.abs(a.width-b.width)<1.5&&Math.abs(a.height-b.height)<1.5,'pixel-sized panel geometry differs');
   assert(Math.abs(a.x-(bounds.x/z+b.x))<1.5&&Math.abs(a.y-(bounds.y/z+b.y))<1.5,'panel placement differs');
   assert.deepEqual(page.getBounds(),before);assert.equal(page.kinanRadius,radius);assert.equal(win.isVisible(),false);
   const selector=id==='tabContext'?'#tabContext [data-tab-action="pin"]':id==='toolbarMoreMenu'?'#toolbarMoreMenu [data-toolbar-overflow="downloads"]':'#bookmarkBarMenu [data-bookmark-menu-url]';
   const invoke=await sh(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const h=KinanMenuSurface.hit(x,y,${JSON.stringify(id)});if(!h||!KinanMenuSurface.armClick(h.key,x,y,${JSON.stringify(id)}))return false;e.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,detail:1,clientX:x,clientY:y}));return true})()`);
   assert(invoke,'source dispatch accepted');
   if(id==='tabContext'){
    await until('pin command ran',()=>sh('document.getElementById("tabContext").hidden&&browser.tabs.find(t=>t.id===browser.activeId)?.pinned'));
    // Restore synthetic tab only; English run checks pin independently.
    await sh('api.pinTab(browser.activeId,false);1');await until('synthetic tab unpinned',()=>sh('!browser.tabs.find(t=>t.id===browser.activeId)?.pinned'));
   }else if(id==='toolbarMoreMenu'){
    await until('downloads opens from overflow',()=>sh('!document.getElementById("downloadsPopover").hidden'));
    await sh('closeDownloadsPopover();1');
   }else await until('bookmark navigation',()=>page.webContents.getURL()===url+'bookmark-'+lang);
   await sh(close+';1');await until(id+' hidden',()=>!popup.getVisible());
  }
 }
 console.log('PASS additional conventional menus, AR/EN, native radius and reusable surface (hidden layout plus guarded source actions; no native focus)');
 finish();
})().catch(finish);
