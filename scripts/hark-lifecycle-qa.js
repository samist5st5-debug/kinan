'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createServiceManager}=require('../electron/service-lifecycle.js'),{registerHarkWindow}=require('../electron/service-registry.js');
const deadline=setTimeout(()=>{console.error('FAIL Hark lifecycle deadline');process.exit(1)},10000),tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 const manager=createServiceManager(),tracked=new Set();let sequence=0,failClose=false;
 class Contents extends EventEmitter{
  constructor(delay=0){super();this.id=++sequence;this.delay=delay;this.dead=false;this.stopCount=0;this.closeCount=0}
  isDestroyed(){return this.dead}stop(){this.stopCount++}destroy(){if(this.dead)return;this.dead=true;this.emit('destroyed')}
  close(options){this.closeCount++;assert.equal(options.waitForBeforeUnload,false);if(failClose)return;if(this.delay)setTimeout(()=>this.destroy(),this.delay);else this.destroy()}
 }
 const make=(windowId)=>{
  let card=null,creates=0,service;const cookies={session:'retained'};
  const options={createCard:()=>{creates++;card={open:false,frame:{webContents:new Contents()},view:{webContents:new Contents()}};for(const view of [card.frame,card.view])own(view.webContents)},getCard:()=>card,setCard:value=>card=value,closePopup(){},closeTimeoutMs:50};
  function own(wc){const resources=service.ownContents(wc);tracked.add(wc);resources.own(()=>tracked.delete(wc));resources.on(wc,'before-input-event',()=>{});return resources}
  const value=registerHarkWindow(manager,windowId,options);service=value.service;
  return{...value,own,cookies,get card(){return card},get creates(){return creates}};
 };
 const one=make(1),two=make(2);assert.throws(()=>registerHarkWindow(manager,0,{}),/invalid-window/);
 await Promise.all([manager.start(one.id),manager.start(one.id),manager.start(two.id)]);assert.equal(one.creates,1);assert.equal(two.creates,1);assert.equal(tracked.size,4);
 one.card.open=false;assert.equal(manager.getState(one.id).state,'ready');assert.equal(one.service.diagnostics().contents,2);assert.equal(one.cookies.session,'retained');
 const old=one.card.view.webContents,oauth=new Contents(20);one.own(oauth);assert.equal(one.service.ownContents(oauth),one.service.ownContents(oauth));assert.equal(oauth.listenerCount('before-input-event'),1);
 const stopping=manager.stop(one.id);assert.equal(one.service.diagnostics().active,false);await tick();assert.equal(manager.getState(one.id).state,'stopping');assert(!oauth.isDestroyed());assert.equal(oauth.listenerCount('before-input-event'),0);assert.equal(one.card,null);
 await stopping;assert(oauth.isDestroyed());assert(old.isDestroyed());assert.equal(one.service.diagnostics().contents,0);assert.equal(tracked.size,2);assert.equal(two.service.diagnostics().contents,2);assert.equal(one.cookies.session,'retained');
 await manager.start(one.id);assert.equal(one.creates,2);assert.notEqual(one.card.view.webContents.id,old.id);assert.equal((await manager.reset(one.id)).error,'unsupported');assert.equal((await manager.updateSettings(one.id,{enabled:false})).error,'unsupported');
 failClose=true;const held=one.card.view.webContents;assert.equal((await manager.stop(one.id)).ok,false);assert.equal(manager.getState(one.id).state,'failed');assert(!held.isDestroyed());assert.equal((await manager.start(one.id)).error,'cleanup-required');assert.equal(one.creates,2);
 failClose=false;assert.equal((await manager.stop(one.id)).ok,true);assert(held.isDestroyed());await manager.start(one.id);assert.equal(one.creates,3);
 await manager.disposeWindow(1);assert.throws(()=>manager.getState(one.id),/unknown-service/);assert.equal(one.service.diagnostics().contents,0);assert.equal(manager.getState(two.id).state,'ready');
 let primaryService,cardThree;
 const primary=registerHarkWindow(manager,3,{createCard:()=>{const wc=new Contents();cardThree={view:{webContents:wc}};primaryService.ownContents(wc,{primary:true})},getCard:()=>cardThree,setCard:next=>cardThree=next,closePopup(){},onPrimaryContentsDestroyed:()=>{void manager.stop(primary.id)}});primaryService=primary.service;
 await manager.start(primary.id);const lost=cardThree.view.webContents;lost.destroy();await tick();assert.equal(cardThree,null);assert.equal(primaryService.diagnostics().contents,0);assert.equal(manager.getState(primary.id).state,'stopped');
 await manager.disposeAll();assert.equal(tracked.size,0);assert.equal(two.service.diagnostics().contents,0);
 console.log('PASS Hark lifecycle: one card/window, idempotent hooks, hide versus stop, immediate cancellation, awaited native destruction, cleanup failure restart barrier, scoped disposal and retained cookies.');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>clearTimeout(deadline));
