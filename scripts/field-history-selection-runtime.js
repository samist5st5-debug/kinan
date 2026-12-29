'use strict';
// Real Chromium page-preload field-history list, with synthetic per-field values and no user data.
const {app,BrowserWindow,ipcMain,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const HISTORY=require('../electron/vault/field-history.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-history-selection-'));
app.setPath('userData',dir);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
global.fetch=async()=>new Response('{}',{status:503});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(name,fn){const end=Date.now()+8000;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){if(!/No node with given id found|Could not find node with given id|Cannot find context/.test(String(error)))throw error}await pause(50)}throw Error('Timeout: '+name)}
const click=(wc,x,y)=>{for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,x,y,button:'left',clickCount:1})};
const key=(wc,keyCode)=>{for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode})};
for(const name of ['behavior','pip-settings'])ipcMain.on('kinan:page-'+name,event=>{event.returnValue={}});
const testUrl='https://fixture.invalid';
(async()=>{try{
 await app.whenReady();
 const ses=session.fromPartition('fixture');
 ses.protocol.handle('https',()=>new Response('<!doctype html><html><style>body{margin:20px}input{display:block;width:360px;height:36px;margin-bottom:18px}</style><form><input name="issue_number" type="number"><input name="office_reference"><input name="branch_counter" type="text"></form></html>',{headers:{'Content-Type':'text/html'}}));
 const win=new BrowserWindow({show:false,width:900,height:650,webPreferences:{session:ses,preload:path.resolve(__dirname,'../electron/page-preload.js'),sandbox:true,contextIsolation:true,backgroundThrottling:false}});
 const wc=win.webContents,tab={id:1},p={win,activeId:1};
 const store={language:'ar',uiPreferences:{theme:'soft'}};
 let memory={};for(const name of ['issue_number','office_reference','branch_counter'])for(const value of ['1','3','5','2'])memory=HISTORY.record(memory,testUrl,[{key:name,value}]);
 require('./page-channels-harness.js')({},{store,findPageOwner:sender=>sender===wc?{p,tab}:null},{onPage:(name,fn)=>ipcMain.on(name,fn),fieldMemory:{enabledFor:()=>true,memory,save(){return true}},showOffer:require('../electron/vault/offer-window.js').showOffer});
 await win.loadURL(testUrl);win.show();win.focus();wc.focus();await pause(300);
 const exec=s=>wc.executeJavaScript(s);
 const d=wc.debugger;d.attach('1.3');
 // CDP inspects the real closed shadow root without exposing it to the web page.
 const attr=(node,key)=>{const a=node.attributes||[];for(let i=0;i<a.length;i+=2)if(a[i]===key)return a[i+1];return null};
 const walk=(node,fn)=>{if(fn(node))return node;for(const child of [...(node.children||[]),...(node.shadowRoots||[])]){const found=walk(child,fn);if(found)return found}return null};
 async function choices(){
  const {root}=await d.sendCommand('DOM.getDocument',{depth:-1,pierce:true});
  const host=walk(root,n=>attr(n,'id')==='kinan-autofill-suggestions');if(!host)return [];
  const rows=[];walk(host,n=>{if(n.nodeName==='BUTTON')rows.push(n);return false});
  const result=[];
  for(const row of rows){const {object}=await d.sendCommand('DOM.resolveNode',{nodeId:row.nodeId});
   const {result:r}=await d.sendCommand('Runtime.callFunctionOn',{objectId:object.objectId,functionDeclaration:'function(){const r=this.getBoundingClientRect(),s=getComputedStyle(this);return {x:r.x,y:r.y,w:r.width,h:r.height,bg:s.backgroundColor,radius:s.borderRadius,selected:this.getAttribute("aria-selected"),label:this.textContent}}',returnByValue:true});
   result.push(r.value);await d.sendCommand('Runtime.releaseObject',{objectId:object.objectId});
  }return result;
 }
 async function pill(){
  const {root}=await d.sendCommand('DOM.getDocument',{depth:-1,pierce:true});
  const host=walk(root,n=>attr(n,'id')==='kinan-autofill-suggestions');if(!host)return null;
  const node=walk(host,n=>(attr(n,'class')||'').split(' ').includes('km-hl'));if(!node)return null;
  const {object}=await d.sendCommand('DOM.resolveNode',{nodeId:node.nodeId});
  const {result:r}=await d.sendCommand('Runtime.callFunctionOn',{objectId:object.objectId,functionDeclaration:'function(){const r=this.getBoundingClientRect(),s=getComputedStyle(this);return {x:r.x,y:r.y,w:r.width,h:r.height,bg:s.backgroundColor,radius:s.borderRadius,opacity:Number(s.opacity),duration:s.transitionDuration,curve:s.transitionTimingFunction,moving:this.getAnimations().some(a=>a.transitionProperty==="transform"),shown:this.classList.contains("km-on"),ink:s.getPropertyValue("--km-hl")}}',returnByValue:true});
  await d.sendCommand('Runtime.releaseObject',{objectId:object.objectId});return r.value;
 }
 const aligned=(p,r)=>p&&p.shown&&Math.abs(p.y-r.y)<1&&Math.abs(p.x-r.x)<1&&Math.abs(p.w-r.w)<1&&Math.abs(p.h-r.h)<1;
 const move=(r)=>wc.sendInputEvent({type:'mouseMove',x:Math.round(r.x+r.w/2),y:Math.round(r.y+r.h/2)});
 async function open(index){await exec('document.activeElement?.blur()');const r=await exec('(()=>{const r=document.querySelectorAll("input")['+index+'].getBoundingClientRect();return {x:r.left+12,y:r.top+12}})()');click(wc,Math.round(r.x),Math.round(r.y));return wait('four history suggestions',async()=>{const rows=await choices();return rows.length===4&&rows.every(x=>x.w&&x.h)?rows:null});}
 async function pixelsDiffer(rows,selected,neutral){
  const shot=await wc.capturePage(),bitmap=shot.toBitmap(),size=shot.getSize();
  const sample=r=>{const x=Math.round(r.x+r.w/2),y=Math.round(r.y+r.h/2),offset=(y*size.width+x)*4;return [...bitmap.subarray(offset,offset+3)]};
  const a=sample(rows[selected]),b=sample(rows[neutral]);
  return a.reduce((n,v,i)=>n+Math.abs(v-b[i]),0)>=12;
 }
 for(const theme of ['soft','midnight'])for(const lang of ['ar','en']){
  store.uiPreferences.theme=theme;store.language=lang;await exec('document.querySelectorAll("input").forEach(i=>i.value="")');
  for(let i=0;i<3;i++){
   let rows=await open(i),rest=rows[0].bg;
   key(wc,'Down');rows=await wait('keyboard row',async()=>{const r=await choices();return r[0]?.selected==='true'?r:null});
   const first=await wait('keyboard pill',async()=>{const p=await pill();return aligned(p,rows[0])?p:null});
   assert(first.radius===rows[0].radius&&parseFloat(first.radius)>0,'shared rounded highlight');
   assert(rows.every(r=>r.bg===rest),'rows do not paint individual hover backgrounds');
   await wait('visible keyboard pixels',()=>pixelsDiffer(rows,0,1));
   key(wc,'Down');rows=await wait('next keyboard row',async()=>{const r=await choices();return r[1]?.selected==='true'?r:null});
   await wait('keyboard pill jumped',async()=>aligned(await pill(),rows[1]));
   key(wc,'Escape');await wait('dismiss',async()=>!(await choices()).length);
   rows=await open(i);move(rows[0]);
   await wait('pointer entry',async()=>aligned(await pill(),rows[0]));
   await wait('visible pointer pixels',()=>pixelsDiffer(rows,0,1));
   const pick=rows[2];move(pick);
   const inFlight=await wait('shared gliding transition',async()=>{const p=await pill();return p?.moving?p:null});
   assert(inFlight.curve.includes('cubic-bezier(0.34, 1.32, 0.5, 1)'),'shared spring curve '+inFlight.curve);
   await wait('pointer glide arrives',async()=>aligned(await pill(),pick));
   await wait('visible moved highlight',()=>pixelsDiffer(rows,2,3));
   click(wc,Math.round(pick.x+pick.w/2),Math.round(pick.y+pick.h/2));
   await wait('selected value',()=>exec('document.querySelectorAll("input")['+i+'].value===' +JSON.stringify(pick.label)));
  }
  console.log('PASS '+theme+'/'+lang+' numeric and text fields, animated mouse glide and keyboard jump; pixel visibility and selected value');
 }
 // Every corner preset uses the same inner radius as the browser's native offer.
 for(const [radius,expected] of [['sharp',4],['soft',8],['round',10.8]]){
  store.uiPreferences.dashboardLayout={look:{radius}};
  await exec('document.querySelectorAll("input").forEach(i=>i.value="")');
  const rows=await open(0);key(wc,'Down');
  const p=await wait('corner preset '+radius,async()=>{const p=await pill();return aligned(p,rows[0])?p:null});
  assert(Math.abs(parseFloat(p.radius)-expected)<.1,radius+' radius '+p.radius);
  // Moving off the list returns the highlight to the keyboard row.
  move(rows[2]);await wait('pointer moves',async()=>aligned(await pill(),rows[2]));
  wc.sendInputEvent({type:'mouseMove',x:800,y:550});
  await wait('returns to selected keyboard row',async()=>aligned(await pill(),rows[0]));
  key(wc,'Escape');await wait('dismiss',async()=>!(await choices()).length);
  console.log('PASS '+radius+' corner radius and keyboard return');
 }
 // Browser preference for reduced motion must override the shared spring.
 store.uiPreferences.dashboardLayout={reducedMotion:true};
 await exec('document.querySelectorAll("input").forEach(i=>i.value="")');
 const reducedRows=await open(0);move(reducedRows[0]);await wait('reduced entry',async()=>aligned(await pill(),reducedRows[0]));
 move(reducedRows[2]);const reduced=await wait('reduced jump',async()=>{const p=await pill();return aligned(p,reducedRows[2])?p:null});
 assert.equal(reduced.duration,'0s');assert(!reduced.moving);console.log('PASS browser reduced motion');
 d.detach();win.destroy();app.quit();
}catch(error){console.error(error);app.exit(1)}})();
app.on('quit',()=>{try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:2,retryDelay:75})}catch{}});
setTimeout(()=>app.exit(2),60000).unref();
