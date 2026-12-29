'use strict';
// Real Electron media-save check (npm run check:media-save; needs a display, e.g. xvfb-run). Runs the whole app on
// a fresh profile, opens a local fixture page and right-clicks (real input events) each kind of media, then reads
// the menu KINAN built and runs its save item: plain <img>, image under an overlay, srcset (largest), <picture>,
// lazy data-src, CSS background, <canvas>, inline <svg>, <video src> mp4, MSE blob video (captured streams),
// HLS (.m3u8, segments joined), DASH (.mpd, video and audio tracks as two files), <audio>, a a cross-origin embedded player (frame-local tracks), Loop / Picture in picture over an overlay, an Instagram-style streamed reel (chunked reads, audio as video/mp4) saved with sound, a YouTube-style player
// that opens its own menu (KINAN adds none on top) and an EME/DRM video (notice only).
global.fetch=async()=>new Response('{}',{status:503,headers:{'content-type':'application/json'}});
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {app,dialog,Menu,webContents}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-save-'));app.setPath('userData',profile);
const out=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-out-'));
const MEDIA=path.join(__dirname,'fixtures','media'),read=f=>fs.readFileSync(path.join(MEDIA,f));
const MP4=read('video.mp4'),FRAG=read('video-frag.mp4'),REEL_V=read('reel-v.mp4'),REEL_A=read('reel-a.mp4'),TS0=read('index0.ts'),TS1=read('index1.ts');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
let win,server,done=false;const failures=[],passed=[],menus=[],downloads=[];let capture=false;
const realBuild=Menu.buildFromTemplate.bind(Menu);
Menu.buildFromTemplate=items=>{if(!capture)return realBuild(items);menus.push(items);return{popup(o){setTimeout(()=>o?.callback?.(),0)}}};
dialog.showSaveDialog=async(_w,o)=>({canceled:false,filePath:path.join(out,path.basename(o.defaultPath||'file'))});
function finish(error){if(done)return;done=true;try{server?.close()}catch{}if(error)failures.push(error.stack||String(error));
 if(failures.length)console.error('KINAN MEDIA SAVE CHECK FAILED:\n- '+failures.join('\n- ')+(passed.length?'\n(passed: '+passed.join(', ')+')':''));else console.log('PASS media save runtime: '+passed.join('; ')+'.');
 app.exit(failures.length?1:0)}
setTimeout(()=>finish(Error('timed out')),150000);process.on('uncaughtException',finish);
app.on('browser-window-created',(_e,w)=>{if(!win)win=w});
app.on('session-created',ses=>ses.on('will-download',(_e,item)=>{downloads.push(item.getURL());item.setSavePath(path.join(out,'dl-'+downloads.length))}));
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// Copy image (V13): what reaches the clipboard, read from the call itself (the sandbox clipboard may not read back).
const imageWrites=[];
require('./native-page-menus.js');require('../electron/main.js');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;for(;;){let v;try{v=await test()}catch{}if(v)return v;if(Date.now()>end)throw Error('Timed out: '+label);await sleep(100)}}
const shell=code=>win.webContents.executeJavaScript(code);
const mpd=`<?xml version="1.0"?><MPD type="static" mediaPresentationDuration="PT2S"><Period>
<AdaptationSet mimeType="video/mp4"><Representation id="v" bandwidth="900000"><SegmentList><Initialization sourceURL="v-init.mp4"/><SegmentURL media="v-1.m4s"/><SegmentURL media="v-2.m4s"/></SegmentList></Representation></AdaptationSet>
<AdaptationSet mimeType="audio/mp4"><Representation id="a" bandwidth="64000"><SegmentList><Initialization sourceURL="a-init.mp4"/><SegmentURL media="a-1.m4s"/></SegmentList></Representation></AdaptationSet></Period></MPD>`;
const third=Math.floor(MP4.length/3),DASH={'v-init.mp4':MP4.subarray(0,third),'v-1.m4s':MP4.subarray(third,2*third),'v-2.m4s':MP4.subarray(2*third),'a-init.mp4':FRAG.subarray(0,100),'a-1.m4s':FRAG.subarray(100)};
const EMBED=`<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><video id="v" muted style="width:120px;height:90px"></video><div style="position:fixed;inset:0"></div>
<script>window.ready=(async()=>{while(typeof window.__kinanMediaTracks!=='function')await new Promise(r=>setTimeout(r,10));const ms=new MediaSource(),v=document.getElementById('v');v.src=URL.createObjectURL(ms);await new Promise(r=>ms.addEventListener('sourceopen',r,{once:true}));
 const sb=ms.addSourceBuffer('video/mp4; codecs="avc1.42C00D"');const reader=(await fetch('/reel/v.mp4?embed=1')).body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;sb.appendBuffer(value);await new Promise(r=>sb.addEventListener('updateend',r,{once:true}))}return true})();</script>`;
const PAGE=`<!doctype html><meta charset="utf-8"><title>media save fixture</title><style>body{margin:0}.c{position:absolute;width:120px;height:90px}img{width:120px;height:90px;display:block}</style>
<div class="c" style="left:0;top:0"><img id="plain" src="/img/plain.png"></div>
<div class="c" style="left:140px;top:0"><img id="under" src="/img/under.png"><div style="position:absolute;inset:0;background:transparent"></div></div>
<div class="c" style="left:280px;top:0"><img id="set" src="/img/small.png" srcset="/img/small.png 100w, /img/large.png 2000w, /img/mid.png 600w" sizes="120px"></div>
<div class="c" style="left:420px;top:0"><picture><source type="image/webp" srcset="/img/p-400.webp 400w, /img/p-3000.webp 3000w"><img id="pic" src="/img/p.png"></picture></div>
<div class="c" style="left:560px;top:0"><img id="lazy" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/img/lazy-real.png"></div>
<div class="c" id="bg" style="left:0;top:110px;background-image:url(/img/bg.png)"></div>
<canvas class="c" id="cv" width="120" height="90" style="left:140px;top:110px"></canvas>
<svg class="c" id="svg" style="left:280px;top:110px" viewBox="0 0 10 10"><rect width="10" height="10" fill="teal"/></svg>
<video class="c" id="vid" src="/media/video.mp4" style="left:420px;top:110px" muted></video>
<video class="c" id="mse" style="left:560px;top:110px" muted></video>
<video class="c" id="mseUnknown" style="left:0;top:350px" muted></video>
<audio id="aud" controls src="/media/a.mp3" style="position:absolute;left:0;top:230px;width:300px"></audio>
<div id="movie_player" class="html5-video-player c" style="left:420px;top:230px"><video src="/media/video.mp4" muted style="width:120px;height:90px"></video><div style="position:absolute;inset:0" oncontextmenu="event.preventDefault()"></div></div>
<video class="c" id="drm" style="left:560px;top:230px" muted></video>
<div id="ytSecond" class="html5-video-player c" style="left:560px;top:350px"><video src="/media/video.mp4" muted style="width:120px;height:90px"></video><div style="position:absolute;inset:0"></div></div>
<iframe class="c" id="embed" style="left:280px;top:350px;border:0" allowfullscreen></iframe>
<video class="c" id="remux" style="left:0;top:470px" muted></video>
<div class="c" id="reelBox" style="left:140px;top:350px"><video id="reel" muted style="width:120px;height:90px"></video><div style="position:absolute;inset:0;background:transparent"></div></div>
<script>const c=document.getElementById('cv').getContext('2d');c.fillStyle='red';c.fillRect(0,0,120,90);
window.ready=(async()=>{while(typeof window.__kinanMediaTracks!=='function')await new Promise(r=>setTimeout(r,10));const ms=new MediaSource();const v=document.getElementById('mse');v.src=URL.createObjectURL(ms);await new Promise(r=>ms.addEventListener('sourceopen',r,{once:true}));
 // The fragment carries H.264 video and AAC audio; the SourceBuffer type must name both or Chromium rejects the
 // append (audio object type mismatch) and closes the MediaSource before the context menu reads its tracks.
 const sb=ms.addSourceBuffer('video/mp4; codecs="avc1.42C00A, mp4a.40.2"');const b=await (await fetch('/media/video-frag.mp4?bytestart=0&byteend=999999')).arrayBuffer();const appended=new Promise(resolve=>sb.addEventListener('updateend',resolve,{once:true}));sb.appendBuffer(b);await appended;
 const msUnknown=new MediaSource(),unknown=document.getElementById('mseUnknown');unknown.src=URL.createObjectURL(msUnknown);await new Promise(r=>msUnknown.addEventListener('sourceopen',r,{once:true}));
 const unknownBuffer=msUnknown.addSourceBuffer('video/mp4; codecs="avc1.42C00A, mp4a.40.2"'),ambiguous=await (await fetch('/media/video-frag.mp4?player=one')).arrayBuffer();
 await fetch('/media/video-frag-alt.mp4?player=two').then(r=>r.arrayBuffer());unknownBuffer.appendBuffer(ambiguous.slice(0));
 // Instagram-style reel (bug 13): video and audio as two byte-window files read as streams, each chunk appended as it
 // arrives, and the audio served as video/mp4, under a transparent overlay.
 const msReel=new MediaSource(),reel=document.getElementById('reel');reel.src=URL.createObjectURL(msReel);await new Promise(r=>msReel.addEventListener('sourceopen',r,{once:true}));
 const streamed=async(url,mime)=>{const sb=msReel.addSourceBuffer(mime),reader=(await fetch(url)).body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;if(sb.updating)await new Promise(r=>sb.addEventListener('updateend',r,{once:true}));sb.appendBuffer(value);await new Promise(r=>sb.addEventListener('updateend',r,{once:true}))}};
 await Promise.all([streamed('/reel/v.mp4?bytestart=0&byteend=${REEL_V.length-1}','video/mp4; codecs="avc1.42C00D"'),streamed('/reel/a.mp4?bytestart=0&byteend=${REEL_A.length-1}','audio/mp4; codecs="mp4a.40.2"')]);
 // A TikTok-style player (remuxes in the page): reads one MP4 with both tracks as a stream (no Content-Length) and appends
 // copies of what it read, in the same task; the copies match no response by identity or size.
 const msRemux=new MediaSource(),remux=document.getElementById('remux');remux.src=URL.createObjectURL(msRemux);await new Promise(r=>msRemux.addEventListener('sourceopen',r,{once:true}));
 {const sb=msRemux.addSourceBuffer('video/mp4; codecs="avc1.42C00A, mp4a.40.2"'),reader=(await fetch('/tt/clip.mp4')).body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;if(sb.updating)await new Promise(r=>sb.addEventListener('updateend',r,{once:true}));sb.appendBuffer(new Uint8Array(value))}if(sb.updating)await new Promise(r=>sb.addEventListener('updateend',r,{once:true}))}
 // A cross-origin embedded player (V3: YouTube/Vimeo/news iframes): the same site on localhost instead of 127.0.0.1.
 const embed=document.getElementById('embed');embed.src=location.href.replace('127.0.0.1','localhost')+'embed';await new Promise(r=>embed.addEventListener('load',r,{once:true}));
 await fetch('/hls/index.m3u8');await fetch('/dash/stream.mpd');
 try{const access=await navigator.requestMediaKeySystemAccess('org.w3.clearkey',[{initDataTypes:['cenc'],videoCapabilities:[{contentType:'video/mp4; codecs="avc1.42E01E"'}]}]);await document.getElementById('drm').setMediaKeys(await access.createMediaKeys());window.drm=true}catch(e){window.drm=String(e)}
 return true})();</script>`;
(async()=>{
 await until('initial UI',async()=>win&&await shell('!!window.kinan && !!browser.activeId'),30000);
 {const {clipboard}=require('electron');for(const k of ['writeImage','write'])if(typeof clipboard[k]==='function'){const real=clipboard[k].bind(clipboard);clipboard[k]=(value,...a)=>{const image=k==='write'?value?.image:value;if(image)imageWrites.push(image.getSize());return real(value,...a)}}}
 server=http.createServer((req,res)=>{const u=new URL(req.url,'http://x'),p=u.pathname;
  const send=(type,bytes)=>{res.setHeader('Content-Type',type);res.setHeader('Content-Length',bytes.length);res.end(bytes)};
  if(p==='/')return send('text/html; charset=utf-8',Buffer.from(PAGE));if(p==='/embed')return send('text/html; charset=utf-8',Buffer.from(EMBED));
  if(p.startsWith('/img/'))return send(p.endsWith('.webp')?'image/webp':'image/png',PNG);
  if(p==='/media/video.mp4')return send('video/mp4',MP4);if(p==='/media/video-frag.mp4'||p==='/media/video-frag-alt.mp4')return send('video/mp4',FRAG);if(p==='/media/a.mp3')return send('audio/mpeg',FRAG);
  if(p==='/hls/index.m3u8')return send('application/vnd.apple.mpegurl',read('index.m3u8'));if(p==='/hls/index0.ts')return send('video/mp2t',TS0);if(p==='/hls/index1.ts')return send('video/mp2t',TS1);
  // The reel's files arrive in three pieces, so the page reads (and appends) each response in several chunks.
  if(p==='/reel/v.mp4'||p==='/reel/a.mp4'){const bytes=p==='/reel/v.mp4'?REEL_V:REEL_A,third=Math.floor(bytes.length/3);res.setHeader('Content-Type','video/mp4');res.setHeader('Content-Length',bytes.length);res.write(bytes.subarray(0,third));setTimeout(()=>{res.write(bytes.subarray(third,2*third));setTimeout(()=>res.end(bytes.subarray(2*third)),40)},40);return}
  if(p==='/tt/clip.mp4'){const third=Math.floor(FRAG.length/3);res.setHeader('Content-Type','video/mp4');res.write(FRAG.subarray(0,third));setTimeout(()=>{res.write(FRAG.subarray(third,2*third));setTimeout(()=>res.end(FRAG.subarray(2*third)),40)},40);return}
  if(p==='/dash/stream.mpd')return send('application/dash+xml',Buffer.from(mpd));if(p.startsWith('/dash/')&&DASH[p.slice(6)])return send('video/mp4',DASH[p.slice(6)]);
  res.statusCode=404;res.end()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const site='http://127.0.0.1:'+server.address().port;
 await shell(`window.kinan.navigate(browser.activeId,${JSON.stringify(site+'/')})`);
 const page=await until('fixture page',async()=>{const wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith(site));return wc&&!wc.isLoading()&&await wc.executeJavaScript('window.ready')&&wc},20000);
 const drm=await page.executeJavaScript('window.drm');
 capture=true;
 const rightClick=async(selector,dx=0)=>{const r=await page.executeJavaScript(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.left+r.width/2+${dx}),y:Math.round(r.top+r.height/2)}})()`);
  menus.length=0;page.focus();page.sendInputEvent({type:'mouseMove',x:r.x,y:r.y});page.sendInputEvent({type:'mouseDown',x:r.x,y:r.y,button:'right',clickCount:1});page.sendInputEvent({type:'mouseUp',x:r.x,y:r.y,button:'right',clickCount:1});
  await sleep(600);return menus.slice()};
 // A finished download opens the downloads bubble over the page; close it before the next right-click.
 const settle=async()=>{await sleep(300);for(const wc of [win.webContents,page]){wc.sendInputEvent({type:'keyDown',keyCode:'Escape'});wc.sendInputEvent({type:'keyUp',keyCode:'Escape'})}
  // The bubble opens without taking the keyboard, so Escape may not reach it: close the shell's popups and wait until the
  // page is the top view again (a raised shell takes the next right-click, and its menu is not the page's).
  await shell('closeAllPopups();true').catch(()=>{});await until('page back above the shell',()=>win.contentView.children.at(-1)?.webContents===page,5000)};
 const flat=items=>items.flatMap(i=>[i,...(i.submenu?flat(i.submenu):[])]);
 const find=(items,re)=>flat(items).find(i=>re.test(i.label||''));
 const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
 const SAVE_IMG=/Save image|حفظ الصورة/,SAVE_VID=/Save this video|حفظ هذا الفيديو|Save video|حفظ الفيديو/,STREAM=/captured stream|All sources|البث الملتقط|كل المصادر/,DRM_TEXT=/DRM|الحقوق الرقمية/;
 const saveImage=async(selector,expect)=>{const m=await rightClick(selector);if(m.length!==1)throw Error(m.length+' menus');const item=find(m[0],SAVE_IMG);if(!item)throw Error('no Save image item: '+flat(m[0]).map(i=>i.label).filter(Boolean).join(' | '));
  const before=downloads.length;item.click();await until('download',()=>downloads.length>before,5000);const url=downloads.at(-1);await settle();if(!expect(url))throw Error('saved '+url.slice(0,80))};
 await check('plain <img>',()=>saveImage('#plain',u=>u.endsWith('/img/plain.png')));
 await check('image under overlay',()=>saveImage('#under',u=>u.endsWith('/img/under.png')));
 await check('Copy image under an overlay copies the image (not the overlay)',async()=>{const m=await rightClick('#under');const item=m[0]&&find(m[0],/^(?:Copy image|نسخ الصورة)$/);if(!item)throw Error('no Copy image');
  const before=imageWrites.length;item.click();await until('image on clipboard',()=>imageWrites.length>before,5000);const size=imageWrites.at(-1);if(!size.width||!size.height)throw Error('empty image')});
 await check('srcset largest',()=>saveImage('#set',u=>u.endsWith('/img/large.png')));
 await check('<picture> largest',()=>saveImage('#pic',u=>u.endsWith('/img/p-3000.webp')));
 await check('lazy data-src',()=>saveImage('#lazy',u=>u.endsWith('/img/lazy-real.png')));
 await check('CSS background',()=>saveImage('#bg',u=>u.endsWith('/img/bg.png')));
 await check('canvas',()=>saveImage('#cv',u=>u.startsWith('data:image/png')));
 await check('inline svg',()=>saveImage('#svg',u=>u.startsWith('data:image/svg+xml')));
 await check('<video src> mp4',async()=>{const m=await rightClick('#vid');const item=m[0]&&find(m[0],SAVE_VID);if(!item)throw Error('no Save video');const before=downloads.length;item.click();await until('download',()=>downloads.length>before,5000);if(!downloads.at(-1).endsWith('/media/video.mp4'))throw Error(downloads.at(-1))});
 let mseMenu;
 await check('MSE blob: streams offered, blob not',async()=>{const m=await rightClick('#mse');mseMenu=m[0];if(!mseMenu)throw Error('no menu');if(flat(mseMenu).some(i=>/Save video|حفظ الفيديو باسم/.test(i.label||'')&&i.click&&!i.submenu))throw Error('MSE blob offered as file');const s=find(mseMenu,STREAM);if(!s)throw Error('no captured streams');const labels=flat(s.submenu).map(i=>i.label).join(' | ');for(const k of ['HLS','DASH','Video'])if(!labels.includes(k))throw Error('missing '+k+': '+labels);if(labels.includes('bytestart'))throw Error('byte window listed')});
 await check('Save this video uses the clicked MSE player',async()=>{const item=find(mseMenu,SAVE_VID);if(!item)throw Error('no Save this video');const before=downloads.length;item.click();await until('clicked MSE video',()=>downloads.length>before,5000);if(!downloads.at(-1).endsWith('/media/video-frag.mp4'))throw Error('saved unrelated source '+downloads.at(-1));await settle()});
 await check('unknown MSE player never saves another video',async()=>{const m=await rightClick('#mseUnknown');const item=m[0]&&find(m[0],SAVE_VID);if(!item)throw Error('no Save this video item');const before=downloads.length;item.click();await sleep(900);if(downloads.length!==before)throw Error('saved unrelated stream '+downloads.at(-1))});
 await check('HLS joined',async()=>{const s=find(mseMenu,STREAM).submenu.find(i=>/HLS/.test(i.label));if(!s)throw Error('no HLS source');s.click();const file=await until('hls file',()=>fs.readdirSync(out).find(f=>f.endsWith('.ts')&&!f.includes('.part')),15000);await until('hls size',()=>fs.statSync(path.join(out,file)).size===TS0.length+TS1.length,10000)});
 await check('DASH two tracks',async()=>{const s=find(mseMenu,STREAM).submenu.find(i=>/DASH/.test(i.label));if(!s)throw Error('no DASH source');s.click();
  const v=await until('dash video',()=>fs.readdirSync(out).find(f=>f.endsWith('.mp4')&&!f.includes('.audio')&&!f.includes('.part')&&fs.statSync(path.join(out,f)).size===MP4.length),15000);
  const a=await until('dash audio',()=>fs.readdirSync(out).find(f=>f.endsWith('.audio.m4a')&&fs.statSync(path.join(out,f)).size===FRAG.length),15000);
  if(!fs.readFileSync(path.join(out,v)).equals(MP4))throw Error('video track bytes differ');void a});
 await check('streamed reel under an overlay: video + audio found and joined',async()=>{
  const tracks=await page.executeJavaScript('window.__kinanMediaTracks(document.getElementById("reel"))');
  if(!tracks.some(t=>/^video/.test(t.mime)&&t.url.includes('/reel/v.mp4'))||!tracks.some(t=>/^audio/.test(t.mime)&&t.url.includes('/reel/a.mp4')))throw Error('tracks '+JSON.stringify(tracks));
  const started=Date.now()-1000;const m=await rightClick('#reelBox');const item=m[0]&&find(m[0],/Save this video|حفظ هذا الفيديو/);if(!item)throw Error('no Save this video: '+(m[0]?flat(m[0]).map(i=>i.label).filter(Boolean).join(' | '):'no menu'));item.click();
  const file=await until('joined reel',()=>fs.readdirSync(out).find(f=>f.endsWith('.mp4')&&!f.includes('.part')&&fs.statSync(path.join(out,f)).mtimeMs>started&&fs.statSync(path.join(out,f)).size>REEL_V.length),15000);await settle();void file});
 await check('remuxing player (TikTok-style): Save this video saves the one file it read',async()=>{const m=await rightClick('#remux');const item=m[0]&&find(m[0],/Save this video|حفظ هذا الفيديو/);if(!item)throw Error('no Save this video');const before=downloads.length;item.click();await until('remuxed source',()=>downloads.length>before,5000);if(!downloads.at(-1).endsWith('/tt/clip.mp4'))throw Error('saved '+downloads.at(-1));await settle()});
 await check('player entries over an overlay: Loop, Picture in picture (checked state follows the player)',async()=>{
  const PIP=/Picture in picture|صورة داخل صورة/,LOOP=/^(?:Loop|تكرار)$/;
  let m=await rightClick('#reelBox');const pip=m[0]&&find(m[0],PIP),loop=m[0]&&find(m[0],LOOP);if(!pip||!loop)throw Error('labels: '+(m[0]?flat(m[0]).map(i=>i.label).filter(Boolean).join(' | '):'no menu'));
  if(pip.checked||loop.checked)throw Error('unchecked at rest');loop.click();await until('loop on',()=>page.executeJavaScript('document.getElementById("reel").loop'),3000);
  pip.click();await until('in PiP',()=>page.executeJavaScript('document.pictureInPictureElement===document.getElementById("reel")'),5000);
  m=await rightClick('#reelBox');const again=find(m[0],PIP);if(!again?.checked||!find(m[0],LOOP)?.checked)throw Error('checked state not shown');
  again.click();await until('PiP closed',()=>page.executeJavaScript('!document.pictureInPictureElement'),5000);await page.executeJavaScript('document.getElementById("reel").loop=false')});
 await check('cross-origin embedded player: tracks and Save this video in the frame',async()=>{
  const frame=page.mainFrame.frames.find(f=>f.url.includes('localhost'));if(!frame)throw Error('no embed frame');
  const tracks=await until('embed tracks',()=>frame.executeJavaScript('window.ready.then(()=>typeof window.__kinanMediaTracks==="function"&&window.__kinanMediaTracks(document.getElementById("v")))'),8000);
  if(!tracks.some(t=>/^video/.test(t.mime)&&t.url.includes('/reel/v.mp4')))throw Error('tracks '+JSON.stringify(tracks));
  const m=await rightClick('#embed');if(!m[0]||!find(m[0],/Save this video|حفظ هذا الفيديو/))throw Error('no Save this video: '+(m[0]?flat(m[0]).map(i=>i.label).filter(Boolean).join(' | '):'no menu'))});
 await check('<audio>',async()=>{const m=await rightClick('#aud',-120);if(!m[0]||!find(m[0],/Save audio|حفظ الصوت|Save video|حفظ الفيديو|captured|الملتقط/))throw Error('no save item: '+(m[0]?flat(m[0]).map(i=>i.label).filter(Boolean).join(' | '):'no menu'))});
 await check('YouTube-style player: no KINAN menu on top',async()=>{const m=await rightClick('#movie_player');if(m.length)throw Error(m.length+' menu(s) over the player menu')});
 await check('YouTube-style player, 2nd right-click (player lets it through): one KINAN menu',async()=>{const m=await rightClick('#ytSecond');if(m.length!==1)throw Error(m.length+' menus');if(!find(m[0],/Save video|حفظ الفيديو|Save this video|حفظ هذا الفيديو/))throw Error('no video items')});
 if(drm===true)await check('EME/DRM video: notice only',async()=>{const m=await rightClick('#drm');if(!m[0]||!find(m[0],DRM_TEXT)||find(m[0],STREAM))throw Error('labels: '+(m[0]?flat(m[0]).map(i=>i.label).filter(Boolean).join(' | '):'no menu'))});
 else passed.push('DRM skipped ('+String(drm).slice(0,40)+')');
 finish();
})().catch(finish);
