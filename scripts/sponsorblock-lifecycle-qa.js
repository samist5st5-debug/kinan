'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createServiceManager}=require('../electron/service-lifecycle.js'),{registerSponsorBlock}=require('../electron/service-registry.js'),VIDEO=require('../electron/video-skip.js');
const deadline=setTimeout(()=>{console.error('FAIL SponsorBlock lifecycle: deadline');process.exit(1)},12000);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 const A='abcdefghijk',B='lmnopqrstuv',C='zyxwvutsrqp',channel='UC'+'b'.repeat(22),owners=new Map(),responses=[],transfers=[],states=new Map(),channels=new Map();
 let config=VIDEO.normalize(null),save=true;
 const manager=createServiceManager(),service=registerSponsorBlock(manager,{getSettings:()=>config,saveSettings:next=>{if(!save)return false;config=next;return true},states,channels,
  findOwner:wc=>owners.get(wc.id),publish:(wc,entry)=>responses.push({id:wc.id,...structuredClone(entry)}),
  fetcher:(url,options)=>new Promise(resolve=>transfers.push({url,signal:options.signal,resolve:body=>resolve(Response.json(body))}))});
 class Contents extends EventEmitter{constructor(id,windowId,video){super();this.id=id;this.video=video;this.dead=false;owners.set(id,{p:{win:{id:windowId}},tab:{id:1}})}getURL(){return'https://www.youtube.com/watch?v='+this.video}isDestroyed(){return this.dead}navigate(video){this.video=video;this.emit('did-navigate-in-page',{},this.getURL(),true)}destroy(){this.dead=true;this.emit('destroyed');owners.delete(this.id)}}
 const one=new Contents(1,1,A),two=new Contents(2,2,A);
 await manager.start('kinan.video-skip');assert.equal(service.diagnostics().active,true);
 const first=service.request(one,{videoId:A,requestToken:1}),second=service.request(two,{videoId:A,requestToken:1});await tick();assert.equal(transfers.length,1);assert(!transfers[0].url.includes(A));
 service.disposeTab(1,1);await first;assert(!transfers[0].signal.aborted);assert.equal(one.listenerCount('did-start-navigation'),0);
 transfers[0].resolve([{videoID:A,segments:[{segment:[1,2],category:'sponsor'}]}]);await second;assert.equal(states.get(2).status,'ready');assert(!responses.some(r=>r.id===1&&r.status==='ready'));
 two.navigate(B);const pending=service.request(two,{videoId:B,requestToken:2});await tick();assert.equal(transfers.length,2);
 await manager.updateSettings('kinan.video-skip',{enabled:false});await pending;assert(transfers[1].signal.aborted);assert.equal(two.listenerCount('did-navigate-in-page'),0);assert.deepEqual(service.diagnostics(),{active:false,generation:2,tabs:0,pending:0,timers:0});
 const before=responses.length;transfers[1].resolve([{videoID:B,segments:[{segment:[3,4],category:'sponsor'}]}]);await tick();assert.equal(responses.length,before);
 await service.request(two,{videoId:B,requestToken:3});assert.equal(transfers.length,2);
 await manager.updateSettings('kinan.video-skip',{enabled:true});const prefetch=service.request(two,{videoId:B});await tick();assert.equal(transfers.length,3);
 await service.request(two,{videoId:B,requestToken:4});assert.equal(transfers.length,3);assert(!transfers[2].signal.aborted);
 two.navigate(C);const current=service.request(two,{videoId:C,requestToken:5});await tick();assert(transfers[2].signal.aborted);transfers[2].resolve([{videoID:B,segments:[]}]);await prefetch;assert.equal(states.get(2).videoId,C);
 transfers[3].resolve([{videoID:C,segments:[{segment:[5,6],category:'sponsor'}]}]);await current;assert.equal(states.get(2).status,'ready');
 const three=new Contents(3,2,B),closing=service.request(three,{videoId:B,requestToken:1});await tick();three.destroy();await closing;assert(transfers[4].signal.aborted);assert(!states.has(3));assert.equal(three.eventNames().length,0);transfers[4].resolve([]);
 // Switching active UI ownership must not retarget an in-flight result.
 const four=new Contents(4,3,B),switching=service.request(four,{videoId:B,requestToken:1});await tick();owners.get(4).p.activeId=999;transfers[5].resolve([]);await switching;assert(responses.some(r=>r.id===4&&r.status==='empty'));
 config=VIDEO.normalize({...config,stats:{segments:3,seconds:10}});
 await manager.updateSettings('kinan.video-skip',{excludeChannel:channel,disableVideo:A,addLocal:{videoId:B,start:5,end:6,category:'sponsor'}});
 const saved=structuredClone(config);await manager.reset('kinan.video-skip');assert.deepEqual(config.localSegments,saved.localSegments);assert.deepEqual(config.excludedChannels,saved.excludedChannels);assert.deepEqual(config.disabledVideos,saved.disabledVideos);assert.deepEqual(config.stats,saved.stats);
 const exported=manager.exportSettings('kinan.video-skip');assert(!JSON.stringify(exported).includes(B));assert(!('enabled'in exported.settings));
 await manager.updateSettings('kinan.video-skip',{enabled:false});assert.equal((await manager.importSettings('kinan.video-skip',exported)).ok,true);assert.equal(config.enabled,false);assert.equal(manager.getState('kinan.video-skip').state,'disabled');
 assert.equal((await manager.importSettings('kinan.video-skip',{...exported,settings:{enabled:true}})).ok,false);
 save=false;assert.equal((await manager.updateSettings('kinan.video-skip',{enabled:true})).ok,false);assert.equal(config.enabled,false);save=true;
 await manager.disposeAll();assert.equal(service.diagnostics().tabs,0);assert.equal(service.diagnostics().pending,0);
 // A request timeout is a retriable error, distinct from deliberate cancellation.
 const timed=VIDEO.createClient(async()=>{throw Object.assign(Error('fixture timeout'),{name:'TimeoutError'})});await assert.rejects(timed.segments(A,VIDEO.normalize(null)),/sponsorblock-timeout/);
 console.log('PASS SponsorBlock lifecycle: shared consumers, disable/late replies, SPA change, tab/window ownership, close cleanup, prefetch adoption, non-destructive reset/import and timeout retry.');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>clearTimeout(deadline));
