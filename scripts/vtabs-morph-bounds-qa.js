'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../ui/features/vtabs-peek.js'),'utf8');
function settle(toIcons){
 const classes=new Set(toIcons?[]:['kx-vertical-icons']),style=new Map(),frames=new Map(),metrics=[];
 const css={setProperty:(k,v)=>style.set(k,v),removeProperty:k=>style.delete(k)};
 const body={style:{setProperty(){},removeProperty(){}},classList:{contains:c=>classes.has(c),
  add:(...cs)=>cs.forEach(c=>classes.add(c)),remove:(...cs)=>cs.forEach(c=>classes.delete(c))}};
 const rail={style:css,getBoundingClientRect:()=>({width:parseFloat(style.get('width'))||(classes.has('kx-vertical-icons')?64:220)})};
 let seq=0;
 // The motion system's API (ui/kinan-motion.js), as vtabs-peek.js uses it: token durations (--t-med 220, --t-quick 160) and curves.
 const KinanMotion={reduced:()=>false,ms:n=>n==='--t-med'?220:160,easing:()=>k=>k};
 const context={document:{body},$:()=>rail,KinanMotion,lastTabPaintSignature:'',
  getComputedStyle:()=>({paddingLeft:0,paddingRight:0}),pref:{verticalTabs:true,verticalTabsIcons:toIcons},
  queueMicrotask:fn=>fn(),renderBrowser(){},
  requestAnimationFrame:f=>{frames.set(++seq,f);return seq},cancelAnimationFrame:id=>frames.delete(id),
  sendBounds:()=>metrics.push({width:rail.getBoundingClientRect().width,native:Math.max(rail.getBoundingClientRect().width,context.readPageWidth()),inline:style.has('width')})};
 const [morph,readPageWidth]=vm.runInNewContext(src.slice(src.indexOf('const vtabsMs='),src.indexOf('let vtabsPeekRun='))+src.slice(src.indexOf('let vtabsMorphRun='))+';[vtabsMorph,vtabsMorphPageWidth]',context);context.readPageWidth=readPageWidth;
 const frame=time=>{const callbacks=[...frames.values()];frames.clear();for(const cb of callbacks)cb(time)};
 morph(toIcons?220:64,toIcons);
 for(const t of toIcons?[10]:[10,20,30])frame(t);
 assert.equal(metrics.length,toIcons?1:2,'the first RAF commits only the wider native reserve after prep');
 frame(90);
 assert(metrics.some(m=>m.inline&&m.width>64&&m.width<220),'the intermediate width still reports during the glide');
 const count=metrics.length;
 frame(500);
 assert.equal(metrics.length,count+1,'the final frame reports authoritative CSS geometry once');
 assert.deepEqual(metrics.at(-1),{width:toIcons?64:220,native:toIcons?64:220,inline:false});
 assert.equal(metrics.filter((m,i)=>i&&m.native!==metrics[i-1].native).length,1,'native page reservation changes once');
 assert.equal(frames.size,0);
}
settle(true);settle(false);
console.log('PASS pinned vertical-tab glide: visual rail reports intermediate widths; native page reservation steps only once.');
