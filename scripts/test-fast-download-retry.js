'use strict';
const assert=require('node:assert/strict');
const {isTransient,retryDelay,httpError}=require('../electron/fast-download/retry');
const {createReporter}=require('./fast-download-test-server');
(async()=>{const r=createReporter('Fast download retries');
await r.test('network reset, timeout, pipe and truncated body retry',()=>{for(const code of ['ECONNRESET','ETIMEDOUT','EPIPE'])assert.ok(isTransient(Object.assign(new Error(),{code})));for(const s of ['socket hang up','download-stream-ended'])assert.ok(isTransient(new Error(s)))});
await r.test('HTTP retry classification',()=>{for(const s of [408,429,500,503])assert.ok(isTransient(httpError(s,{})));for(const s of [401,403,404,410])assert.ok(!isTransient(httpError(s,{})))});
await r.test('fatal validation and disk errors stop',()=>{for(const s of ['download-file-changed','download-size-mismatch'])assert.ok(!isTransient(new Error(s)));assert.ok(!isTransient(Object.assign(new Error(),{code:'ENOSPC'})))});
await r.test('exponential bounded backoff with jitter',()=>{assert.equal(retryDelay(new Error(),0,()=>0),500);assert.equal(retryDelay(new Error(),1,()=>0),1000);assert.equal(retryDelay(new Error(),30,()=>1),30000)});
await r.test('Retry-After seconds and HTTP date capped at sixty seconds',()=>{assert.equal(retryDelay(httpError(429,{'retry-after':'100'}),0),60000);assert.ok(retryDelay(httpError(503,{'retry-after':new Date(Date.now()+10000).toUTCString()}),0)>8000)});
await r.test('reset resumes from committed bytes; exhausted transient keeps temp; permanent deletes it',async()=>{
 const {Readable}=require('node:stream'),fs=require('node:fs');const {createFastDownload}=require('../electron/fast-download');const {withTempDir,fileIn}=require('./fast-download-test-server');
 await withTempDir(async dir=>{for(const mode of ['recover','exhaust','permanent']){
 let calls=0;const starts=[];const dest=fileIn(dir,mode);const payload=Buffer.alloc(2097152,7);
 const request=(_url,{headers})=>({abort(){},promise:Promise.resolve().then(()=>{const m=/bytes=(\d+)-(\d+)/.exec(headers.Range||'');const start=m?+m[1]:0,end=m?+m[2]:payload.length-1;starts.push(start);
 if(end===0)return {status:206,headers:{'content-range':'bytes 0-0/'+payload.length,etag:'"v1"'},stream:Readable.from([payload.subarray(0,1)]),close(){}};
 calls++;if(mode==='permanent')return {status:403,headers:{},stream:Readable.from([]),close(){}};
 const fail=mode==='exhaust'||calls===1;const stream=Readable.from((async function*(){yield payload.subarray(start,fail?start+100:end+1);if(fail)throw Object.assign(new Error('reset'),{code:'ECONNRESET'})})());
 return {status:206,headers:{'content-range':`bytes ${start}-${end}/${payload.length}`,etag:'"v1"'},stream,close(){stream.destroy()}}})});
 const job=createFastDownload({url:'https://test.invalid/file',dest,request,connections:2,sizePerConnection:1048576,minSegmentBytes:65536,retries:1,retryBackoffMs:1,offlineWaitMs:200});
 if(mode==='recover'){await job.start();assert.deepEqual(fs.readFileSync(dest),payload);assert.ok(starts.some(x=>x===100))}else {await assert.rejects(job.start());assert.equal(fs.existsSync(dest+'.kinanpart'),mode==='exhaust')}
 }});
});
await r.test('single-stream truncated connection retries from byte zero',async()=>{
const {Readable}=require('node:stream'),fs=require('node:fs'),{createFastDownload}=require('../electron/fast-download'),{withTempDir,fileIn}=require('./fast-download-test-server');let calls=0;
await withTempDir(async dir=>{const dest=fileIn(dir,'single');const request=()=>({abort(){},promise:Promise.resolve().then(()=>{calls++;const first=calls===1;return {status:200,headers:{'content-length':'1024',etag:'"same"'},stream:Readable.from((async function*(){yield Buffer.alloc(first?100:1024,3);if(first)throw Object.assign(new Error('reset'),{code:'ECONNRESET'})})()),close(){}}})});await createFastDownload({url:'https://test.invalid/single',dest,request,retryBackoffMs:1}).start();assert.equal(calls,2);assert.deepEqual(fs.readFileSync(dest),Buffer.alloc(1024,3))});
});
await r.test('Electron body inactivity has a bounded timeout',async()=>{
const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream'),{createElectronRequest}=require('../electron/fast-download');let source;
const net={request(){const req=new EventEmitter();req.setHeader=()=>{};req.abort=()=>source?.destroy();req.end=()=>queueMicrotask(()=>{source=new PassThrough();source.statusCode=200;source.headers={};req.emit('response',source)});return req}};
const result=await createElectronRequest(net,{})('https://test.invalid',{timeoutMs:10}).promise;
const read=(async()=>{try{for await(const chunk of result.stream){void chunk}return 'ended'}catch(e){return e.code||e.message}})();
const outcome=await Promise.race([read,new Promise(r=>setTimeout(()=>r('watchdog'),100))]);result.close();assert.equal(outcome,'ETIMEDOUT');
});
r.finish()})().catch(e=>{console.error(e);process.exitCode=1});
