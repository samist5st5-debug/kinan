'use strict';
// «حفظ جزء من الفيديو» (owner 2026-12-12): the chosen part is recorded from the page's own player, so any video the page
// plays can be cut at the exact time chosen: a plain MP4 or WebM file, a stream (HLS/DASH through the site's player) or
// a signed-in video, with the VPN carrying it as it carries the page. The old cut only worked for streams and fragmented
// MP4 and landed on segment edges; a plain file was refused.
//
// How: in KINAN's own isolated world (WORLD, the page's scripts cannot see it) the player is seeked to the start, its
// picture and sound are taken with HTMLMediaElement.captureStream() and recorded with MediaRecorder while it plays the
// part once at normal speed; recording pauses while the player waits for data and stops on the first frame at or after
// the end. Main pulls the recorded bytes every POLL_MS and streams them to the chosen file, so a long part never sits
// whole in memory, and reports progress to the shell. A WebM gets its length written in (MediaRecorder leaves it out,
// and players then show no length and cannot seek). A player whose file comes from another site cannot be captured in
// the page (Chromium: "cannot capture from element with cross-origin data"): that file is opened alone in a hidden
// off-screen window of the same session (same cookies, same VPN), where it is the page's own media, and recorded there.
// Encrypted (DRM) players are refused, as a whole save refuses them.
// Real-Electron check: scripts/media-clip-runtime.js (npm run check:media-clip).
const fs=require('node:fs');
const path=require('node:path');
const {fileErrorCode}=require('../error-log.js');

const WORLD=2001;          // capture-ipc 1998, reader 1999, translation 1997, subtitles 1996, price watch 1977, coupons 1979
const POLL_MS=400,STALL_MS=45000,SEEK_MS=20000,MIN_LENGTH=0.2;
// Preferred first: H.264 + AAC MP4 (plays everywhere), then H.264 + Opus MP4, then WebM. Electron 45 on Linux has no AAC
// encoder (isTypeSupported says so); which one Windows picks is read at run time, never assumed.
const TYPES=[
 {mime:'video/mp4;codecs=avc1,mp4a.40.2',ext:'mp4',audio:true},
 {mime:'video/mp4;codecs=avc1,opus',ext:'mp4',audio:true},
 {mime:'video/webm;codecs=vp9,opus',ext:'webm',audio:true},
 {mime:'video/webm;codecs=vp8,opus',ext:'webm',audio:true},
 {mime:'video/mp4;codecs=avc1',ext:'mp4',audio:false},
 {mime:'video/webm;codecs=vp9',ext:'webm',audio:false},
 {mime:'video/webm;codecs=vp8',ext:'webm',audio:false}];

// Finds the player the panel item names (its address or poster), else the one playing, else the largest on screen.
// Shared by every script below; the same rule as the panel's preview control (media-panel-ipc.js VIDEO_CONTROL).
const FIND=`const all=[...document.querySelectorAll('video')];
 const area=v=>{const r=v.getBoundingClientRect();return r.width*r.height};
 const v=all.find(x=>arg.url&&(x.currentSrc===arg.url||x.src===arg.url||[...x.querySelectorAll('source')].some(s=>s.src===arg.url)))
  ||all.find(x=>arg.poster&&x.poster===arg.poster)||all.find(x=>!x.paused)||all.slice().sort((a,b)=>area(b)-area(a))[0];`;

const PREPARE=`(async arg=>{${FIND}
 if(!v)return{ok:false,error:'mediaClipNoPlayer'};
 if(v.mediaKeys)return{ok:false,error:'mediaSaveDrm'};
 if(v.readyState<1)await new Promise(r=>{v.addEventListener('loadedmetadata',r,{once:true});setTimeout(r,8000)});
 const duration=Number.isFinite(v.duration)?v.duration:0;
 if(!(duration>0))return{ok:false,error:'mediaSaveLive'};
 let stream=null;
 try{stream=v.captureStream()}catch(error){
  if(/cross-origin/i.test(String(error&&error.message)))return{ok:true,cross:true,src:v.currentSrc||v.src||'',duration};
  return{ok:false,error:'mediaClipUnsupported'}}
 const audio=stream.getAudioTracks().length>0;
 stream.getTracks().forEach(t=>t.stop());
 const type=arg.types.filter(t=>t.audio===audio).find(t=>MediaRecorder.isTypeSupported(t.mime));
 if(!type)return{ok:false,error:'mediaClipUnsupported'};
 return{ok:true,cross:false,duration,mime:type.mime,ext:type.ext,audio,width:v.videoWidth,height:v.videoHeight};
})`;

// Starts the recording; the state lives in this world only (window.__kinanClip), read by PULL and ABORT.
const START=`(async arg=>{${FIND}
 if(!v)return{ok:false,error:'mediaClipNoPlayer'};
 const old=window.__kinanClip;if(old){old.state='aborted';try{if(old.recorder&&old.recorder.state!=='inactive'){old.recorder.onstop=null;old.recorder.stop()}}catch{}try{old.cleanup&&old.cleanup()}catch{}}
 const s={state:'starting',parts:[],error:'',at:arg.start,span:0,restore:{loop:v.loop,rate:v.playbackRate},lastMove:Date.now()};
 window.__kinanClip=s;
 let stream=null,recorder=null,cleaned=false;const listeners=[];
 const listen=(type,fn)=>{v.addEventListener(type,fn);listeners.push([type,fn])};
 // Own cleanup before changing the player, including seek failures and aborts.
 const cleanup=()=>{if(cleaned)return;cleaned=true;
  for(const [type,fn] of listeners)v.removeEventListener(type,fn);
  clearInterval(s.timer);clearTimeout(s.startTimer);clearTimeout(s.resumeTimer);s.cancelSeek&&s.cancelSeek();
  if(s.frameId!==undefined&&v.cancelVideoFrameCallback)v.cancelVideoFrameCallback(s.frameId);
  stream?.getTracks().forEach(t=>{try{t.stop()}catch{}});
  try{v.pause()}catch{}v.loop=s.restore.loop;v.playbackRate=s.restore.rate};
 s.cleanup=cleanup;
 const fail=error=>{if(s.state==='aborted'||s.state==='done'||s.state==='error')return;
  s.state='error';s.error=error;try{if(recorder&&recorder.state!=='inactive'){recorder.onstop=null;recorder.stop()}}catch{}cleanup()};
 const begin=async()=>{
  v.pause();v.loop=false;v.playbackRate=1;
  if(Math.abs(v.currentTime-arg.start)>0.001||v.seeking){
   try{await new Promise((ok,no)=>{
    let timer,settled=false;
    const finishSeek=accepted=>{if(settled)return;settled=true;clearTimeout(timer);v.removeEventListener('seeked',seeked);s.cancelSeek=null;
     if(accepted)ok();else no(Error('seek'))};
    const seeked=()=>finishSeek(true);s.cancelSeek=()=>finishSeek(false);
    v.addEventListener('seeked',seeked,{once:true});timer=setTimeout(s.cancelSeek,${SEEK_MS});
    try{v.currentTime=arg.start}catch{finishSeek(false)}
   })}catch{fail('mediaClipStalled');return{ok:false,error:s.error||'mediaClipStalled'}}
   if(s.state!=='starting')return{ok:false,error:s.error||'mediaClipStalled'};
  }
  // A player that cannot jump (its server refuses byte ranges) lands somewhere else: say so rather than save the wrong part.
  if(Math.abs(v.currentTime-arg.start)>0.25){fail('mediaClipNoSeek');return{ok:false,error:s.error}}
  try{stream=v.captureStream()}catch{fail('mediaClipUnsupported');return{ok:false,error:s.error}}
  const bits=Math.max(1500000,Math.min(12000000,Math.round((v.videoWidth||1280)*(v.videoHeight||720)*3)));
  try{recorder=new MediaRecorder(stream,{mimeType:arg.mime,videoBitsPerSecond:bits,audioBitsPerSecond:160000})}
  catch{fail('mediaClipUnsupported');return{ok:false,error:s.error}}
  s.recorder=recorder;
  recorder.ondataavailable=e=>{if(e.data&&e.data.size)s.parts.push(e.data)};
  recorder.onerror=()=>{if(s.state==='recording'||s.state==='stopping')fail('mediaSaveFailed')};
  const finish=()=>{if(s.state!=='recording')return;
   if(recorder.state==='inactive'){fail('mediaSaveFailed');return}
   s.state='stopping';v.pause();
   recorder.onstop=()=>{if(s.state==='stopping'){cleanup();s.state='done'}};
   try{recorder.stop()}catch{fail('mediaSaveFailed')}};
  const mark=t=>{if(t>s.at+0.001){s.at=t;s.lastMove=Date.now()}s.span=Math.max(0,Math.min(arg.end,s.at)-arg.start);if(t>=arg.end-0.001)finish()};
  const frame=(_now,meta)=>{if(s.state!=='recording')return;mark(meta&&Number.isFinite(meta.mediaTime)?meta.mediaTime:v.currentTime);
   if(s.state==='recording')s.frameId=v.requestVideoFrameCallback(frame)};
  const check=()=>{if(s.state==='recording')mark(v.currentTime)};
  const onWait=()=>{if(s.state==='recording'&&recorder.state==='recording')try{recorder.pause()}catch{fail('mediaSaveFailed')}};
  // On Windows, playing can arrive while the first frame is still held during decoder startup.
  // Start on the first advance of the media clock, before a full frame has elapsed.
  const onPlay=()=>{
   clearTimeout(s.startTimer);
   if(s.state!=='recording'||v.paused)return;
   if(recorder.state==='paused'){try{recorder.resume()}catch{fail('mediaSaveFailed')}return}
   if(recorder.state!=='inactive')return;
   if(v.currentTime<=arg.start+0.002){s.startTimer=setTimeout(onPlay,5);return}
   try{recorder.start(500)}catch{fail('mediaSaveFailed')}
  };
  // play() is allowed to remain pending while buffering. Never hold START's IPC
  // response on it: main must be able to poll the existing stall clock and cancel.
  // Its rejection still reaches PULL as an error; late resolutions cannot restart
  // an aborted or failed recorder.
  const requestPlayback=retry=>{
   const denied=()=>{if(!retry&&s.state==='recording')fail('mediaClipStalled')};
   try{Promise.resolve(v.play()).then(()=>{if(s.state==='recording')onPlay()},denied)}
   catch{denied()}
  };
  // Something else paused the player (the site, an ad, the person): recording waits and the player is asked to go on.
  const onPause=()=>{if(s.state!=='recording')return;if(recorder.state==='recording')try{recorder.pause()}catch{fail('mediaSaveFailed');return}
   clearTimeout(s.resumeTimer);s.resumeTimer=setTimeout(()=>{if(s.state==='recording'&&v.paused)requestPlayback(true)},300)};
  const onEnded=()=>{mark(Math.max(v.currentTime,arg.end));finish()};
  listen('waiting',onWait);listen('playing',onPlay);listen('pause',onPause);
  listen('timeupdate',check);listen('ended',onEnded);
  // A page in a background tab gets no frame callbacks: the time is also read on a timer.
  s.timer=setInterval(check,100);
  s.state='recording';s.lastMove=Date.now();
  s.frameId=v.requestVideoFrameCallback(frame);
  requestPlayback(false);
 };
 // Seeking also runs in this page task, with its own bounded timeout; START
 // returns promptly so main can cancel before the seek or the playback settles.
 void begin().catch(()=>fail('mediaClipStalled'));
 return{ok:true};
})`;

// Hands main the bytes recorded since the last pull (base64), with where the player is.
const PULL=`(async()=>{const s=window.__kinanClip;if(!s)return{state:'error',error:'mediaClipPageGone',data:''};
 const parts=s.parts.splice(0,s.parts.length);let data='';
 if(parts.length){const bytes=new Uint8Array(await new Blob(parts).arrayBuffer());let bin='';
  for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768));data=btoa(bin)}
 const state=s.state==='done'&&s.parts.length?'stopping':s.state;
 return{state,error:s.error,at:s.at,span:s.span,data,still:Date.now()-s.lastMove};
})()`;

const ABORT=`(()=>{const s=window.__kinanClip;if(!s)return true;s.state='aborted';
 try{if(s.recorder&&s.recorder.state!=='inactive'){s.recorder.onstop=null;s.recorder.stop()}}catch{}
 try{s.cleanup&&s.cleanup()}catch{}
 window.__kinanClip=null;return true})()`;

// MediaRecorder's WebM has no Duration in its Segment Info: players show no length and cannot seek. Writes it in
// (milliseconds at the file's TimecodeScale), changing only the Info element's size; the Segment's size is the
// "unknown" value MediaRecorder writes, so nothing after it moves an offset. Anything unexpected: the head is
// returned unchanged (the clip still plays, as before).
function readVint(buf,at,keepMarker){
 const first=buf[at];if(first===undefined)return null;
 let length=1,mask=0x80;while(length<=8&&!(first&mask)){mask>>=1;length++}
 if(length>8||at+length>buf.length)return null;
 let value=keepMarker?first:first&(mask-1);
 for(let i=1;i<length;i++)value=value*256+buf[at+i];
 const unknown=!keepMarker&&(first&(mask-1))===(mask-1)&&[...buf.subarray(at+1,at+length)].every(b=>b===0xff);
 return{value,length,unknown};
}
function sizeVint8(n){const out=Buffer.alloc(8);out[0]=0x01;let v=n;for(let i=7;i>=1;i--){out[i]=v%256;v=Math.floor(v/256)}return out}
function webmWithDuration(head,seconds){
 try{
  if(!(seconds>0)||head.readUInt32BE(0)!==0x1A45DFA3)return null;
  const ebml=readVint(head,4);let at=4+ebml.length+ebml.value;
  if(readVint(head,at,true)?.value!==0x18538067)return null;
  const segSize=readVint(head,at+4);if(!segSize?.unknown)return null;
  let child=at+4+segSize.length;
  while(child<head.length){
   const id=readVint(head,child,true),size=readVint(head,child+id.length);if(!id||!size||size.unknown)return null;
   const body=child+id.length+size.length,end=body+size.value;
   if(id.value===0x114D9B74)return null; // a SeekHead would point past the change
   if(id.value===0x1F43B675)return null; // a Cluster before Info: not MediaRecorder's layout
   if(id.value===0x1549A966){
    if(end>head.length)return null;
    let scale=1000000,inner=body;
    while(inner<end){const iid=readVint(head,inner,true),isz=readVint(head,inner+iid.length);if(!iid||!isz)return null;
     const ib=inner+iid.length+isz.length;
     if(iid.value===0x4489)return null; // already has a Duration
     if(iid.value===0x2AD7B1){scale=0;for(let i=0;i<isz.value;i++)scale=scale*256+head[ib+i]}
     inner=ib+isz.value}
    const duration=Buffer.alloc(11);duration[0]=0x44;duration[1]=0x89;duration[2]=0x88;duration.writeDoubleBE(seconds*1e9/(scale||1000000),3);
    const infoBody=Buffer.concat([head.subarray(body,end),duration]);
    return{head:Buffer.concat([head.subarray(0,child),head.subarray(child,child+id.length),sizeVint8(infoBody.length),infoBody]),consumed:end};
   }
   child=end;
  }
 }catch{}
 return null;
}
async function fixOwnedWebmFile(file,seconds,journal,suggestion){
 const input=await fs.promises.open(file,'r');let output,token,owned;
 try{
  const before=await input.stat({bigint:true});
  const matches=s=>s.isFile()&&s.nlink===1n&&['dev','ino','birthtimeNs','size','mtimeNs','ctimeNs'].every(k=>before[k]===s[k]);
  if(!matches(await fs.promises.lstat(file,{bigint:true})))throw Error('clip-part-changed');
  const buf=Buffer.alloc(65536),{bytesRead}=await input.read(buf,0,buf.length,0);
  const fixed=webmWithDuration(buf.subarray(0,bytesRead),seconds);if(!fixed)return false;
  token=journal.reserve('fix',{parent:path.dirname(file),suggestion});
  output=await journal.openPayload(token);
  await output.writeFile(fixed.head);
  const block=Buffer.allocUnsafe(1024*1024);let pos=fixed.consumed;
  for(;;){const {bytesRead:n}=await input.read(block,0,block.length,pos);if(!n)break;await output.writeFile(block.subarray(0,n));pos+=n}
  if(!matches(await input.stat({bigint:true}))||!matches(await fs.promises.lstat(file,{bigint:true})))throw Error('clip-part-changed');
  await journal.ready(token,output);await journal.prepareMove(token,file);owned=await output.stat({bigint:true});await output.close();output=null;await input.close();
  // Existing same-volume replacement of the app's intermediate part. Never publish
  // merely from the name after a restart: recovery instead makes a verified copy.
  const live=await fs.promises.lstat(token.payloadPath,{bigint:true});
  if(!['dev','ino','birthtimeNs','size','mtimeNs','ctimeNs'].every(k=>owned[k]===live[k])||live.nlink!==1n||!matches(await fs.promises.lstat(file,{bigint:true})))throw Error('clip-part-changed');
  await fs.promises.rename(token.payloadPath,file);
  const published=await fs.promises.lstat(file,{bigint:true});if(!['dev','ino','birthtimeNs','size','mtimeNs'].every(k=>owned[k]===published[k]))throw Error('clip-part-changed');
  return {token,proof:published};
 }finally{if(output)await output.close().catch(()=>{});await input.close().catch(()=>{})}
}
async function fixWebmFile(file,seconds){
 const fd=await fs.promises.open(file,'r');let head;
 try{const buf=Buffer.alloc(65536);const {bytesRead}=await fd.read(buf,0,buf.length,0);head=buf.subarray(0,bytesRead)}finally{await fd.close()}
 const fixed=webmWithDuration(head,seconds);if(!fixed)return false;
 const temp=file+'.fix';
 // Exclusive open must succeed before cleanup can own this path.
 const output=await fs.promises.open(temp,'wx');let ownsTemp=true;
 try{
  const chunks=async function*(){yield fixed.head;yield*fs.createReadStream(file,{start:fixed.consumed})};
  await require('node:stream/promises').pipeline(chunks(),output.createWriteStream());
  await fs.promises.rename(temp,file);ownsTemp=false;
 }finally{
  await output.close().catch(()=>{});
  if(ownsTemp)await fs.promises.unlink(temp).catch(()=>{});
 }
 return true;
}

const clean=s=>String(s||'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').replace(/\s+/g,' ').trim().slice(0,90);
const stamp=t=>{const m=Math.floor(t/60),s=Math.floor(t%60);return m+'m'+String(s).padStart(2,'0')+'s'};

function createClipRecorder({BrowserWindow,dialog,app,nativeText=k=>k,shell=null,types=TYPES,getRecoveryJournal=null}){
 const jobs=new Map(); // per KINAN window: the one recording it runs
 const last=new Map(); // per KINAN window: the last clip saved, for «إظهار في المجلد» (the shell never sends a path)
 const send=(p,data)=>{try{if(!p.win.isDestroyed())p.win.webContents.send('kinan:media-clip-progress',data)}catch{}};
 const run=(wc,code)=>wc.executeJavaScriptInIsolatedWorld(WORLD,[{code}]);
 const pause=ms=>new Promise(r=>setTimeout(r,ms));

 // A player whose file is on another site: that file alone, in a hidden off-screen window of the page's session.
 async function openAlone(wc,src,cancelled){
  if(!/^https?:\/\//i.test(src))return null;
  const win=new BrowserWindow({show:false,width:640,height:360,skipTaskbar:true,focusable:false,
   webPreferences:{session:wc.session,offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:true,
    backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
  let keep=false,timer,expired=false;
  try{
   win.webContents.setAudioMuted(true);
   win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
   win.webContents.on('will-navigate',e=>e.preventDefault());
   win.loadURL(src,{httpReferrer:wc.getURL()}).catch(()=>{});
   const deadline=new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve(false)},20000)});
   const loading=async()=>{
    while(!expired&&!cancelled()&&!win.isDestroyed()){
     if(await run(win.webContents,'(()=>{const v=document.querySelector("video");return !!v&&v.readyState>=1})()').catch(()=>false))return true;
     await pause(150);
    }
    return false;
   };
   keep=await Promise.race([loading(),deadline])&&!cancelled()&&!win.isDestroyed();
   return keep?win:null;
  }finally{
   expired=true;clearTimeout(timer);
   if(!keep&&!win.isDestroyed())win.destroy();
  }
 }

 // request: {url, poster, start, end} from the panel. Answers when the file is written (or why not).
 async function record(p,wc,request){
  if(!wc||wc.isDestroyed())return{ok:false,error:'mediaClipNoPlayer'};
  if(jobs.has(p))return{ok:false,error:'mediaClipBusy'};
  const start=Math.max(0,Number(request?.start)),end=Number(request?.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<MIN_LENGTH)return{ok:false,error:'mediaClipRange'};
  const job={cancel:false,window:null};jobs.set(p,job);
  let target=wc,file='',part='',started=false,recoveryToken=null,recoveryJournal=null,partProof=null;
  try{
   const arg={url:String(request?.url||'').slice(0,4096),poster:String(request?.poster||'').slice(0,4096),types};
   let ready=await run(wc,PREPARE+'('+JSON.stringify(arg)+')').catch(()=>({ok:false,error:'mediaClipNoPlayer'}));
   if(ready?.ok&&ready.cross){
    job.window=await openAlone(wc,ready.src,()=>job.cancel);
    if(!job.window)return{ok:false,error:'mediaClipUnsupported'};
    target=job.window.webContents;arg.url='';arg.poster='';
    ready=await run(target,PREPARE+'('+JSON.stringify(arg)+')').catch(()=>({ok:false,error:'mediaClipUnsupported'}));
    if(ready?.cross)ready={ok:false,error:'mediaClipUnsupported'};
   }
   if(job.cancel)return{ok:false,error:'canceled'};
   if(!ready?.ok)return{ok:false,error:ready?.error||'mediaClipUnsupported'};
   const to=Math.min(end,ready.duration);
   if(!(to-start>=MIN_LENGTH))return{ok:false,error:'mediaClipRange'};
   const title=clean(request?.title||(wc.isDestroyed()?'':wc.getTitle()))||'KINAN-video';
   const name=title+' '+stamp(start)+'-'+stamp(to)+'.'+ready.ext;
   const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('mediaClipSaveTitle'),defaultPath:path.join(app.getPath('downloads'),name),
     filters:[{name:ready.ext==='mp4'?'MP4':'WebM',extensions:[ready.ext]}]});
   if(job.cancel||chosen.canceled||!chosen.filePath)return{ok:false,error:'canceled'};
   file=chosen.filePath;if(!new RegExp('\\.'+ready.ext+'$','i').test(file))file+='.'+ready.ext;
   const unique=file+'.'+require('node:crypto').randomUUID()+'.kinan-part';
   const out=await fs.promises.open(unique,'wx');part=unique;
   let written=0,answer=null,span=0;
   try{
    if(job.cancel)answer={ok:false,error:'canceled'};
    else{
     send(p,{state:'recording',progress:0,at:start,start,end:to});
     started=true;
     const began=await run(target,START+'('+JSON.stringify({...arg,start,end:to,mime:ready.mime})+')').catch(()=>({ok:false,error:'mediaClipStalled'}));
     if(!began?.ok){answer={ok:false,error:began?.error||'mediaClipStalled'}}
    }
    while(!answer){
     await pause(POLL_MS);
     if(job.cancel){answer={ok:false,error:'canceled'};break}
     if(target.isDestroyed()){answer={ok:false,error:'mediaClipPageGone'};break}
     const pulled=await run(target,PULL).catch(()=>null);
     if(!pulled){answer={ok:false,error:'mediaClipPageGone'};break}
     if(pulled.data){const bytes=Buffer.from(pulled.data,'base64');await out.writeFile(bytes);written+=bytes.length}
     span=pulled.span||span;
     if(pulled.state==='done'){answer={ok:true};break}
     if(pulled.state==='error'||pulled.state==='aborted'){answer={ok:false,error:pulled.error||'mediaSaveFailed'};break}
     if(pulled.still>STALL_MS){answer={ok:false,error:'mediaClipStalled'};break}
     send(p,{state:'recording',progress:Math.max(0,Math.min(1,(pulled.at-start)/(to-start))),at:pulled.at,start,end:to,bytes:written});
    }
   if(answer.ok){await out.sync();if(!p.private&&getRecoveryJournal)partProof=await out.stat({bigint:true})}
   }finally{await out.close()}
   if(!answer.ok||!written){
    await fs.promises.rm(part,{force:true});return{ok:false,error:answer.ok?'mediaSaveFailed':answer.error}}
   send(p,{state:'finishing',progress:1,at:to,start,end:to,bytes:written});
   const length=span>0?span:to-start;
   if(ready.ext==='webm'){
    // Private clips retain their existing session-only behavior. If the protection
    // service is locked in a normal window, save the uncorrected original instead.
    if(p.private||!getRecoveryJournal)await fixWebmFile(part,length).catch(()=>false);
    else{recoveryJournal=await getRecoveryJournal();if(recoveryJournal){try{const repair=await fixOwnedWebmFile(part,length,recoveryJournal,path.basename(file));if(repair){recoveryToken=repair.token;partProof=repair.proof}}catch(e){if(e.message==='clip-part-changed'){part='';throw e}console.warn('Media clip duration repair skipped:',fileErrorCode(e))}}}
   }
   if(job.cancel)throw Error('cancelled');
   if(partProof){
    let live=null;try{live=await fs.promises.lstat(part,{bigint:true})}catch{}
    if(!live||!live.isFile()||live.nlink!==1n||!['dev','ino','birthtimeNs','size','mtimeNs','ctimeNs'].every(k=>partProof[k]===live[k])){part='';throw Error('clip-part-changed')}
   }
   try{await fs.promises.rename(part,file)}catch(e){if(recoveryToken)part='';throw e}part='';
   if(recoveryToken)await recoveryJournal.markConsumed(recoveryToken,file).catch(()=>false);
   const size=(await fs.promises.stat(file)).size;
   last.set(p,file);
   return{ok:true,name:path.basename(file),duration:length,size,type:ready.mime};
  }catch(error){console.warn('Media clip failed:',fileErrorCode(error));if(part)await fs.promises.rm(part,{force:true}).catch(()=>{});return{ok:false,error:'mediaSaveFailed'}}
  finally{
   if(started&&!target.isDestroyed()){
    let timer;
    try{await Promise.race([Promise.resolve().then(()=>run(target,ABORT)).catch(()=>{}),
     new Promise(resolve=>{timer=setTimeout(resolve,1000)})])}
    finally{clearTimeout(timer)}
   }
   jobs.delete(p);
   if(job.window&&!job.window.isDestroyed())job.window.destroy();
  }
 }
 let recovering=false;
 async function recover(p){
  if(p.private||recovering||jobs.size)return {ok:false,error:'mediaClipRecoveryBusy'};
  recovering=true;
  try{
   const journal=getRecoveryJournal&&await getRecoveryJournal();if(!journal)return {ok:false,error:'mediaClipRecoveryUnavailable'};
   const items=(await journal.list()).filter(x=>x.kind==='fix').sort((a,b)=>b.created-a.created);
   if(!items.length)return {ok:false,error:'mediaClipRecoveryNone'};
   for(const item of items){
    if(p.win.isDestroyed())return {ok:false,error:'canceled'};
    const reply=await dialog.showMessageBox(p.win,{type:'question',title:nativeText('mediaClipRecovery'),message:nativeText('mediaClipRecoveryQuestion'),detail:[item.suggestion||'WebM',Math.ceil(item.size/1024)+' KB'].join('\n'),buttons:[nativeText('mediaClipRecoveryCopy'),nativeText('mediaClipRecoveryNext'),nativeText('cancel')],defaultId:2,cancelId:2,noLink:true});
    if(reply.response===2)return {ok:false,error:'canceled'};if(reply.response!==0)continue;
    const picked=await dialog.showSaveDialog(p.win,{title:nativeText('mediaClipRecoveryCopy'),defaultPath:path.join(app.getPath('downloads'),'recovered-clip.webm'),filters:[{name:'WebM',extensions:['webm']}]});
    if(picked.canceled||!picked.filePath)return {ok:false,error:'canceled'};
    const destination=/\.webm$/i.test(picked.filePath)?picked.filePath:picked.filePath+'.webm';
    const result=await journal.copy(item.job,destination,{consent:true});
    return result.ok?{ok:true}:{ok:false,error:result.created?'mediaClipRecoveryInterrupted':'mediaClipRecoveryFailed'};
   }
   return {ok:false,error:'mediaClipRecoveryNone'};
  }catch{return {ok:false,error:'mediaClipRecoveryFailed'}}finally{recovering=false}
 }
 function cancel(p){const job=jobs.get(p);if(job)job.cancel=true;return!!job}
 function reveal(p){const file=last.get(p);if(!file||!fs.existsSync(file))return false;try{shell?.showItemInFolder(file);return true}catch{return false}}
 return{record,cancel,reveal,recover,busy:p=>jobs.has(p)};
}

module.exports={createClipRecorder,webmWithDuration,TYPES,WORLD};
