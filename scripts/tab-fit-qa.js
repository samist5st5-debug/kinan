'use strict';
const {appSource}=require('./ui-source.js');
// Tabs always fit the strip: the tab area leaves out everything else in the strip (window buttons too) and
// the layout uses the real gap of the chosen tab style, so the last tab and its close button are never cut
// off. Covers the final container width as well as layout, and repainting when style/visible tabs change.
// These are Node calculations with DOM doubles, not a visual Chromium/Windows test.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const strip=require('../ui/tab-strip.js'),read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const tabs=n=>Array.from({length:n},(_,i)=>({id:i+1}));
for(const gap of [3,6])for(const width of [400,624,900,1194,1677])for(let n=1;n<=12;n++){
 const r=strip.layout(tabs(n),width,gap),count=r.visible.length;
 if(count&&!r.scroll)assert(count*r.tabWidth+(count-1)*gap<=width,'fits: gap '+gap+' width '+width+' tabs '+n);
 if(r.scroll)assert.equal(r.tabWidth,strip.MIN,'a scrolling strip holds every tab at the minimum width');
}
assert.equal(strip.layout(tabs(3),1000).tabWidth,strip.layout(tabs(3),1000,3).tabWidth,'default gap unchanged');
assert(strip.layout(tabs(6),1000,6).tabWidth<strip.layout(tabs(6),1000,3).tabWidth,'a wider gap gives narrower tabs');
assert.equal(strip.layout(tabs(2),1000,NaN).tabWidth,strip.layout(tabs(2),1000,3).tabWidth,'a bad gap falls back to 3');
// Chrome-style shrinking: every tab stays in the strip and they share it evenly, down to the favicon-only minimum.
for(const n of [10,20,30]){const r=strip.layout(tabs(n),1194,3);assert.equal(r.visible.length,n,'all '+n+' tabs stay in the strip');assert(!r.scroll&&!r.overflow.length,n+' tabs fit without scrolling')}
assert(strip.layout(tabs(5),1194,3).tabWidth>strip.layout(tabs(10),1194,3).tabWidth,'more tabs, narrower tabs');
assert.equal(strip.layout(tabs(10),1194,3).density,'normal');assert.equal(strip.layout(tabs(15),1194,3).density,'narrow');assert.equal(strip.layout(tabs(30),1194,3).density,'tiny');
{const r=strip.layout(tabs(60),1194,3);assert(r.scroll&&r.visible.length===60&&r.overflow.length>0&&r.overflow.at(-1).id===60,'past the minimum the strip scrolls and the rest is listed');}
{const folded=[...tabs(3),...Array.from({length:6},(_,i)=>({id:10+i,groupId:'g',folded:i>0}))];
 assert(strip.layout(folded,1194,3).tabWidth>strip.layout(folded.map(t=>({...t,folded:false})),1194,3).tabWidth,'a collapsed group gives its room back');}
// Island sizes come from the stylesheet (audit T7): a wider tile scrolls sooner, and the overflow count follows the same size.
{const a=strip.layout(tabs(20),1000,6,{island:true,activeId:1}),b=strip.layout(tabs(20),1000,6,{island:true,activeId:1,tile:60});
 assert(!a.scroll&&b.scroll&&b.tabWidth===60,'tile width from the stylesheet decides when the strip scrolls');
 const c=strip.layout(tabs(30),500,6,{island:true,activeId:1}),fit=30-1-c.overflow.length;assert(fit*(40+6)+(40+6)<=500&&(fit+1)*(40+6)+(40+6)>500,'the overflow count matches the 40px tile');}
const app=appSource(),kx=read('ui/kinan-experience.js');
assert(app.includes("const stripActions=[...strip.children].filter(x=>x!==$('tabs')&&!x.classList.contains('window-drag-spacer')&&!x.hidden&&!['absolute','fixed'].includes(getComputedStyle(x).position)&&x.getBoundingClientRect().width>0);"),'every other in-flow strip item is left out; the absolute window buttons are already inside the strip padding (audit T6)');
assert(app.includes("stripWidth,Number.isFinite(tabGap)?tabGap:3,")&&app.includes("{island:!vertical,activeId:browser.activeId,tile:"),'the real gap of the tab style, and the island sizes in the horizontal strip');
assert(kx.includes("if(tabLook!==b.dataset.lookTabs+'|'+b.dataset.lookDensity)h.refreshBrowser?.();"),'changing the tab style lays the strip out again');
// Run the actual final measurement: layout alone previously passed while the container was 3px too
// short per gap in pill mode. The last tab's close button was clipped by overflow:hidden.
// The measurement now sums two parts of #tabs (the pinned block and the scrolling rest, see tabsShell()) instead of its direct children.
// It lives in fitTabsWidth: renderBrowser calls it, and so does a site tab that opens in place.
const begin=app.indexOf('function fitTabsWidth('),end=app.indexOf('function navigate(',begin);
assert(begin>0&&end>begin);
const tile=width=>({classList:{contains:()=>false},getBoundingClientRect:()=>({width})});
for(const gap of [3,6,6.5])for(const width of [400,624,900,1194])for(let n=1;n<=12;n++)for(const pins of [0,2]){
 const result=strip.layout(tabs(n),width,gap);
 const target={style:{},dataset:{layoutScroll:result.scroll?'1':''},classList:{toggle(){},contains:()=>false}},rest=result.visible.map(()=>tile(result.tabWidth)),pinTiles=Array.from({length:pins},()=>tile(40));
 vm.runInNewContext(app.slice(begin,end)+'\nfitTabsWidth(vertical,stripWidth,tabGap)',{$:()=>target,tabScroller:()=>null,tabsShell:()=>({pins:{querySelectorAll:()=>pinTiles},scroll:{children:rest}}),getComputedStyle:()=>({marginInlineEnd:'8px'}),vertical:false,stripWidth:width,tabGap:gap});
 const restSpan=result.visible.length*result.tabWidth+Math.max(0,result.visible.length-1)*gap;
 const required=restSpan+(pins?pins*40+(pins-1)*gap+8+(result.visible.length?gap:0):0);
 assert.equal(parseFloat(target.style.width),Math.min(width,required),'container includes the full actual gap (pins '+pins+')');
 if(!result.scroll&&!pins)assert(required<=width,'last visible tab fits within the available strip');
}const sigStart=app.indexOf('  const tabSignature='),sigEnd=app.indexOf('  if(tabSignature',sigStart);
assert(sigStart>0&&sigEnd>sigStart);
const signature=(gap,visible,state={})=>{
 const context={selectedTabs:new Set(),locale:'ar',stripWidth:624,tabGap:gap,stripLayout:{tabWidth:150,visible:tabs(visible)},browser:{activeId:1,tabs:tabs(5),groups:[],accounts:[]}};
 Object.assign(context.browser.tabs[2],state);
 vm.runInNewContext(app.slice(sigStart,sigEnd)+'\nglobalThis.result=tabSignature;',context);return context.result;
};
assert.notEqual(signature(3,4),signature(6,4),'style gap forces repaint even at the same window width');
assert.notEqual(signature(6,4),signature(6,3),'visible tab changes force repaint');
for(const state of [{sleeping:true},{loadFailed:true}]){
 assert.notEqual(signature(6,4),signature(6,4,state),'a sleep or failure transition alone must repaint the tile');
}
const pinned=[{id:1,pinned:true},{id:2},{id:3}];
const tight=strip.layout(pinned,150,6,{island:true,activeId:1});
assert.deepEqual(tight.overflow.map(t=>t.id),[3],'the active pinned pill and pin frame count toward overflow');
console.log('OK tab width calculations: strip/pill/fractional gaps, final container measurement, and repaint on style/visible-tab changes. Visual verification remains separate.');
