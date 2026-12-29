'use strict';
// Only dummy bytes in private temporary directories. No build or VPN API.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cp=require('node:child_process'),{once}=require('node:events');
const {stageVpnOutput,VPN_OUTPUTS}=require('./build-vpn.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'publication-'));
const fill=(dir,value='new')=>{for(const name of VPN_OUTPUTS)fs.writeFileSync(path.join(dir,name),value)};
const read=dir=>fs.readFileSync(path.join(dir,VPN_OUTPUTS[0]),'utf8');
const make=(dir,value)=>{fs.mkdirSync(dir);fill(dir,value)};
const denied=error=>['EBUSY','EPERM','EACCES','EEXIST'].includes(error.code);
let count=0;
async function test(name,run){
 const dir=fs.mkdtempSync(path.join(root,name+'-')),dest=path.join(dir,'out'),lock=dest+'.publishing',warnings=[];
 const opts={warn:s=>warnings.push(s)};
 await run({dir,dest,lock,warnings,opts});count++;console.log('PASS',name);
}
(async()=>{
 if(process.platform!=='win32'){
  await assert.rejects(stageVpnOutput(path.join(root,'out'),fill),/Windows is required/);
  console.log('PASS guarded on unsupported platform; NTFS tests require Windows');return;
 }
 for(const [name,data] of [['missing',null],['malformed','{'],['oversize','x'.repeat(4097)],['orphan',JSON.stringify({pid:99999999,token:'lost',startedAt:new Date().toISOString()})]]){
  await test(name,async({dest,lock,opts})=>{
   make(dest,'old');fs.mkdirSync(lock);
   const owner=path.join(lock,'owner.json'),foreign=path.join(lock,'foreign.txt');
   if(data!==null)fs.writeFileSync(owner,data);
   fs.writeFileSync(foreign,'untouched');
   let ran=false;await assert.rejects(stageVpnOutput(dest,()=>{ran=true},opts),e=>e.message.includes(lock));
   assert(!ran);assert.equal(read(dest),'old');assert.equal(fs.readFileSync(foreign,'utf8'),'untouched');
   if(data===null)assert(!fs.existsSync(owner));else assert.equal(fs.readFileSync(owner,'utf8'),data);
  });
 }
 await test('foreign-file',async({dest,lock,opts})=>{
  fs.writeFileSync(lock,'foreign');
  await assert.rejects(stageVpnOutput(dest,fill,opts),e=>e.message.includes(lock));
  assert.equal(fs.readFileSync(lock,'utf8'),'foreign');assert(!fs.existsSync(dest));
 });
 await test('normal-and-contention',async({dest,lock,opts,warnings})=>{
  make(dest,'old');let previous;
  await stageVpnOutput(dest,async next=>{
   assert(fs.statSync(lock).isFile());const original=fs.readFileSync(lock,'utf8');
   await assert.rejects(stageVpnOutput(dest,fill,opts),e=>e.message.includes(lock));
   assert.throws(()=>fs.renameSync(lock,lock+'.moved'),denied);
   assert.throws(()=>fs.writeFileSync(lock,'foreign'),denied);
   assert.equal(fs.readFileSync(lock,'utf8'),original);
   previous=path.join(path.dirname(next),'previous');fill(next);
  },opts);
  assert(!fs.existsSync(lock));assert.equal(read(dest),'new');assert.equal(read(previous),'old');assert(warnings.some(x=>x.includes(previous)));
 });
 await test('owner-lost-in-produce',async({dest,lock,opts})=>{
  make(dest,'old');let holder;
  const spawn=cp.spawn;
  cp.spawn=(...args)=>{const child=spawn(...args);if(args[2]?.env?.KINAN_PUBLICATION_PATH===lock)holder=child;return child};
  try{
   await assert.rejects(stageVpnOutput(dest,async next=>{
    fill(next);assert(holder);const exit=once(holder,'close');holder.stdin.end();await exit;
   },opts),e=>e.message.includes(lock));
  }finally{cp.spawn=spawn}
  assert(holder);assert.equal(read(dest),'old');
 });
 await test('swap-after-last-token-read',async({dest,lock,opts})=>{
  const replacement=lock+'.waiting';fs.writeFileSync(replacement,'foreign');
  let armed=false,attempts=0;
  const readSync=fs.readSync,unlink=fs.unlinkSync;
  fs.unlinkSync=file=>{assert.notEqual(file,lock);return unlink(file)};
  fs.readSync=function(...args){
   const n=readSync(...args);
   if(armed&&n&&args[1].toString('utf8',0,n).includes('"token"')){
    attempts++;assert.throws(()=>fs.renameSync(replacement,lock),denied);
   }
   return n;
  };
  try{await stageVpnOutput(dest,fill,{...opts,rename:(a,b)=>{fs.renameSync(a,b);if(b===dest)armed=true}})}
  finally{fs.readSync=readSync;fs.unlinkSync=unlink}
  assert(attempts>0);assert(!fs.existsSync(lock));assert.equal(fs.readFileSync(replacement,'utf8'),'foreign');
  fs.renameSync(replacement,lock);
  await assert.rejects(stageVpnOutput(dest,fill,opts),e=>e.message.includes(lock));
  assert.equal(fs.readFileSync(lock,'utf8'),'foreign');
 });
 await test('destination-changed',async({dest,opts})=>{
  make(dest,'old');
  await assert.rejects(stageVpnOutput(dest,next=>{fill(next);fs.renameSync(dest,dest+'.before');make(dest,'foreign')},opts),/changed/);
  assert.equal(read(dest),'foreign');assert.equal(read(dest+'.before'),'old');
 });
 await test('rollback',async({dest,opts})=>{
  make(dest,'old');
  await assert.rejects(stageVpnOutput(dest,fill,{...opts,rename:(a,b)=>{
   if(path.basename(a)==='next')throw Error('fixture blocked');fs.renameSync(a,b);
  }}),/fixture blocked/);
  assert.equal(read(dest),'old');
 });
 for(const phase of ['after-archive','at-publish','at-rollback']){
  await test(phase,async({dest,opts,warnings})=>{
   make(dest,'old');let previous;
   await assert.rejects(stageVpnOutput(dest,fill,{...opts,rename:(a,b)=>{
    if(a===dest){previous=b;fs.renameSync(a,b);if(phase==='after-archive')make(dest,'foreign');return}
    if(phase==='at-rollback'&&path.basename(a)==='next')throw Error('first rename refused');
    make(dest,'foreign');fs.renameSync(a,b);
   }}),/rollback/);
   assert.equal(read(dest),'foreign');assert.equal(read(previous),'old');assert(warnings.some(x=>x.includes(previous)));
  });
 }
 await test('simultaneous-publishers',async({dest,opts})=>{
  make(dest,'prior');
  const started=[];
  const jobs=['alpha','beta'].map(label=>stageVpnOutput(dest,async next=>{
   started.push(label);fill(next,label);await new Promise(resolve=>setTimeout(resolve,100));
  },opts));
  const results=await Promise.allSettled(jobs);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(started.length,1);assert.equal(read(dest),started[0]);
 });
 await test('changed-during-acquisition',async({dest,opts})=>{
  let ran=false;
  const job=stageVpnOutput(dest,()=>{ran=true},opts);
  make(dest,'competitor');
  await assert.rejects(job,/changed while acquiring/);
  assert(!ran);assert.equal(read(dest),'competitor');
 });
 for(const phase of ['archive','rollback']){
  await test('proof-failed-at-'+phase,async({dest,opts,warnings})=>{
   make(dest,'old');let previous,failProof=false,attempts=0;
   const real=fs.readSync;
   // A failed verification read at the boundary is simulated. The NTFS
   // objects and all three directory operations use the real filesystem.
   fs.readSync=function(...args){
    const n=real(...args);
    if(failProof&&n&&args[1].toString('utf8',0,n).includes('"token"')){attempts++;return 0}
    return n;
   };
   try{
    await assert.rejects(stageVpnOutput(dest,fill,{...opts,rename:(a,b)=>{
     if(a===dest){previous=b;fs.renameSync(a,b);failProof=phase==='archive';return}
     if(path.basename(a)==='next'){failProof=true;throw Error('fixture failed promotion')}
     assert.fail('rollback with unproven ownership');
    }}),/ownership lost|rollback refused/);
   }finally{fs.readSync=real}
   assert(attempts>0);assert(!fs.existsSync(dest));assert.equal(read(previous),'old');
   assert(warnings.some(x=>x.includes(previous)));
  });
 }
 await test('foreign-stage-on-failure',async({dest,opts,warnings})=>{
  let staging;
  await assert.rejects(stageVpnOutput(dest,next=>{
   staging=path.dirname(next);fs.writeFileSync(path.join(staging,'foreign.txt'),'untouched');throw Error('stage refused');
  },opts),/stage refused/);
  assert.equal(fs.readFileSync(path.join(staging,'foreign.txt'),'utf8'),'untouched');
  assert(!fs.existsSync(dest));assert(warnings.some(x=>x.includes(staging)));
 });
 for(const existing of [true,false])await test('unknown-previous-'+existing,async({dir,dest,opts,warnings})=>{
  if(existing)make(dest,'prior');
  const orphan=fs.mkdtempSync(path.join(dir,'.vpn-build-')),old=path.join(orphan,'previous');make(old,'unknown');
  await stageVpnOutput(dest,fill,opts);
  assert.equal(read(old),'unknown');assert.equal(read(dest),'new');assert(warnings.some(w=>w.includes(old)));
 });
 console.log('PASS',count,'publication checks',root);
})().catch(e=>{console.error(e);process.exitCode=1});
