'use strict';
// Recorder grey band (Sami 2026-12-13): while recording, main moves the page view 40px down (electron/view-layout.js
// topReserve) for the recorder's bar, and the shell was clear in that strip, so it showed the window's background (a grey
// band under the bars). The strip must be painted by the shell: opaque, and close to the bars' own colour, light and
// dark, Arabic and English. Real Electron; the screen stream is stubbed (a canvas stream) so the shell's own recording
// path runs (startPageRecording, the recorder's bar, main's topReserve) on a machine without a screen grabber.
// Run: npm run check:record-strip
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-record-strip-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Red</title><body style="margin:0;height:100vh;background:#e11d48">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;const failures=[],notes=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL record strip deadline');app.exit(1)},150000);
const pageView=()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&v.webContents.getURL().startsWith('http://127.0.0.1'));
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1200,height:800});await pause(600);
 await js('document.getElementById("kinanSetup")?.remove();true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${server.address().port}/'))`);
 await until('page',()=>js('browser.tabs[0].title==="Red"'));await pause(500);
 // the screen stream: a canvas of the right size (getUserMedia with chromeMediaSource needs a screen grabber)
 await js(`(()=>{navigator.mediaDevices.getUserMedia=async()=>{const c=document.createElement('canvas');c.width=1200;c.height=800;c.getContext('2d').fillRect(0,0,9,9);return c.captureStream(10)};return true})()`);
 for(const lang of ['ar','en'])for(const dark of [false,true]){
  const name=lang+(dark?' dark':' light');
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js(`pref.theme=${JSON.stringify(dark?'midnight':'light')};save();applyTheme();kex.refresh();renderBrowser();true`);await until('theme',()=>js(`document.body.classList.contains('dark')===${dark}`));await pause(500);
  const y0=pageView().getBounds().y;
  await js('startPageRecording(0);true');
  await until('recording',async()=>pageView().getBounds().y>y0+20,6000);await pause(400);
  const y1=pageView().getBounds().y;
  const shellH=await js('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--shell-height"))||0');
  const img=await win.webContents.capturePage();const zoom=win.webContents.getZoomFactor()||1,size=img.getSize(),bmp=img.toBitmap(),sx=size.width/win.getContentSize()[0];
  const px=(x,y)=>{const i=(Math.round(y*sx)*size.width+Math.round(x*sx))*4;return [bmp[i+2],bmp[i+1],bmp[i],bmp[i+3]]};
  // the strip between the bars and the moved page, sampled across its width; the bars' colour just above it
  const ys=[y0+6,Math.round((y0+y1)/2),y1-6].map(v=>v/zoom),xs=[60,300,900,1140];
  const strip=ys.flatMap(y=>xs.map(x=>px(x,y))),bar=px(30,(shellH-8));
  const clear=strip.filter(p=>p[3]<250);
  const dist=strip.map(p=>Math.max(...[0,1,2].map(i=>Math.abs(p[i]-bar[i]))));
  if(clear.length)failures.push(name+': '+clear.length+' of '+strip.length+' pixels of the strip are clear (alpha '+clear.map(p=>p[3]).slice(0,4).join(',')+'): the window background shows through');
  else if(Math.max(...dist)>48)failures.push(name+': the strip is not in the bars\' colour (bar '+bar.slice(0,3)+', strip '+strip[dist.indexOf(Math.max(...dist))].slice(0,3)+')');
  notes.push(name+': page '+y0+' -> '+y1+', bar rgb('+bar.slice(0,3)+'), strip max distance '+Math.max(...dist)+', clear '+clear.length);
  await js('endPageRecording(false);true');await until('stopped',async()=>pageView().getBounds().y===y0,6000);
  if(await js('document.body.classList.contains("capture-recording")'))failures.push(name+': the strip stays after the recording ended');
 }
 clearTimeout(deadline);for(const n of notes)console.log(n);
 if(failures.length){for(const f of failures)console.error('FAIL '+f);app.exit(1)}
 else{console.log('PASS record strip (ar, en; light, dark)');app.exit(0)}
}catch(e){console.error('FAIL',e.stack||e);app.exit(1)}})();
