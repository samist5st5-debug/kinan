'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createClipRecorder,webmWithDuration}=require('../electron/capture/media-clip-recorder.js');
// A minimal synthetic EBML header + unknown-size Segment + empty Info, not a real personal clip.
const bytes=Buffer.from('1a45dfa38018538067ff1549a96680','hex');
assert(webmWithDuration(bytes,1),'synthetic fixture exercises WebM duration-fix path');
async function runCase(collision){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-fix-ownership-'));let foreign,step=0;
 const original=fs.promises.open;
 fs.promises.open=async function(name,...args){
  const fd=await original.call(this,name,...args);
  if(collision&&typeof name==='string'&&name.endsWith('.kinan-part')&&args[0]==='wx'){
   foreign=name+'.fix';fs.writeFileSync(foreign,'unrelated file',{flag:'wx'});
  }
  return fd;
 };
 try{
  const wc={isDestroyed:()=>false,getTitle:()=> 'Fixture',executeJavaScriptInIsolatedWorld:async(_world,[{code}])=>{
   if(code.includes('window.__kinanClip=null;return true'))return true;
   return [{ok:true,ext:'webm',mime:'video/webm',duration:20},{ok:true},{state:'done',span:1,data:bytes.toString('base64')}][step++];
  }};
  const p={win:{isDestroyed:()=>false,webContents:{send(){}}}},file=path.join(dir,'test.webm');
  const recorder=createClipRecorder({dialog:{showSaveDialog:async()=>({filePath:file})},app:{getPath:()=>dir}});
  const result=await recorder.record(p,wc,{start:0,end:1});
  assert.equal(result.ok,true);
  if(collision){
   assert.deepEqual(fs.readFileSync(file),bytes,'duration-fix collision must keep original clip bytes');
   assert(foreign&&fs.existsSync(foreign),'must not remove a file that failed exclusive create');
   assert.equal(fs.readFileSync(foreign,'utf8'),'unrelated file');
   assert.deepEqual(fs.readdirSync(dir).sort(),[path.basename(foreign),path.basename(file)].sort());
   console.log('PASS WebM .fix exclusive-create collision leaves unrelated file and original clip');
  }else{
   const fixed=webmWithDuration(bytes,1);
   assert.deepEqual(fs.readFileSync(file),Buffer.concat([fixed.head,bytes.subarray(fixed.consumed)]));
   assert.deepEqual(fs.readdirSync(dir),[path.basename(file)]);
   console.log('PASS normal WebM duration-fix publication, exact bytes and no temporary file');
  }
 }finally{fs.promises.open=original;fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{let failed=0;for(const collision of [false,true])try{await runCase(collision)}catch(e){failed++;console.error(e.message)}if(failed)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
