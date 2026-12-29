'use strict';
// A tip that leaves KINAN's bars would be drawn under the website's view (sami: «التلميحات تكون مخفية تحت شاشة الموقع»).
// Runs the real ui/kinan-hint.js with a fake DOM: such a tip raises the shell above the page; one that fits does not.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync(path.join(__dirname,'..','ui','kinan-hint.js'),'utf8');
const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
function run(surfaceId,surfaceRect,buttonRect,keyboard=true){
 const listeners={},timers=new Map();let raised=0,tip=null,clock=0,timer=0;
 class Element{}
 const surface=Object.assign(new Element(),{getBoundingClientRect:()=>surfaceRect});
 const button=Object.assign(new Element(),{dataset:{kTip:'رجوع'},setAttribute(){},removeAttribute(){},matches:s=>s===':focus-visible',contains:()=>false,getBoundingClientRect:()=>buttonRect,
  closest:selector=>selector==='[data-k-tip]'?button:surfaceId&&selector.split(',').includes(surfaceId)?surface:null});
 const document={removeEventListener(){},documentElement:{dir:'rtl'},body:{append(node){tip=node}},addEventListener:(name,fn)=>(listeners[name]||=[]).push(fn),
  createElement:()=>({dataset:{},style:{},hidden:true,offsetWidth:60,offsetHeight:26,getBoundingClientRect:()=>({width:60,height:26}),setAttribute(){},classList:{add(){},remove(){}}})};
 const context={document,Element,window:{innerWidth:1200,innerHeight:800,addEventListener(){}},performance:{now:()=>clock},overlay:()=>{raised++},setTimeout:fn=>{timers.set(++timer,fn);return timer},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(code,context);
 // Keyboard focus (Tab) shows the tip; focus moved by a popup opened with the mouse does not (scripts/tip-focus-runtime.js).
 if(keyboard)for(const fn of listeners.keydown)fn({key:'Tab',target:{}});else for(const fn of listeners.pointerdown)fn({target:{}});
 for(const fn of listeners.focusin)fn({target:button});
 const fire=(name,event)=>{for(const fn of listeners[name]||[])fn(event)};
 return {raised,flag:tip?.dataset.beside,tip,button,fire,count:()=>raised,wait:ms=>{clock+=ms},flush:()=>{const due=[...timers.values()];timers.clear();for(const fn of due)fn()}};
}
// A toolbar button in the bottom row of the top bars: the tip opens below it, over the page.
const first=(...args)=>{const {raised,flag}=run(...args);return {raised,flag}};
assert.deepEqual(first('#browserChrome',rect(0,0,1200,96),rect(1100,4,32,32)),{raised:0,flag:undefined},'a tip that stays inside the bars leaves the page alone');
assert.deepEqual(first('#browserChrome',rect(0,0,1200,44),rect(1100,6,32,32)),{raised:1,flag:'1'},'a tip that opens below the bars is raised above the page');
// A button in a narrow side bar: the tip is wider than the bar.
assert.deepEqual(first('#quickSidebar',rect(1152,96,48,704),rect(1160,300,32,32)),{raised:1,flag:'1'},'a tip wider than a side bar is raised above the page');
// Focus that follows a press (a popup taking the focus as it opens) shows no tip at all.
assert.equal(run('#browserChrome',rect(0,0,1200,44),rect(1100,6,32,32),false).tip,null,'focus moved after a press shows no tip');
// Dialogs and popovers already sit above the page.
assert.deepEqual(first('',rect(0,0,0,0),rect(500,300,32,32)),{raised:0,flag:undefined},'other tips change nothing');
// Sweeping to the next icon keeps the shell raised (every raise or lower reorders the native views: the shake).
const sweep=run('#browserChrome',rect(0,0,1200,44),rect(1100,6,32,32));
sweep.wait(1000);sweep.fire('pointerout',{target:sweep.button,relatedTarget:{}});sweep.fire('pointerover',{target:sweep.button});sweep.flush();
assert.deepEqual([sweep.count(),sweep.tip.hidden,sweep.tip.dataset.beside],[1,false,'1'],'the next tip reuses the raised shell');
sweep.fire('pointerout',{target:sweep.button,relatedTarget:{}});sweep.flush();
assert.deepEqual([sweep.count(),sweep.tip.hidden,sweep.tip.dataset.beside],[2,true,undefined],'after leaving, the shell goes down once');
// The leave Windows sends just after a raise, with the pointer resting, does not close the tip.
const rest=run('#browserChrome',rect(0,0,1200,44),rect(1100,6,32,32));
rest.fire('pointerout',{target:rest.button,relatedTarget:null});rest.flush();
assert.deepEqual([rest.count(),rest.tip.hidden],[1,false],'a leave toward nothing right after the raise is ignored');
console.log('PASS tips over the page: a tip leaving the top or side bars raises the shell; others do not.');
