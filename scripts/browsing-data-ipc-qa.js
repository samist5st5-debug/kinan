'use strict';
// Behaviour of the browsing data IPC module on its own (moved out of main.js): the privacy summary, clearing history/cache/
// cookies, and clearing by time range (only what the range allows), with private windows refused and every window told.
const assert=require('node:assert/strict');
const {registerBrowsingDataIpc}=require('../electron/browsing-data-ipc.js');
(async()=>{
 let writable=true,save=async()=>true;
 const channels={},events=[];const now=Date.now(),hour=3600000;
 let store={history:[{url:'old',at:now-48*hour},{url:'new',at:now-1000}],downloads:[{id:1,at:now-48*hour},{id:2,at:now-1000}],sitePermissions:{},sitePermissionTimes:{},language:'ar'};
 registerBrowsingDataIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,clearCacheFor:async()=>{events.push('cache')},clearCookiesFor:async()=>{events.push('cookies')},
  storeWriter:{update:({apply})=>{apply(store);events.push('write');return{ok:true}}},notify:()=>events.push('notify'),canWrite:()=>writable,persist:()=>{events.push('persist');return save()},profiles:new Map([[1,{}],[2,{}]])});
 assert.deepEqual(Object.keys(channels).sort(),['clear-browsing-data','clear-on-exit-get','clear-on-exit-set','privacy-summary'],'only the channels with a UI caller (clear-history/cache/cookies are covered by clear-browsing-data)');
 const win=(private_=false)=>({private:private_,networkSession:{cookies:{get:async()=>[1,2,3]},getStoragePath:()=>'/data'}});
 assert.deepEqual(await channels['privacy-summary'](win(true)),{private:true,history:0,cookies:0,storagePath:''});
 assert.deepEqual(await channels['privacy-summary'](win()),{history:2,downloads:2,cookies:3,storagePath:'/data'});
 assert.deepEqual(await channels['clear-browsing-data'](win(true),{range:'all',types:['history']}),{ok:false,error:'private'});
 assert.deepEqual(await channels['clear-browsing-data'](win(),{range:'nonsense',types:['history']}),{ok:false,error:'nothing'});assert.deepEqual(await channels['clear-browsing-data'](win(),{range:'day',types:['bogus']}),{ok:false,error:'nothing'});
 events.length=0;const day=await channels['clear-browsing-data'](win(),{range:'day',types:['history','cookies','cache']});assert.equal(day.ok,true);assert.deepEqual(day.cleared,['history']);assert.deepEqual(day.skipped.sort(),['cache','cookies']);
 assert.deepEqual(store.history.map(h=>h.url),['old'],'only the last day of history goes');assert(!events.includes('cookies')&&!events.includes('cache'),'cookies and cache need "all time"');assert(events.filter(e=>e==='notify').length===2);
 events.length=0;const all=await channels['clear-browsing-data'](win(),{range:'all',types:['history','downloads','cookies','cache']});assert.equal(all.ok,true);assert.deepEqual(store.history,[]);assert.deepEqual(store.downloads,[]);assert(events.includes('cookies')&&events.includes('cache'));
 // Clear on exit: the choice is saved as the five known flags, a private window can neither read nor change it, and the last 15 minutes is a range of its own.
 assert.deepEqual(await channels['clear-on-exit-get'](win()),{history:false,downloads:false,cookies:false,cache:false,permissions:false});
 assert.deepEqual((await channels['clear-on-exit-set'](win(),{history:true,cookies:true,bogus:true})).settings,{history:true,downloads:false,cookies:true,cache:false,permissions:false});
 assert.deepEqual(store.clearOnExit,{history:true,downloads:false,cookies:true,cache:false,permissions:false});
 assert.equal((await channels['clear-on-exit-set'](win(true),{history:true})).ok,false);
 store.history=[{url:'a',at:Date.now()-20*60000},{url:'b',at:Date.now()-60000}];
 await channels['clear-browsing-data'](win(),{range:'quarter',types:['history']});assert.deepEqual(store.history.map(h=>h.url),['a'],'15 minutes clears only the last quarter hour');
 // Both history lists count toward the current range. Only All time includes undated items.
 const rows=[{at:now-1000},{at:now-2*hour},{at:now-48*hour},{}];
 store.history=rows;store.floatingHistory=rows.slice(0,2);store.downloads=rows;
 for(const [range,history,downloads] of [['hour',2,1],['day',4,2],['all',6,4]]){
  assert.deepEqual(await channels['privacy-summary'](win(),range),{history,downloads});
 }
 assert.equal(store.history.length,4,'previews do not clear data');
 const clear=types=>channels['clear-browsing-data'](win(),{range:'all',types});
 store.history=[{at:now}];store.floatingHistory=[{at:now}];
 writable=false;events.length=0;
 const blocked=await clear(['history']);
 assert.equal(blocked.ok,false);assert.deepEqual(blocked.skipped,['history']);
 assert.equal(store.history.length+store.floatingHistory.length,2);assert.deepEqual(events,[]);
 writable=true;
 let finish;save=()=>new Promise(resolve=>{finish=resolve});
 let answered=false;
 const request=clear(['history','cache']).then(reply=>{answered=true;return reply});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(answered,false);
 finish(false);
 const partial=await request;
 assert.equal(partial.ok,false);assert.deepEqual(partial.pending,['history']);assert.deepEqual(partial.cleared,['cache']);
 save=async()=>{throw Error('synthetic failure')};
 assert.deepEqual((await clear(['history'])).cleared,[]);
 save=async()=>true;assert.deepEqual((await clear(['history'])).cleared,['history']);
 console.log('PASS browsing data IPC module: summary, range clearing limited to what the range allows, cookies and cache only for all time, private windows refused, every window told.');
})().catch(error=>{console.error(error);process.exitCode=1});
