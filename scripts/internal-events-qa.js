'use strict';
// Internal events (electron/internal-events.js): fixed names, synchronous, fired by the store writer only after a
// successful save, each listener disposable, one listener can't break the others; services report state changes;
// Hark and the windows each subscribe once (not per window). Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {EVENTS,createInternalEvents}=require('../electron/internal-events.js');
const {createStoreWriter}=require('../electron/store-writer.js');
const {createServiceManager}=require('../electron/service-lifecycle.js');
assert.deepEqual([...EVENTS],['theme.changed','language.changed','store.replaced','service.state-changed']);
const warned=[],ev=createInternalEvents({warn:(...a)=>warned.push(a.join(' '))}),seen=[];
assert.throws(()=>ev.on('theme.change',()=>{}),/unknown internal event/,'a misspelled event is refused');
assert.throws(()=>ev.emit('settings.changed'),/unknown internal event/);
const offTheme=ev.on('theme.changed',e=>seen.push(e));
ev.on('theme.changed',()=>{throw Error('boom')});
const offLate=ev.on('theme.changed',e=>seen.push('late:'+e.source));
ev.emit('theme.changed',{source:'t',changedKeys:['uiPreferences']});
assert.equal(seen.length,2,'synchronous, and a failing listener does not stop the next one');
assert.deepEqual({...seen[0]},{source:'t',changedKeys:['uiPreferences'],windowScope:'all',name:'theme.changed'},'payload {source,changedKeys,windowScope}');
assert(Object.isFrozen(seen[0])&&warned.length===1,'payload frozen, failure logged');
offTheme();offLate();offLate();assert.equal(ev.count('theme.changed'),1,'dispose removes exactly its listener, twice is harmless');
// The writer fires after a successful save, never on failure, unchanged or deferred changes.
let store={language:'ar',uiPreferences:{theme:'soft'},other:1},disk=true;const fired=[];
const ev2=createInternalEvents(),w=createStoreWriter({getStore:()=>store,persist:()=>disk,events:ev2});
for(const name of EVENTS)ev2.on(name,e=>fired.push(name+':'+e.source+':'+e.changedKeys.join()+':'+store.language));
const order=[];w.update({apply:s=>{s.language='en'},notify:()=>order.push('notify'),source:'set-language'});
assert.deepEqual(fired,['language.changed:set-language:language:en'],'a saved language fires language.changed after the save, with the saved value in place');
fired.length=0;w.update({apply:s=>{s.uiPreferences={theme:'midnight'};s.language='ar'},source:'x'});
assert.deepEqual(fired,['theme.changed:x:uiPreferences,language:ar','language.changed:x:uiPreferences,language:ar'],'one save, each event once, fixed order');
fired.length=0;w.update({apply:s=>{s.other=2},source:'x'});assert.deepEqual(fired,[],'other keys fire nothing');
disk=false;w.update({apply:s=>{s.language='en'},source:'x'});assert.deepEqual(fired,[],'a failed save fires nothing');assert.equal(store.language,'ar');disk=true;
w.update({apply:s=>{s.language='ar'},source:'x'});assert.deepEqual(fired,[],'an unchanged value fires nothing');
w.update({apply:s=>{s.language='en'},soon:true,source:'x'});assert.deepEqual(fired,[],'a deferred change fires nothing');
// Services report each real state change once.
(async()=>{
 const states=[],m=createServiceManager({onStateChange:e=>states.push(e.id+':'+e.previous+'>'+e.state+':'+e.windowId)});
 m.register({id:'s.one',scope:'window',windowId:7},{start:async()=>{},stop:async()=>{}});
 assert.deepEqual(states,[],'registering is not a change');
 await m.start('s.one');await m.start('s.one');await m.stop('s.one');
 assert.deepEqual(states,['s.one:stopped>starting:7','s.one:starting>ready:7','s.one:ready>stopping:7','s.one:stopping>stopped:7']);
 // Subscribers: one listener per event, registered at controller creation, disposed at quit; no channel sends Hark repaints itself.
 const dir=path.join(__dirname,'..','electron'),src=require('./electron-files.js').electronFiles().map(f=>[path.basename(f),fs.readFileSync(path.join(dir,f),'utf8')]);
 const subs=src.flatMap(([f,s])=>[...s.matchAll(/events\.on\('([\w.-]+)'/g)].map(m=>f+':'+m[1])).sort();
 assert.deepEqual(subs,['floating-browser-feature.js:language.changed','floating-browser-feature.js:service.state-changed','hark-controller.js:language.changed','hark-controller.js:theme.changed','page-actions.js:theme.changed','window-controller.js:language.changed','window-controller.js:theme.changed']); // theme.changed: window backgrounds (Windows feedback bugs 9, 10, 12)
 for(const [f,s] of src)if(!['hark-controller.js','hark-card-preload.js'].includes(f))assert(!/kinan:hark-card-(theme|lang)/.test(s),f+' leaves Hark repaints to its listener');
 const main=src.find(([f])=>f==='main.js')[1];
 assert(main.includes('disposeHarkEvents();disposeWindowEvents();'),'listeners are disposed when quitting');
 assert(main.includes('createStoreWriter({getStore:()=>store,persist,persistSoon,events:internalEvents})'));
 console.log('PASS internal events: 4 fixed events, synchronous, frozen payload, disposable listeners, failures isolated; fired only after a successful save; service state changes; one Hark and one window subscriber.');
})().catch(error=>{console.error(error);process.exit(1)});
