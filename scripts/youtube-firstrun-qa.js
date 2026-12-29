'use strict';
// First YouTube visit after installing: no error in the video box.
// 1) ad_status.js is allowed on YouTube only; 2) stale lists refresh 25 s after start (not 3 min), once,
// waiting at most 10 s for loading pages; 3) the Widevine state reaches kinan-errors.log.
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const root=path.join(__dirname,'..');
const {createFilterEngine,KINAN_RULES,LISTS}=require('../electron/adblock/adblock-engine.js');
const blocker=require('../electron/adblock/ad-blocker.js');
(async()=>{
 assert(/@@\|\|static\.doubleclick\.net\/instream\/ad_status\.js\$[^\n]*domain=youtube\.com/.test(KINAN_RULES),'exception names ad_status.js on youtube.com only');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-yt-'));
 const engine=createFilterEngine({directory:dir,fetchImpl:async()=>{throw Error('offline')}});
 await engine.initialize({});
 const ask=(url,from,type='script')=>engine.match({url,resourceType:type,initiator:from});
 const yt=ask('https://static.doubleclick.net/instream/ad_status.js','https://www.youtube.com');
 assert(!yt.match&&yt.exception,'YouTube gets the real ad_status.js (200), not a data: stand-in');
 const other=ask('https://static.doubleclick.net/instream/ad_status.js','https://example.com');
 assert(other.match&&other.redirect,'other sites still get the stand-in');
 assert(ask('https://googleads.g.doubleclick.net/pagead/id','https://www.youtube.com','xhr').match,'YouTube ads are still blocked');
 // Early refresh with fake time.
 const realSet=global.setTimeout;const timers=[];
 global.setTimeout=(fn,ms)=>{const t={fn,ms,unref(){}};timers.push(t);return t};
 try{
  let clock=Date.now(),busy=true,refreshes=0;
  const fresh=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-yt-'));
  const b=blocker.createAdBlocker({cachePath:path.join(fresh,'adblock-hosts.txt'),fetchImpl:async()=>{refreshes++;throw Error('offline')},pagesBusy:()=>busy,now:()=>clock});
  await b.initialize({});
  assert.strictEqual(b.startupRefreshDelay(),blocker.EARLY_REFRESH_DELAY_MS,'fresh install: refresh after 25 s');
  const start=timers.filter(t=>t.ms===blocker.EARLY_REFRESH_DELAY_MS);assert.strictEqual(start.length,1,'one start-up refresh waiting');
  await b.initialize({});assert.strictEqual(timers.filter(t=>t.ms===blocker.EARLY_REFRESH_DELAY_MS).length,1,'a second initialize adds no second refresh');
  start[0].fn();
  let polls=0;
  while(timers.length&&polls<100){const t=timers.pop();if(t.ms!==500)continue;polls++;clock+=500;t.fn()}
  assert(polls>=19&&polls<=21,'waits for loading pages about 10 s, then refreshes anyway ('+polls+' polls)');
  await new Promise(r=>realSet(r,20));
  assert(refreshes>0,'refresh ran after the busy wait');
  const complete=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-yt-complete-'));
  // Windows can preserve old bundled mtimes on copy; this fixture represents freshly fetched lists.
  const recentTime=new Date();
  for(const [name] of LISTS){const target=path.join(complete,name);fs.copyFileSync(path.join(root,'assets/adblock',name),target);fs.utimesSync(target,recentTime,recentTime)}
  timers.length=0;
  const recent=blocker.createAdBlocker({cachePath:path.join(complete,'adblock-hosts.txt'),fetchImpl:async()=>{throw Error('offline')},now:()=>Date.now()});
  await recent.initialize({});
  assert.strictEqual(recent.startupRefreshDelay(),blocker.REFRESH_DELAY_MS,'complete recent lists: the usual 3 minutes');
  recent.setEnabled(false);b.setEnabled(false);
  fs.rmSync(complete,{recursive:true,force:true});
 }finally{global.setTimeout=realSet}
 const main=fs.readFileSync(path.join(root,'electron/main.js'),'utf8');
 assert(main.includes("errorLog.write('widevine',message)"),'Widevine state is written to kinan-errors.log');
 assert(main.includes('isLoadingMainFrame()'),'refresh waits for pages loading their main frame');
 console.log('PASS youtube first run: ad_status.js allowed on YouTube only, stale lists refresh after 25 s (once, at most 10 s behind loading pages), Widevine state logged.');
})().catch(e=>{console.error(e);process.exit(1)});
