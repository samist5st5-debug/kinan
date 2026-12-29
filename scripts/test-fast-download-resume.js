'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{createFastDownload,createNodeRequest}=require('../electron/fast-download');
const {startServer,makePayload,withTempDir,fileIn}=require('./fast-download-test-server');
if(process.argv[2]==='worker'){
 let job,stopping,once=false;job=createFastDownload({url:process.argv[3],dest:process.argv[4],request:createNodeRequest(),resumeExisting:process.argv[5]==='resume',progressIntervalMs:10,sizePerConnection:1048576,onProgress:s=>{if(process.argv[5]==='pause'&&s.received>1048576&&!once){once=true;stopping=job.suspend()}}});
 job.start().then(async()=>{await stopping;process.exit(0)},e=>{console.error(e);process.exit(1)});
}else {
(async()=>{const data=makePayload(8*1048576),origin=await startServer(data);try{await withTempDir(async dir=>{
 const dest=fileIn(dir,'resume.bin'),request=createNodeRequest(),opts={url:origin.base,dest,request,progressIntervalMs:10,sizePerConnection:1048576};origin.state.mode='slow';let stopping;let first;
 first=createFastDownload({...opts,onProgress:s=>{if(s.received>1048576&&!stopping){assert.equal(typeof first.suspend,'function','durable suspend exists');stopping=first.suspend()}}});await first.start();await stopping;
 const manifest=JSON.parse(fs.readFileSync(dest+'.kinanpart.json'));assert.ok(manifest.segments.some(s=>s.received>0));assert.equal(fs.existsSync(dest),false);
 const second=createFastDownload({...opts,resumeExisting:true});await second.start();assert.deepEqual(fs.readFileSync(dest),data);assert.equal(fs.existsSync(dest+'.kinanpart.json'),false);
 const changed=fileIn(dir,'changed.bin');let stop;let third;third=createFastDownload({...opts,dest:changed,onProgress:s=>{if(s.received>1048576&&!stop)stop=third.suspend()}});await third.start();await stop;origin.state.mode='changed';await assert.rejects(createFastDownload({...opts,dest:changed,resumeExisting:true}).start(),/changed/);assert.equal(fs.existsSync(changed),false);
 origin.state.mode='slow';const childDest=fileIn(dir,'process.bin');
 const child=mode=>new Promise((resolve,reject)=>{const p=require('node:child_process').fork(__filename,['worker',origin.base,childDest,mode],{stdio:'inherit'});p.on('error',reject);p.on('exit',c=>c===0?resolve():reject(Error('worker exit '+c)))});
 await child('pause');assert.ok(fs.existsSync(childDest+'.kinanpart.json'));await child('resume');assert.deepEqual(fs.readFileSync(childDest),data);
 console.log('PASS fsynced manifest, restart resumes exact file, changed server rejected');
 })}finally{await origin.close()}})().catch(e=>{console.error(e);process.exitCode=1});

}
