'use strict';
// Actual production controller/engine with synthetic range responses and real temporary filesystem.
// Run: node publish-quit-boundaries.cjs [absolute path to electron source].
const assert=require('node:assert/strict'),fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os');
const base=path.resolve(process.argv[2]||path.join(__dirname,'electron'));
const {createFastItem}=require(base+'/fast-download/browser.js'),{ioPath}=require(base+'/fast-download/windows.js'),{createDownloadsController}=require(base+'/downloads-controller.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-publish-quit-spectrum-'));
const data=Buffer.from('synthetic publication test bytes'.repeat(128)),url='https://fixture.invalid/quit.exe';
const deferred=()=>{let resolve;const pending=new Promise(r=>resolve=r);return{pending,resolve}};
const within=(promise,ms=5000)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('fixture timeout')),ms);Promise.resolve(promise).then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)})});
const until=async(fn)=>{const end=Date.now()+5000;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,5))}throw Error('fixture condition timeout')};
async function scenario(mode){
 const dest=path.join(dir,mode+'.exe'),partial=dest+'.kinanpart',manifest=partial+'.json';
 const enter=deferred(),release=deferred(),verdict=deferred(),link=fsp.link;
 let visited=0,quit,item,retrying=false,offline=false;const changed=Buffer.alloc(data.length,107);const store={downloads:[],downloadScan:true},events=[],marks=[],scans=[],writes=[];
 const request=(_u,{headers})=>{
  const m=/^bytes=(\d+)-(\d+)$/.exec(headers.Range||''),start=m?+m[1]:0,end=m?+m[2]:data.length-1,bytes=(retrying&&mode==='changed'?changed:data).subarray(start,end+1);
  const gated=!retrying&&['suspend','outage'].includes(mode)&&bytes.length>1;
  const stream=gated?(async function*(){const n=Math.floor(bytes.length/2);yield bytes.subarray(0,n);enter.resolve();if(mode==='outage'){offline=true;throw Object.assign(Error('ECONNRESET'),{code:'ECONNRESET'})}await release.pending;yield bytes.subarray(n)})():[bytes];
  const r={status:m?206:200,headers:{'content-length':String(bytes.length),etag:retrying&&mode==='changed'?'"new-fixture"':'"fixture"'},stream,close(){}};
  if(m)r.headers['content-range']='bytes '+start+'-'+end+'/'+data.length;
  return{promise:Promise.resolve(r),abort(){release.resolve()}};
 };
 if(!['suspend','ready','outage','changed'].includes(mode))fsp.link=async function(...args){if(args[1]===ioPath(dest)&&visited++===0){enter.resolve();await release.pending}return link.call(this,...args)};
 const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>dir},dialog:{},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){writes.push(store.downloads.map(d=>({...d})))},persistentSession:()=>true,profiles:new Map(),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u),
 downloadSafety:{platform:'win32',mark:async(file,details)=>{marks.push({file,details});return true},realtime:{state:()=> 'on'},scanner:{scan:async file=>{scans.push(file);return verdict.pending}}}});
 try{
  item=createFastItem({url,dest,filename:path.basename(dest),total:data.length,isOnline:()=>!offline,beforeRename:['ready','changed'].includes(mode)?async()=>{enter.resolve();await release.pending}:undefined,connections:3,sizePerConnection:256,minSegmentBytes:64,stealMinBytes:64,retries:0,request});
  item.on('done',(_e,status)=>events.push(status));
  assert.equal(ctl.trackDownload({},item,null,dest),true);
  const id=store.downloads[0].id;
  await within(enter.pending);if(mode==='outage')await until(()=>item.snapshot().waiting==='network');
  assert.equal(item.isPublishing(),!['suspend','ready','outage','changed'].includes(mode));
  if(mode==='exists')fs.writeFileSync(dest,'foreign destination',{flag:'wx'});
  quit=ctl.stopFastDownloads();await new Promise(r=>setImmediate(r));release.resolve();assert.equal(await within(quit),true);
  const row=store.downloads[0];assert.equal(row.id,id);assert.equal(row.path,dest);assert.equal(store.downloads.length,1);
  assert.equal(ctl.activeDownloads.size,0);assert.equal(events.length,1);
  if(mode==='publish'){
   assert.equal(item.getState(),'completed');assert.equal(row.status,'completed');assert.deepEqual(events,['completed']);
   assert.deepEqual(fs.readFileSync(dest),data);assert(!fs.existsSync(partial));assert(!fs.existsSync(manifest));
   assert.equal(row.scan,'scanning');assert.equal(row.scanRequired,true);
   await until(()=>scans.length===1);assert.deepEqual(scans,[dest]);assert.equal(marks.length,1);assert.equal(marks[0].details.url,url);
   assert(writes.some(rows=>rows.some(x=>x.id===id&&x.status==='completed'&&x.scan==='scanning')));
   verdict.resolve({state:'clean'});await until(()=>store.downloads[0].scan==='clean');assert.equal(store.downloads[0].id,id);
  }else{
   assert.deepEqual(events,['interrupted']);assert.equal(row.status,'interrupted');assert.notEqual(item.getState(),'completed');assert(!scans.length&&!marks.length);
   console.log('EVIDENCE '+mode+' '+JSON.stringify({status:row.status,events,final:fs.existsSync(dest),partial:fs.existsSync(partial),manifest:fs.existsSync(manifest)}));
   assert(fs.existsSync(partial));assert(fs.existsSync(manifest));const state=JSON.parse(fs.readFileSync(manifest,'utf8'));
   assert.equal(state.dest,dest);assert.equal(state.total,data.length);
   const staged=fs.readFileSync(partial),received=state.segments.reduce((sum,x)=>sum+x.received,0);
   console.log('MANIFEST '+mode+' '+JSON.stringify({received,total:data.length,raw:staged.length,byteExact:staged.equals(data)}));
   if(mode==='exists'){
    assert.equal(fs.readFileSync(dest,'utf8'),'foreign destination');assert.deepEqual(staged,data);
    const {createFastDownload}=require(base+'/fast-download/engine.js');
    let retryBytes=0;
    const next=()=>createFastDownload({url,dest,resumeExisting:true,connections:3,sizePerConnection:256,minSegmentBytes:64,stealMinBytes:64,retries:0,
     request:(u,opts)=>{const r=request(u,opts);return {...r,promise:r.promise.then(x=>{retryBytes+=+x.headers['content-length'];return x})}}});
    const blocked=next();await assert.rejects(blocked.start(),/download-dest-exists/);assert.equal(fs.readFileSync(dest,'utf8'),'foreign destination');assert.deepEqual(fs.readFileSync(partial),data);assert(fs.existsSync(manifest));
    fs.unlinkSync(dest); // authorized removal of the deliberately created synthetic foreign file only.
    const retried=next();await within(retried.start());assert.equal(retried.phase,'done');assert.deepEqual(fs.readFileSync(dest),data);
    assert(!fs.existsSync(partial));assert(!fs.existsSync(manifest));
    console.log('PASS collision retry '+JSON.stringify({retryBytes,total:data.length,byteExact:true}));
    assert(received===data.length,'retained manifest did not describe all completed staged bytes');
   }
   assert(received>0&&received<=data.length);
   for(const x of state.segments)assert.deepEqual(staged.subarray(x.start,x.start+x.received),data.subarray(x.start,x.start+x.received));
   if(mode==='exists'){assert.deepEqual(staged,data)}
   else {
    assert(!fs.existsSync(dest));
    if(['ready','changed'].includes(mode)){assert.equal(received,data.length);assert.deepEqual(staged,data)}
    retrying=true;offline=false;
    const {createFastDownload}=require(base+'/fast-download/engine.js');let retryBytes=0;
    const resumed=createFastDownload({url,dest,resumeExisting:true,connections:3,sizePerConnection:256,minSegmentBytes:64,stealMinBytes:64,retries:0,
      request:(u,opts)=>{const r=request(u,opts);return {...r,promise:r.promise.then(x=>{retryBytes+=+x.headers['content-length'];return x})}}});
    await within(resumed.start());assert.equal(resumed.phase,'done');assert.deepEqual(fs.readFileSync(dest),mode==='changed'?changed:data);
    assert(!fs.existsSync(partial));assert(!fs.existsSync(manifest));
    assert.equal(retryBytes,(mode==='changed'?data.length:data.length-received)+1);
    console.log('PASS cold restart '+mode+' '+JSON.stringify({retryBytes,received,total:data.length,byteExact:true,restarted:resumed.snapshot().restarted}));
   }
  }
  console.log('PASS '+mode+': exact bytes, row identity and single terminal event; '+(mode==='publish'?'completed + mark + scanner':'interrupted with durable partial and manifest'));
 }finally{release.resolve();verdict.resolve({state:'unavailable'});fsp.link=link;if(quit)await quit.catch(()=>{})}
}
(async()=>{try{for(const mode of ['publish','suspend','exists','ready','outage','changed']){try{await scenario(mode)}catch(e){console.error('FAIL '+mode+' '+e.message);process.exitCode=1}}}finally{fs.rmSync(dir,{recursive:true,force:true})}})().catch(error=>{console.error(error);process.exitCode=1});
