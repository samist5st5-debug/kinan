'use strict';
// Real Electron/preload/player/IPC, with a synthetic YouTube SPA and a local
// media asset. HTTPS is intercepted by this temporary session, not trusted by
// disabling TLS. No production YouTube account or SponsorBlock traffic.
const {app,BrowserWindow,session,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-video-runtime-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
const pause=ms=>new Promise(r=>setTimeout(r,ms)),A='dQw4w9WgXcQ',B='9bZkp7q19f0',channel='UC'+'b'.repeat(22);
let calls=0,fail=true,hold=null;
const data=id=>[{videoID:id,segments:[
 {segment:[0.35,1.3],category:'sponsor',actionType:'skip',UUID:'sponsor-'+id},
 {segment:[1.6,1.6],category:'poi_highlight',actionType:'poi',UUID:'highlight-'+id}
]}];
require('../electron/service-fetch.js').createServiceFetch=()=>async url=>{
 if(!String(url).startsWith('https://sponsor.ajay.app/'))return new Response('{}',{status:503});
 calls++;if(hold)await hold;
 if(fail)return new Response('{}',{status:503});
 const id=[A,B].find(id=>String(url).includes(crypto.createHash('sha256').update(id).digest('hex').slice(0,4)));
 return new Response(JSON.stringify(data(id)),{status:200});
};
require('../electron/main.js');
let win,wc;
const js=async code=>{try{return await win.webContents.executeJavaScript(code,true)}catch(e){console.error('SHELL EXEC FAILED',code);throw e}},page=async code=>{try{return await wc.executeJavaScript(code,true)}catch(e){console.error('PAGE EXEC FAILED',code);throw e}};
async function until(label,test,timeout=15000){const end=Date.now()+timeout;while(Date.now()<end){try{if(await test())return}catch{}await pause(50)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL video runtime deadline');app.exit(1)},90000);
async function click(contents,expression){
 const point=await contents.executeJavaScript('(()=>{const e='+expression+';e.scrollIntoView();const r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
 contents.sendInputEvent({type:'mouseMove',...point});
 contents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point});
 contents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point});
}
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>{
  const u=new URL(request.url);
  if(u.hostname!=='www.youtube.com')return new Response('',{status:404});
  if(u.pathname==='/fixture.webm'){
   const bytes=fs.readFileSync(path.join(__dirname,'fixtures/media/video.webm')),range=/^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range')||'');
   if(range){const start=Number(range[1]),end=range[2]?Math.min(bytes.length-1,Number(range[2])):bytes.length-1;return new Response(bytes.subarray(start,end+1),{status:206,headers:{'Content-Type':'video/webm','Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+bytes.length,'Content-Length':String(end-start+1)}})}
   return new Response(bytes,{headers:{'Content-Type':'video/webm','Accept-Ranges':'bytes','Content-Length':String(bytes.length)}});
  }
  return new Response('<!doctype html><meta charset=utf-8><meta itemprop="channelId" content="'+channel+'"><title>Reliable video fixture</title><style>body{margin:20px}#movie_player{position:relative;width:640px;height:400px}.html5-main-video{width:640px;height:360px}.ytp-progress-bar-container{position:relative;height:8px;width:640px;background:#bbb}</style><div id="movie_player"><video class="html5-main-video" muted controls preload="auto" src="/fixture.webm"></video><div class="ytp-progress-bar-container"></div></div>',{headers:{'Content-Type':'text/html; charset=utf-8'}});
 });
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1440,height:1000});
 const id=await js('kinan.newTab("https://www.youtube.com/watch?v='+A+'")');
 await until('watch page ready',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL().includes('watch?v='+A));return wc&&!wc.isLoading()});
 wc.on('console-message',event=>console.log('VIDEO console',event.message));
 await until('failure visible',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="error")'));
 assert.equal(calls,1);
 await js('openVideoSkipPopover()');
 assert(await js('document.getElementById("videoSkipPopover").textContent.includes(t("videoSkipNetworkError"))'));
 assert(await js('!document.querySelector("[data-video-skip-toggle]").disabled'),'the switch stays usable during network failure');
 fail=false;
 await until('automatic retry recovers',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="ready"&&s.segments.length===2)'));
 assert(calls>=2,'same video retries without reloading it');
 await until('popover updates after recovery',()=>js('document.querySelectorAll("[data-video-skip-jump]").length===2'));
 await until('player ready',()=>page('document.querySelector("video").readyState>=2'));
 await js('closeVideoSkipPopover()');
 await page('document.querySelector("video").currentTime=.32;document.querySelector("video").play()');
 await until('automatic skip changes actual player time',()=>page('document.querySelector("video").currentTime>1.3&&!!document.getElementById("kinan-video-skip-notice")'));
 await click(wc,'document.querySelector("#kinan-video-skip-notice button")');
 await until('undo returns to skipped interval',()=>page('document.querySelector("video").currentTime<1.1'));
 await page('document.querySelector("video").pause()');
 await js('kinan.videoSkipSet({disableVideo:"'+A+'"})');
 await until('pause reflected',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="paused"&&s.segments.length===0)'));
 await js('kinan.videoSkipSet({enableVideo:"'+A+'",excludeChannel:"'+channel+'"})');
 await until('channel excluded',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="excluded"&&s.segments.length===0)'));
 await js('kinan.videoSkipSet({includeChannel:"'+channel+'"})');
 await until('re-enabled',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="ready")'));
 assert.equal(await js('kinan.videoSkipJump()'),true,'highlight command accepted');

 await until('point highlight accepted',()=>page('document.querySelector("video").currentTime>=1.59'));
 // Navigating inside YouTube must bind the response to the new video.
 await page('history.pushState({},"","/watch?v='+B+'");window.dispatchEvent(new Event("yt-navigate-finish"))');
 await until('SPA next video',()=>js('kinan.videoSkipCurrent().then(s=>s.videoId==="'+B+'"&&s.status==="ready"&&s.segments.every(x=>x.UUID.endsWith("'+B+'")))'));
 // Loading must not stall the switch; an old response cannot re-enable it.
 let release;hold=new Promise(r=>{release=r});
 const start=Date.now();await js('kinan.videoSkipCurrent({refresh:true})');
 assert(Date.now()-start<1000,'status IPC does not await network');
 await js('kinan.videoSkipSet({enabled:false})');release();hold=null;
 await until('disabled survives late response',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="disabled"&&s.segments.length===0)'));
 await js('kinan.videoSkipSet({enabled:true})');
 await until('ready after enabling',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="ready")'));
 // Manual mode uses a real player button and records a successful skip once.
 await js('kinan.videoSkipSet({modes:{sponsor:"manual"}})');
 await until('manual configuration',()=>js('kinan.videoSkipCurrent().then(s=>s.status==="ready"&&s.settings.modes.sponsor==="manual")'));
 await page('document.querySelector("video").currentTime=.4;document.querySelector("video").play()');
 await until('manual offer',()=>page('!!document.querySelector("#kinan-video-skip-notice button")'));
 await click(wc,'document.querySelector("#kinan-video-skip-notice button")');
 await until('manual skip',()=>page('document.querySelector("video").currentTime>1.3'));
 await page('document.querySelector("video").pause()');
 await until('manual skip counted',()=>js('kinan.videoSkipSettings().then(s=>s.stats.segments>=2)'));
 // Settings use the full available column and existing switch styling.
 for(const language of ['ar','en'])for(const theme of ['soft','midnight','system']){
  await js('kinan.setLanguage('+JSON.stringify(language)+')');
  await js('pref.theme='+JSON.stringify(theme)+';applyTheme();kex.openSettings("extensions")');
  await until('settings controls',()=>js('!!document.querySelector("[data-kx-addon=video] [data-kx-video-bool=enabled]")'));
  // B+: the video-skip card keeps its main switch and the icon; segment kinds, notifications, exclusions and
  // statistics are on its «Advanced settings» page.
  await js('document.querySelector("[data-kx-action=ext-adv-video]").click()');
  await until('advanced page',()=>js('!!document.querySelector(".kx-adv-page .kx-internal-addon [data-kx-video-bool=notify]")&&!!document.getElementById("kxSettingsBack")'));
  assert.equal(await js('document.querySelector(".kx-settings-brand h1").textContent'),await js('t("settingsTitle")'));
  assert(await js('(()=>{const card=document.querySelector(".kx-internal-addon"),r=card.getBoundingClientRect();return r.width>400&&card.scrollWidth<=card.clientWidth+1})()'),'settings do not collapse into a small tile');
  assert.equal(await js('!!document.getElementById("kxVideoLocalForm")'),false,'personal segment section removed');
  await js('document.querySelector(\'[data-kx-video-bool="notify"]\').scrollIntoView({block:"center"});window.keptSetting=document.querySelector(\'[data-kx-video-bool="notify"]\');window.keptScroll=document.getElementById("settingsView").scrollTop;window.keptY=keptSetting.getBoundingClientRect().y;window.notifyBefore=keptSetting.checked');
  const pos=await js('(()=>{const r=keptSetting.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  win.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...pos});win.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...pos});
  await until('notification toggle saved in place',()=>js('kinan.videoSkipSettings().then(s=>s.notify!==notifyBefore)'));
  await pause(100);
  assert(await js('keptSetting===document.querySelector(\'[data-kx-video-bool="notify"]\')&&Math.abs(document.getElementById("settingsView").scrollTop-keptScroll)<=1&&Math.abs(keptSetting.getBoundingClientRect().y-keptY)<=1'),'setting element and scroll position stay fixed after change');
  if(process.env.KINAN_QA_CAPTURE_DIR){fs.mkdirSync(process.env.KINAN_QA_CAPTURE_DIR,{recursive:true});fs.writeFileSync(path.join(process.env.KINAN_QA_CAPTURE_DIR,'video-settings-'+language+'-'+theme+'.png'),(await win.webContents.capturePage()).toPNG())}
 }
 await js('kinan.activate('+id+')');
 await until('watch tab selected',()=>js('browser.activeId==='+id+'&&current()?.url.includes("watch?v=")'));
 await js('openVideoSkipPopover()');
 await until('final popover visible',()=>js('!document.getElementById("videoSkipPopover").hidden&&!!document.querySelector("[data-video-skip-toggle]")'));
 await pause(120);
 const out=process.env.KINAN_QA_CAPTURE_DIR;
 if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'video-popover.png'),(await win.webContents.capturePage()).toPNG())}
 console.log('PASS actual Electron video: automatic retry after network failure, immediate controls, live status, real media auto/manual skip and undo/statistics, channel/video exclusions, point highlight, SPA transition, late response protection and stable in-place settings/scroll in both languages/all themes; personal segment UI removed. No live YouTube account or real VPN.');
 clearTimeout(deadline);app.exit(0);
}catch(error){console.error('FAIL video runtime',error.stack);clearTimeout(deadline);app.exit(1)}})();
