'use strict';
// The ad blocker as a managed service (fake engine, real service manager): it starts only when blocking is on, creates its
// engine once, remembers sessions made while blocking was off and gives them the engine when it is switched on, stops
// cleanly, keeps the saved choice when saving fails, and does not turn blocking on if it was stopped while loading.
const assert=require('node:assert/strict');
const {createServiceManager}=require('../electron/service-lifecycle.js');
const {registerAdBlock}=require('../electron/service-registry.js');
(async()=>{
 const makeWorld=(startEnabled=true,{slowInitialize=false}={})=>{
  const w={engines:[],saved:startEnabled,cookies:true,persistOK:true,release:null,attachedBy:new Map()};
  w.createEngine=()=>{const e={enabled:false,initialized:0,cookie:null,attached:new Set(),
   setEnabled(v){this.enabled=!!v},async initialize(){this.initialized++;if(slowInitialize)await new Promise(r=>w.release=r)},setCookieBlocking(v){this.cookie=v},attach(s){this.attached.add(s);return true}};w.engines.push(e);return e};
  const manager=createServiceManager();let engine=null;
  const service=registerAdBlock(manager,{createEngine:w.createEngine,getSettings:()=>({enabled:w.saved!==false}),saveSettings:patch=>{if(!w.persistOK)return false;w.saved=patch.enabled;return true},getCookieBlocking:()=>w.cookies,defaultSession:w.defaultSession={webRequest:{},name:'default'},onEngine:e=>{engine=e}});
  return{w,manager,service,engine:()=>engine};
 };
 const session=name=>({webRequest:{},name});
 // 1. Blocking on at start: one engine, enabled, cookie setting applied, default session attached; state ready.
 let t=makeWorld(true);let r=await t.manager.start('kinan.adblock');assert.equal(r.ok,true);assert.equal(t.manager.getState('kinan.adblock').state,'ready');
 assert.equal(t.w.engines.length,1);assert.equal(t.engine().enabled,true);assert.equal(t.engine().initialized,1);assert.equal(t.engine().cookie,true);assert(t.engine().attached.has(t.w.defaultSession));
 const later=session('private-1');assert.equal(t.service.attach(later),true,'a session made now is attached at once');assert(t.engine().attached.has(later));
 assert.equal(t.service.attach(null),false);assert.equal(t.service.attach({}),false,'something that is not a session is ignored');
 // 2. Turning it off stops blocking but keeps the engine; turning it on again reuses it.
 r=await t.manager.updateSettings('kinan.adblock',{enabled:false});assert.equal(r.ok,true);assert.equal(t.manager.getState('kinan.adblock').state,'stopped'.replace('stopped','disabled'));assert.equal(t.engine().enabled,false);assert.equal(t.w.saved,false);
 r=await t.manager.updateSettings('kinan.adblock',{enabled:true});assert.equal(r.ok,true);assert.equal(t.manager.getState('kinan.adblock').state,'ready');assert.equal(t.engine().enabled,true);assert.equal(t.w.engines.length,1,'the engine is created once');
 // 3. A bad request or a failed save changes nothing.
 for(const bad of [{enabled:'yes'},{},null,undefined])assert.equal((await t.manager.updateSettings('kinan.adblock',bad)).ok,false);
 t.w.persistOK=false;r=await t.manager.updateSettings('kinan.adblock',{enabled:false});assert.equal(r.ok,false,'a failed save is reported');assert.equal(t.manager.getState('kinan.adblock').state,'ready');assert.equal(t.engine().enabled,true,'and blocking stays on');t.w.persistOK=true;
 // 4. Blocking off at start: no engine, state disabled. Sessions made meanwhile get the engine when it is switched on.
 t=makeWorld(false);r=await t.manager.start('kinan.adblock');assert.equal(t.manager.getState('kinan.adblock').state,'disabled');assert.equal(t.w.engines.length,0,'no engine while blocking is off');assert.equal(t.engine(),null);
 const privateWindow=session('private-2'),account=session('account-1');assert.equal(t.service.attach(privateWindow),false);t.service.attach(account);assert.equal(t.w.engines.length,0);
 r=await t.manager.updateSettings('kinan.adblock',{enabled:true});assert.equal(r.ok,true);assert.equal(t.manager.getState('kinan.adblock').state,'ready');
 assert(t.engine().attached.has(privateWindow)&&t.engine().attached.has(account)&&t.engine().attached.has(t.w.defaultSession),'sessions made while it was off are protected once it is on');assert.equal(t.engine().enabled,true);
 // 5. Stopped while the lists are still loading: blocking is not left on and nothing is attached afterwards.
 t=makeWorld(true,{slowInitialize:true});const starting=t.manager.start('kinan.adblock');await new Promise(res=>setTimeout(res,20));
 const stopping=t.manager.stop('kinan.adblock');await new Promise(res=>setTimeout(res,20));t.w.release();await starting;await stopping;
 assert.equal(t.engine().enabled,false,'stopped means off');assert(t.engine().attached.has(t.w.defaultSession),'the listener went on at start (hark/startup: it holds early requests) and, blocking being off, lets everything through');assert.notEqual(t.manager.getState('kinan.adblock').state,'ready');
 // 6. Disposing the application turns blocking off.
 t=makeWorld(true);await t.manager.start('kinan.adblock');await t.manager.disposeAll();assert.equal(t.engine().enabled,false);assert.equal(t.manager.getState('kinan.adblock').disposed,true);
 // 7. Registration facts the rest of the app relies on.
 t=makeWorld(true);const info=t.manager.list().find(x=>x.id==='kinan.adblock');assert.equal(info.category,'network-system');assert.equal(info.scope,'app');assert.throws(()=>registerAdBlock(t.manager,{createEngine:()=>({}),getSettings:()=>({}),saveSettings:()=>true,getCookieBlocking:()=>false}),/duplicate-service/);
 console.log('PASS ad blocker service: one engine created only when blocking is on, sessions made while off protected on enable, off/on reuses the engine, failed save keeps blocking, stop during loading leaves it off, dispose turns it off.');
})().catch(error=>{console.error(error);process.exitCode=1});
