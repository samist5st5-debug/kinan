'use strict';
// Actual production segmented engine; only synthetic HTTP and precise synthetic filesystem failures.
const assert=require('node:assert/strict');
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os');
const base=path.resolve(process.argv[2]||path.join(__dirname,'..','electron'));
const {createFastDownload}=require(path.join(base,'fast-download','engine.js'));
const {ioPath}=require(path.join(base,'fast-download','windows.js'));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-final-checkpoint-fault-'));
const data=Buffer.from('synthetic checkpoint failure bytes '.repeat(256));
const url='https://fixture.invalid/final-checkpoint.bin';
const fault=()=>Object.assign(new Error('synthetic ENOSPC'),{code:'ENOSPC'});
function request(_url,{headers}){
 const m=/^bytes=(\d+)-(\d+)$/.exec(headers.Range||''),start=m?+m[1]:0,end=m?+m[2]:data.length-1;
 const bytes=data.subarray(start,end+1),response={status:m?206:200,headers:{'content-length':String(bytes.length),etag:'"fixture"'},stream:[bytes],close(){}};
 if(m)response.headers['content-range']='bytes '+start+'-'+end+'/'+data.length;
 return {promise:Promise.resolve(response),abort(){}};
}
async function run(mode){
 const dest=path.join(root,mode+'.bin'),part=dest+'.kinanpart',manifest=part+'.json',partIo=ioPath(part),manifestIo=ioPath(manifest);
 const open=fsp.open,rename=fsp.rename;
 let previous,armed=true,failures=0;
 const fail=()=>{failures++;throw fault()};
 fsp.open=async function(file,...args){
  const handle=await open.call(this,file,...args);
  if(mode==='data-sync'&&file===partIo){const sync=handle.sync.bind(handle);handle.sync=async()=>{if(armed&&previous)fail();return sync()}}
  if(typeof file==='string'&&file.startsWith(manifestIo+'.')&&file.endsWith('.tmp')){
   if(mode==='manifest-write'){const write=handle.writeFile.bind(handle);handle.writeFile=async(...a)=>{if(armed&&previous)fail();return write(...a)}}
   if(mode==='manifest-sync'){const sync=handle.sync.bind(handle);handle.sync=async()=>{if(armed&&previous)fail();return sync()}}
  }
  return handle;
 };
 fsp.rename=async function(from,to,...args){
  if(to===manifestIo&&armed&&previous&&mode==='manifest-rename')fail();
  const result=await rename.call(this,from,to,...args);
  if(to===manifestIo&&!previous){previous=fs.readFileSync(manifest);assert.equal(JSON.parse(previous).segments.reduce((n,s)=>n+s.received,0),0)}
  return result;
 };
 const options={url,dest,connections:3,sizePerConnection:256,minSegmentBytes:64,stealMinBytes:64,retries:0,request};
 try{
  const job=createFastDownload(options);
  await assert.rejects(job.start(),error=>error.code==='ENOSPC');
  assert(failures>0);assert(previous);assert.equal(job.phase,'failed');
  assert.equal(job.publishing,false);assert(!fs.existsSync(dest),'failed final checkpoint published output');
  assert.deepEqual(fs.readFileSync(manifest),previous,'previous checkpoint changed');
  assert.deepEqual(fs.readFileSync(part),data,'verified bytes lost');
  const suspended=await job.suspend();assert.notEqual(suspended.durable,true,'failed checkpoint reported durable');
  assert.deepEqual(fs.readFileSync(manifest),previous);
  assert(!fs.readdirSync(root).some(name=>name.startsWith(path.basename(manifest)+'.')&&name.endsWith('.tmp')),'owned failed temporary manifest leaked');
  armed=false;
  let retryBytes=0;
  const retried=createFastDownload({...options,resumeExisting:true,request:(u,o)=>{const r=request(u,o);return {...r,promise:r.promise.then(x=>{retryBytes+=+x.headers['content-length'];return x})}}});
  await retried.start();assert.equal(retried.phase,'done');assert.deepEqual(fs.readFileSync(dest),data);
  assert(!fs.existsSync(part));assert(!fs.existsSync(manifest));
  assert.equal(retryBytes,data.length+1,'resume treated uncommitted bytes as verified');
  console.log('PASS '+mode+' previous checkpoint byte-exact, full staging retained, no false durability, cold retry byte-exact; faults='+failures);
 }finally{armed=false;fsp.open=open;fsp.rename=rename}
}
(async()=>{try{for(const mode of ['data-sync','manifest-write','manifest-sync','manifest-rename'])await run(mode)}finally{fs.rmSync(root,{recursive:true,force:true})}})().catch(error=>{console.error(error);process.exitCode=1});
