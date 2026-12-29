'use strict';
// The cosmetic stylesheet is swapped, not removed and re-added. A page that keeps changing its own DOM
// (a settings drawer, an infinite feed) asks for fresh cosmetic rules again and again, and removing the
// sheet first left one frame with no hiding rules at all: every slot the site keeps in its DOM sprang
// open and shut again, which reads as the window shaking. Node only, against the real preload source.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'electron/page-preload.js'),'utf8').replace(/\r\n/g,'\n');
const from=source.indexOf('let filterCSS='),to=source.indexOf('// Suggestions live in a separate');
assert(from>0&&to>from,'the ad blocker visuals section is where it was');

const log=[];let serial=0,live=new Set();
const webFrame={
 insertCSS(css){const key='sheet'+(++serial);live.add(key);log.push(['insert',key,css.length]);return key},
 removeInsertedCSS(key){assert(live.has(key),'only an inserted sheet is removed: '+key);live.delete(key);log.push(['remove',key])}
};
const context=vm.createContext({webFrame,console,location:{hostname:'www.qwant.com'},clearInterval:()=>{},setInterval:()=>1,
 document:{getElementById:()=>null,querySelectorAll:()=>[],documentElement:{}},MutationObserver:function(){this.observe=()=>{};this.disconnect=()=>{}}});
vm.runInContext('const youtubeAdSelectors="x";let adObserver=null,adClassObserver=null,adReattach=null,adTimer=null;'+source.slice(from,to),context);
const apply=(css,enabled=true)=>{context.filterCSS=css;vm.runInContext('filterCSS='+JSON.stringify(css)+';setAdBlockVisuals('+enabled+')',context)};

apply('.ad-one{}');
assert.deepEqual(log.map(x=>x[0]),['insert'],'the first set of rules is simply inserted');
assert.equal(live.size,1);

// Four fresh rule sets in a row, as a page that rewrites its own DOM produces.
for(const css of ['.ad-one{}\n.ad-two{}','.ad-one{}\n.ad-two{}\n.ad-three{}','.a{}','.b{}']){
 log.length=0;apply(css);
 assert.equal(log.length,2,'a swap is exactly one insert and one remove');
 assert.equal(log[0][0],'insert','the new sheet goes in first');
 assert.equal(log[1][0],'remove','the old sheet comes out after');
 assert.equal(live.size,1,'the page is never left without hiding rules');
}

// Rules that did not change cost nothing at all.
log.length=0;apply('.b{}');
assert.deepEqual(log,[],'an unchanged set of rules is not reinserted');

// Turning the blocker off removes the sheet and leaves none behind.
log.length=0;apply('.b{}',false);
assert.deepEqual(log.map(x=>x[0]),['remove'],'switching off removes the sheet');
assert.equal(live.size,0,'nothing is left inserted when the blocker is off');

console.log('OK ad blocker cosmetic swap: new rules inserted before the old ones are removed, no frame without them, unchanged rules cost nothing.');
