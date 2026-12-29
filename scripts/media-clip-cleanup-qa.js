'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createClipRecorder}=require('../electron/capture/media-clip-recorder.js');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-clip-cleanup-'));
 const originalOpen=fs.promises.open,originalWarn=console.warn,warnings=[];
 console.warn=(...args)=>warnings.push(args);
 let closed=0,aborted=0,step=0;
 fs.promises.open=async function(name,...args){
  const fd=await originalOpen.call(this,name,...args);
  return {writeFile:async()=>{throw Object.assign(Error('fixture disk failure at C:/Synthetic Person/private clip.mp4'),{code:'EACCES'})},close:async()=>{closed++;await fd.close()}};
 };
 try{
  const wc={isDestroyed:()=>false,getTitle:()=> 'Fixture',executeJavaScriptInIsolatedWorld:async(_world,[{code}])=>{
   if(code.includes('window.__kinanClip=null;return true')){aborted++;return true}
   return [{ok:true,ext:'mp4',mime:'video/mp4',duration:20},{ok:true},{state:'done',data:'YQ=='}][step++];
  }};
  const p={win:{isDestroyed:()=>false,webContents:{send(){}}}};
  const recorder=createClipRecorder({dialog:{showSaveDialog:async()=>({filePath:path.join(dir,'test.mp4')})},app:{getPath:()=>dir}});
  assert.deepEqual(await recorder.record(p,wc,{start:0,end:10}),{ok:false,error:'mediaSaveFailed'});
  assert.deepEqual(warnings,[['Media clip failed:','EACCES']]);
  assert.equal(closed,1);assert.equal(aborted,1);
  assert.deepEqual(fs.readdirSync(dir),[]);assert.equal(recorder.busy(p),false);
  console.log('PASS media clip disk-failure abort, close and cleanup');
 }finally{console.warn=originalWarn;fs.promises.open=originalOpen;fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
