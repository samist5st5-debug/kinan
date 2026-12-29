'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),assert=require('node:assert/strict');
const {startServer,makePayload,withTempDir}=require('./fast-download-test-server');
const {createFastItem}=require('../electron/fast-download/browser');
const {createNodeRequest}=require('../electron/fast-download');
const {ioPath}=require('../electron/fast-download/windows');
(async()=>{const bytes=makePayload(5*1048576+9),origin=await startServer(bytes);
try{await withTempDir(async dir=>{
 const cases=['EACCES','EBUSY','missing-manifest','missing-part-after-validation'];
 for(const mode of cases){
  const dest=path.join(dir,mode+'.bin'),part=dest+'.kinanpart',manifest=part+'.json',prefix=bytes.subarray(0,65536);
  fs.writeFileSync(part,prefix);const saved=JSON.stringify({version:2,url:origin.base,dest,total:bytes.length,validator:{etag:'"v1"',ifRange:'"v1"'},segments:[{start:0,length:bytes.length,received:prefix.length}]});fs.writeFileSync(manifest,saved);
  const item=createFastItem({url:origin.base,dest,filename:path.basename(dest),total:bytes.length,request:createNodeRequest(),resumeExisting:true,initial:{received:prefix.length,total:bytes.length}});
  assert.equal(item.canResume(),true);
  if(mode==='missing-manifest')fs.unlinkSync(manifest);
  const open=fsp.open;let injected=0;
  fsp.open=async function(file,flags,...rest){
   if(['EACCES','EBUSY'].includes(mode)&&file===ioPath(manifest)&&flags==='r'&&!injected++){throw Object.assign(Error(mode),{code:mode})}
   if(mode==='missing-part-after-validation'&&file===ioPath(part)&&flags==='r+'&&!injected++){fs.renameSync(part,part+'.external-move');}
   return open.call(this,file,flags,...rest);
  };
  const before=origin.state.requests;
  try{await item.resume()}finally{fsp.open=open}
  assert.equal(item.snapshot().phase,'failed',mode);assert.equal(origin.state.requests,before,mode);
  if(['EACCES','EBUSY'].includes(mode)){
   assert.equal(item.canResume(),true,mode);assert.deepEqual(fs.readFileSync(part),prefix);assert.equal(fs.readFileSync(manifest,'utf8'),saved);
   await item.resume();assert.equal(item.snapshot().phase,'done',mode);assert.deepEqual(fs.readFileSync(dest),bytes);console.log('PASS transient '+mode+' preserves bytes and resumes actual loopback exactly');
  }else{
   console.log(mode,JSON.stringify({error:item.snapshot().error,canResume:item.canResume()}));
   assert.equal(item.snapshot().error,'download-resume-invalid',mode);assert.equal(item.canResume(),false,mode);assert.equal(fs.existsSync(dest),false);
   if(mode==='missing-manifest')assert.deepEqual(fs.readFileSync(part),prefix);
   else{assert.equal(fs.readFileSync(manifest,'utf8'),saved);assert.equal(fs.existsSync(part),false);assert.deepEqual(fs.readFileSync(part+'.external-move'),prefix)}
   console.log('PASS '+mode+' fails closed, no HTTP or publication, existing evidence preserved');
  }
 }
})}finally{await origin.close()}})().catch(e=>{console.error(e);process.exitCode=1});
