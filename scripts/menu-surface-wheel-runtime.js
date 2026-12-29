'use strict';
// Real native Electron wheel input to an owned disposable KINAN window.
// Synthetic local rows and localhost only; source drag is intercepted before OS drop.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-menu-wheel-'));app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('downloads',profile);
app.commandLine.appendSwitch('host-resolver-rules','MAP hark.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-background-networking');app.commandLine.appendSwitch('disable-component-update');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});require('../electron/main.js');
let win,server;const delay=ms=>new Promise(r=>setTimeout(r,ms)),sh=code=>win.webContents.executeJavaScript(code,true);
async function until(label,test,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await test();if(v)return v}catch{}await delay(35)}throw Error('timeout '+label)}
function finish(e){server?.close();if(e)console.error(e.stack||e);app.exit(e?1:0)}
setTimeout(()=>finish(Error('deadline')),150000).unref();
const detached=()=>win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/ui/menu-surface.html')&&v.getVisible?.()===true);
const centre=selector=>`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`;
const scrollState=selector=>`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&{top:e.scrollTop,height:e.clientHeight,total:e.scrollHeight}})()`;
const wheel=(surface,point,dx,dy,modifiers=[])=>{const z=surface.webContents.getZoomFactor();surface.webContents.sendInputEvent({type:'mouseWheel',x:Math.round(point.x*z),y:Math.round(point.y*z),deltaX:dx,deltaY:dy,hasPreciseScrollingDeltas:true,canScroll:true,modifiers})};
const click=(surface,p)=>{const z=surface.webContents.getZoomFactor();for(const type of ['mouseDown','mouseUp'])surface.webContents.sendInputEvent({type,button:'left',clickCount:1,x:Math.round(p.x*z),y:Math.round(p.y*z)})};
(async()=>{
 server=http.createServer((_q,res)=>res.end('<!doctype html><title>Owned fixture</title><style>html,body{background:#28456c}</style><main>Fixture</main>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));await until('shell',()=>sh('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"'));
 win.show();win.unmaximize();win.setContentSize(1000,650);win.focus();const url='http://hark.com:'+server.address().port+'/';
 await sh('document.getElementById("kinanSetup")?.remove();pref.showHints=false;kinan.newTab('+JSON.stringify(url)+');1');
 const page=await until('fixture',()=>win.contentView.children.find(v=>v.webContents?.getURL()===url&&v.getBounds().width>1));await delay(900);
 await page.webContents.executeJavaScript('window.fixtureWheel=0;addEventListener("wheel",()=>fixtureWheel++);1');
 await sh('window.fixtureActions=[];window.fixtureDrag=[];window.fixtureWheel=[];window.addEventListener("wheel",e=>fixtureWheel.push({dx:e.deltaX,dy:e.deltaY}),true);window.addEventListener("click",e=>{const n=e.target.closest("[data-recent-download=remove]");if(n){fixtureActions.push(n.dataset.id);e.preventDefault();e.stopImmediatePropagation()}},true);window.addEventListener("dragstart",e=>{const n=e.target.closest("[data-drag-download]");if(n){fixtureDrag.push(n.dataset.dragDownload);e.preventDefault();e.stopImmediatePropagation()}},true);1');
 const rows=Array.from({length:8},(_,i)=>({id:'fixture-'+i,filename:'fixture-'+i+'.txt',status:'completed',scan:'clean',received:100,total:100}));rows[1]={...rows[1],filename:'waiting-fixture.exe',scan:'pending',scanRequired:true};
 let popupId;
 for(const [lang,fontScale,zWanted] of [['ar','normal',1],['en','xl',1.2]]){
  await sh('kinan.setLanguage('+JSON.stringify(lang)+');pref.fontScale='+JSON.stringify(fontScale)+';save();kex.appearance();1');await until('shell zoom '+zWanted,()=>Math.abs(win.webContents.getZoomFactor()-zWanted)<0.001);
  await delay(350);await sh('browser.downloads='+JSON.stringify(rows)+';openDownloadsPopover();1');
  const popup=await until('detached',detached);if(popupId)assert.equal(popup.webContents.id,popupId);popupId=popup.webContents.id;
  await until('mirror zoom',()=>Math.abs(popup.webContents.getZoomFactor()-zWanted)<0.001);await delay(450);win.focus();popup.webContents.focus();
  assert.equal(await popup.webContents.executeJavaScript('typeof api+":"+typeof require+":"+typeof ipcRenderer'),'undefined:undefined:undefined');
  await popup.webContents.executeJavaScript('window.fixtureWheel=[];addEventListener("wheel",e=>fixtureWheel.push({dx:e.deltaX,dy:e.deltaY}),true);1');
  const sourceSel='#downloadsPopover .recent-download-list',mirrorSel='.recent-download-list';
  const sourceState=()=>sh(scrollState(sourceSel)),mirrorState=()=>popup.webContents.executeJavaScript(scrollState(mirrorSel));
  const point=await popup.webContents.executeJavaScript(centre(mirrorSel));assert(point);
  const a=await sourceState();assert(a.total>a.height,'list overflows');
  await sh('fixtureWheel.length=0;fixtureActions.length=0;1');
  const parity=()=>until('source/mirror scroll parity',async()=>Math.abs((await sourceState()).top-(await mirrorState()).top)<1.6,5000);
  wheel(popup,point,0,-240);await until('source scrolls down',async()=>(await sourceState()).top>a.top,5000);await parity();
  const down=(await sourceState()).top;
  const sourceD=await sh('fixtureWheel.at(-1)'),mirrorD=await popup.webContents.executeJavaScript('fixtureWheel.at(-1)');
  assert(sourceD.dy>0&&Math.abs(sourceD.dy-mirrorD.dy)<1.6,'same wheel delta at zoom '+zWanted);
  // Native action on a scrolled row must still hit its exact original once.
  const action=await popup.webContents.executeJavaScript(`(()=>{const list=document.querySelector(".recent-download-list"),l=list.getBoundingClientRect();for(const e of list.querySelectorAll("[data-recent-download=remove]")){const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(y>l.top+3&&y<l.bottom-3&&e.contains(document.elementFromPoint(x,y)))return{x,y,id:e.dataset.id}}})()`);
  assert(action);click(popup,action);await until('scrolled exact action',async()=>JSON.stringify(await sh('fixtureActions'))===JSON.stringify([action.id]));await delay(80);assert.deepEqual(await sh('fixtureActions'),[action.id]);
  // Horizontal axis is forwarded unchanged; no site receives the wheel.
  wheel(popup,point,-100,0);await until('horizontal wheel source',async()=>Math.abs((await sh('fixtureWheel.at(-1)'))?.dx||0)>5);
  const hs=await sh('fixtureWheel.at(-1)'),hm=await popup.webContents.executeJavaScript('fixtureWheel.at(-1)');assert(hs.dx>0&&Math.abs(hs.dx-hm.dx)<1.6);
  // Synthetic DOM wheel and actual trusted wheel in surface margin cannot move source.
  const count=await sh('fixtureWheel.length'),old=(await sourceState()).top;
  await popup.webContents.executeJavaScript('document.querySelector(".recent-download-list").dispatchEvent(new WheelEvent("wheel",{deltaY:999,bubbles:true,cancelable:true}));1');
  wheel(popup,{x:1,y:1},0,-400);await delay(400);assert.equal(await sh('fixtureWheel.length'),count);assert.equal((await sourceState()).top,old);
  wheel(popup,point,0,240);await until('source scrolls up',async()=>(await sourceState()).top<down,5000);await parity();
  assert.equal(await page.webContents.executeJavaScript('fixtureWheel'),0,'page never receives menu wheel');
  console.log('PASS '+lang+' shell zoom '+zWanted+' nested list wheel both signs + horizontal + scrolled exact action '+action.id+' + synthetic/outside denied');
  // Restore first row before a real dragstart, intercept before OS operation.
  await sh('document.querySelector('+JSON.stringify(sourceSel)+').scrollTop=0;fixtureDrag.length=0;1');await parity();
  assert.equal(await popup.webContents.executeJavaScript('!!document.querySelector("[data-dl-row=fixture-1] [data-drag-download]")'),false);
  const pt=await popup.webContents.executeJavaScript(centre('[data-drag-download="fixture-0"]'));assert(pt);
  const z=popup.webContents.getZoomFactor(),input=(type,x,y,extra={})=>popup.webContents.sendInputEvent({type,x:Math.round(x*z),y:Math.round(y*z),...extra});
  input('mouseDown',pt.x,pt.y,{button:'left',clickCount:1});await delay(80);
  input('mouseMove',pt.x+15,pt.y+6,{modifiers:['leftButtonDown']});await delay(100);
  input('mouseMove',pt.x+30,pt.y+12,{modifiers:['leftButtonDown']});await delay(80);
  input('mouseUp',pt.x+30,pt.y+12,{button:'left',clickCount:1});await delay(100);assert.deepEqual(await sh('fixtureDrag'),['fixture-0']);
  const oldBounds=popup.getBounds();await sh('closeDownloadsPopover();1');await until('parked',()=>!popup.getVisible());const after=await sh('fixtureWheel.length');
  try{wheel(popup,point,0,-300)}catch{}await delay(180);assert.equal(await sh('fixtureWheel.length'),after,'stale hidden surface ignored');
  await delay(600);win.webContents.sendInputEvent({type:'mouseWheel',x:Math.round(oldBounds.x+point.x*z),y:Math.round(oldBounds.y+point.y*z),deltaX:0,deltaY:-300,hasPreciseScrollingDeltas:true,canScroll:true});await until('ordinary shell wheel after hide is not swallowed',async()=>(await sh('fixtureWheel.length'))>after,3000);
  console.log('PASS '+lang+' guarded actual dragstart (no OS drop), pending executable disabled, stale hidden wheel denied');
 }
 // A separately attached cascading submenu is also a scroll owner, not the page.
 await sh('pref.fontScale="normal";save();kex.appearance();1');await until('normal zoom',()=>Math.abs(win.webContents.getZoomFactor()-1)<.001);await sh('popupMenu("main");1');const rootPopup=await until('main detached',detached);
 await sh('const triggerFixture=document.querySelector("#menu .kx-cascade-trigger"),hiddenFixture=triggerFixture.parentElement.querySelector(".kx-cascade-items");for(let i=0;i<45;i++){const b=document.createElement("button");b.type="button";b.textContent="Fixture "+i;hiddenFixture.append(b)}KINAN_SUBMENU.open(triggerFixture);1');
 await until('cascade mirrored',()=>rootPopup.webContents.executeJavaScript('!!document.getElementById("kxSubmenu")'));await delay(400);
 const subPoint=await rootPopup.webContents.executeJavaScript(centre('#kxSubmenu'));const subState=()=>sh(scrollState('#kxSubmenu'));console.log("SUB_FIXTURE",await subState(),await sh("(()=>{const p=document.getElementById(\"kxSubmenu\");return{buttons:p.querySelectorAll(\"button\").length,height:getComputedStyle(p).height,max:getComputedStyle(p).maxHeight,visible:!p.hidden,overflow:getComputedStyle(p).overflowY,innerHeight}})()"));await until("cascade source is scrollable",async()=>{const s=await subState();return s&&s.height>0&&s.total>s.height},5000);
 win.focus();rootPopup.webContents.focus();wheel(rootPopup,subPoint,0,-240);await until('cascade source scroll',async()=>(await subState()).top>0,5000);
 await until('cascade mirror parity',async()=>Math.abs((await subState()).top-(await rootPopup.webContents.executeJavaScript(scrollState('#kxSubmenu'))).top)<1.6,5000);
 assert.equal(await page.webContents.executeJavaScript('fixtureWheel'),0);
 console.log('PASS independently attached submenu scroll stays synchronized');
 finish();
})().catch(finish);
