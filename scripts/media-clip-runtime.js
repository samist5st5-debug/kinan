'use strict';
/* «حفظ جزء من الفيديو» (owner 2026-12-12): the chosen part is recorded from the page's own player and saved as a file of
   exactly that part. Real Electron, real page, real recording (electron/capture/media-clip-recorder.js through the panel's channel
   media-panel-clip), with scripts/fixtures/media/clip-frames.webm, whose every frame carries its number in its top 40 px.
   Each saved file is read back in a <video>: its length, the number of its first and last frame (so its start is exact to
   a frame), and that it has sound. Covers: a plain WebM file on the page (the old cut refused it: «media-clip-unsupported»),
   a video file from another site (recorded in a hidden window of the same session), a WebM result (length written in),
   cancel (no file left), a range past the end, a bad range, a page without a player.
   No Python, no FFmpeg: runs on Windows as it is (npm run check:media-clip). */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {registerMediaPanelIpc}=require('../electron/media-panel-ipc.js');
const {createClipRecorder,TYPES}=require('../electron/capture/media-clip-recorder.js');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('host-resolver-rules','MAP site-a.test 127.0.0.1, MAP site-b.test 127.0.0.1');
const video=fs.readFileSync(path.join(__dirname,'fixtures/media/clip-frames.webm'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clip-'));
let nextFile='';
function ranged(req,res,body,type){
 const m=/bytes=(\d+)-(\d*)/.exec(req.headers.range||'');
 if(!m){res.writeHead(200,{'Content-Type':type,'Content-Length':body.length,'Accept-Ranges':'bytes'});return res.end(body)}
 const from=Number(m[1]),to=m[2]?Math.min(Number(m[2]),body.length-1):body.length-1;
 res.writeHead(206,{'Content-Type':type,'Content-Length':to-from+1,'Accept-Ranges':'bytes','Content-Range':'bytes '+from+'-'+to+'/'+body.length});
 res.end(body.subarray(from,to+1));
}
function serve(){
 return http.createServer((req,res)=>{
  const url=new URL(req.url,'http://x');
  // Byte ranges as real video servers answer them (a player seeks with them); /fixed.webm answers without them.
  if(url.pathname==='/clip.webm')return ranged(req,res,video,'video/webm');
  if(url.pathname==='/fixed.webm'){res.writeHead(200,{'Content-Type':'video/webm','Content-Length':video.length});return res.end(video)}
  if(url.pathname==='/out'){const f=path.join(dir,path.basename(url.searchParams.get('f')||''));return ranged(req,res,fs.readFileSync(f),/\.mp4$/.test(f)?'video/mp4':'video/webm')}
  res.setHeader('Content-Type','text/html;charset=utf-8');
  if(url.pathname==='/none')return res.end('<!doctype html><title>no video</title><p>nothing here</p>');
  if(url.pathname==='/check')return res.end('<!doctype html><title>check</title><body></body>');
  res.end('<!doctype html><title>درس الفيديو</title><body style="margin:0"><video controls muted style="width:640px;height:360px" src="'+(url.searchParams.get('src')||'/clip.webm')+'"></video></body>');
 });
}
// Reads a saved file back: length, first and last frame number (top-40px blocks), and whether it has sound.
const READ=`(async src=>{const v=document.createElement('video');v.muted=true;v.src=src;document.body.appendChild(v);
 await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=()=>no(Error('cannot play the saved file'));setTimeout(()=>no(Error('load timeout')),15000)});
 if(!Number.isFinite(v.duration)){v.currentTime=1e6;await new Promise(r=>{v.ondurationchange=r;setTimeout(r,3000)});v.currentTime=0;await new Promise(r=>{v.onseeked=r;setTimeout(r,3000)})}
 const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const g=c.getContext('2d',{willReadFrequently:true});
 const code=()=>{g.drawImage(v,0,0);let n=0;for(let i=0;i<10;i++){const p=g.getImageData(Math.round((32*i+16)*c.width/320),Math.round(20*c.height/180),1,1).data;if(p[0]>128)n|=1<<i}return n};
 // After a seek the new frame is drawn on the next frame callback; reading at 'seeked' alone can still give the old one.
 const at=t=>new Promise(r=>{v.onseeked=()=>{let done=false;const go=()=>{if(!done){done=true;r(code())}};v.requestVideoFrameCallback(go);setTimeout(go,1500)};v.currentTime=t});
 const first=await at(0),last=await at(Math.max(0,v.duration-0.04));
 const audio=v.captureStream().getAudioTracks().length;
 v.remove();return{duration:v.duration,first,last,audio,width:c.width,height:c.height}})`;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const a=serve(),b=serve();await new Promise(r=>a.listen(0,'127.0.0.1',r));await new Promise(r=>b.listen(0,'127.0.0.1',r));
 const A='http://site-a.test:'+a.address().port,B='http://site-b.test:'+b.address().port;
 const win=new BrowserWindow({show:false,width:700,height:420,webPreferences:{sandbox:true,contextIsolation:true}});
 const reader=new BrowserWindow({show:false,width:400,height:300,webPreferences:{sandbox:true,contextIsolation:true}});
 await reader.loadURL(A+'/check');
 const progress=[];
 win.webContents.send=(channel,data)=>{if(channel==='kinan:media-clip-progress')progress.push(data)}; // stands in for the shell
 const dialog={showSaveDialog:async(_w,options)=>{assert.ok(options.defaultPath,'a file name is offered');return nextFile?{canceled:false,filePath:nextFile}:{canceled:true}}};
 const handlers={};
 const p={win,activeId:1,tabs:[{id:1,title:'درس الفيديو',view:{webContents:win.webContents,getBounds:()=>({x:0,y:0,width:700,height:420})}}]};
 const register=types=>registerMediaPanelIpc({handle:(n,f)=>{handlers[n]=f},mediaCatalog:{list:()=>[]},saveMedia:async()=>false,
  clipRecorder:createClipRecorder({BrowserWindow,dialog,app:{getPath:()=>dir},types}),sessionFetch:async()=>({ok:false}),nativeImage:{},dialog,app});
 const clip=async(name,request)=>{nextFile=name?path.join(dir,name):'';progress.length=0;const t0=Date.now();
  const answer=await handlers['media-panel-clip'](p,request);answer.ms=Date.now()-t0;return answer};
 const readBack=async name=>reader.webContents.executeJavaScript(READ+'('+JSON.stringify(A+'/out?f='+encodeURIComponent(name))+')',true);
 const frame=t=>Math.round(t*25);

 register(TYPES);
 await win.loadURL(A+'/page');
 await win.webContents.executeJavaScript('new Promise(r=>{const v=document.querySelector("video");if(v.readyState>=2)r();else v.onloadeddata=r})',true);

 // 1. A plain WebM file on the page, 3.0 s to 5.0 s: before this change it was refused (media-clip-unsupported).
 let answer=await clip('same',{url:A+'/clip.webm',start:3,end:5});
 assert.equal(answer.ok,true,'plain file clip saved: '+JSON.stringify(answer));
 assert.ok(answer.name.startsWith('same.'),'saved under the chosen name: '+answer.name);
 assert.ok(!fs.readdirSync(dir).some(f=>f.endsWith('.kinan-part')),'no part file left');
 assert.ok(progress.some(x=>x.state==='recording'&&x.progress>0&&x.progress<1),'progress reported while recording');
 let got=await readBack(answer.name);
 console.log('same-site',answer.type,JSON.stringify(got),answer.ms+'ms');
 assert.ok(Math.abs(got.duration-2)<=0.25,'clip length 2 s, got '+got.duration);
 assert.ok(Math.abs(got.first-frame(3))<=1,'first frame is 3.0 s (frame 75), got frame '+got.first);
 assert.ok(Math.abs(got.last-(frame(5)-1))<=2,'last frame is just before 5.0 s (frame 124), got frame '+got.last);
 assert.equal(got.audio>0,true,'the clip has its sound');
 assert.ok(answer.ms<9000,'recorded in about the clip\'s own length, took '+answer.ms+'ms');
 const page=await win.webContents.executeJavaScript('(()=>{const v=document.querySelector("video");return{paused:v.paused,loop:v.loop,rate:v.playbackRate}})()',true);
 assert.deepEqual(page,{paused:true,loop:false,rate:1},'the page player is left paused, its settings as they were');

 // 2. The player's file is on another site: Chromium refuses to capture it in the page; KINAN records it in a hidden window.
 await win.loadURL(A+'/page?src='+encodeURIComponent(B+'/clip.webm'));
 await win.webContents.executeJavaScript('new Promise(r=>{const v=document.querySelector("video");if(v.readyState>=2)r();else v.onloadeddata=r})',true);
 const crossRefused=await win.webContents.executeJavaScript('(()=>{try{document.querySelector("video").captureStream();return false}catch(e){return /cross-origin/.test(e.message)}})()',true);
 assert.equal(crossRefused,true,'fixture really is cross-site');
 const before=BrowserWindow.getAllWindows().length;
 answer=await clip('cross',{url:B+'/clip.webm',start:6,end:7.2});
 assert.equal(answer.ok,true,'cross-site clip saved: '+JSON.stringify(answer));
 got=await readBack(answer.name);console.log('cross-site',JSON.stringify(got));
 assert.ok(Math.abs(got.duration-1.2)<=0.25,'cross-site length 1.2 s, got '+got.duration);
 assert.ok(Math.abs(got.first-frame(6))<=1,'cross-site first frame 6.0 s (150), got '+got.first);
 assert.equal(BrowserWindow.getAllWindows().length,before,'the hidden window is closed afterwards');

 // 3. WebM result: MediaRecorder writes no length; KINAN writes it in, so players show it and can seek.
 register(TYPES.filter(t=>/^video\/webm/.test(t.mime)));
 await win.loadURL(A+'/page');
 await win.webContents.executeJavaScript('new Promise(r=>{const v=document.querySelector("video");if(v.readyState>=2)r();else v.onloadeddata=r})',true);
 answer=await clip('webm',{url:A+'/clip.webm',start:1,end:2.5});
 assert.equal(answer.ok,true,'webm clip saved');assert.ok(answer.name.endsWith('.webm'),answer.name);
 const lengthWritten=await reader.webContents.executeJavaScript(`new Promise(r=>{const v=document.createElement('video');v.src=${JSON.stringify(A+'/out?f=webm.webm')};v.onloadedmetadata=()=>r(v.duration);v.onerror=()=>r(-1)})`,true);
 assert.ok(Number.isFinite(lengthWritten)&&Math.abs(lengthWritten-1.5)<=0.25,'WebM says its own length (1.5 s) at once, got '+lengthWritten);
 got=await readBack(answer.name);console.log('webm',JSON.stringify(got));
 assert.ok(Math.abs(got.first-frame(1))<=1,'webm first frame 1.0 s (25), got '+got.first);
 register(TYPES);

 // 4. Cancel half way: nothing is left on disk.
 const pending=clip('cancelled',{url:A+'/clip.webm',start:0,end:6});
 await wait(1500);assert.deepEqual(await handlers['media-panel-clip-cancel'](p),{ok:true});
 answer=await pending;assert.deepEqual([answer.ok,answer.error],[false,'canceled']);
 assert.ok(!fs.readdirSync(dir).some(f=>f.startsWith('cancelled')),'cancel leaves no file');
 assert.equal((await handlers['media-panel-clip-cancel'](p)).ok,false,'nothing left to cancel');

 // 5. A server that refuses byte ranges: the player may not be able to jump. Never the wrong part: the right part or a reason.
 await win.loadURL(A+'/page?src=/fixed.webm');
 await win.webContents.executeJavaScript('new Promise(r=>{const v=document.querySelector("video");if(v.readyState>=2)r();else v.onloadeddata=r})',true);
 answer=await clip('noranges',{url:A+'/fixed.webm',start:6,end:7});
 if(answer.ok){got=await readBack(answer.name);assert.ok(Math.abs(got.first-frame(6))<=1,'no-range server: right start or nothing, got frame '+got.first);fs.rmSync(path.join(dir,answer.name))}
 else assert.equal(answer.error,'mediaClipNoSeek','no-range server: says it cannot jump, got '+answer.error);
 console.log('no-range server:',answer.ok?'recorded the right part':'refused with mediaClipNoSeek');
 await win.loadURL(A+'/page');
 await win.webContents.executeJavaScript('new Promise(r=>{const v=document.querySelector("video");if(v.readyState>=2)r();else v.onloadeddata=r})',true);

 // 6. A range past the end is cut at the end; a bad range and a page without a player say why; the dialog's cancel saves nothing.
 answer=await clip('tail',{url:A+'/clip.webm',start:11,end:30});
 assert.equal(answer.ok,true,'range past the end');got=await readBack(answer.name);
 assert.ok(Math.abs(got.duration-1)<=0.3,'cut at the video\'s end (about 1 s), got '+got.duration);
 answer=await clip('bad',{url:A+'/clip.webm',start:5,end:5});assert.equal(answer.error,'mediaClipRange','bad range');
 answer=await clip('',{url:A+'/clip.webm',start:1,end:2});assert.equal(answer.error,'canceled','save dialog cancelled');
 await win.loadURL(A+'/none');
 answer=await clip('none',{url:A+'/clip.webm',start:1,end:2});assert.equal(answer.error,'mediaClipNoPlayer','no player on the page');
 assert.deepEqual(fs.readdirSync(dir).map(f=>f.replace(/\.(mp4|webm)$/,'')).sort(),['cross','same','tail','webm'],'only the saved clips are on disk: '+fs.readdirSync(dir));

 // 7. The shell side: the editor sits on the player and uses the new channels; the old cut is gone.
 const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
 const ui=read('ui/media-panel.js');
 for(const k of['mediaClipFromNow','mediaClipToNow','mediaClipLoop','mediaClipSave','mediaClipCancel','mediaClipReveal','mediaClipStartHandle','mediaClipEndHandle'])
  assert.ok(ui.includes("'"+k+"'"),'editor has '+k);
 assert.ok(/api\.mediaPanelClip\(/.test(ui)&&/api\.mediaPanelClipCancel\(/.test(ui)&&/api\.onMediaClipProgress/.test(ui),'editor saves, cancels and shows progress');
 assert.ok(!/openClip\(|mp-clip-fields/.test(ui),'the old seconds-only box is gone');
 assert.ok(read('ui/index.html').includes('id="mediaClipEditor"'),'editor element in the shell');
 assert.ok(/function hasOpenOverlay\(\)\{[\s\S]{0,1500}\$\('mediaClipEditor'\)\?\.hidden===false/.test(read('ui/app.js')),'the editor raises the shell above the page like a popover');
 assert.ok(!read('electron/page-actions.js').includes('saveMediaClip'),'the segment-edge cut is no longer used for clips');
 const i18n=require('../ui/i18n.js');
 for(const k of['mediaClipSaved','mediaClipNoSeek','mediaClipRecording','mediaClipStalled','mediaClipPageGone','mediaClipBusy','mediaClipNoPlayer','mediaClipUnsupported','mediaClipBadTime'])
  for(const l of['ar','en'])assert.ok(i18n.translations[l][k],k+' '+l);
 console.log('media-clip-runtime: PASS (plain file 3.0-5.0 s starts on frame 75 with sound, cross-site file through a hidden window, WebM with its length, cancel, range past the end, bad range, no player)');
 fs.rmSync(dir,{recursive:true,force:true});
 app.exit(0);
}).catch(e=>{console.error(e);if(process.env.KINAN_CLIP_KEEP)console.error('kept',dir);else fs.rmSync(dir,{recursive:true,force:true});app.exit(1)});
