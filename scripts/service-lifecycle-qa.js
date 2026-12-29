'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createServiceManager,createResourceScope}=require('../electron/service-lifecycle.js');
const deadline=setTimeout(()=>{console.error('FAIL service lifecycle: deadline');process.exit(1)},10000);
(async()=>{
 const errors=[],manager=createServiceManager({onError:event=>errors.push(event)}),emitter=new EventEmitter();
 let settings={enabled:true,value:1},starts=0,stops=0,scope,save=true,failStop=false,failStart=false,release;
 const adapter={getSettings:()=>settings,start(context){starts++;scope=context.resources;scope.on(emitter,'tick',()=>{});if(failStart)throw Error('password=fixture-secret');if(release===true)return new Promise(resolve=>{release=resolve})},stop(){stops++;scope?.dispose();if(failStop)throw Error('cookie=fixture-secret')},cancel(){},updateSettings(patch){if(!save)return false;settings={...settings,...patch}},reset(){settings={enabled:true,value:1}},exportSettings:()=>({value:settings.value}),importSettings(data){if(typeof data?.value!=='number')return{ok:false,error:'invalid'};settings={...settings,value:data.value}}};
 const definition={id:'example',category:'addon',scope:'app',dependencies:[],conflicts:[]};
 manager.register(definition,adapter);assert.throws(()=>manager.register(definition,adapter),/duplicate/);
 assert.equal(manager.getState('example').state,'stopped');
 await Promise.all([manager.start('example'),manager.start('example')]);assert.equal(starts,1);assert.equal(emitter.listenerCount('tick'),1);
 const settingsCopy=manager.getSettings('example');settingsCopy.value=99;assert.equal(settings.value,1);
 save=false;assert.equal((await manager.updateSettings('example',{enabled:false})).ok,false);assert.equal(manager.getState('example').state,'ready');save=true;
 await manager.stop('example');await manager.stop('example');assert.equal(emitter.listenerCount('tick'),0);
 release=true;const starting=manager.start('example');await new Promise(resolve=>setImmediate(resolve));const stopping=manager.stop('example');assert.equal((await starting).ok,true);await stopping;assert.equal(emitter.listenerCount('tick'),0);release();release=null;
 await manager.start('example');assert.equal(emitter.listenerCount('tick'),1);
 await manager.updateSettings('example',{enabled:false});assert.equal(manager.getState('example').state,'disabled');assert.equal(emitter.listenerCount('tick'),0);
 await manager.updateSettings('example',{enabled:true,value:5});assert.equal(manager.getState('example').state,'ready');
 assert.deepEqual(manager.exportSettings('example'),{value:5});assert.equal((await manager.importSettings('example',{value:'bad'})).ok,false);
 await manager.importSettings('example',{value:6});await manager.reset('example');assert.equal(settings.value,1);
 failStop=true;assert.equal((await manager.stop('example')).ok,false);assert.equal(manager.getState('example').state,'failed');assert.equal((await manager.start('example')).error,'cleanup-required');
 failStop=false;await manager.stop('example');failStart=true;assert.equal((await manager.start('example')).ok,false);assert.equal(emitter.listenerCount('tick'),0);failStart=false;
 assert(!JSON.stringify(errors).includes('fixture-secret'));assert(errors.every(e=>Object.keys(e).sort().join(',')==='code,id,operation'));
 const resource=createResourceScope();let fired=0;resource.timeout(()=>fired++,1);resource.interval(()=>fired++,1);resource.dispose();resource.dispose();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(fired,0);assert(resource.signal.aborted);assert.equal(resource.size,0);
 // Generic ownership must be cleaned even if an adapter's stop fails first.
 let faultyScope;manager.register({...definition,id:'faulty'}, {getSettings:()=>({enabled:true}),start:({resources})=>{faultyScope=resources;resources.on(emitter,'faulty',()=>{})},stop:()=>{throw Error('fixture')}});
 await manager.start('faulty');assert.equal(emitter.listenerCount('faulty'),1);assert.equal((await manager.stop('faulty')).ok,false);assert(faultyScope.disposed);assert.equal(emitter.listenerCount('faulty'),0);
 // Window/tab-scoped records are disposed and removed without touching peers.
 const scoped=(id,scope,windowId,tabId)=>manager.register({...definition,id,scope,windowId,tabId},{getSettings:()=>({enabled:true}),start:({resources})=>resources.on(emitter,id,()=>{}),stop(){}});
 scoped('window-one','window',1);scoped('tab-one','tab',1,1);scoped('tab-two','tab',2,1);
 await manager.start('window-one');await manager.start('tab-one');await manager.start('tab-two');
 await manager.disposeTab(1,1);assert.throws(()=>manager.getState('tab-one'),/unknown/);assert.equal(emitter.listenerCount('tab-one'),0);assert.equal(manager.getState('window-one').state,'ready');
 await manager.disposeWindow(1);assert.throws(()=>manager.getState('window-one'),/unknown/);assert.equal(manager.getState('tab-two').state,'ready');await manager.disposeWindow(2);assert.equal(emitter.listenerCount('tab-two'),0);
 manager.register({...definition,id:'dependent',dependencies:['missing']},adapter);assert.equal((await manager.start('dependent')).error,'dependency-unavailable');
 await manager.disposeAll();assert.equal((await manager.start('example')).error,'disposed');assert.equal(emitter.listenerCount('tick'),0);assert(stops>0);
 console.log('PASS service lifecycle: fixed registration, serialized starts/stops, cancellation during start, persistence failure, reset/import, cleanup barrier, dependencies and redacted errors.');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>clearTimeout(deadline));
