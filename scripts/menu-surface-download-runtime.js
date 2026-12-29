'use strict';
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-downloads-'));
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',downloadAskLocation:false}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});require('../electron/main.js');
let win,server;
const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=18000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(40)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),120000).unref();
function input(surface,rect){
 const k=surface.webContents.getZoomFactor();win.focus();surface.webContents.focus();
 for(const type of ['mouseDown','mouseUp'])surface.webContents.sendInputEvent({type,button:'left',clickCount:1,x:Math.round(rect.x*k),y:Math.round(rect.y*k)});
}
const centre=selector=>`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`;
(async()=>{
 server=http.createServer((q,res)=>{
  if(q.url==='/exfil'){res.end('NO');return}
  if(q.url==='/file'){const part=Buffer.alloc(24000,65);res.writeHead(200,{'Content-Type':'text/plain','Content-Disposition':'attachment; filename="safe-menu-fixture.txt"','Content-Length':part.length*120});
   let n=0;const timer=setInterval(()=>{if(++n===120){clearInterval(timer);res.end(part)}else res.write(part)},160);res.on('close',()=>clearInterval(timer));return}
  res.end('<!doctype html><title>Fixture</title><style>html,body{background:#28456c}</style><main>Fixture</main>');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.show();win.focus();await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.verticalTabs=true;pref.verticalTabsIcons=true;save();kex.appearance();refresh();1');
 const url='http://hark.com:'+server.address().port+'/';await sh('kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(600);
 // Direct safe, ephemeral HTTP transfer, no personal file or executable.
 page.webContents.downloadURL(url+'file');
 await until('real download progressing',()=>sh('browser.downloads.some(d=>d.filename==="safe-menu-fixture.txt"&&d.status==="progressing")'));
 console.log('BEFORE_OPEN',await sh('({hidden:document.getElementById("downloadsPopover").hidden,overlay:lastOverlayOpen,toast:document.getElementById("captureToast")?.hidden,frame:document.documentElement.classList.contains("page-framed"),active:browser.activeId})'));
 await sh('if(document.getElementById("downloadsPopover").hidden)openDownloadsPopover();1');
 console.log('AFTER_OPEN',await sh('({hidden:document.getElementById("downloadsPopover").hidden,overlay:lastOverlayOpen,toast:document.getElementById("captureToast")?.hidden,frame:document.documentElement.classList.contains("page-framed"),active:browser.activeId})'));
 const detached=()=>win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true);
 const surface=await until('detached download',detached);
 await until('mirror real row',()=>surface.webContents.executeJavaScript('!!document.querySelector("[data-dl-row]")'));
 await surface.webContents.executeJavaScript('window.fixtureRow=document.querySelector("[data-dl-row]");1');
 const before=await surface.webContents.executeJavaScript('document.querySelector("[data-dl-detail]")?.textContent||""');
 console.log('PROGRESS_INITIAL',before,'source',await sh('document.querySelector("#downloadsPopover [data-dl-detail]")?.textContent'),await sh('browser.downloads.map(d=>({filename:d.filename,status:d.status,received:d.received,total:d.total}))'));
 for(let i=0;i<6;i++){await delay(500);console.log('PROGRESS_SAMPLE',await surface.webContents.executeJavaScript('document.querySelector("[data-dl-detail]")?.textContent||""'),'source',await sh('document.querySelector("#downloadsPopover [data-dl-detail]")?.textContent'),await sh('browser.downloads.map(d=>({status:d.status,received:d.received,total:d.total}))'),surface.getVisible())}
 await until('progress update',async()=>{const content=await surface.webContents.executeJavaScript('document.querySelector("[data-dl-detail]")?.textContent||""');return !!content&&content!==before});
 assert.equal(await surface.webContents.executeJavaScript('window.fixtureRow===document.querySelector("[data-dl-row]")'),true,'progress preserves node identity');
 console.log('PASS genuine slow download progress refresh with same native surface and same DOM row');
 const action=async key=>{
  const selector='[data-recent-download="'+key+'"]',r=await until(key+' action',()=>surface.webContents.executeJavaScript(centre(selector))),b=surface.getBounds(),k=surface.webContents.getZoomFactor(),x=b.x/k+r.x,y=b.y/k+r.y;
  console.log('ACTION_TARGET',key,'mirror',await surface.webContents.executeJavaScript('window.menuSurfaceHit('+r.x+','+r.y+')'),'source',await sh('KinanMenuSurface.hit('+x+','+y+',"downloadsPopover")'),'sourceRect',await sh(centre(selector)),'mapped',{x,y},'mirrorHit',await surface.webContents.executeJavaScript('document.elementFromPoint('+r.x+','+r.y+')?.outerHTML.slice(0,240)'),'mirrorTarget',await surface.webContents.executeJavaScript('document.querySelector('+JSON.stringify(selector)+')?.outerHTML.slice(0,240)'),'sourceHit',await sh('document.elementFromPoint('+x+','+y+')?.outerHTML.slice(0,160)'));
  input(surface,r);
 };
 await action('pause');await until('source paused',()=>sh('browser.downloads.some(d=>d.filename==="safe-menu-fixture.txt"&&d.status==="paused")'));
 await action('resume');await until('source resumed',()=>sh('browser.downloads.some(d=>d.filename==="safe-menu-fixture.txt"&&d.status==="progressing")'));
 console.log('PASS real pause/resume through original download handlers');
 await until('download finished',()=>sh('browser.downloads.some(d=>d.filename==="safe-menu-fixture.txt"&&d.status==="completed")'));
 const file=await until('completed action',()=>surface.webContents.executeJavaScript(centre('[data-recent-download="remove"]')));
 input(surface,file);await until('real download removed',()=>sh('!document.querySelector("#downloadsPopover [data-dl-row]")||document.getElementById("downloadsPopover").hidden'));
 console.log('PASS original completed-row remove handler via bounded menu');
 await sh('closeDownloadsPopover();1');await until('surface parked',()=>!surface.getVisible());
 console.log('PASS actual download action and progress');
 finish();
})().catch(finish);
