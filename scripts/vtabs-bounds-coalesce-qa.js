'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../ui/app-toolbar.js'),'utf8');
const sourceBoot=fs.readFileSync(path.join(__dirname,'../ui/app-boot.js'),'utf8');
assert.match(sourceBoot,/queueBounds\(\);applyWallpaper/);
assert.match(sourceBoot,/new ResizeObserver\(\(\)=>\{queueBounds\(\);fitBookmarkBar\(\)\}\)/);
let railWidth=64,bar=80,reads=0,seq=0,fail=false,peek=false;
const sent=[],frames=new Map(),css=new Map();
const window={devicePixelRatio:1,KINAN_VTABS_REST:64};
const document={documentElement:{style:{getPropertyValue:k=>css.get(k),setProperty:(k,v)=>css.set(k,v)}},body:{classList:{contains:name=>peek&&name==='kx-vtabs-peek'}}};
const chrome={getBoundingClientRect:()=>({bottom:bar})},rail={getBoundingClientRect:()=>{reads++;return {width:railWidth}}};
const context={window,document,innerWidth:1200,locale:'en',$:id=>({browserChrome:chrome,verticalTabs:rail})[id],
 chromePopoverTop:()=>60,sidebarSideFor:()=>'right',vtabsPeekPageWidth:()=>peek?220:0,vtabsMorphPageWidth:()=>0,
 requestAnimationFrame:cb=>{frames.set(++seq,cb);return seq},cancelAnimationFrame:id=>frames.delete(id),
 api:{bounds:b=>{sent.push(b);return fail?Promise.reject(new Error('fixture')):Promise.resolve()}}};
const run=vm.runInNewContext(source.slice(source.indexOf('let boundsFrame='),source.indexOf('// Screen readers'))+';({sendBounds,queueBounds})',context);
const {sendBounds,queueBounds}=run;
const frame=()=>{const callbacks=[...frames.values()];frames.clear();for(const cb of callbacks)cb()};
(async()=>{
 queueBounds();queueBounds();queueBounds();assert.equal(frames.size,1);frame();
 assert.equal(reads,1,'resize bursts remeasure the rail once');assert.equal(sent.length,1);
 queueBounds();sendBounds();frame();assert.equal(reads,2,'a direct same-frame update consumes queued measurement');assert.equal(sent.length,1);
 peek=true;railWidth=110;sendBounds();railWidth=150;sendBounds();
 assert.equal(sent.length,2,'hover glide moves native page only once');assert.equal(sent[1].railShift,156);
 assert.equal(css.get('--vtabs-width'),'150px','visual rail still follows each frame');
 context.innerWidth=980;queueBounds();frame();assert.equal(sent.at(-1).viewportWidth,980);
 window.devicePixelRatio=1.25;sendBounds();assert.equal(sent.length,4,'zoom refreshes native bounds even with identical CSS geometry');
 bar=0;sendBounds();bar=80;sendBounds();assert.equal(sent.length,5,'returning from fullscreen refreshes the normal bounds');
 fail=true;context.innerWidth=950;sendBounds();await Promise.resolve();fail=false;sendBounds();
 assert.equal(sent.length,7,'a failed bridge call is not cached');
 bar=59.8;queueBounds();frame();
 assert.equal(css.get('--shell-height'),'59px','shell height follows a shorter header after hiding bookmarks');
 assert.equal(sent.at(-1).y,59,'native page follows the measured header height');
 console.log('PASS actual shell bounds measurement, hover layout, zoom and resize coalescing');
})().catch(error=>{console.error(error);process.exitCode=1});
