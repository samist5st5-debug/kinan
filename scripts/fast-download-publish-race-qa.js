'use strict';
// Synthetic payload/requests + actual local filesystem operations with deterministic
// gates at publication. No network, browser or real download/profile data.
const assert=require('node:assert/strict'),fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os');
const {createFastDownload,TEMP_SUFFIX}=require('../electron/fast-download');
const {createFastItem}=require('../electron/fast-download/browser.js');
const {ioPath}=require('../electron/fast-download/windows.js');
const data=Buffer.from('a known synthetic byte range'.repeat(64));
const url='https://fixture.invalid/download.bin';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-publish-qa-'));
const deferred=()=>{let resolve;const pending=new Promise(r=>resolve=r);return{pending,resolve}};
const opts=(dest,{ranged=false,...extra}={})=>({
 url,dest,connections:3,sizePerConnection:256,minSegmentBytes:64,stealMinBytes:64,retries:0,
 progressIntervalMs:50,
 request:(_url,{headers})=>{
  const match=/^bytes=(\d+)-(\d+)$/.exec(headers.Range||'');
  const start=ranged&&match?+match[1]:0,end=ranged&&match?+match[2]:data.length-1;
  const bytes=data.subarray(start,end+1);
  const response={status:ranged&&match?206:200,headers:{'content-length':String(bytes.length),etag:'"fixture"'},
   stream:[bytes],close(){}};
  if(response.status===206)response.headers['content-range']='bytes '+start+'-'+end+'/'+data.length;
  return{promise:Promise.resolve(response),abort(){}};
 },...extra,
});
function gateMethod(method,predicate,action){
 const real=fsp[method],enter=deferred(),release=deferred();let visited=0;
 fsp[method]=async function(...args){
  if(predicate(args)&&visited++===0){enter.resolve();await release.pending}
  return action?action(real,args):real.call(this,...args)
 };
 return{entered:enter.pending,release:release.resolve,restore:()=>{fsp[method]=real;release.resolve()},visited:()=>visited};
}
const within=(promise,ms=3000)=>new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('publication gate did not settle')),ms);Promise.resolve(promise).then(v=>{clearTimeout(t);resolve(v)},e=>{clearTimeout(t);reject(e)})});
const cases=[];
const test=(name,run)=>cases.push([name,run]);
test('cancel before filesystem publication still succeeds and removes only owned temporary',async()=>{
 const dest=path.join(dir,'before.bin'),entered=deferred(),release=deferred();
 const job=createFastDownload(opts(dest,{beforeRename:async()=>{entered.resolve();await release.pending}}));
 const run=job.start().catch(e=>e);
 try{
  await within(entered.pending);const cancel=job.cancel();release.resolve();await within(run);assert.equal(await within(cancel),true);
  assert.equal(job.phase,'cancelled');assert(!fs.existsSync(dest));assert(!fs.existsSync(dest+TEMP_SUFFIX));
 }finally{release.resolve();await run}
});
for(const ranged of [false,true])test('cancel during in-flight '+(ranged?'ranged':'single')+' link cannot report cancellation before completed publication',async()=>{
 const dest=path.join(dir,'link-'+ranged+'.bin');
 const gate=gateMethod('link',a=>a[1]===ioPath(dest));
 const phases=[],job=createFastDownload(opts(dest,{ranged,onProgress:s=>phases.push(s.phase)}));
 const run=job.start().catch(e=>e);
 try{
  await within(gate.entered);const cancel=job.cancel();gate.release();await within(run);
  assert.equal(await within(cancel),false);assert.equal(job.phase,'done');
  assert.deepEqual(fs.readFileSync(dest),data);assert(!fs.existsSync(dest+TEMP_SUFFIX));assert(!phases.includes('cancelled'),phases);
 }finally{gate.restore();await run}
});
test('pause during explicit overwrite rename cannot claim paused for a file already being published',async()=>{
 const dest=path.join(dir,'rename.bin');fs.writeFileSync(dest,'user chose overwrite');
 const gate=gateMethod('rename',a=>a[1]===ioPath(dest));
 const phases=[],job=createFastDownload(opts(dest,{overwrite:true,onProgress:s=>phases.push(s.phase)}));
 const run=job.start().catch(e=>e);
 try{
  await within(gate.entered);const accepted=job.pause();gate.release();await within(run);
  assert.equal(accepted,false);assert.equal(job.phase,'done');assert(!phases.includes('paused'));assert.deepEqual(fs.readFileSync(dest),data);
 }finally{gate.restore();await run}
});
test('cancel during exclusive copy fallback cannot claim cancellation and never loses complete output',async()=>{
 const dest=path.join(dir,'copy.bin'),link=fsp.link;
 fsp.link=async(...a)=>{if(a[1]===ioPath(dest))throw Object.assign(Error('fixture no hard links'),{code:'ENOTSUP'});return link(...a)};
 const gate=gateMethod('copyFile',a=>a[1]===ioPath(dest));
 const job=createFastDownload(opts(dest)),run=job.start().catch(e=>e);
 try{
  await within(gate.entered);const cancel=job.cancel();gate.release();await within(run);
  assert.equal(await within(cancel),false);assert.equal(job.phase,'done');assert.deepEqual(fs.readFileSync(dest),data);assert(!fs.existsSync(dest+TEMP_SUFFIX));
 }finally{gate.restore();fsp.link=link;await run}
});
test('late destination collision while publish is in flight leaves foreign file and persistent partial/manifest',async()=>{
 const dest=path.join(dir,'collision.bin'),gate=gateMethod('link',a=>a[1]===ioPath(dest));
 const phases=[],job=createFastDownload(opts(dest,{ranged:true,onProgress:s=>phases.push(s.phase)})),run=job.start().catch(e=>e);
 try{
  await within(gate.entered);fs.writeFileSync(dest,'foreign destination',{flag:'wx'});const cancel=job.cancel();gate.release();
  const error=await within(run);assert(error instanceof Error);assert.equal(error.message,'download-dest-exists');
  assert.equal(await within(cancel),false);assert.equal(job.phase,'failed');assert(!phases.includes('cancelled'));
  assert.equal(fs.readFileSync(dest,'utf8'),'foreign destination');assert.deepEqual(fs.readFileSync(dest+TEMP_SUFFIX),data);assert(fs.existsSync(dest+TEMP_SUFFIX+'.json'));
 }finally{gate.restore();await run}
});
test('cancel after link succeeded but before removing owned temp cannot claim cancellation',async()=>{
 const dest=path.join(dir,'cleanup.bin'),gate=gateMethod('unlink',a=>a[0]===ioPath(dest+TEMP_SUFFIX));
 const job=createFastDownload(opts(dest)),run=job.start().catch(e=>e);
 try{
  await within(gate.entered);assert.deepEqual(fs.readFileSync(dest),data);const cancel=job.cancel();gate.release();await within(run);
  assert.equal(await within(cancel),false);assert.equal(job.phase,'done');assert.deepEqual(fs.readFileSync(dest),data);assert(!fs.existsSync(dest+TEMP_SUFFIX));
 }finally{gate.restore();await run}
});
for(const ranged of [false,true])test('cancel before resumed publication remains cancelled: '+(ranged?'ranged':'single'),async()=>{
 const dest=path.join(dir,'resume-'+ranged+'.bin'),first=deferred(),second=deferred(),releaseFirst=deferred(),releaseSecond=deferred();let calls=0;
 const job=createFastDownload(opts(dest,{ranged,beforeRename:async()=>{if(calls++===0){first.resolve();await releaseFirst.pending}else{second.resolve();await releaseSecond.pending}}}));
 const run=job.start().catch(e=>e);let resumed;
 try{
  await within(first.pending);assert.equal(job.pause(),true);releaseFirst.resolve();await within(run);assert.equal(job.phase,'paused');
  resumed=job.resume().catch(e=>e);await within(second.pending);const cancelled=job.cancel();releaseSecond.resolve();await within(resumed);assert.equal(await within(cancelled),true);
  assert.equal(job.phase,'cancelled');assert(!fs.existsSync(dest));assert(!fs.existsSync(dest+TEMP_SUFFIX));
 }finally{releaseFirst.resolve();releaseSecond.resolve();await run;await resumed}
});
test('browser adapter done event is accurate when a late cancel is refused',async()=>{
 const dest=path.join(dir,'item.bin'),gate=gateMethod('link',a=>a[1]===ioPath(dest));
 const item=createFastItem({...opts(dest),filename:'item.bin'}),events=[];item.on('done',(_e,status)=>events.push(status));
 const run=item.begin();
 try{
  await within(gate.entered);const cancel=item.cancel();gate.release();await within(run);
  assert.equal(await within(cancel),false);assert.equal(item.getState(),'completed');assert.deepEqual(events,['completed']);assert.deepEqual(fs.readFileSync(dest),data);
 }finally{gate.restore();await run}
});
(async()=>{let failed=0;try{for(const [name,run] of cases){try{await run();console.log('PASS',name)}catch(e){failed++;console.error('FAIL',name,e.message)}}}finally{fs.rmSync(dir,{recursive:true,force:true})}if(failed)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
