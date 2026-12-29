'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {createRecoveryJournal}=require('../electron/orphan-recovery-journal');
const sourceBytes=Buffer.concat([Buffer.alloc(1024*1024,11),Buffer.alloc(1024*1024,22),Buffer.from('final')]);
const scratch=process.argv[2]==='child'?process.argv[3]:fs.mkdtempSync(path.join(os.tmpdir(),'kinan-orphan27-'));
const key=process.argv[2]==='child'?Buffer.from(process.argv[4],'hex'):crypto.randomBytes(32);
const journal=createRecoveryJournal({root:scratch,key}),payload=job=>path.join(scratch,job,'payload'),ready=job=>path.join(scratch,job,'ready');
async function create(kind,stage='ready'){
 const token=journal.reserve(kind);
 if(stage==='begin')return token.job;
 const fd=await journal.openPayload(token);try{await fd.writeFile(sourceBytes);if(stage==='ready')await journal.ready(token,fd)}finally{await fd.close()}
 return token.job;
}
if(process.argv[2]==='child')create(process.argv[5],process.argv[6]).then(job=>{process.stdout.write(job+'\n');setInterval(()=>{},1000)}).catch(e=>{console.error(e);process.exitCode=1});
else (async()=>{
 function abrupt(kind,stage){return new Promise((resolve,reject)=>{const c=cp.spawn(process.execPath,[__filename,'child',scratch,key.toString('hex'),kind,stage],{windowsHide:true});let job='';c.stdout.on('data',b=>{job+=b.toString();if(job.includes('\n'))c.kill('SIGKILL')});c.stderr.on('data',b=>process.stderr.write(b));c.on('error',reject);c.on('exit',(code,signal)=>signal==='SIGKILL'&&job.trim()?resolve(job.trim()):reject(Error('not-abrupt '+code+' '+signal)))})}
 const out=job=>path.join(scratch,job+'.recovered');
 assert.equal(journal.reserve('fix',{privateJob:true}),null);assert.equal(fs.readdirSync(scratch).length,0);console.log('PASS private job creates no files');
 for(const kind of ['fix','hold']){
  for(const step of ['begin','partial']){const job=await abrupt(kind,step);assert(!(await journal.list()).some(x=>x.job===job));assert.equal((await journal.copy(job,out(job),{consent:true})).ok,false);assert(!fs.existsSync(out(job)));console.log('PASS',kind,'abrupt',step,'preserved and not recoverable')}
  const job=await abrupt(kind,'ready');
  assert((await journal.list()).some(x=>x.job===job));assert.equal((await journal.copy(job,out(job))).ok,false);
  assert.equal((await journal.copy(job,out(job),{consent:true})).ok,true);
  assert(fs.readFileSync(out(job)).equals(sourceBytes));assert(fs.readFileSync(payload(job)).equals(sourceBytes));
  assert.notEqual(fs.statSync(out(job),{bigint:true}).ino,fs.statSync(payload(job),{bigint:true}).ino);
  assert.equal((await journal.copy(job,out(job),{consent:true})).ok,false);
  console.log('PASS',kind,'SIGKILL-ready explicit independent recovery, occupied destination preserved');
  const modified=await create(kind);fs.writeFileSync(payload(modified),Buffer.alloc(sourceBytes.length,55));assert.equal((await journal.copy(modified,out(modified),{consent:true})).ok,false);assert(!fs.existsSync(out(modified)));console.log('PASS',kind,'changed bytes refused');
  const swapped=await create(kind);fs.renameSync(payload(swapped),payload(swapped)+'.old');fs.writeFileSync(payload(swapped),sourceBytes);assert.equal((await journal.copy(swapped,out(swapped),{consent:true})).ok,false);assert(fs.existsSync(payload(swapped)+'.old'));console.log('PASS',kind,'same-bytes identity replacement refused');
  const alias=await create(kind);fs.linkSync(payload(alias),payload(alias)+'.alias');assert.equal((await journal.copy(alias,out(alias),{consent:true})).ok,false);console.log('PASS',kind,'hardlinked artifact refused');
  const forged=await create(kind);const b=fs.readFileSync(ready(forged));b[b.length-1]^=1;fs.writeFileSync(ready(forged),b);assert.equal((await journal.copy(forged,out(forged),{consent:true})).ok,false);console.log('PASS',kind,'tampered authentication rejected');
  const late=await create(kind);const originalOpen=fsp.open;
  try{
   fsp.open=async function(p,...args){const fd=await originalOpen.call(this,p,...args);if(p===out(late)){const foreign=await originalOpen(payload(late),'r+');try{await foreign.write(Buffer.alloc(1024*1024,99),0,1024*1024,1024*1024)}finally{await foreign.close()}}return fd};
   const result=await journal.copy(late,out(late),{consent:true});assert.equal(result.ok,false);assert.equal(result.reason,'interrupted-copy-preserved');assert(fs.readFileSync(out(late)).equals(sourceBytes.subarray(0,1024*1024)));console.log('PASS',kind,'late changed chunk never written; verified prefix retained');
  }finally{fsp.open=originalOpen}
 }
 const wrong=createRecoveryJournal({root:scratch,key:crypto.randomBytes(32)});assert.equal((await wrong.list()).length,0);console.log('PASS wrong key cannot enumerate metadata');
 const token=journal.reserve('fix');const unknown=await fsp.open(path.join(scratch,'unrelated'),'wx+');try{await unknown.writeFile(sourceBytes);await assert.rejects(journal.ready(token,unknown),/unowned-producer/)}finally{await unknown.close()}console.log('PASS unowned writer cannot issue READY');
 const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');assert(main.includes('clipRecoveryJournal=Promise.resolve(null)'));assert(!/clipRecoveryJournal\s*=\s*await/.test(main));assert(main.includes('getRecoveryJournal:async()=>clipRecoveryJournal'));assert(/if\(!SAFE_MODE\)clipRecoveryJournal=.*\.catch\(\(\)=>null\)/.test(main));console.log('PASS startup never awaits recovery-key helper; one caught promise is used on demand');
 if(process.env.KINAN_KEEP_ORPHAN_FIXTURE==='1')console.log('Retained synthetic fixture:',scratch);else{const resolved=fs.realpathSync(scratch),parent=fs.realpathSync(os.tmpdir());assert.equal(path.dirname(resolved).toLowerCase(),parent.toLowerCase());assert(path.basename(resolved).startsWith('kinan-orphan27-'));fs.rmSync(resolved,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
