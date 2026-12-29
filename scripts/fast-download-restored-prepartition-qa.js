'use strict';
// Generated data and an in-memory range transport; no Electron or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');

const MiB=1048576,total=4*MiB,url='http://127.0.0.1:43195/f.bin';
const payload=Buffer.alloc(total);for(let i=0;i<total;i++)payload[i]=(i*31+7)&255;
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function one(scenario){
 const {createFastDownload}=require('../electron/fast-download');
 const tmp=fs.realpathSync(os.tmpdir());
 const dir=fs.mkdtempSync(path.join(tmp,'kinan-a85-prepartition-'));
 const dest=path.join(dir,'file.bin'),part=dest+'.kinanpart',manifest=part+'.json';
 const initial=[{start:0,length:2*MiB,received:scenario==='skew'?2*MiB:MiB},
  {start:2*MiB,length:2*MiB,received:scenario==='skew'?MiB/4:MiB}];
 const initialKept=initial.reduce((n,s)=>n+s.received,0);
 const expectSplit=scenario==='skew';
 const intervals=[],requests=[];let initialDisk;
 let active=0,peak=0;
 function request(actual,{headers}){
  assert.equal(actual,url);
  const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(headers.Range),start=+a,end=+b;
  let closed=false;
  const isProbe=start===0&&end===0;
  if(!isProbe){
   assert.equal(headers['If-Range'],'"v1"');
   requests.push([start,end]);active++;peak=Math.max(peak,active);
   if(!initialDisk){
    initialDisk=JSON.parse(fs.readFileSync(manifest,'utf8'));
    assert.equal(initialDisk.version,2);assert.equal(initialDisk.total,total);
    assert.deepEqual(Object.keys(initialDisk).sort(),['dest','segments','total','url','validator','version']);
    assert.equal(initialDisk.segments.reduce((n,s)=>n+s.received,0),initialKept);
    assert.equal(initialDisk.segments.length,expectSplit?3:2);
    const partData=fs.readFileSync(part);
    for(const s of initialDisk.segments)assert.deepEqual(partData.subarray(s.start,s.start+s.received),payload.subarray(s.start,s.start+s.received));
   }
  }
  async function* data(){
   if(isProbe)return;
   for(let at=start;at<=end&&!closed;){
    await wait(50);if(closed)return;
    const next=Math.min(end+1,at+65536);intervals.push([at,next]);yield payload.subarray(at,next);at=next;
   }
  }
  const close=()=>{if(!closed&&!isProbe)active--;closed=true};
  return {promise:Promise.resolve({status:206,headers:{etag:'"v1"','content-range':'bytes '+start+'-'+end+'/'+total},stream:data(),close}),abort:close};
 }
 try{
  const bytes=Buffer.alloc(total);
  for(const s of initial)payload.copy(bytes,s.start,s.start,s.start+s.received);
  fs.writeFileSync(part,bytes);
  fs.writeFileSync(manifest,JSON.stringify({version:2,url,dest,total,validator:{etag:'"v1"',ifRange:'"v1"'},segments:initial}));
  const t=performance.now();
  await createFastDownload({url,dest,request,resumeExisting:true,connections:2,sizePerConnection:2*MiB,minSegmentBytes:256*1024,retries:0}).start();
  const ms=Math.round(performance.now()-t),hash=sha(fs.readFileSync(dest));
  assert.equal(hash,sha(payload));assert(!fs.existsSync(manifest));
  assert(peak<=2);
  assert.equal(requests.length,expectSplit||scenario==='balanced'?2:1);
  intervals.sort((a,b)=>a[0]-b[0]);let unique=0,consumed=0,end=-1;
  for(const [a,b] of intervals){unique+=Math.max(0,b-Math.max(a,end));consumed+=b-a;end=Math.max(end,b)}
  assert.equal(unique,total-initialKept);assert.equal(consumed,unique);
  return {scenario,ms,requests,peak,consumed,unique,hash};
 }finally{
  const resolved=fs.realpathSync(dir);assert.equal(path.dirname(resolved).toLowerCase(),tmp.toLowerCase());
  assert(path.basename(resolved).startsWith('kinan-a85-prepartition-'));fs.rmSync(resolved,{recursive:true,force:true});
 }
}

async function checkpointing(){
const {createFastDownload}=require('../electron/fast-download');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-a85-repeat-'));
const unit=65536,total=16*unit,url='http://127.0.0.1:43195/f.bin';
const bytes=Buffer.alloc(total);
for(let i=0;i<total;i++)bytes[i]=(i*31+7)&255;
const expected=crypto.createHash('sha256').update(bytes).digest('hex');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const chunks=[];
function request(actual,{headers}){
 assert.equal(actual,url);
 const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(headers.Range),start=Number(a),end=Number(b);
 let closed=false;
 async function* data(){
  if(start===0&&end===0)return;
  assert.equal(headers['If-Range'],'"v1"');
  for(let at=start;at<=end&&!closed;){
   await wait(32);
   if(closed)return;
   const next=Math.min(end+1,at+unit);chunks.push([at,next]);yield bytes.subarray(at,next);at=next;
  }
 }
 return {promise:Promise.resolve({status:206,headers:{etag:'"v1"','content-range':'bytes '+start+'-'+end+'/'+total},
  stream:data(),close(){closed=true}}),abort(){closed=true}};
}
const options=dest=>({url,dest,request,resumeExisting:true,connections:2,sizePerConnection:total/2,minSegmentBytes:unit,stealMinBytes:unit,retries:0});
const manifest=dest=>dest+'.kinanpart.json';
function seed(dest){
 const part=Buffer.alloc(total);bytes.copy(part,0,0,unit);bytes.copy(part,total/2,total/2,total/2+unit);
 fs.writeFileSync(dest+'.kinanpart',part);
 fs.writeFileSync(manifest(dest),JSON.stringify({version:2,url,dest,total,validator:{etag:'"v1"',ifRange:'"v1"'},
  segments:[{start:0,length:total/2,received:unit},{start:total/2,length:total/2,received:unit}]}));
}
function durable(dest){
 const m=JSON.parse(fs.readFileSync(manifest(dest),'utf8'));
 assert.equal(m.version,2);
 assert.deepEqual(Object.keys(m).sort(),['dest','segments','total','url','validator','version']);
 assert.equal(m.segments.length,2,'restored checkpoints retain disjoint segments');
 const actual=fs.readFileSync(dest+'.kinanpart');
 for(const row of m.segments)assert.deepEqual(actual.subarray(row.start,row.start+row.received),bytes.subarray(row.start,row.start+row.received));
 return m.segments.reduce((n,s)=>n+s.received,0);
}
async function progress(job,limit){
 for(let i=0;i<250;i++){if(job.snapshot().received>=limit&&job.phase==='running')return;await wait(8)}
 throw Error('expected running partial progress');
}

 try{
  const dest=path.join(root,'twice.bin');seed(dest);
  const first=createFastDownload(options(dest)),started=first.start();
  await progress(first,4*unit);
  assert((await first.suspend()).durable);await started;const keep1=durable(dest);
  assert(keep1>=4*unit&&keep1<total);
  const second=createFastDownload(options(dest)),restarted=second.start();
  await progress(second,keep1+2*unit);
  assert((await second.suspend()).durable);await restarted;const keep2=durable(dest);
  assert(keep2>keep1&&keep2<total);
  chunks.length=0;
  await second.resume();assert.equal(second.phase,'done');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex'),expected);
  assert(!fs.existsSync(manifest(dest)));assert(!fs.existsSync(dest+'.kinanpart'));
  let end=-1,unique=0,consumed=0;
  for(const [a,b] of chunks.sort((a,b)=>a[0]-b[0])){unique+=Math.max(0,b-Math.max(end,a));consumed+=b-a;end=Math.max(end,b)}
  assert.equal(unique,total-keep2);assert.equal(consumed,unique);
  const cancelled=path.join(root,'cancel.bin');seed(cancelled);
  const third=createFastDownload(options(cancelled)),pending=third.start();
  await progress(third,4*unit);assert(await third.cancel());await pending;
  assert.equal(third.phase,'cancelled');
  for(const p of [cancelled,manifest(cancelled),cancelled+'.kinanpart'])assert(!fs.existsSync(p));
  console.log(JSON.stringify({result:'PASS restored checkpoint twice, same-process continuation, then separate cancellation',keep1,keep2,unique,consumed,hash:expected}));
  }finally{
  const resolved=fs.realpathSync(root),temp=fs.realpathSync(os.tmpdir());
  assert.equal(path.dirname(resolved).toLowerCase(),temp.toLowerCase());
  assert(path.basename(resolved).startsWith('kinan-a85-repeat-'));
  fs.rmSync(resolved,{force:true,recursive:true});
 }


}
(async()=>{
 const skew=await one('skew'),balanced=await one('balanced');
 console.log(JSON.stringify({result:'PASS skewed and balanced restored ranges',skew,balanced}));
 await checkpointing();
})().catch(error=>{console.error(error);process.exitCode=1});