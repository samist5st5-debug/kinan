'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),f=fs.promises,os=require('node:os'),path=require('node:path');
const {stat,publishHeld,choiceFor}=require('../electron/held-download-publish');
const read=p=>fs.readFileSync(p,'utf8');
async function test(name){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-replace-qa-'));
 const src=path.join(dir,'held.txt'),dest=path.join(dir,'target.txt'),orig=path.join(dir,'prior-renamed.txt');
 fs.writeFileSync(src,'NEW');fs.writeFileSync(dest,'OLD');
 const choice=choiceFor(dest),source=stat(src);let recovery='';
 const original={link:f.link,rename:f.rename};
 try{
  if(name==='prior-changed')fs.writeFileSync(dest,'CHANGED');
  const run=()=>publishHeld(src,choice,source,{onRecovery:d=>{recovery=d},mayPublish:()=>name!=='quit'});
  if(name==='publish-fails'){
   const fresh=path.join(dir,'fresh.txt');
   f.link=async()=>{throw Error('injected')};
   await assert.rejects(()=>publishHeld(src,choiceFor(fresh),source),/injected/);
   assert(!fs.existsSync(fresh));
  }
  if(name==='late-arrival'){
   await original.rename(dest,orig);fs.writeFileSync(dest,'FOREIGN',{flag:'wx'});
   assert.equal(read(orig),'OLD');
  }
  if(name==='swap-at-rename'){
   await original.rename(dest,orig);
   fs.writeFileSync(dest,'FOREIGN',{flag:'wx'});
  }
  f.rename=async()=>assert.fail('occupied target must not be moved');
  f.link=async()=>assert.fail('occupied target must not be published');
  await assert.rejects(run(),/held-replacement-unavailable/);
  assert.equal(read(dest),name==='prior-changed'?'CHANGED':['late-arrival','swap-at-rename'].includes(name)?'FOREIGN':'OLD');
  if(fs.existsSync(orig))assert.equal(read(orig),'OLD');
  assert.equal(recovery,'');
  assert.equal(read(src),'NEW');
  console.log('PASS',name);
 }finally{Object.assign(f,original);fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{for(const name of ['replace','prior-changed','publish-fails','late-arrival','swap-at-rename','quit'])await test(name)})().catch(e=>{console.error(e);process.exitCode=1});
