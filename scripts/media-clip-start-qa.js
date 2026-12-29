'use strict';
// Evaluate exact production isolated-world PREPARE/START/PULL/ABORT scripts plus real main recorder
// using a synthetic video clock, synthetic recorder/event fixtures, and a disposable filesystem.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const {createClipRecorder}=require('../electron/capture/media-clip-recorder.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
async function fixture(opts,fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clip-start-fixture-')),file=path.join(dir,'test.mp4'),events=new EventEmitter();
 const playing=defer(),playEntered=defer(),pendingTimers=new Set(),tracks=[],recorders=[],frames=new Map();let frameId=0,clock=0,playCalls=0,started=false;
 const v={
  paused:true,loop:true,playbackRate:1.5,currentTime:0,seeking:false,readyState:4,duration:20,videoWidth:640,videoHeight:360,
  addEventListener(name,fn,options){if(options?.once)events.once(name,fn);else events.on(name,fn)},
  removeEventListener(name,fn){events.off(name,fn)},
  querySelectorAll(){return []},getBoundingClientRect(){return{width:640,height:360}},
  pause(){const changed=!this.paused;this.paused=true;if(changed)events.emit('pause')},
  play(){playCalls++;this.paused=false;events.emit('playing');playEntered.resolve();
   if(opts.pending&&playCalls===1)return playing.promise;
   if(opts.reject&&playCalls===1)return Promise.reject(Error('synthetic play rejection'));
   return Promise.resolve()
  },
  captureStream(){if(opts.captureFail&&tracks.length)throw Error('synthetic capture unsupported');
   const track={stopped:false,stop(){this.stopped=true}};tracks.push(track);return{getAudioTracks(){return[]},getTracks(){return[track]}}
  },
  requestVideoFrameCallback(fn){frames.set(++frameId,fn);return frameId},
  cancelVideoFrameCallback(id){frames.delete(id)}
 };
 if(opts.seekFail||opts.seekPending){
  Object.defineProperty(v,'currentTime',{get:()=>0,set(){v.seeking=true},configurable:true});
 }
 class Recorder{
  static isTypeSupported(){return true}
  constructor(){if(opts.constructFail)throw Error('synthetic recorder unsupported');this.state='inactive';this.calls=[];recorders.push(this)}
  start(){this.calls.push('start');if(opts.startFail)throw Error('synthetic start error');this.state='recording'}
  pause(){assert.equal(this.state,'recording');this.calls.push('pause');this.state='paused'}
  resume(){assert.equal(this.state,'paused');this.calls.push('resume');this.state='recording'}
  stop(){this.calls.push('stop');if(this.state==='inactive'||opts.stopFail)throw Error('synthetic stop error');
   this.state='inactive';this.ondataavailable?.({data:new Blob(['synthetic clip bytes'])});this.onstop?.()}
 }
 const timer=(fn,ms)=>{const id=setTimeout(()=>{pendingTimers.delete(id);fn()},ms===20000&&opts.seekFail?30:ms);pendingTimers.add(id);return id};
 const clear=id=>{pendingTimers.delete(id);clearTimeout(id)};
 const interval=(fn,ms)=>{const id=setInterval(fn,ms);pendingTimers.add(id);return id};
 const stopInterval=id=>{pendingTimers.delete(id);clearInterval(id)};
 const window={},context=vm.createContext({document:{querySelectorAll:()=>[v]},window,Date:{now:()=>clock},
  MediaRecorder:Recorder,Blob,btoa,setTimeout:timer,clearTimeout:clear,setInterval:interval,clearInterval:stopInterval});
 const wc={isDestroyed:()=>false,getTitle:()=> 'Fixture',executeJavaScriptInIsolatedWorld(_world,[{code}]){return Promise.resolve().then(()=>vm.runInContext(code,context))}};
 const p={win:{isDestroyed:()=>false,webContents:{send(){}}}};
 const api=createClipRecorder({dialog:{showSaveDialog:async()=>({filePath:file})},app:{getPath:()=>dir}});
 const record=()=>{started=true;return api.record(p,wc,{start:opts.seekFail||opts.seekPending?1:0,end:opts.seekFail||opts.seekPending?2:1})};
 const advance=(time,advanceMs=0)=>{if(!opts.seekFail&&!opts.seekPending)v.currentTime=time;clock+=advanceMs;const batch=[...frames.values()];frames.clear();for(const fn of batch)fn(0,{mediaTime:time});events.emit('timeupdate')};
 try{await fn({v,recorders,tracks,events,file,dir,p,api,record,playing,playEntered,advance,window,get playCalls(){return playCalls}})}
 finally{
  playing.resolve();for(const id of pendingTimers){clearTimeout(id);clearInterval(id)}pendingTimers.clear();
  // Every test should await the actual recording before disposal, including old-baseline hangs.
  if(started)assert.equal(api.busy(p),false,'fixture recording must settle before disposal');
  fs.rmSync(dir,{recursive:true,force:true})
 }
}
async function deadline(p,ms=1700){return Promise.race([p,wait(ms).then(()=>null)])}
function noFile(f){assert.deepEqual(fs.readdirSync(f.dir),[]);assert.equal(f.api.busy(f.p),false)}
(async()=>{
 if(process.argv.includes('--baseline')){
  await fixture({pending:true},async f=>{
   const run=f.record();await f.playEntered.promise;f.advance(0,46000);
   f.api.cancel(f.p);
   const observed=await deadline(run,1000);
   assert.equal(observed,null,'unpatched main stays blocked in START even after cancel and 46 synthetic seconds');
   f.playing.resolve();
   assert.deepEqual(await run,{ok:false,error:'canceled'});noFile(f);
   console.log('REPRODUCED baseline START never yields during pending play: no stall timeout or cancellation until play resolves');
  });
  return;
 }
 await fixture({pending:true},async f=>{
  const run=f.record();await f.playEntered.promise;f.advance(0,46000);
  const result=await deadline(run);if(result===null){f.playing.resolve();f.api.cancel(f.p);await run}
  assert.deepEqual(result,{ok:false,error:'mediaClipStalled'});noFile(f);assert(f.tracks.every(t=>t.stopped));
  assert.equal(f.v.loop,true);assert.equal(f.v.playbackRate,1.5);assert.equal(f.events.eventNames().length,0);
  console.log('PASS pending play is monitored by main stall timeout and fully cleaned');
 });
 await fixture({pending:true},async f=>{
  const run=f.record();await f.playEntered.promise;assert(f.api.cancel(f.p));
  const result=await deadline(run);if(result===null){f.playing.resolve();await run}
  assert.deepEqual(result,{ok:false,error:'canceled'});noFile(f);assert(f.tracks.every(t=>t.stopped));
  f.playing.resolve();await wait(30);assert.equal(f.recorders[0].calls.filter(c=>c==='start').length,0);assert.equal(f.v.loop,true);
  console.log('PASS cancellation before first playback advancement; late play resolution cannot start recording');
 });
 await fixture({seekPending:true},async f=>{
  const run=f.record();await wait(100);assert(f.window.__kinanClip?.state==='starting');assert(f.api.cancel(f.p));
  const result=await deadline(run);assert.deepEqual(result,{ok:false,error:'canceled'});noFile(f);
  assert(f.tracks.every(t=>t.stopped));assert.equal(f.v.loop,true);assert.equal(f.v.playbackRate,1.5);
  assert.equal(f.events.eventNames().length,0);f.events.emit('seeked');await wait(30);assert.equal(f.playCalls,0);
  console.log('PASS cancellation during the existing bounded seek; late seek event cannot start playback');
 });
 await fixture({},async f=>{
  const run=f.record();await f.playEntered.promise;await wait(20);
  assert.equal(f.recorders[0].state,'inactive','must not encode a held first frame');
  f.advance(.001);await wait(20);assert.equal(f.recorders[0].state,'inactive');
  f.advance(.01);await wait(30);assert.equal(f.recorders[0].state,'recording');
  f.advance(.3);f.events.emit('waiting');assert.equal(f.recorders[0].state,'paused');
  f.events.emit('playing');assert.equal(f.recorders[0].state,'recording');
  f.v.pause();assert.equal(f.recorders[0].state,'paused');await wait(340);assert(f.playCalls>=2);assert.equal(f.recorders[0].state,'recording');
  f.advance(1);const result=await deadline(run);assert.equal(result?.ok,true);assert.equal(result.duration,1);
  assert.equal(fs.readFileSync(f.file,'utf8'),'synthetic clip bytes');assert.equal(f.v.loop,true);assert.equal(f.v.playbackRate,1.5);
  assert(f.tracks.every(t=>t.stopped));assert.equal(f.recorders[0].calls.filter(c=>c==='start').length,1);
  console.log('PASS no held frame, first advance starts once; waiting/playing/pause retry; exact end and saved synthetic bytes');
 });
 for(const mode of ['reject','captureFail','constructFail','seekFail','startFail']){
  await fixture({[mode]:true},async f=>{
   const run=f.record();if(mode==='startFail'){await f.playEntered.promise;f.advance(.01)}
   const result=await deadline(run);if(result===null){f.playing.resolve();f.api.cancel(f.p);await run}
   assert.equal(result?.ok,false,mode);noFile(f);assert(f.tracks.every(t=>t.stopped),mode);assert.equal(f.v.loop,true,mode);assert.equal(f.v.playbackRate,1.5,mode);
   assert.equal(f.events.eventNames().length,0,mode);
  });
 }
 console.log('PASS rejected playback, early seek/capture/constructor/recorder start failures restore player and clean tracks/listeners');
 for(const mode of ['recorderError','stopFail'])await fixture({[mode]:true},async f=>{
  const run=f.record();await f.playEntered.promise;f.advance(.01);await wait(30);assert.equal(f.recorders[0].state,'recording');
  f.recorders[0].ondataavailable({data:new Blob(['already produced data'])});f.advance(.3);await wait(450);
  if(mode==='recorderError')f.recorders[0].onerror();else f.advance(1);
  const result=await deadline(run);if(result===null){f.api.cancel(f.p);await run}
  assert.equal(result?.ok,false,mode);noFile(f);assert(f.tracks.every(t=>t.stopped),mode);assert.equal(f.v.loop,true,mode);
 });
 console.log('PASS recorder error or stop failure cannot publish partial bytes as success');
})().catch(error=>{console.error(error);process.exitCode=1});
