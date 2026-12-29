'use strict';
const fs=require('node:fs'),f=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const stat=file=>{try{const s=fs.lstatSync(file,{bigint:true});return s.isFile()&&s.ino!==0n?s:null}catch{return null}};
const same=(a,b)=>!!a&&!!b&&['dev','ino','birthtimeNs','size','mtimeNs'].every(k=>a[k]===b[k]);
const unchanged=(a,b)=>same(a,b)&&a.ctimeNs===b.ctimeNs;
function parentProof(file){
 const parent=path.dirname(path.resolve(file)),resolved=fs.realpathSync.native(parent);
 if(process.platform==='win32'?resolved.toLowerCase()!==parent.toLowerCase():resolved!==parent)throw Error('held-parent-alias');
 const s=fs.statSync(parent,{bigint:true});if(!s.isDirectory()||s.ino===0n)throw Error('held-parent-invalid');
 return {parent,dev:s.dev,ino:s.ino,birthtimeNs:s.birthtimeNs};
}
function sameParent(file,proof){try{const p=parentProof(file);return p.dev===proof.dev&&p.ino===proof.ino&&p.birthtimeNs===proof.birthtimeNs}catch{return false}}
function absent(file){try{fs.lstatSync(file);return false}catch(e){return e.code==='ENOENT'}}
function choiceFor(file){const parent=parentProof(file),prior=stat(file);if(!prior&&!absent(file))throw Error('held-target-invalid');return {file,parent,prior}}
async function digest(file,expected){
 const h=await f.open(file,'r');
 try{
  if(!unchanged(expected,await h.stat({bigint:true})))throw Error('held-file-changed');
  const hash=crypto.createHash('sha256'),buf=Buffer.allocUnsafe(256*1024);let total=0n;
  for(;;){const {bytesRead:n}=await h.read(buf,0,buf.length,null);if(!n)break;total+=BigInt(n);hash.update(buf.subarray(0,n))}
  if(total!==expected.size||!unchanged(expected,await h.stat({bigint:true}))||!unchanged(expected,stat(file)))throw Error('held-file-changed');
  return hash.digest('hex');
 }finally{await h.close()}
}
// Only fresh names. Never rename an occupied path on the strength of a picker snapshot.
async function publishHeld(from,choice,source,{mayPublish=()=>true,onRecovery=()=>{}}={}){
 if(choice.prior)throw Error('held-replacement-unavailable');
 const to=choice.file;
 const guard=()=>{if(!mayPublish()||!sameParent(to,choice.parent)||!same(source,stat(from)))throw Error('held-publication-changed')};
 const checkTarget=()=>{if(!absent(to))throw Error('held-target-changed')};
 guard();checkTarget();
 let dir='',stage=from,stageProof=source;
 const prepare=async()=>{
  if(!dir){dir=await f.mkdtemp(path.join(choice.parent.parent,'.kinan-download-recovery-'));onRecovery(dir)}
  return dir;
 };
 if(source.dev!==choice.parent.dev){
  await prepare();stage=path.join(dir,'downloaded-file.partial');
  const expectedHash=await digest(from,source);
  await f.copyFile(from,stage,fs.constants.COPYFILE_EXCL);
  const h=await f.open(stage,'r+');try{await h.sync()}finally{await h.close()}
  stageProof=stat(stage);
  if(!stageProof||stageProof.size!==source.size||await digest(stage,stageProof)!==expectedHash)throw Error('held-copy-unverified');
  guard();checkTarget();
 }
 guard();
 if(!absent(to))throw Error('held-target-changed');
 if(!same(stageProof,stat(stage)))throw Error('held-stage-changed');
 await f.link(stage,to);
 const published=stat(to);
 if(!same(stageProof,published)||!sameParent(to,choice.parent)||!mayPublish())throw Error('held-publication-changed');
 if(stage!==from){
  if(!same(stageProof,stat(stage)))throw Error('held-stage-changed');
  await f.unlink(stage);
  if(!same(published,stat(to)))throw Error('held-publication-changed');
  try{await f.rmdir(dir);dir=''}catch{}
 }
 return {published,recovery:dir};
}
module.exports={stat,same,choiceFor,publishHeld,absent};
