'use strict';
// YouTube work in the page preload (0.9.118), against the real source:
//  - ad skip: no 450 ms timer and no observer on the whole page; only #movie_player is watched (re-attached on
//    yt-navigate-finish, since YouTube replaces the player), skip buttons are searched only while an ad shows, and
//    ads outside the player (masthead, feed) stay covered by the cosmetic stylesheet;
//  - SponsorBlock: no 1.5 s timer; scans run on play / while the video plays (timeupdate), and on navigation;
//  - subtitles (main.js): only tabs whose media is playing are scanned.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'electron/page-preload.js'),'utf8').replace(/\r\n/g,'\n');
const from=source.indexOf('let filterCSS='),to=source.indexOf('// Suggestions live in a separate');
assert(from>0&&to>from,'the ad blocker visuals section is where it was');
const timers=[],observed=[],listeners={},clicks=[];
const el=(id,classes=[])=>({id,isConnected:true,classList:{contains:c=>classes.includes(c)},matches:sel=>sel.split(',').some(s=>classes.includes(s.trim().slice(1))),classes,
 querySelectorAll:()=>classes.includes('ad-showing')?[{getClientRects:()=>[1],disabled:false,click:()=>clicks.push(id)}]:[]});
let player=null;const documentElement={id:'html'};
const observers=[];
function MO(cb){this.cb=cb;this.target=null;observers.push(this);this.observe=(target,opts)=>{this.target=target;observed.push([target.id,opts])};this.disconnect=()=>{this.target=null}}
const context=vm.createContext({webFrame:{insertCSS:()=>'k',removeInsertedCSS:()=>{}},console,location:{hostname:'www.youtube.com'},
 setInterval:(...a)=>{timers.push(a);return 1},clearInterval:()=>{},
 document:{getElementById:id=>id==='movie_player'?player:null,querySelectorAll:()=>{throw Error('no page-wide search')},documentElement},
 window:{addEventListener:(t,f)=>{(listeners[t]||(listeners[t]=new Set())).add(f)},removeEventListener:(t,f)=>listeners[t]?.delete(f)},
 MutationObserver:MO});
vm.runInContext('const youtubeAdSelectors=".ytd-ad-slot-renderer";let adObserver=null,adClassObserver=null,adReattach=null,adTimer=null;'+source.slice(from,to),context);
const apply=(css,on=true)=>vm.runInContext('filterCSS='+JSON.stringify(css)+';setAdBlockVisuals('+on+')',context);
const live=()=>observers.find(o=>o.target);
// Before the player exists: the page is watched only until #movie_player appears, then only the player.
apply('.a{}');
assert.equal(timers.length,0,'no ad-skip timer');
assert.equal(live().target,documentElement);
player=el('p1',[]);live().cb([]);
assert.equal(live().target.id,'p1','switched to the player as soon as it exists');
assert(observed.some(([id,o])=>id==='p1'&&o.subtree&&o.childList&&!o.attributes),'player subtree: childList only');
// No ad: nothing searched or clicked. An ad: the skip button inside the player is pressed.
live().cb([]);assert.deepEqual(clicks,[]);
player.classes.push('ad-showing');live().cb([]);assert.deepEqual(clicks,['p1']);
assert.equal(timers.length,1,'a skip check runs only while the ad shows');
// The player is watched for its own class only, never for style changes in its subtree (they fire many times a second).
assert(observed.every(([,o])=>!o.attributeFilter?.includes('style')),'no style watch');
assert(observed.some(([id,o])=>id==='p1'&&o.attributeFilter?.join()==='class'&&!o.subtree),'player class watched without subtree');
// YouTube replaces the player on navigation: re-attached on yt-navigate-finish.
player=el('p2',[]);for(const f of listeners['yt-navigate-finish']||[])f();
assert.equal(live().target.id,'p2','re-attached to the new player');
// Fresh cosmetic rules (called again and again) keep one listener, and switching off removes it.
apply('.b{}');apply('.c{}');
assert.equal(listeners['yt-navigate-finish'].size,1,'one navigation listener, however often the rules change');
apply('.c{}',false);assert.equal(listeners['yt-navigate-finish'].size,0);assert.equal(live(),undefined,'switched off: nothing watched');
// Feed and masthead ads are hidden by the stylesheet (YouTube selectors in the inserted CSS), with no script.
assert(/isYoutube\?','\+youtubeAdSelectors/.test(source),'YouTube page-level ad selectors stay in the cosmetic stylesheet');
// SponsorBlock section: no polling timer; play/timeupdate/navigation drive the scan.
const sb=source.slice(source.indexOf('// KINAN internal video add-on.'),source.indexOf('// A player or other iframe that failed to load'));
assert(sb.length>1000,'video add-on section found');
assert(!/setInterval\(/.test(sb),'no SponsorBlock polling timer');
assert(/addEventListener\('play',onPlay,true\)/.test(sb)&&/addEventListener\('timeupdate',onTime,true\)/.test(sb),'scans run on play and while playing');
assert(/removeEventListener\('play',onPlay,true\)/.test(sb)&&/removeEventListener\('timeupdate',onTime,true\)/.test(sb),'and stop with the page');
// Subtitles: main scans only tabs whose media plays.
const main=fs.readFileSync(path.join(root,'electron/main.js'),'utf8'),tabs=fs.readFileSync(path.join(root,'electron/tabs-controller.js'),'utf8');
assert(/tab\.mediaPlaying\|\|wc\.isCurrentlyAudible\(\)/.test(main)&&!/tab\.id===p\.activeId\|\|wc\.isCurrentlyAudible\(\)/.test(main),'subtitle scan: playing tabs only');
assert(/on\('media-started-playing',\(\)=>\{t\.mediaPlaying=true\}\)/.test(tabs)&&/on\('media-paused',\(\)=>\{t\.mediaPlaying=false\}\)/.test(tabs),'tabs know when their media plays');
assert(/S\.housekeep=setInterval\(\(\)=>\{if\(doc\.hidden\)return;/.test(fs.readFileSync(path.join(root,'electron/subtitles/video-subtitles-page.js'),'utf8')),'the subtitle page timer pauses while the tab is hidden');
console.log('PASS YouTube observers: ad skip watches #movie_player only (re-attached on navigation, no timer), page-level ads stay in CSS, SponsorBlock and subtitle scans run on play only, subtitle page timer paused while hidden.');
