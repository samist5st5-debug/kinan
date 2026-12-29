'use strict';
// Real Electron Picture-in-Picture check (npm run check:pip; needs a display, e.g. xvfb-run). Runs the whole app on a
// fresh profile with a local fixture page (no internet): a stream whose picture changes shape inside one SourceBuffer
// re-opens PiP at the new shape (bug 16); the site's pause() without a gesture is ignored while in PiP (setting on)
// and a cleared source closes PiP (bug 14); a PiP from another tab shows the one-PiP notice (bug 15).
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,webContents}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pip-')));
const MEDIA=path.join(__dirname,'fixtures','media'),read=f=>fs.readFileSync(path.join(MEDIA,f));
const FILES={'/tall.mp4':read('reel-v.mp4'),'/wide.mp4':read('reel-w.mp4')};
let win,server,done=false;const failures=[],passed=[],notices=[];
function finish(error){if(done)return;done=true;try{server?.close()}catch{}if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('KINAN PIP CHECK FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));else console.log('PASS pip runtime: '+passed.join('; ')+'.');
 app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('timed out')),100000);process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,w)=>{if(!win)win=w});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}}
const shell=code=>win.webContents.executeJavaScript(code);
// One MediaSource: the tall picture, then (append('wide')) the wide one after it, as an adaptive stream does.
const PAGE=`<!doctype html><meta charset="utf-8"><title>pip fixture</title><video id="v" muted playsinline style="width:200px;height:200px"></video>
<script>const v=document.getElementById('v'),ms=new MediaSource();v.src=URL.createObjectURL(ms);window.enters=0;v.addEventListener('enterpictureinpicture',()=>window.enters++);
let sb;const wait=e=>new Promise(r=>sb.addEventListener(e,r,{once:true}));
window.append=async name=>{const b=await (await fetch('/'+name+'.mp4')).arrayBuffer();if(sb.buffered.length)sb.timestampOffset=sb.buffered.end(0);sb.appendBuffer(b);await wait('updateend');return sb.buffered.end(0)};
window.ready=new Promise(r=>ms.addEventListener('sourceopen',async()=>{sb=ms.addSourceBuffer('video/mp4; codecs="avc1.42C00D"');await append('tall');r(true)},{once:true}));
window.shape=()=>{const w=document.pictureInPictureElement&&window.pipWin;return{video:v.videoWidth/v.videoHeight,win:w?w.width/w.height:0,in:document.pictureInPictureElement===v,paused:v.paused}};
v.addEventListener('enterpictureinpicture',e=>{window.pipWin=e.pictureInPictureWindow});</script>`;
(async()=>{
 await until('initial UI',async()=>win&&await shell('!!window.kinan && !!browser.activeId'),30000);
 const send=win.webContents.send.bind(win.webContents);win.webContents.send=(ch,...a)=>{if(ch==='kinan:media-save-error')notices.push(a[0]);return send(ch,...a)};
 server=http.createServer((req,res)=>{const p=new URL(req.url,'http://x').pathname;
  if(p==='/'||p==='/two'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(PAGE)}
  if(FILES[p]){res.setHeader('Content-Type','video/mp4');return res.end(FILES[p])}res.statusCode=404;res.end()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const site='http://127.0.0.1:'+server.address().port;
 await shell(`window.kinan.navigate(browser.activeId,${JSON.stringify(site+'/')})`);
 const page=await until('fixture page',async()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===site+'/');return wc&&!wc.isLoading()&&await wc.executeJavaScript('window.ready')&&wc},20000);
 const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
 const shape=()=>page.executeJavaScript('window.shape()');
 await check('picture changes shape inside one stream: PiP re-opens at the new shape',async()=>{
  await page.executeJavaScript('v.play().then(()=>v.requestPictureInPicture())',true);await until('in PiP',async()=>(await shape()).in,5000);
  const first=await shape();if(Math.abs(first.video-first.win)/first.win>0.05)throw Error('first shape '+JSON.stringify(first));
  await page.executeJavaScript('append("wide")');
  const fitted=await until('wide shape',async()=>{const s=await shape();return s.in&&s.video>1.5&&Math.abs(s.video-s.win)/s.win<=0.05&&s},12000);
  const enters=await page.executeJavaScript('window.enters');if(enters<2)throw Error('PiP was not re-opened ('+enters+')');void fitted});
 // Bug 14: a site's pause() without a gesture leaves the PiP video playing (setting on, the default), a click's pause
 // still pauses, the setting off restores the site's pause, and a source the site clears closes PiP.
 const pauseBySite=()=>page.executeJavaScript('new Promise(r=>setTimeout(()=>{v.pause();r(v.paused)},50))');
 await check('PiP keeps playing when the site pauses it (setting on)',async()=>{
  await page.executeJavaScript('v.loop=true;v.play()');if(!(await shape()).in)throw Error('not in PiP');
  if(await pauseBySite())throw Error('site pause() paused the PiP video');
  if(!await page.executeJavaScript('(v.pause(),v.paused)',true))throw Error('a pause with a user gesture was ignored')});
 await check('setting off: the site may pause the PiP video',async()=>{
  if(!await shell('window.kinan.browserPreference("pipKeepPlaying",false)'))throw Error('preference refused');
  await page.executeJavaScript('document.exitPictureInPicture()');await until('left',async()=>!(await shape()).in,4000);
  await page.executeJavaScript('v.play().then(()=>v.requestPictureInPicture())',true);await until('in PiP',async()=>(await shape()).in,5000);
  if(!await pauseBySite())throw Error('site pause() ignored with the setting off');
  await shell('window.kinan.browserPreference("pipKeepPlaying",true)');
  await page.executeJavaScript('document.exitPictureInPicture()');await until('left',async()=>!(await shape()).in,4000)});
 await check('the site clears the PiP source: PiP closes',async()=>{
  await page.executeJavaScript('v.play().then(()=>v.requestPictureInPicture())',true);await until('in PiP',async()=>(await shape()).in,5000);
  await page.executeJavaScript('v.removeAttribute("src");v.load()');await until('PiP closed',async()=>!(await shape()).in,4000)});
 // Bug 15: a PiP from a second tab replaces the first (Chromium has one PiP window); a notice says so.
 await check('a second PiP replaces the first: notice',async()=>{
  await page.executeJavaScript('v.src="";location.reload()');await until('reloaded',()=>page.executeJavaScript('window.ready'),10000);
  await page.executeJavaScript('v.play().then(()=>v.requestPictureInPicture())',true);await until('A in PiP',async()=>(await shape()).in,5000);
  notices.length=0;await shell(`window.kinan.newTab(${JSON.stringify(site+'/two')})`);
  const two=await until('second tab',async()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL()===site+'/two');return wc&&!wc.isLoading()&&await wc.executeJavaScript('window.ready')&&wc},15000);
  await two.executeJavaScript('v.play().then(()=>v.requestPictureInPicture())',true);await until('B in PiP',()=>two.executeJavaScript('document.pictureInPictureElement===v'),5000);
  await until('notice',()=>notices.includes('pipReplaced'),3000);
  notices.length=0;await two.executeJavaScript('document.exitPictureInPicture().then(()=>v.requestPictureInPicture())',true);await sleep(800);
  if(notices.includes('pipReplaced'))throw Error('re-entering PiP in the same page showed the notice')});
 finish();
})().catch(finish);
