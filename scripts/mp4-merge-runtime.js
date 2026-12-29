'use strict';
// Real files: Chromium's MediaRecorder writes a video-only and an audio-only fragmented MP4 (as X/Instagram players
// fetch them), electron/mp4-merge.js joins them, and Chromium plays the result: both tracks must decode.
// Run: node_modules\.bin\electron.cmd scripts\mp4-merge-runtime.js
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {join,boxes}=require('../electron/mp4-merge.js');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.whenReady().then(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-mp4-'));
 const win=new BrowserWindow({show:false,webPreferences:{offscreen:true}});
 fs.writeFileSync(path.join(dir,'page.html'),'<canvas width=320 height=240></canvas>');await win.loadFile(path.join(dir,'page.html'));
 const record=kind=>win.webContents.executeJavaScript(`(async()=>{
  const kind=${JSON.stringify(kind)};let stream;
  if(kind==='video'){const c=document.querySelector('canvas'),g=c.getContext('2d');let n=0;setInterval(()=>{g.fillStyle='hsl('+(n++*20)+',70%,50%)';g.fillRect(0,0,320,240)},40);stream=c.captureStream(25)}
  else{const ac=new AudioContext(),o=ac.createOscillator(),d=ac.createMediaStreamDestination();o.connect(d);o.start();stream=d.stream}
  const type=kind==='video'?'video/mp4;codecs=avc1':'audio/mp4;codecs=mp4a.40.2';
  if(!MediaRecorder.isTypeSupported(type))return 'unsupported';
  const r=new MediaRecorder(stream,{mimeType:type}),parts=[];r.ondataavailable=e=>parts.push(e.data);r.start(500);
  await new Promise(res=>setTimeout(res,3000));r.stop();await new Promise(res=>r.onstop=res);
  const b=new Uint8Array(await new Blob(parts).arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s)})()`);
 const v=await record('video'),a=await record('audio');
 if(v==='unsupported'||a==='unsupported'){console.log('SKIP mp4 merge runtime: MediaRecorder cannot write MP4 here');app.exit(0);return}
 const video=Buffer.from(v,'base64'),audio=Buffer.from(a,'base64');
 const joined=join(video,audio);
 const top=boxes(joined).map(b=>b.type);
 assert.equal(top[0],'ftyp');assert.equal(top[1],'moov');assert(top.filter(t=>t==='moof').length>=4,'fragments of both tracks');
 const file=path.join(dir,'joined.mp4');fs.writeFileSync(file,joined);
 const result=await win.webContents.executeJavaScript(`new Promise(res=>{const m=document.createElement('video');m.muted=true;m.src='joined.mp4';
  m.onerror=()=>res({error:m.error&&m.error.code});m.onloadedmetadata=()=>{m.play();setTimeout(()=>res({w:m.videoWidth,h:m.videoHeight,duration:m.duration,video:m.webkitVideoDecodedByteCount,audio:m.webkitAudioDecodedByteCount}),1500)};document.body.append(m)})`);
 assert(!result.error,'the joined file plays: '+JSON.stringify(result));
 assert(result.w===320&&result.h===240&&result.video>0&&result.audio>0,'picture and sound both decode: '+JSON.stringify(result));
 // page-preload.js's player map, on a real MediaSource player: two players fed with fetch().arrayBuffer() and XHR, and
 // __kinanMediaTracks names each one's own video and audio addresses.
 fs.writeFileSync(path.join(dir,'v.mp4'),video);fs.writeFileSync(path.join(dir,'a.mp4'),audio);
 const server=require('node:http').createServer((q,r)=>{const f=path.join(dir,path.basename(q.url.split('?')[0]));if(!fs.existsSync(f)){r.writeHead(404);return r.end()}
  let body=fs.readFileSync(f);if(q.url.includes('three'))body=Buffer.concat([body,Buffer.from([0,0,0,24,102,114,101,101]),Buffer.alloc(16)]); // a trailing free box: the streamed player's files differ in size, so the page can tell them apart
  r.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':path.basename(f).startsWith('a.')?'audio/mp4':'video/mp4','content-length':body.length});r.end(body)}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/';
 const preload=fs.readFileSync(path.join(__dirname,'..','electron','page-preload.js'),'utf8');
 // The source is a template literal (backslash escapes are processed): evaluate it as one, not as raw text.
 // The audio file is served as audio/mp4 like a real server does: the player map matches a buffer by media kind (0.9.126+).
 const hook=(0,eval)('`'+/const mediaTracks=`([\s\S]*?)`;/.exec(preload)[1]+'`');
 const page=new BrowserWindow({show:false,webPreferences:{offscreen:true}});await page.loadURL(base+'page.html');
 await page.webContents.executeJavaScript(hook);
 const tracks=await page.webContents.executeJavaScript(`(async()=>{
  const player=async(tag,useXHR)=>{const m=document.createElement('video');m.muted=true;document.body.append(m);const ms=new MediaSource();m.src=URL.createObjectURL(ms);
   await new Promise(r=>ms.addEventListener('sourceopen',r,{once:true}));
   const stream=async u=>{const r=await fetch(u),reader=r.body.getReader(),parts=[];let n=0;for(;;){const {done,value}=await reader.read();if(done)break;parts.push(value);n+=value.length}const out=new Uint8Array(n);let at=0;for(const p of parts){out.set(p,at);at+=p.length}return out};
   const get=u=>useXHR==='stream'?stream(u):useXHR?new Promise(r=>{const x=new XMLHttpRequest();x.responseType='arraybuffer';x.onload=()=>r(x.response);x.open('GET',u);x.send()}):fetch(u).then(r=>r.arrayBuffer());
   const pairs=[['video/mp4; codecs="avc1.42E01E"','v.mp4?'+tag],['audio/mp4; codecs="mp4a.40.2"','a.mp4?'+tag]].map(([mime,file])=>[ms.addSourceBuffer(mime),file]);
   for(const [sb,file] of pairs){sb.appendBuffer(await get(file));await new Promise(r=>sb.addEventListener('updateend',r,{once:true}))}
   return m};
  try{const one=await player('one',false),two=await player('two',true),three=await player('three','stream');
  return [window.__kinanMediaTracks(one),window.__kinanMediaTracks(two),window.__kinanMediaTracks(three)]}catch(e){return 'page error: '+e.message}})()`);
 server.close();
 assert(Array.isArray(tracks),String(tracks));
 assert.deepEqual(tracks.map(list=>list.map(t=>t.url.replace(base,'')).sort()),[['a.mp4?one','v.mp4?one'],['a.mp4?two','v.mp4?two'],['a.mp4?three','v.mp4?three']],'each player names its own two files: '+JSON.stringify(tracks));
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('PASS mp4 merge runtime: a video-only and an audio-only fragmented MP4 from MediaRecorder join into one file that Chromium plays with picture and sound '+JSON.stringify(result)+'; the page player map names each MediaSource player\'s own video and audio files (fetch, XHR, and a streamed body as Instagram reads it).');
 app.exit(0);
}).catch(e=>{console.error(e&&e.stack||e);app.exit(1)});
