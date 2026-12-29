'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Real Electron media check (npm run check:media). Runs the whole app (electron/main.js) on a fresh temporary
// profile, opens local fixture pages in real tabs (the same WebContentsView, session, preload, ad blocker and
// download handling every website gets) and asserts that video PLAYS (currentTime moves, frames decoded):
//   1. the WhatsApp Web pattern: an H.264/AAC mp4 fetched by XHR from another origin (a CDN, like
//      mmg.whatsapp.net) as video/mp4, turned into a blob: URL and played in a <video> on the page;
//   2. the same file fetched with fetch() into a blob (application/octet-stream, as an encrypted CDN blob is);
//   3. a <video> whose src is the cross-origin mp4 itself (range requests);
//   4. Media Source Extensions fed from fetched bytes (fragmented mp4), the way streaming players play;
//   5. a page-opened blob: video (window.open of a same-origin blob) opens in a tab and plays;
//   6. a direct .mp4 link opened in the tab plays in Chromium's media document (no download, no failure page);
//   7. nothing above started a download;
//   8. an undecodable video is logged by the page preload (media-error in the error log) and the decode-failure
//      guard turns hardware video decoding off only after repeated decode errors (WhatsApp mitigation).
// Fixture media: scripts/fixtures/media (generated locally with FFmpeg, see README there).
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,dialog,session}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-'));
app.setPath('userData',profile);
// Another program's window over this one makes Chromium treat the page as hidden and pause video-only media: not a product fault.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
const MEDIA=path.join(__dirname,'fixtures','media');
const MP4=fs.readFileSync(path.join(MEDIA,'video.mp4'));
const FRAG=fs.existsSync(path.join(MEDIA,'video-frag.mp4'))?fs.readFileSync(path.join(MEDIA,'video-frag.mp4')):null;
let win,pageServer,cdnServer,done=false;const failures=[],passed=[];
const downloads=[];
function finish(error){
 if(done)return;done=true;clearTimeout(deadline);
 for(const s of [pageServer,cdnServer])try{s?.close()}catch{}
 if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('KINAN MEDIA CHECK FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));
 else console.log('PASS media runtime: '+passed.join('; ')+'.');
 if(!failures.length){try{fs.rmSync(profile,{recursive:true,force:true})}catch{}}
 app.exit(failures.length?1:0);
}
const deadline=setTimeout(()=>finish(Error('media check timed out')),100000);
process.on('uncaughtException',finish);
dialog.showErrorBox=(title,content)=>finish(Error(title+': '+content));
app.on('browser-window-created',(_event,created)=>{if(!win)win=created});
app.on('session-created',ses=>ses.on('will-download',(_e,item)=>downloads.push(item.getURL())));
app.whenReady().then(()=>session.defaultSession.on('will-download',(_e,item)=>downloads.push(item.getURL())));
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const js=async code=>{
 const dbg=win.webContents.debugger;if(!dbg.isAttached())dbg.attach('1.3');
 const result=await dbg.sendCommand('Runtime.evaluate',{expression:code,awaitPromise:true,returnByValue:true,userGesture:true});
 if(result.exceptionDetails)throw Error((result.exceptionDetails.exception?.description||result.exceptionDetails.text)+'\nFixture: '+code);
 return result.result.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){
 const end=Date.now()+timeout;
 for(;;){let value;try{value=await test()}catch{}if(value)return value;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}
}
const pageViews=()=>win.contentView.children.filter(v=>v.webContents&&v.webContents!==win.webContents);
const activePage=async()=>{
 const s=await js('window.kinan.state()');const id=s.activeId;
 const {webContents}=require('electron');
 return webContents.getAllWebContents().find(wc=>pageViews().some(v=>v.webContents===wc)&&wc.getURL()===s.tabs.find(t=>t.id===id)?.url)||pageViews().at(-1)?.webContents;
};
// A <video> plays when its clock moves and it decoded frames: a stalled, blocked or unsupported source never does.
const PLAY=`async function kinanPlay(video,src){
 video.muted=true;video.playsInline=true;if(src)video.src=src;
 const t0=Date.now();
 try{await video.play()}catch(error){return{ok:false,error:'play() '+error.name+': '+error.message,code:video.error?.code||0}}
 while(Date.now()-t0<12000){
  const q=video.getVideoPlaybackQuality?.();
  if(video.currentTime>0.3&&video.videoWidth>0&&(!q||q.totalVideoFrames>0))return{ok:true,time:video.currentTime,width:video.videoWidth,frames:q?.totalVideoFrames||0};
  if(video.error)return{ok:false,error:'media error '+video.error.code+' '+(video.error.message||''),code:video.error.code};
  await new Promise(r=>setTimeout(r,100));
 }
 return{ok:false,error:'no progress: currentTime='+video.currentTime+' readyState='+video.readyState+' networkState='+video.networkState};
}`;
function cors(req,res){
 res.setHeader('Access-Control-Allow-Origin',req.headers.origin||'*');
 res.setHeader('Access-Control-Allow-Headers','Range');
 res.setHeader('Access-Control-Expose-Headers','Content-Length, Content-Range, Accept-Ranges');
 res.setHeader('Timing-Allow-Origin','*');
 res.setHeader('Cross-Origin-Resource-Policy','cross-origin');
}
// web.whatsapp.com is cross-origin isolated (COOP same-origin + COEP require-corp); the fixture site is too.
function isolate(res){res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Permissions-Policy','autoplay=*, picture-in-picture=*, fullscreen=(self)')}
function serveBytes(req,res,bytes,type){
 cors(req,res);res.setHeader('Content-Type',type);res.setHeader('Accept-Ranges','bytes');
 const query=new URL(req.url,'http://x').searchParams;
 const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')||(query.has('bytestart')?[null,query.get('bytestart'),query.get('byteend')||'']:null);
 if(range){const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),bytes.length-1):bytes.length-1;
  res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+bytes.length);res.setHeader('Content-Length',end-start+1);res.end(bytes.subarray(start,end+1));return}
 res.setHeader('Content-Length',bytes.length);res.end(bytes);
}
// The fixture service worker does what web.whatsapp.com/sw.js does for a video (WAWebSwVideoStreamingHandler): the
// <video> asks for /stream/video?key=..., the worker asks the page that owns the request (FetchEvent.clientId) for
// the stream's details over postMessage, fetches the matching byte window from the CDN (mode cors, credentials
// omit, range in the query string), and answers 206 with a Content-Range for the bytes the player asked for.
const SW=`self.addEventListener('install',e=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
async function ask(clientId,key){const client=await self.clients.get(clientId);if(!client)throw Error('no client');
 return new Promise((resolve,reject)=>{const ch=new MessageChannel();ch.port1.onmessage=e=>resolve(e.data);setTimeout(()=>reject(Error('client did not answer')),5000);client.postMessage({type:'REQUEST_STREAMING_INFO',key},[ch.port2])})}
self.addEventListener('fetch',e=>{const url=new URL(e.request.url);if(!url.pathname.startsWith('/stream/video'))return;
 if(e.request.mode==='navigate'||e.request.destination==='document')return e.respondWith(new Response('',{status:400}));
 e.respondWith((async()=>{const info=await ask(e.clientId,url.searchParams.get('key'));
  const m=/bytes=(\\d+)-(\\d*)/.exec(e.request.headers.get('range')||'');const start=m?Number(m[1]):0,end=m&&m[2]?Math.min(Number(m[2]),info.size-1):info.size-1;
  const server=new URL(info.clientUrl);server.searchParams.set('bytestart',start);server.searchParams.set('byteend',end);
  const r=await self.fetch(new Request(server.href,{mode:'cors',credentials:'omit'}));if(r.status>=400)return new Response('',{status:r.status});
  const bytes=await r.arrayBuffer(),h=new Headers(r.headers);h.set('Content-Range','bytes '+start+'-'+(start+bytes.byteLength-1)+'/'+info.size);h.set('Content-Length',String(bytes.byteLength));h.set('Content-Type','video/mp4');
  return new Response(bytes,{status:206,headers:h});
 })())});`;
(async()=>{
 await until('initial UI',async()=>win&&await js('!!window.kinan && !!browser.activeId'),30000);
 // The "CDN": another origin (another port), like mmg.whatsapp.net next to web.whatsapp.com.
 cdnServer=http.createServer((req,res)=>{
  if(req.method==='OPTIONS'){cors(req,res);res.statusCode=204;res.end();return}
  if(req.url.startsWith('/v/clip.mp4'))return serveBytes(req,res,MP4,'video/mp4');
  if(req.url.startsWith('/enc/blob'))return serveBytes(req,res,MP4,'application/octet-stream');
  if(req.url.startsWith('/v/frag.mp4')&&FRAG)return serveBytes(req,res,FRAG,'video/mp4');
  res.statusCode=404;res.end();
 });
 await new Promise(r=>cdnServer.listen(0,'127.0.0.1',r));
 const cdn='http://localhost:'+cdnServer.address().port;
 pageServer=http.createServer((req,res)=>{
  isolate(res);
  if(req.url.startsWith('/clip.mp4'))return serveBytes(req,res,MP4,'video/mp4');
  // A service worker that streams the decrypted video to the page, answering the <video>'s range requests.
  if(req.url==='/sw.js'){res.setHeader('Content-Type','text/javascript');res.end(SW);return}
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><meta charset="utf-8"><title>media fixture</title><body><video id="v" width="160" height="90"></video><script>'+PLAY+';window.kinanPlay=kinanPlay;window.CDN='+JSON.stringify(cdn)+'</script></body>');
 });
 await new Promise(r=>pageServer.listen(0,'127.0.0.1',r));
 const site='http://127.0.0.1:'+pageServer.address().port;
 const active=await js('browser.activeId');
 await js(`window.kinan.navigate(${active},${JSON.stringify(site+'/chat')})`);
 const page=await until('fixture page',async()=>{const wc=await activePage();return wc&&wc.getURL().startsWith(site+'/chat')&&!wc.isLoading()&&await wc.executeJavaScript('typeof window.kinanPlay==="function"')&&wc});
 const run=async(label,code)=>{
  let result;try{result=await page.executeJavaScript(code,true)}catch(error){result={ok:false,error:error.message}}
  if(result?.ok)passed.push(label);else failures.push(label+': '+JSON.stringify(result));
  return result;
 };
 await run('XHR video/mp4 from another origin -> blob: URL plays',`new Promise(resolve=>{const x=new XMLHttpRequest();x.open('GET',CDN+'/v/clip.mp4?mms3=true');x.responseType='blob';
  x.onload=()=>{if(x.status!==200)return resolve({ok:false,error:'XHR status '+x.status});const url=URL.createObjectURL(x.response);kinanPlay(document.getElementById('v'),url).then(resolve)};
  x.onerror=()=>resolve({ok:false,error:'XHR network error'});x.send()})`);
 await run('fetch() octet-stream -> new Blob(video/mp4) -> blob: URL plays',`fetch(CDN+'/enc/blob').then(r=>r.arrayBuffer()).then(buf=>{const v=document.createElement('video');document.body.append(v);
  return kinanPlay(v,URL.createObjectURL(new Blob([buf],{type:'video/mp4'})))}).catch(e=>({ok:false,error:e.message}))`);
 await run('cross-origin mp4 as <video src> plays (range requests)',`(()=>{const v=document.createElement('video');document.body.append(v);return kinanPlay(v,CDN+'/v/clip.mp4')})()`);
 if(FRAG)await run('Media Source Extensions (fragmented mp4) play',`(async()=>{const type='video/mp4; codecs="avc1.42E01E, mp4a.40.2"';
  if(!window.MediaSource||!MediaSource.isTypeSupported(type))return{ok:false,error:'MSE type unsupported: '+type};
  const buf=await (await fetch(CDN+'/v/frag.mp4')).arrayBuffer(),ms=new MediaSource(),v=document.createElement('video');document.body.append(v);
  v.src=URL.createObjectURL(ms);await new Promise(r=>ms.addEventListener('sourceopen',r,{once:true}));
  const sb=ms.addSourceBuffer(type);sb.appendBuffer(buf);await new Promise(r=>sb.addEventListener('updateend',r,{once:true}));ms.endOfStream();
  return kinanPlay(v)})().catch(e=>({ok:false,error:e.message}))`);
 await run('unmuted play() after an async download (no fresh gesture)',`new Promise(r=>setTimeout(r,1500)).then(()=>fetch(CDN+'/v/clip.mp4')).then(r=>r.blob()).then(b=>{const v=document.createElement('video');document.body.append(v);
  v.src=URL.createObjectURL(b);return v.play().then(()=>new Promise(r=>setTimeout(r,800))).then(()=>v.currentTime>0.2?{ok:true,time:v.currentTime}:{ok:false,error:'clock did not move '+v.currentTime})}).catch(e=>({ok:false,error:e.name+': '+e.message}))`);
 await run('WhatsApp-style service worker stream (/stream/video, client bus, CDN byte windows) plays',`(async()=>{const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));
  navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='REQUEST_STREAMING_INFO')e.ports[0].postMessage({clientUrl:CDN+'/enc/blob?mms3=true',size:${MP4.length}})});
  const v=document.createElement('video');document.body.append(v);return kinanPlay(v,'/stream/video?key=abc123')})().catch(e=>({ok:false,error:e.name+': '+e.message}))`);
 // A video that cannot be decoded is reported by the page preload and written to the error log (media-error), and
 // the decode-failure guard switches hardware video decoding off only after repeated decode errors.
 await page.executeJavaScript(`(()=>{const v=document.createElement('video');document.body.append(v);v.muted=true;
  v.src=URL.createObjectURL(new Blob([new Uint8Array(4096).map((_,i)=>i*37&255)],{type:'video/mp4'}));v.play().catch(()=>{});return true})()`,true);
 try{
  const log=path.join(profile,'logs','kinan-errors.log');
  await until('media-error logged',()=>fs.existsSync(log)&&/media-error/.test(fs.readFileSync(log,'utf8')),10000);
  const GPU=require('../electron/hardware-acceleration.js');let off=0;const guard=GPU.createMediaDecodeGuard({turnOff:()=>off++});
  guard({code:2,message:'network'});guard({code:4,message:'MEDIA_ELEMENT_ERROR: Format error'});guard({code:3,message:'PIPELINE_ERROR_DECODE'});guard({code:4,message:'DECODER_ERROR_NOT_SUPPORTED'});guard({code:3,message:'PIPELINE_ERROR_DECODE'});
  if(off!==0)throw Error('switched off too early');guard({code:3,message:''});
  if(off!==1)throw Error('not switched off after '+GPU.MEDIA_DECODE_FAILURES_BEFORE_OFF+' decode errors');
  if((await readFixtureProfile(profile)).hardwareVideoDecode===false)throw Error('one bad file switched hardware decoding off');
  passed.push('an undecodable video is logged (media-error); hardware decoding is switched off only after repeated decode errors');
 }catch(error){failures.push('media error logging: '+error.message)}
 // A video the page opens in a new tab as a same-origin blob: (a "open video" action).
 const before=(await js('window.kinan.state()')).tabs.length;
 await page.executeJavaScript(`fetch(CDN+'/v/clip.mp4').then(r=>r.blob()).then(b=>{window.__blob=URL.createObjectURL(b);
  const button=document.createElement('button');button.id='openVideo';button.textContent='Open video';button.style.cssText='position:fixed;left:20px;top:120px;width:160px;height:40px';
  button.onclick=()=>window.open(window.__blob,'_blank');document.body.append(button);return true})`,true);
 {// A real pointer click on a page control, the gesture the popup policy asks for.
  page.focus();const point=await page.executeJavaScript('(()=>{const r=document.getElementById("openVideo").getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  page.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});page.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});}
 try{
  const opened=await until('blob tab',async()=>{const s=await js('window.kinan.state()');if(s.tabs.length<=before)return null;
   const {webContents}=require('electron');return webContents.getAllWebContents().find(wc=>wc.getURL().startsWith('blob:'+site+'/'))});
  await until('blob document loaded',async()=>!opened.isLoading()&&await opened.executeJavaScript('!!document.querySelector("video")'));
  const r=await opened.executeJavaScript(`(${PLAY.replace('async function kinanPlay','async function')})(document.querySelector('video'))`,true);
  if(r?.ok)passed.push('window.open(blob: video) opens in a tab and plays');else failures.push('window.open(blob: video): '+JSON.stringify(r));
 }catch(error){failures.push('window.open(blob: video): '+error.message)}
 // A direct .mp4 link in the tab: Chromium's media document plays it; no download and no failure page.
 const tabId=(await js('window.kinan.state()')).activeId;
 await js(`window.kinan.navigate(${tabId},${JSON.stringify(site+'/clip.mp4')})`);
 try{
  const direct=await until('direct mp4 document',async()=>{const {webContents}=require('electron');return webContents.getAllWebContents().find(wc=>wc.getURL()===site+'/clip.mp4'&&pageViews().some(v=>v.webContents===wc))});
  await until('direct mp4 video element',()=>direct.executeJavaScript('!!document.querySelector("video")'));
  await sleep(300);
  const failed=await js('window.kinan.state().then(s=>!!s.tabs.find(t=>t.id===s.activeId).loadFailed)');
  const r=await direct.executeJavaScript(`(${PLAY.replace('async function kinanPlay','async function')})(document.querySelector('video'))`,true);
  if(r?.ok&&!failed)passed.push('direct .mp4 link plays in the tab');else failures.push('direct .mp4 link: '+JSON.stringify({r,failed}));
 }catch(error){failures.push('direct .mp4 link: '+error.message)}
 if(downloads.length)failures.push('media started a download: '+downloads.join(', '));else passed.push('no download started');
 finish();
})().catch(finish);
