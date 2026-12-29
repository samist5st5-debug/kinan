'use strict';
// YouTube «هل ينقطع التشغيل؟» / «Experiencing interruptions?» (sami, 2026-12-04).
// On a watch page the built-in blocker cancelled YouTube's own event log (POST www.youtube.com/youtubei/v1/log_event,
// uBlock's privacy list). It carries no ads; EasyPrivacy deliberately leaves it open on youtube.com because a silent
// event log is read as an ad blocker, and the player then holds the video back and raises the notice.
// The full decision path (filter lists + hosts lists + KINAN's YouTube ad paths) must now:
//  - let log_event through when YouTube (or its no-cookie embed) asks for it, and only then;
//  - keep the other player pings open (2026-11-25 fix);
//  - keep every ad request blocked.
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const {KINAN_RULES}=require('../electron/adblock/adblock-engine.js');
const {createAdBlocker}=require('../electron/adblock/ad-blocker.js');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-yt-int-'));
 const blocker=createAdBlocker({cachePath:path.join(dir,'adblock-hosts.txt'),fetchImpl:async()=>{throw Error('offline')},repeatMs:1e9});
 let listener=null;
 blocker.attach({webRequest:{onBeforeRequest:(_filter,fn)=>{listener=fn}}});
 await blocker.initialize({sync:true});
 const ask=(url,from,resourceType='xhr',method='GET')=>new Promise(done=>listener({url,resourceType,method,initiator:from,referrer:from+'/'},done));
 const open=async(url,from,type,method)=>{const r=await ask(url,from,type,method);return !r.cancel&&!r.redirectURL};
 const WATCH='https://www.youtube.com',EMBED='https://www.youtube-nocookie.com';

 // The request this fix is about.
 assert(await open('https://www.youtube.com/youtubei/v1/log_event?alt=json&prettyPrint=false',WATCH,'xhr','POST'),'YouTube event log (log_event) is allowed on youtube.com');
 assert(await open('https://www.youtube.com/youtubei/v1/log_event?alt=json',WATCH,'ping','POST'),'log_event sent as a beacon is allowed on youtube.com');
 assert(await open('https://m.youtube.com/youtubei/v1/log_event?alt=json',WATCH.replace('www.','m.'),'xhr','POST'),'log_event is allowed on m.youtube.com');
 assert(await open('https://www.youtube-nocookie.com/youtubei/v1/log_event?alt=json',EMBED,'xhr','POST'),'log_event is allowed inside the no-cookie embed');
 // Scoped: only YouTube's own pages; another site asking for it is still blocked.
 assert(!await open('https://www.youtube.com/youtubei/v1/log_event?alt=json','https://example.com','xhr','POST'),'log_event asked for by another site stays blocked');
 assert(/@@\|\|youtube\.com\/youtubei\/v1\/log_event[^\n]*\$[^\n]*domain=youtube\.com\|youtube-nocookie\.com/.test(KINAN_RULES),'exception is limited to youtube.com|youtube-nocookie.com');
 for(const rule of KINAN_RULES.split('\n'))if(/log_event/.test(rule))assert(/\$(?:[^\n]*,)?domain=youtube\.com\|youtube-nocookie\.com$/.test(rule),'every log_event exception is scoped to YouTube: '+rule);

 // The player pings opened on 2026-11-25 stay open.
 for(const [url,type] of [
  ['https://www.youtube.com/generate_204','image'],
  ['https://www.youtube.com/api/stats/qoe?fmt=1&cpn=x&el=detailpage&ns=yt&fexp=v1%2C1&event=streamingstats&docid=x','xhr'],
  ['https://www.youtube.com/api/stats/watchtime?ns=yt&el=detailpage&cpn=x&docid=x','xhr'],
  ['https://www.youtube.com/api/stats/playback?ns=yt&el=detailpage&cpn=x&docid=x','xhr'],
  ['https://www.youtube.com/youtubei/v1/player?prettyPrint=false','xhr'],
  ['https://rr3---sn-ab5l6n7s.googlevideo.com/videoplayback?expire=1796440000&itag=248&source=youtube','xhr'],
 ])assert(await open(url,WATCH,type,'GET'),'YouTube player request stays allowed: '+url);

 // Ads stay blocked.
 for(const [url,type] of [
  ['https://www.youtube.com/pagead/adview?ai=x','xhr'],
  ['https://www.youtube.com/pagead/viewthroughconversion/1/','image'],
  ['https://www.youtube.com/api/stats/ads?ver=2','xhr'],
  ['https://www.youtube.com/get_midroll_info?ei=x','xhr'],
  ['https://ads.youtube.com/x','xhr'],
  ['https://googleads.g.doubleclick.net/pagead/id','xhr'],
  ['https://googleads.g.doubleclick.net/pagead/ads?client=ca-pub','subFrame'],
  ['https://www.google.com/pagead/lvz?evtid=x&pg=MainAppBootstrap%3AWatch','image'],
  ['https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js','script'],
 ])assert(!await open(url,WATCH,type,'GET'),'ad request stays blocked on YouTube: '+url);
 // Other Google telemetry outside youtube.com is not widened by this fix.
 assert(!await open('https://youtube.googleapis.com/youtubei/v1/log_event?alt=json',WATCH,'xhr','POST'),'log_event on youtube.googleapis.com stays blocked');
 assert(!await open('https://play.google.com/log?format=json',WATCH,'xhr','POST'),'play.google.com/log stays blocked');
 console.log('PASS youtube interruptions: log_event open on YouTube only, player pings open, ads blocked.');
})().catch(error=>{console.error(error);process.exit(1)});
