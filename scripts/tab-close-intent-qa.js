'use strict';
// Tab close pointer intent (ui/app-toolbar.js KINAN_CLOSE_GUARD, fix/tab-close-pointer-intent): a pointer click on a × closes
// only when the press and the release both land on the same ×. The strip re-renders its tiles on state pushes (a title or
// favicon change while a page loads), which replaces the × element between press and release; the close must still go
// through, so the press is matched by the ×'s own id (data-close / data-close-member), not by element identity
// (windows-feedback follow-up, audit 2026-12-06). Run: node scripts/tab-close-intent-qa.js
const vm=require('node:vm'),assert=require('node:assert/strict');
const src=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n');
const start=src.indexOf('const CLOSE_GUARD_MS=400;'),end=src.indexOf('\n  }};',start);
assert(start>=0&&end>start,'the close guard block is found in ui/app-toolbar.js');
const block=src.slice(start,end+5);
function make(){
  const listeners={};let atPoint=null;
  const node=(attrs)=>({dataset:attrs,closest(){return this}});
  const window={addEventListener:(type,fn)=>{(listeners[type]=listeners[type]||[]).push(fn)}};
  const document={elementFromPoint:()=>atPoint};
  let now=1e6;
  const ctx={window,document,performance:{now:()=>now},console};
  vm.runInNewContext(block+'\nthis.guard=window.KINAN_CLOSE_GUARD;',ctx);
  const fire=(type,e)=>{for(const fn of listeners[type]||[])fn(e)};
  return{guard:ctx.guard,node,fire,advance:ms=>{now+=ms},setAt:n=>{atPoint=n}};
}
const click=(target)=>({isTrusted:true,detail:1,target,pointerId:1});
// 1. Same element: closes (unchanged).
{const t=make(),a=t.node({close:'5'});t.fire('pointerdown',{isPrimary:true,button:0,target:a,pointerId:1});t.setAt(a);
 t.fire('pointerup',{button:0,pointerId:1,clientX:1,clientY:1});assert.equal(t.guard.blocks(click(a)),false,'press and release on one × closes');}
// 2. The strip re-rendered between press and release: a new × element for the same tab closes.
{const t=make(),a=t.node({close:'5'}),b=t.node({close:'5'});t.fire('pointerdown',{isPrimary:true,button:0,target:a,pointerId:1});t.setAt(b);
 t.fire('pointerup',{button:0,pointerId:1,clientX:1,clientY:1});assert.equal(t.guard.blocks(click(b)),false,'a × re-drawn between press and release (same tab id) still closes');}
// 3. Released over another tab's ×: blocked.
{const t=make(),a=t.node({close:'5'}),c=t.node({close:'6'});t.fire('pointerdown',{isPrimary:true,button:0,target:a,pointerId:1});t.setAt(c);
 t.fire('pointerup',{button:0,pointerId:1,clientX:1,clientY:1});assert.equal(t.guard.blocks(click(c)),true,'a press on one × released on another does not close');}
// 4. Account member × uses its own id.
{const t=make(),a=t.node({closeMember:'9'}),b=t.node({closeMember:'9'}),c=t.node({close:'9'});t.fire('pointerdown',{isPrimary:true,button:0,target:a,pointerId:1});t.setAt(b);
 t.fire('pointerup',{button:0,pointerId:1,clientX:1,clientY:1});assert.equal(t.guard.blocks(click(b)),false,'a re-drawn account × closes');
 t.fire('pointerdown',{isPrimary:true,button:0,target:a,pointerId:1});t.setAt(c);t.fire('pointerup',{button:0,pointerId:1,clientX:1,clientY:1});
 assert.equal(t.guard.blocks(click(c)),true,'an account × (member 9) and a tab × (tab 9) are different buttons');}
// 5. Keyboard and untrusted clicks always pass.
{const t=make(),a=t.node({close:'5'});assert.equal(t.guard.blocks({isTrusted:true,detail:0,target:a}),false,'keyboard');assert.equal(t.guard.blocks({isTrusted:false,detail:1,target:a}),false,'middle-click shortcut');}
// 6. A press begun while the button is guarded must not become a close by holding past the deadline.
for(const attrs of [{close:'5'},{closeMember:'9'}]){
 const t=make(),a=t.node(attrs);t.setAt(a);t.guard.arm();t.advance(399);
 const press=()=>t.fire('pointerdown',{isPrimary:true,button:0,target:a,pointerId:1});
 const release=()=>t.fire('pointerup',{button:0,pointerId:1,clientX:1,clientY:1});
 press();t.advance(40);release();
 assert.equal(t.guard.blocks(click(a)),true,'a press starting inside the 400ms guard stays blocked on release');
 press();release();
 assert.equal(t.guard.blocks(click(a)),false,'a fresh press after the deadline closes normally');
}
// Returning to the renderer without any pressed buttons recovers a release lost across view boundaries.
{
 const a=src.indexOf('let tabPointerDown='),b=src.indexOf('// #tabs is two parts',a);
 assert(a>=0&&b>a,'exercise the repaint hold logic from the actual toolbar');
 const events={},tabs={addEventListener(type,fn){events['tab:'+type]=fn}},window={addEventListener(type,fn){events[type]=fn}};
 let repaints=0;
 const ctx={window,$:()=>tabs,setTimeout:fn=>fn(),renderBrowser:()=>{repaints++}};
 vm.runInNewContext(src.slice(a,b)+'\nthis.held=()=>tabPointerDown;this.dirty=()=>{tabRepaintPending=true};',ctx);
 events['tab:pointerdown']({pointerId:1});ctx.dirty();
 events.pointermove?.({pointerId:1,buttons:1});assert.equal(ctx.held(),true,'never release during a drag');
 events.pointermove?.({pointerId:2,buttons:0});assert.equal(ctx.held(),true,'a different pointer does not release this hold');
 events.pointermove?.({pointerId:1,buttons:0});
 assert.equal(ctx.held(),false,'unpressed pointer can re-enter the renderer and clear the old hold');
 assert.equal(repaints,1,'paint the pending state once');
}
console.log('PASS tab close intent: same × by id (survives a re-render), another × refused, account × separate, keyboard and middle-click pass.');
