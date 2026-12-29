'use strict';
/* Saving a video that has no file (owner 2026-12-12, batch B item 3: «حفظ فيديو يوتيوب يفشل من لوحة الوسائط ومن حفظ
   الفيديو بالزر الأيمن»). Real KINAN (electron/main.js, the real shell, panel and page menu); every https request of the
   default session is answered here (protocol.handle), so no internet is used. Pages:
   - https://www.youtube.com/watch — a player fed through Media Source Extensions (blob:) with its bytes fetched the way
     YouTube's web player does: POST https://rr1---sn-kinan.googlevideo.com/videoplayback?…&sabr=1 answered as
     application/vnd.yt-ump (the older way, GET …&range=a-b as video/mp4, with ?way=range);
   - https://video.site.test/stream — the same kind of player on another site;
   - https://video.site.test/file — a <video> of a real MP4 file, and https://video.site.test/blobfile — a <video> whose
     blob: address is a real file the page built (both must still save).
   Fails unless:
   - the panel's save of a stream player does not start a download that can only fail, and says why in the person's
     language with a «تسجيل من المشغّل» button that opens «حفظ جزء من الفيديو» on that player; on YouTube the reason
     names YouTube; a googlevideo track address the panel lists is refused the same way;
   - the page menu on the YouTube player offers «حفظ جزء من الفيديو بالتسجيل من المشغّل…» and a line saying why, and no
     «حفظ هذا الفيديو» / googlevideo address; on the other site's stream it offers the recorder instead of the old
     disabled «تعذّر حفظ الوسائط… قد يكون البث مشفّرًا»; picking it opens the clip editor;
   - the recorder really records the YouTube-like player (a file with a picture comes out);
   - a real MP4 file and a real blob: file still save as before.
   KINAN_SHOTS=<dir> saves the notice and the menu. Plain Electron: npm run check:media-save-stream. */
const electron=require('electron');const {app,BrowserWindow,webContents,session}=electron;
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-save-stream-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:process.env.KINAN_LANG||'ar',httpsFirst:false}));
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
const saved=path.join(profile,'saved');fs.mkdirSync(saved);
const dialogs=[];
electron.dialog.showSaveDialog=async(_w,o)=>{dialogs.push(o?.defaultPath||'');return{canceled:false,filePath:path.join(saved,Date.now()+'-'+path.basename(o?.defaultPath||'x'))}};
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const video=fs.readFileSync(path.join(__dirname,'fixtures/media/video-frag.mp4'));
const MEDIA='https://rr1---sn-kinan.googlevideo.com/videoplayback?id=kinan&itag=18&mime=video%2Fmp4&clen='+video.length;
const requests=[];
const player=(media,way)=>`<!doctype html><meta charset="utf-8"><title>فيديو تجريبي</title><body style="margin:0"><div id="movie_player" style="width:640px;height:360px"><video id="v" style="width:640px;height:360px"></video></div><div style="height:600px"></div>
<script>const v=document.getElementById('v'),ms=new MediaSource();v.src=URL.createObjectURL(ms);
window.ready=new Promise(ok=>ms.addEventListener('sourceopen',async()=>{try{const sb=ms.addSourceBuffer('video/mp4; codecs="avc1.42C00A,mp4a.40.2"');let bytes;
 if('${way}'==='range'){const r=await fetch(${JSON.stringify(media)}+'&range=0-'+${video.length-1});bytes=await r.arrayBuffer()}
 else{const r=await fetch(${JSON.stringify(media)}+'&sabr=1&ump=1',{method:'POST',body:new Uint8Array([8,1])});bytes=await r.arrayBuffer()}
 sb.appendBuffer(bytes);await new Promise(r=>sb.addEventListener('updateend',r,{once:true}));ms.endOfStream();ok(true)}catch(e){ok('error '+e)}},{once:true}));</script>`;
function answer(request){
 const u=new URL(request.url);requests.push(request.method+' '+u.host+u.pathname+u.search.slice(0,60));
 const html=body=>new Response(body,{headers:{'content-type':'text/html;charset=utf-8'}});
 if(u.hostname.endsWith('googlevideo.com')){
  const cors={'access-control-allow-origin':'https://www.youtube.com'};
  if(u.searchParams.get('sabr')==='1')return request.method==='POST'?new Response(video,{headers:{...cors,'content-type':'application/vnd.yt-ump'}}):new Response('',{status:400,headers:cors});
  if(!u.searchParams.get('range'))return new Response('forbidden',{status:403,headers:{...cors,'content-type':'text/plain'}});
  return new Response(video,{headers:{...cors,'content-type':'video/mp4'}});
 }
 if(u.hostname==='www.youtube.com'&&u.pathname==='/watch')return html(player(MEDIA,u.searchParams.get('way')||'sabr'));
 if(u.hostname==='video.site.test'){
  if(u.pathname==='/stream')return html(player('https://video.site.test/media?x=1','sabr').replace("'https://www.youtube.com'",''));
  if(u.pathname==='/media')return new Response(video,{headers:{'content-type':'application/octet-stream'}});
  if(u.pathname==='/clip.mp4')return new Response(video,{headers:{'content-type':'video/mp4','content-length':String(video.length)}});
  if(u.pathname==='/file')return html('<!doctype html><meta charset="utf-8"><title>ملف</title><video id="v" src="/clip.mp4" style="width:320px;height:180px"></video><script>window.ready=new Promise(r=>{const v=document.getElementById("v");v.readyState>=1?r(true):v.onloadedmetadata=()=>r(true)})</script>');
  if(u.pathname==='/blobfile')return html('<!doctype html><meta charset="utf-8"><title>ملف</title><video id="v" style="width:320px;height:180px"></video><script>window.ready=fetch("/clip.mp4").then(r=>r.blob()).then(b=>new Promise(ok=>{const v=document.getElementById("v");v.src=URL.createObjectURL(new Blob([b],{type:"video/mp4"}));v.onloadedmetadata=()=>ok(true)}))</script>');
 }
 return new Response('not here',{status:404});
}
let win;const failures=[],passed=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const js=async code=>{const r=await win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+')).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))',true);if(!r.ok)throw Error(r.error);return r.value};
async function until(label,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{const v=await fn();if(v)return v}catch{}await pause(100)}throw Error('Timeout: '+label)}
const check=async(name,fn)=>{try{await fn();passed.push(name)}catch(e){failures.push(name+': '+e.message)}};
async function shot(name){const dir=process.env.KINAN_SHOTS;if(!dir)return;fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'save-stream-'+name+'.png'),(await win.webContents.capturePage()).toPNG())}
const downloads=[];
const tr=key=>js('t('+JSON.stringify(key)+')');
const noticeNow=()=>js(`(()=>{const n=$('notice');return n.hidden?null:{text:n.querySelector('span')?.textContent||n.textContent,button:n.querySelector('.notice-action')?.textContent||''}})()`);
const clipOpen=()=>js(`!document.getElementById('mediaClipEditor').hidden`);
async function openPage(url){
 await js('(kinan.newTab('+JSON.stringify(url)+'),1)');
 const wc=await until('page '+url,()=>{const w=webContents.getAllWebContents().find(w=>w.getURL()===url);return w&&!w.isLoading()&&w},20000);
 const ready=await until('player ready '+url,()=>wc.executeJavaScript('window.ready'),15000);
 if(ready!==true)throw Error('fixture player failed: '+ready);
 return wc;
}
async function rightClickMenu(wc){
 wc.focus();
 wc.sendInputEvent({type:'mouseDown',x:200,y:120,button:'right',clickCount:1});wc.sendInputEvent({type:'mouseUp',x:200,y:120,button:'right',clickCount:1});
 return until('page menu',()=>js(`(()=>{const m=$('tabContext');if(m.hidden||!m.querySelector('[data-themed-item]'))return null;return [...m.querySelectorAll('[data-themed-item]')].map(b=>({text:b.textContent.trim(),disabled:b.disabled,id:b.dataset.themedItem}))})()`),6000);
}
const closeClip=()=>js('(typeof closeClipEditor==="function"&&closeClipEditor(),typeof closeMediaPanel==="function"&&closeMediaPanel(),1)');
const deadline=setTimeout(()=>{console.error('FAIL media save stream: deadline');app.exit(1)},170000);
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',answer);
 session.defaultSession.on('will-download',(_e,item)=>{const rec={url:item.getURL(),state:'progressing'};downloads.push(rec);item.once('done',(_x,state)=>{rec.state=state})});
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(300);
 const shellSends=[];const send=win.webContents.send.bind(win.webContents);win.webContents.send=(ch,...a)=>{if(ch==='kinan:media-save-error')shellSends.push(a);return send(ch,...a)};
 const want={stream:await tr('mediaSaveStreamOnly'),youtube:await tr('mediaSaveYoutube'),record:await tr('mediaSaveRecordInstead'),
  ctxRecord:await tr('ctxRecordFromPlayer'),ctxYoutube:await tr('ctxYoutubeNoFile'),ctxStream:await tr('ctxStreamNoFile'),failed:await tr('mediaSaveFailed'),saveThis:await tr('ctxSaveThisVideo')};

 // 1. YouTube, the way its web player fetches today.
 let wc=await openPage('https://www.youtube.com/watch?v=kinan');
 await wc.executeJavaScript('v.muted=true;v.play()',true);await pause(400);
 await check('YouTube, panel: no download of the blob, the reason names YouTube, the button opens the recorder',async()=>{
  const list=await js('api.mediaPanelList()');const blob=list.videos.find(x=>x.url.startsWith('blob:'));
  if(!blob)throw Error('the panel does not list the player: '+JSON.stringify(list.videos));
  const before=downloads.length;
  const a=await js('api.mediaPanelSave('+JSON.stringify(blob.url)+')');
  if(a?.ok!==false||a.error!=='mediaSaveYoutube')throw Error('panel answer '+JSON.stringify(a));
  await js('(closeMediaPanel(),openMediaPanel(),1)');
  await until('panel tabs',()=>js(`document.querySelectorAll('#mediaPanelPopover [role=tab]').length>0`));
  const tabName=await tr('mediaPanelVideos');
  await until('videos tab',()=>js(`(()=>{const b=[...document.querySelectorAll('#mediaPanelPopover [role=tab]')].find(b=>b.textContent.includes(${JSON.stringify(tabName)}));if(!b)return false;b.click();return true})()`));
  await until('panel rows',()=>js(`document.querySelectorAll('#mediaPanelPopover .mp-item').length>0`));
  const clicked=await js(`(()=>{const row=[...document.querySelectorAll('#mediaPanelPopover .mp-item')].find(r=>(r.querySelector('.mp-title')?.dataset.kTip||'').startsWith('blob:'));const b=row&&row.querySelector('[aria-label='+JSON.stringify(t('mediaPanelDownload'))+']');if(!b)return false;b.click();return true})()`);
  if(!clicked)throw Error('no download button on the player row');
  const n=await until('notice',noticeNow,4000);
  await shot('youtube-panel-notice');
  if(n.text!==want.youtube||n.button!==want.record)throw Error('notice '+JSON.stringify(n));
  await pause(500);if(downloads.length!==before)throw Error('a download was started: '+JSON.stringify(downloads.slice(before)));
  await js(`($('notice').querySelector('.notice-action').click(),1)`);
  await until('clip editor opened',clipOpen,4000);await pause(400);await shot('youtube-recorder-opened');
  const where=await js(`document.querySelector('#mediaClipEditor .mc-message')?.hidden!==false`);
  if(!where)throw Error('the recorder did not find the player: '+await js(`document.querySelector('#mediaClipEditor .mc-message').textContent`));
  await closeClip();
 });
 await check('YouTube, page menu: the recorder and why, no «save this video» and no googlevideo address',async()=>{
  const items=await rightClickMenu(wc);await shot('youtube-menu');
  const texts=items.map(i=>i.text);
  const rec=items.find(i=>i.text===want.ctxRecord),why=items.find(i=>i.text===want.ctxYoutube);
  if(!rec||rec.disabled)throw Error('no enabled recorder item: '+JSON.stringify(texts));
  if(!why||!why.disabled)throw Error('no reason line: '+JSON.stringify(texts));
  if(texts.some(x=>x.startsWith(want.saveThis)||/googlevideo/.test(x)||x===want.failed))throw Error('still offers a save that fails: '+JSON.stringify(texts));
  await js(`([...$('tabContext').querySelectorAll('[data-themed-item]')].find(b=>b.textContent.trim()===${JSON.stringify(want.ctxRecord)}).click(),1)`);
  await until('clip editor from the menu',clipOpen,4000);await closeClip();
 });
 await check('the recorder records the YouTube-like player (a file with a picture)',async()=>{
  const list=await js('api.mediaPanelList()');const blob=list.videos.find(x=>x.url.startsWith('blob:'));
  const a=await js('api.mediaPanelClip({url:'+JSON.stringify(blob.url)+',poster:"",start:0.2,end:1.4})');
  if(!a?.ok)throw Error('clip '+JSON.stringify(a));
  const file=fs.readdirSync(saved).map(f=>path.join(saved,f)).find(f=>path.basename(f).startsWith(a.name.replace(/\.[^.]+$/,''))||f.endsWith(a.name));
  const size=file?fs.statSync(file).size:0;if(size<2000)throw Error('recorded file too small: '+size+' '+a.name);
  if(!(a.duration>0.8))throw Error('recorded length '+a.duration);
 });
 // The older YouTube way: googlevideo track addresses that the panel and the menu list.
 wc=await openPage('https://www.youtube.com/watch?v=kinan&way=range');
 await check('YouTube, older track addresses: the panel refuses them with the reason and starts no download',async()=>{
  // Responses answered by protocol.handle do not pass the session's webRequest, so the catalog does not list them here;
  // a real YouTube page's track addresses are listed (media-download.js wholeTrack). Saved by address, as its row would.
  const track=MEDIA;
  const before=downloads.length;const a=await js('api.mediaPanelSave('+JSON.stringify(track)+')');
  if(a?.ok!==false||a.error!=='mediaSaveYoutube')throw Error('answer '+JSON.stringify(a));
  await pause(500);if(downloads.length!==before)throw Error('a download was started');
 });
 // 2. Another site's stream player with nothing to save.
 wc=await openPage('https://video.site.test/stream');
 await check('another site\'s stream: the panel says why and offers the recorder; the menu offers the recorder, not «maybe encrypted»',async()=>{
  const list=await js('api.mediaPanelList()');const blob=list.videos.find(x=>x.url.startsWith('blob:'));
  const before=downloads.length;const a=await js('api.mediaPanelSave('+JSON.stringify(blob.url)+')');
  if(a?.ok!==false||a.error!=='mediaSaveStreamOnly')throw Error('answer '+JSON.stringify(a));
  await pause(500);if(downloads.length!==before)throw Error('a download was started');
  const items=await rightClickMenu(wc);await shot('stream-menu');const texts=items.map(i=>i.text);
  if(texts.includes(want.failed))throw Error('still the old «unable to save, maybe encrypted»: '+JSON.stringify(texts));
  const rec=items.find(i=>i.text===want.ctxRecord),why=items.find(i=>i.text===want.ctxStream);
  if(!rec||rec.disabled||!why)throw Error('no recorder / reason: '+JSON.stringify(texts));
  await js(`([...$('tabContext').querySelectorAll('[data-themed-item]')].find(b=>b.textContent.trim()===${JSON.stringify(want.ctxRecord)}).click(),1)`);
  await until('clip editor from the menu',clipOpen,4000);await closeClip();
 });
 // 3. Files still save.
 for(const [label,url] of [['a real MP4 file','https://video.site.test/file'],['a real blob: file','https://video.site.test/blobfile']]){
  wc=await openPage(url);
  await check(label+' still saves',async()=>{
   const list=await js('api.mediaPanelList()');const item=list.videos[0];if(!item)throw Error('not listed');
   const before=downloads.length;const sendsAt=shellSends.length;const a=await js('api.mediaPanelSave('+JSON.stringify(item.url)+')');
   if(a?.ok!==true)throw Error('answer '+JSON.stringify(a));
   // The download starts as before (where it then goes and how it finishes is the download manager's own path).
   try{await until('download started',()=>downloads.slice(before).some(d=>d.url===item.url),8000)}
   catch{throw Error('no download started: '+JSON.stringify({downloads:downloads.slice(before),sends:shellSends.slice(-3),requests:requests.slice(-4)}))}
   if(shellSends.slice(sendsAt).some(x=>/^mediaSave/.test(x[0])))throw Error('a refusal was said for a real file');
  });
 }
 clearTimeout(deadline);
 if(failures.length){console.error('FAIL media save stream:\n - '+failures.join('\n - ')+(passed.length?'\n(passed: '+passed.join('; ')+')':''));app.exit(1);return}
 console.log('PASS media save stream: '+passed.join('; '));app.exit(0);
}catch(e){console.error('FAIL media save stream:',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
