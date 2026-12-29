'use strict';
/* «حفظ جزء من الفيديو» can be moved anywhere in the window by its header (owner 2026-12-12, batch B item 2: «يجب أن
   تكون نافذة القص قابلة للسحب لأي مكان في الشاشة»). Real KINAN (electron/main.js, the real shell), a real page with a
   video served locally, and real mouse input sent to the shell (webContents.sendInputEvent, as a hand on the mouse).
   Fails unless:
   - dragging the header moves the editor by exactly the distance dragged (both directions);
   - dragging far past an edge keeps it wholly inside the window;
   - dragging from a button in the header (close) does not move it, and a drag on the timeline still moves a handle, not
     the window;
   - closed and opened again, it opens where it was left (this run of KINAN);
   - a double click on the header puts it back on the player;
   - keys still work as before: focus starts on the start handle and → moves the start by 0.1 s.
   KINAN_SHOTS=<dir> saves before/after pictures of the window. Plain Electron: npm run check:media-clip-drag. */
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clip-drag-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:process.env.KINAN_LANG||'ar',httpsFirst:false}));
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const video=fs.readFileSync(path.join(__dirname,'fixtures/media/clip-frames.webm'));
const server=http.createServer((req,res)=>{
 if(req.url.startsWith('/clip.webm')){
  const m=/bytes=(\d+)-(\d*)/.exec(req.headers.range||'');
  if(!m){res.writeHead(200,{'Content-Type':'video/webm','Content-Length':video.length,'Accept-Ranges':'bytes'});return res.end(video)}
  const from=Number(m[1]),to=m[2]?Math.min(Number(m[2]),video.length-1):video.length-1;
  res.writeHead(206,{'Content-Type':'video/webm','Content-Length':to-from+1,'Accept-Ranges':'bytes','Content-Range':'bytes '+from+'-'+to+'/'+video.length});
  return res.end(video.subarray(from,to+1));
 }
 res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});
 res.end('<!doctype html><title>درس</title><body style="margin:0"><video controls muted style="margin:40px;width:640px;height:360px" src="/clip.webm"></video><div style="height:1500px"></div></body>');
});
let win;const failures=[],passed=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=async code=>{const r=await win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);if(!r.ok)throw Error(r.error);return r.value};
async function until(label,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{const v=await fn();if(v)return v}catch{}await pause(100)}throw Error('Timeout: '+label)}
const box=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const b=e.getBoundingClientRect();return{x:b.left,y:b.top,w:b.width,h:b.height}})()`);
const mouse=(type,x,y,extra={})=>win.webContents.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function drag(from,to,steps=12){
 mouse('mouseMove',from.x,from.y);await pause(30);mouse('mouseDown',from.x,from.y);await pause(30);
 for(let i=1;i<=steps;i++){mouse('mouseMove',from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps,{modifiers:['leftButtonDown']});await pause(16)}
 mouse('mouseUp',to.x,to.y);await pause(150);
}
async function shot(name){
 const dir=process.env.KINAN_SHOTS;if(!dir)return;fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'clip-drag-'+name+'.png'),(await win.webContents.capturePage()).toPNG());
}
const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
const deadline=setTimeout(()=>{console.error('FAIL media clip drag: deadline');app.exit(1)},150000);
(async()=>{try{
 await app.whenReady();
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/page';
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 await js('(kinan.newTab('+JSON.stringify(url)+'),1)');
 const page=()=>webContents.getAllWebContents().find(w=>w.getURL()===url);
 await until('page',()=>page()&&!page().isLoading(),20000);
 await until('video ready',()=>page().executeJavaScript('document.querySelector("video").readyState>=1'));
 const item=JSON.stringify({url:url.replace('/page','/clip.webm'),kind:'video',poster:'',duration:0});
 const open=async()=>{await js('(openClipEditor('+item+'),1)');await until('editor shown',async()=>{const b=await box('#mediaClipEditor');return b&&b.w>0&&await js('!document.getElementById("mediaClipEditor").hidden')});await pause(700)};
 await open();
 const view=await js('({w:innerWidth,h:innerHeight})');
 await shot('1-opened');
 const start=await box('#mediaClipEditor');
 const title=await box('#mediaClipEditor .mc-title');
 const grip={x:title.x+Math.min(30,title.w/2),y:title.y+title.h/2};
 await check('dragging the header moves it by the distance dragged',async()=>{
  const dx=start.x+start.w/2<view.w/2?240:-240,dy=start.y>view.h/2?-200:200;
  await drag(grip,{x:grip.x+dx,y:grip.y+dy});
  const now=await box('#mediaClipEditor');
  if(Math.abs(now.x-(start.x+dx))>2||Math.abs(now.y-(start.y+dy))>2)throw Error('from '+JSON.stringify(start)+' by '+dx+','+dy+' → '+JSON.stringify(now));
 });
 await shot('2-dragged');
 await check('dragged far past an edge, it stays wholly inside the window',async()=>{
  let b=await box('#mediaClipEditor'),t=await box('#mediaClipEditor .mc-title');
  await drag({x:t.x+10,y:t.y+t.h/2},{x:view.w+400,y:view.h+400});
  b=await box('#mediaClipEditor');
  if(b.x<0||b.y<0||b.x+b.w>view.w||b.y+b.h>view.h)throw Error('outside the window '+JSON.stringify(b)+' window '+JSON.stringify(view));
  if(b.x+b.w<view.w-20||b.y+b.h<view.h-20)throw Error('did not reach the corner '+JSON.stringify(b));
  t=await box('#mediaClipEditor .mc-title');
  await drag({x:t.x+10,y:t.y+t.h/2},{x:-500,y:-500});
  b=await box('#mediaClipEditor');
  if(b.x<0||b.y<0||b.x>20||b.y>20)throw Error('top-left corner '+JSON.stringify(b));
 });
 await check('a drag from the close button or on the timeline does not move the window',async()=>{
  const before=await box('#mediaClipEditor');
  const h=await box('#mediaClipEditor .mc-end');
  const startValue=await js('Number(document.querySelector("#mediaClipEditor .mc-end").getAttribute("aria-valuenow"))');
  await drag({x:h.x+h.w/2,y:h.y+h.h/2},{x:h.x+h.w/2-120,y:h.y+h.h/2+60});
  const after=await box('#mediaClipEditor');
  if(Math.abs(after.x-before.x)>1||Math.abs(after.y-before.y)>1)throw Error('the window moved while dragging the end handle');
  const endValue=await js('Number(document.querySelector("#mediaClipEditor .mc-end").getAttribute("aria-valuenow"))');
  if(!(endValue<startValue))throw Error('the end handle did not move: '+startValue+' → '+endValue);
  const c=await box('#mediaClipEditor .mc-close');
  mouse('mouseMove',c.x+c.w/2,c.y+c.h/2);mouse('mouseDown',c.x+c.w/2,c.y+c.h/2);await pause(30);
  mouse('mouseMove',c.x+c.w/2+80,c.y+c.h/2+80,{modifiers:['leftButtonDown']});await pause(30);mouse('mouseUp',c.x+c.w/2+80,c.y+c.h/2+80);await pause(150);
  const still=await box('#mediaClipEditor');
  if(still&&(Math.abs(still.x-before.x)>1||Math.abs(still.y-before.y)>1))throw Error('dragging from the close button moved the window');
 });
 await check('opened again, it is where it was left',async()=>{
  await js('(closeClipEditor(),1)');await pause(200);
  const t=await box('#mediaClipEditor .mc-title')||null;void t;
  await open();
  const t2=await box('#mediaClipEditor .mc-title');
  await drag({x:t2.x+10,y:t2.y+t2.h/2},{x:t2.x+10+150,y:t2.y+t2.h/2+120});
  const left=await box('#mediaClipEditor');
  await js('(closeClipEditor(),1)');await pause(200);await open();
  const again=await box('#mediaClipEditor');
  if(Math.abs(again.x-left.x)>1||Math.abs(again.y-left.y)>1)throw Error('left at '+JSON.stringify(left)+', opened at '+JSON.stringify(again));
 });
 await check('a double click on the header puts it back on the player',async()=>{
  const t=await box('#mediaClipEditor .mc-title');
  for(const clickCount of [1,2]){mouse('mouseDown',t.x+10,t.y+t.h/2,{clickCount});await pause(20);mouse('mouseUp',t.x+10,t.y+t.h/2,{clickCount});await pause(40)}
  await pause(300);
  const back=await box('#mediaClipEditor');
  if(Math.abs(back.x-start.x)>2||Math.abs(back.y-start.y)>2)throw Error('first place '+JSON.stringify(start)+', after double click '+JSON.stringify(back));
 });
 await check('keys work as before: focus on the start handle, → moves the start by 0.1 s',async()=>{
  await js('(closeClipEditor(),1)');await pause(200);await open();
  const focused=await js('document.activeElement?.classList.contains("mc-start")');
  if(!focused)throw Error('focus is not on the start handle: '+await js('document.activeElement?.className'));
  const a=await js('Number(document.querySelector("#mediaClipEditor .mc-start").getAttribute("aria-valuenow"))');
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await pause(200);
  const b=await js('Number(document.querySelector("#mediaClipEditor .mc-start").getAttribute("aria-valuenow"))');
  if(Math.abs(b-a-0.1)>0.051)throw Error('start '+a+' → '+b);
  const before=await box('#mediaClipEditor');void before;
 });
 await shot('3-end');
 await js('(closeClipEditor(),1)');
 clearTimeout(deadline);server.close();
 if(failures.length){console.error('FAIL media clip drag:\n - '+failures.join('\n - ')+(passed.length?'\n(passed: '+passed.join('; ')+')':''));app.exit(1);return}
 console.log('PASS media clip drag: '+passed.join('; '));app.exit(0);
}catch(e){console.error('FAIL media clip drag:',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
