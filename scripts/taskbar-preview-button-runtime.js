'use strict';
// Exercises the actual KINAN minimize button and a real DWM thumbnail consumer by using only a synthetic local page on Windows.
const {app,BrowserWindow,session,webContents}=require('electron'),k=require('koffi');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn){for(let n=0;n<180;n++){const x=await fn();if(x)return x;await delay(50)}throw Error(label)}
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-qa-taskbar-real-'));
app.setPath('userData',profile);
const setId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>setId('com.kinan.qa.taskbar-real');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'en',startupMode:'home'}));
const load=k.load,events=[];
const d=load('dwmapi.dll'),g=load('gdi32.dll');
const create=g.func('uintptr_t CreateCompatibleDC(uintptr_t)'),select=g.func('uintptr_t SelectObject(uintptr_t,uintptr_t)');
const pixel=g.func('int GetPixel(uintptr_t,int,int)'),close=g.func('int DeleteDC(uintptr_t)');
k.load=name=>{const lib=load(name);return {func(sig){const fn=lib.func(sig);return (...args)=>{
 const label=sig.split('(')[0].split(' ').pop(),e={label};
 if(label==='DwmSetIconicThumbnail'){
  const dc=create(0);const previous=select(dc,args[1]);let green=0,orange=0;
  for(let y=8;y<152;y+=7)for(let x=8;x<220;x+=7){
   const v=pixel(dc,x,y);if(v===-1)continue;
   const rgb=[v&255,(v>>>8)&255,(v>>>16)&255];
   if(Math.abs(rgb[0]-34)+Math.abs(rgb[1]-145)+Math.abs(rgb[2]-65)<25)green++;
   if(Math.abs(rgb[0]-219)+Math.abs(rgb[1]-92)+Math.abs(rgb[2]-28)<25)orange++;
  }
  select(dc,previous);close(dc);Object.assign(e,{green,orange});
 }
 const result=fn(...args);e.hr=result;
 if(label==='PrintWindow'||label==='DwmSetIconicThumbnail')events.push(e);
 return result;
}}}};
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const timeout=setTimeout(()=>app.exit(2),35000);
(async()=>{
 await app.whenReady();
 const url='https://kinan-taskbar-fixture.test/';
 await session.defaultSession.protocol.handle('https',req=>req.url.startsWith(url)?new Response(
 '<!doctype html><title>Taskbar fixture: two colors</title><style>body{margin:0;display:grid;grid-template-columns:1fr 1fr;height:100vh}div:first-child{background:#229141}div:last-child{background:#db5c1c}</style><div></div><div></div>',
 {headers:{'content-type':'text/html'}}):new Response('',{status:404}));
 const win=await until('actual shell ready',async()=>{
  const w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));
  return w&&await w.webContents.executeJavaScript('typeof browser!=="undefined"&&!!browser.activeId')&&w;
 });
 win.setTitle('KINAN QA Taskbar button');win.setSize(700,500);
 await win.webContents.executeJavaScript('kinan.newTab('+JSON.stringify(url)+')');
 await until('actual browser page loaded',()=>webContents.getAllWebContents().some(w=>w.getURL()===url&&!w.isLoading()));
 const sink=new BrowserWindow({width:260,height:190,skipTaskbar:true,show:false,frame:false});
 sink.showInactive();
 const props=Buffer.alloc(48),out=Buffer.alloc(8),handle=w=>w.getNativeWindowHandle().readBigUInt64LE();
 props.writeUInt32LE(9);props.writeInt32LE(230,12);props.writeInt32LE(158,16);props.writeInt32LE(1,40);
 const register=d.func('int DwmRegisterThumbnail(uintptr_t,uintptr_t,void *)');
 const update=d.func('int DwmUpdateThumbnailProperties(uintptr_t,void *)');
 const unregister=d.func('int DwmUnregisterThumbnail(uintptr_t)');
 assert.equal(register(handle(sink),handle(win),out),0);const thumb=out.readBigUInt64LE();
 try{
  assert.equal(update(thumb,props),0);
  for(let i=1;i<=2;i++){
   await delay(550);events.length=0;
   await win.webContents.executeJavaScript('document.getElementById("windowMinimize").click()');
   await until('actual KINAN button minimized window',()=>win.isMinimized());
   const image=await until('DWM accepted KINAN browser thumbnail',()=>events.find(e=>e.label==='DwmSetIconicThumbnail'&&e.hr===0&&e.green>8&&e.orange>8));
   assert.equal(events.filter(e=>e.label==='PrintWindow').length,1);
   console.log(JSON.stringify({cycle:i,button:'windowMinimize',...image}));
   win.restore();await until('window restored',()=>!win.isMinimized());
  }
 }finally{unregister(thumb);if(!sink.isDestroyed())sink.destroy()}
 clearTimeout(timeout);
 console.log('PASS actual Windows KINAN button / browser composite; no Explorer hover claimed.');
 app.exit(0);
})().catch(error=>{clearTimeout(timeout);console.error(error);app.exit(1)});
