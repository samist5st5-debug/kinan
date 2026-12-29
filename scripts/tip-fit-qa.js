'use strict';
// Owner O2 (2026-12-06): «tips are cut off, the Home button's tip above all». A toolbar tip over a website is drawn in the
// window's tip view (electron/hint-view.js) at the size the shell measured on its own hidden copy. When the tip view lays
// the words out wider (another font face on hand, a rounded-down width, the shared zoom) the text wrapped or ran past the
// view's edge and was cut. Now render() (ui/hint-view.js) reports the size the words need at the asked width, the view
// grows to it and is kept inside the window (both edges, so a tip near the left edge in Arabic or the right in English
// stays whole), and the shell measures with getBoundingClientRect rounded up (not offsetWidth, rounded down).
// Run: node scripts/tip-fit-qa.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
function harness(need,content=[1000,700],zoom=1,{loadFails=0,drawFails=0,bgFails=0,radiusFails=0}={}){
 const bounds=[],views=[];
 class WebContentsView{constructor(){const wc=new EventEmitter();Object.assign(wc,{isDestroyed:()=>false,isCrashed:()=>false,setWindowOpenHandler(){},
   loadFile:async()=>{if(loadFails>0){loadFails--;wc.emit('did-fail-load');throw Error('load')}setImmediate(()=>wc.emit('did-finish-load'))},getZoomFactor:()=>zoom,setZoomFactor(){},
   executeJavaScript:async code=>{if(code.startsWith('typeof render')&&drawFails>0){drawFails--;return false}return need},close(){}});
  this.webContents=wc;this.visible=false;views.push(this)}
  setVisible(v){this.visible=v}getVisible(){return this.visible}setBackgroundColor(bg){if(bg!=='#ffffff'&&bgFails>0){bgFails--;throw Error('colour')}}setBounds(b){bounds.push(b)}
  setBorderRadius(){if(radiusFails>0){radiusFails--;throw Error('radius')}}}
 const kids=[];const win=new EventEmitter();Object.assign(win,{isDestroyed:()=>false,getContentSize:()=>content,webContents:{getZoomFactor:()=>zoom},
  contentView:{children:kids,addChildView(v){const i=kids.indexOf(v);if(i>=0)kids.splice(i,1);kids.push(v)},removeChildView(){}}});
 delete require.cache[require.resolve('../electron/hint-view.js')];
 const H=require('../electron/hint-view.js').createHintViews({WebContentsView,path,uiDir:'/ui'});
 return {H,p:{win,ui:{},tabs:[]},bounds,views};
}
const tip=rect=>({lines:['Home'],dir:'rtl',rect,style:{}});
(async()=>{
 // 1. The words need more room than the shell measured: the view grows (about the same middle) to fit them.
 {const t=harness({width:90,height:30});assert.equal(await t.H.show(t.p,tip({x:200,y:50,width:80,height:26})),true);
  assert.deepEqual(t.bounds.at(-1),{x:195,y:50,width:90,height:30},'grown to the size the words need');}
 // 2. Grown near the window's left edge (Arabic: Home sits at the far end): kept inside, nothing cut.
 {const t=harness({width:140,height:30});await t.H.show(t.p,tip({x:8,y:50,width:100,height:26}));
  const b=t.bounds.at(-1);assert(b.x>=0&&b.width===140,'inside the left edge: '+JSON.stringify(b));}
 // 3. Near the right edge (English): kept inside.
 {const t=harness({width:160,height:30});await t.H.show(t.p,tip({x:880,y:50,width:112,height:26}));
  const b=t.bounds.at(-1);assert(b.x+b.width<=1000&&b.width===160,'inside the right edge: '+JSON.stringify(b));}
 // 4. Near the bottom: kept inside.
 {const t=harness({width:100,height:60});await t.H.show(t.p,tip({x:100,y:660,width:100,height:30}));
  const b=t.bounds.at(-1);assert(b.y+b.height<=700,'inside the bottom edge: '+JSON.stringify(b));}
 // 5. Zoomed shell: the size is in shell pixels, the bounds in window pixels.
 {const t=harness({width:90,height:30},[2000,1400],2);await t.H.show(t.p,tip({x:200,y:50,width:80,height:26}));
  assert.deepEqual(t.bounds.at(-1),{x:390,y:100,width:180,height:60},'zoom applies to the grown size');}
 // 6. An old answer (true, no size) still uses the shell's rect.
 {const t=harness(true);await t.H.show(t.p,tip({x:20,y:40,width:60,height:24}));assert.deepEqual(t.bounds.at(-1),{x:20,y:40,width:60,height:24});}
 // A transient load failure drops the failed view; failed drawing hides the parked view until a later attempt.
 {const rect={x:20,y:40,width:60,height:24};
  const t=harness(true,[1000,700],1,{loadFails:1,drawFails:1});
  assert.equal(await t.H.show(t.p,tip(rect)),false);
  assert.equal(await t.H.show(t.p,tip(rect)),false);
  assert.equal(t.views.length,2,'the failed view was replaced when another hint was requested');
  assert.equal(t.p.hintView.getVisible(),false,'an undrawn parked view stays hidden');
  assert.equal(await t.H.show(t.p,tip(rect)),true,'a later draw can succeed');
 }
 {const rect={x:20,y:40,width:60,height:24},data={...tip(rect),style:{bg:'#121212'}};
  const t=harness(true,[1000,700],1,{bgFails:1,radiusFails:1});
  assert.equal(await t.H.show(t.p,data),false,'failed background update leaves the tip hidden');
  assert.notEqual(t.p.hintBg,'#121212','do not cache a failed background update');
  assert.equal(await t.H.show(t.p,data),false,'failed corner update leaves the tip hidden');
  assert.equal(t.p.hintRadius,null,'do not cache a failed corner update');
  assert.equal(await t.H.show(t.p,data),true,'retry both appearance settings before drawing');
 }
 // 7. render() reports the needed size at the asked width; the shell measures rounded up.
 const view=read('ui/hint-view.js');
 assert(/data\.width/.test(view)&&/scrollWidth/.test(view)&&/scrollHeight/.test(view),'ui/hint-view.js render() measures the words at the asked width');
 const hint=read('ui/kinan-hint.js'),show=hint.slice(hint.indexOf('function show(target)'),hint.indexOf('function hide(wait)'));
 assert(!/tip\.offsetWidth|tip\.offsetHeight/.test(show)&&/Math\.ceil\(/.test(show),'the shell measures its tip rounded up, not with offsetWidth/offsetHeight');
 console.log('PASS tip fit: the tip view grows to the words, stays inside the window on every edge (Arabic and English), zoom-aware; the shell measures rounded up.');
})().catch(e=>{console.error(e);process.exit(1)});
