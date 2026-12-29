'use strict';
// This module cannot establish ownership of a file created by Chromium or another
// writer. Producers must use the exclusive FileHandle returned by openPayload.
// The caller obtains a random, profile-specific 32-byte key via OS-protected
// persistence BEFORE download registration. No private jobs or plaintext fallback.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const fsp=fs.promises,CHUNK=1024*1024,MAX=16*1024*1024*1024,MANIFEST_LIMIT=2*1024*1024;
const id=s=>[s.dev,s.ino,s.birthtimeNs].map(String).join(':');
const same=(a,b)=>id(a)===id(b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&b.nlink===1n;
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const validJob=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const fileStat=async p=>{const s=await fsp.lstat(p,{bigint:true});if(!s.isFile()||s.nlink!==1n||!s.ino)throw Error('unsafe-file');return s};
const directoryStat=p=>{const real=fs.realpathSync.native(p),resolved=path.resolve(p);if(process.platform==='win32'?real.toLowerCase()!==resolved.toLowerCase():real!==resolved)throw Error('directory-alias');const s=fs.lstatSync(p,{bigint:true});if(!s.isDirectory()||s.isSymbolicLink()||!s.ino)throw Error('unsafe-directory');return s};
function writeNew(p,bytes){const fd=fs.openSync(p,'wx',0o600);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function seal(key,value){
 const nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);
 cipher.setAAD(Buffer.from('kinan-orphan-v1'));return Buffer.concat([nonce,cipher.update(JSON.stringify(value),'utf8'),cipher.final(),cipher.getAuthTag()]);
}
function unseal(key,bytes){
 if(bytes.length<29||bytes.length>MANIFEST_LIMIT)throw Error('bad-envelope');
 const d=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAAD(Buffer.from('kinan-orphan-v1'));d.setAuthTag(bytes.subarray(-16));
 return JSON.parse(Buffer.concat([d.update(bytes.subarray(12,-16)),d.final()]).toString('utf8'));
}
function createRecoveryJournal({root,key}){
 if(!path.isAbsolute(root)||!Buffer.isBuffer(key)||key.length!==32)throw Error('protected-recovery-key-required');
 key=Buffer.from(key);const rootId=id(directoryStat(root));
 const owned=new WeakMap();
 function checkedDir(job){
  if(!validJob(job)||id(directoryStat(root))!==rootId)throw Error('unsafe-root');
  const dir=path.join(root,job);return {dir,dirId:id(directoryStat(dir))};
 }
 function reserve(kind,{privateJob=false,parent=null,suggestion=''}={}){
  if(privateJob)return null;
  if(!['fix','hold'].includes(kind))throw Error('invalid-kind');
  if(id(directoryStat(root))!==rootId)throw Error('unsafe-root');
  const job=crypto.randomBytes(16).toString('hex'),dir=path.join(root,job);fs.mkdirSync(dir,{mode:0o700});
  const dirId=id(directoryStat(dir));
  let artifact={};if(parent!==null){if(!path.isAbsolute(parent))throw Error('invalid-parent');parent=path.resolve(parent);const parentId=id(directoryStat(parent)),artifactDir=path.join(parent,'.kinan-recovery-'+job);fs.mkdirSync(artifactDir,{mode:0o700});artifact={artifactDir,artifactId:id(directoryStat(artifactDir)),parentId}}
  writeNew(path.join(dir,'begin'),seal(key,{v:1,stage:'begin',rootId,dirId,job,kind,suggestion:path.basename(String(suggestion)).slice(0,160),created:Date.now(),...artifact}));
  return Object.freeze({job,dirId,kind,payloadPath:artifactPath({job,...artifact},dir)});
 }
 async function readManifest(job,stage){
  const {dir,dirId}=checkedDir(job),p=path.join(dir,stage),before=await fileStat(p);
  if(before.size>BigInt(MANIFEST_LIMIT))throw Error('manifest-size');
  const fd=await fsp.open(p,'r');let doc;
  try{
   if(!same(before,await fd.stat({bigint:true})))throw Error('manifest-changed');
   const bytes=Buffer.alloc(Number(before.size));let offset=0;while(offset<bytes.length){const {bytesRead}=await fd.read(bytes,offset,bytes.length-offset,offset);if(!bytesRead)throw Error('short-manifest');offset+=bytesRead}
   doc=unseal(key,bytes);
   if(!same(before,await fd.stat({bigint:true}))||!same(before,await fileStat(p)))throw Error('manifest-changed');
  }finally{await fd.close()}
  if(doc.v!==1||doc.stage!==stage||doc.job!==job||doc.rootId!==rootId||doc.dirId!==dirId||!['fix','hold'].includes(doc.kind))throw Error('bad-document');
  return {doc,dir};
 }
 function artifactPath(doc,dir){
  if(!doc.artifactDir)return path.join(dir,'payload');
  if(!path.isAbsolute(doc.artifactDir)||path.basename(doc.artifactDir)!=='.kinan-recovery-'+doc.job||id(directoryStat(path.dirname(doc.artifactDir)))!==doc.parentId||id(directoryStat(doc.artifactDir))!==doc.artifactId)throw Error('artifact-directory-changed');
  return path.join(doc.artifactDir,'payload');
 }
 async function openPayload(token){
  const {doc,dir}=await readManifest(token.job,'begin');
  if(doc.dirId!==token.dirId||doc.kind!==token.kind)throw Error('bad-token');
  const p=artifactPath(doc,dir),fd=await fsp.open(p,'wx+',0o600);
  try{const s=await fd.stat({bigint:true});if(!s.isFile()||s.nlink!==1n||!s.ino||!same(s,await fileStat(p)))throw Error('unsafe-payload');owned.set(fd,{token,fileId:id(s)});return fd}
  catch(e){await fd.close();throw e}
 }
 async function chunks(fd,size,visit){
  const hashes=[];
  for(let off=0;off<size;off+=CHUNK){
   const bytes=Buffer.allocUnsafe(Math.min(CHUNK,size-off));let got=0;
   while(got<bytes.length){const {bytesRead}=await fd.read(bytes,got,bytes.length-got,off+got);if(!bytesRead)throw Error('short-payload');got+=bytesRead}
   const digest=sha(bytes);hashes.push(digest);if(visit)await visit(bytes,digest,hashes.length-1);
  }
  return hashes;
 }
 async function ready(token,fd){
  const ownership=owned.get(fd);if(!ownership||ownership.token!==token)throw Error('unowned-producer');
  const {doc,dir}=await readManifest(token.job,'begin'),p=artifactPath(doc,dir);
  await fd.sync();const before=await fd.stat({bigint:true});
  if(id(before)!==ownership.fileId||before.size<=0n||before.size>BigInt(MAX)||!same(before,await fileStat(p)))throw Error('bad-payload');
  const size=Number(before.size),hashes=await chunks(fd,size);
  if(!same(before,await fd.stat({bigint:true}))||!same(before,await fileStat(p))||checkedDir(token.job).dirId!==doc.dirId||artifactPath(doc,dir)!==p)throw Error('payload-changed');
  writeNew(path.join(dir,'ready'),seal(key,{...doc,stage:'ready',fileId:id(before),size,hashes}));
  return Object.freeze({job:token.job,size});
 }
 async function prepareMove(token,intermediate){
  const {doc,dir}=await readManifest(token.job,'ready');
  if(doc.dirId!==token.dirId||doc.kind!==token.kind||!doc.artifactDir||!path.isAbsolute(intermediate)||path.dirname(path.resolve(intermediate))!==path.dirname(doc.artifactDir))throw Error('invalid-move');
  const p=artifactPath(doc,dir),stat=await fileStat(p);
  if(id(stat)!==doc.fileId||stat.size!==BigInt(doc.size)||id(directoryStat(path.dirname(intermediate)))!==doc.parentId)throw Error('move-unverified');
  // Before the existing same-volume intermediate rename, authorize only this
  // exact alternate location; READY's fileId and chunk hashes remain authoritative.
  writeNew(path.join(dir,'moving'),seal(key,{v:1,stage:'moving',rootId,dirId:doc.dirId,job:doc.job,kind:doc.kind,fileId:doc.fileId,size:doc.size,parentId:doc.parentId,intermediate:path.resolve(intermediate)}));
 }
 async function candidate(doc,dir){
  try{
   const p=artifactPath(doc,dir),stat=await fileStat(p);
   if(id(stat)!==doc.fileId||stat.size!==BigInt(doc.size))throw Error('changed');
   return {p,stat};
  }catch(e){if(e.code!=='ENOENT')throw e}
  const {doc:move}=await readManifest(doc.job,'moving');
  if(!doc.artifactDir||move.fileId!==doc.fileId||move.size!==doc.size||move.kind!==doc.kind||move.parentId!==doc.parentId||!path.isAbsolute(move.intermediate)||path.dirname(move.intermediate)!==path.dirname(doc.artifactDir)||id(directoryStat(path.dirname(move.intermediate)))!==doc.parentId)throw Error('invalid-moving');
  const stat=await fileStat(move.intermediate);
  if(id(stat)!==doc.fileId||stat.size!==BigInt(doc.size))throw Error('changed');
  return {p:move.intermediate,stat};
 }
 async function consumed(job,readyDoc){try{const {doc}=await readManifest(job,'consumed');return doc.fileId===readyDoc.fileId&&doc.size===readyDoc.size&&doc.kind===readyDoc.kind}catch{return false}}
 async function markConsumed(token,published){
  const {doc,dir}=await readManifest(token.job,'ready');if(doc.dirId!==token.dirId||doc.kind!==token.kind||!path.isAbsolute(published))throw Error('invalid-consumed');
  const p=artifactPath(doc,dir);try{await fsp.lstat(p);throw Error('source-still-present')}catch(e){if(e.code!=='ENOENT')throw e}
  const before=await fileStat(published);if(id(before)!==doc.fileId||before.size!==BigInt(doc.size))throw Error('publication-unverified');const fd=await fsp.open(published,'r');
  try{if(!same(before,await fd.stat({bigint:true})))throw Error('publication-changed');await chunks(fd,doc.size,(_b,h,i)=>{if(h!==doc.hashes[i])throw Error('publication-changed')});if(!same(before,await fd.stat({bigint:true}))||!same(before,await fileStat(published)))throw Error('publication-changed')}finally{await fd.close()}
  writeNew(path.join(dir,'consumed'),seal(key,{v:1,stage:'consumed',rootId,dirId:doc.dirId,job:doc.job,kind:doc.kind,fileId:doc.fileId,size:doc.size}));return true;
 }
 async function verified(job){
  const {doc,dir}=await readManifest(job,'ready'),begin=(await readManifest(job,'begin')).doc;
  if(doc.kind!==begin.kind||doc.dirId!==begin.dirId||!Number.isSafeInteger(doc.size)||doc.size<=0||doc.size>MAX||!Array.isArray(doc.hashes)||doc.hashes.length!==Math.ceil(doc.size/CHUNK)||doc.hashes.some(h=>typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h)))throw Error('bad-ready');
  if(await consumed(job,doc))throw Error('consumed');const {p,stat}=await candidate(doc,dir);
  if(id(stat)!==doc.fileId||stat.size!==BigInt(doc.size))throw Error('changed');
  const fd=await fsp.open(p,'r');
  try{
   if(!same(stat,await fd.stat({bigint:true})))throw Error('changed');
   await chunks(fd,doc.size,(_b,h,i)=>{if(h!==doc.hashes[i])throw Error('changed')});
   if(!same(stat,await fd.stat({bigint:true}))||!same(stat,await fileStat(p))||checkedDir(job).dirId!==doc.dirId||(await candidate(doc,dir)).p!==p)throw Error('changed');
   return {fd,stat,doc,p};
  }catch(e){await fd.close();throw e}
 }
 // Consent must come from a native user action, never website IPC or startup.
 // Only known authenticated READY jobs can be listed, not unknown/legacy/private paths.
 async function list(){
  if(id(directoryStat(root))!==rootId)return [];
  const results=[];
  for(const entry of await fsp.readdir(root,{withFileTypes:true})){
   if(!entry.isDirectory()||!validJob(entry.name))continue;
   try{const {doc}=await readManifest(entry.name,'ready');const {dir}=checkedDir(entry.name);if(await consumed(entry.name,doc))continue;await candidate(doc,dir);results.push({job:entry.name,kind:doc.kind,size:doc.size,suggestion:doc.suggestion||'',created:doc.created||0})}catch{}
  }
  return results;
 }
 async function copy(job,destination,{consent=false}={}){
  if(!consent||!path.isAbsolute(destination))return {ok:false,reason:'consent-required'};
  let source,out,created=false;
  try{
   source=await verified(job);
   const parent=path.dirname(destination),parentId=id(directoryStat(parent));
   out=await fsp.open(destination,'wx',0o600);created=true;
   if(id(directoryStat(parent))!==parentId)throw Error('destination-parent-changed');
   const outStat=await out.stat({bigint:true});if(!outStat.isFile()||outStat.nlink!==1n||!same(outStat,await fileStat(destination)))throw Error('destination-changed');
   let offset=0;
   await chunks(source.fd,source.doc.size,async(bytes,digest,i)=>{
    if(digest!==source.doc.hashes[i])throw Error('source-changed');
    let n=0;while(n<bytes.length){const {bytesWritten}=await out.write(bytes,n,bytes.length-n,offset+n);if(!bytesWritten)throw Error('short-write');n+=bytesWritten}offset+=n;
   });
   await out.sync();
   const resultStat=await out.stat({bigint:true});
   if(id(resultStat)!==id(outStat)||resultStat.size!==BigInt(source.doc.size)||!same(resultStat,await fileStat(destination))||id(directoryStat(parent))!==parentId||
    !same(source.stat,await source.fd.stat({bigint:true}))||!same(source.stat,await fileStat(source.p))||checkedDir(job).dirId!==source.doc.dirId||(await candidate(source.doc,checkedDir(job).dir)).p!==source.p)throw Error('copy-changed');
   return {ok:true,size:source.doc.size};
  }catch{return {ok:false,reason:created?'interrupted-copy-preserved':'not-recovered',created}}
  finally{if(out)await out.close().catch(()=>{});if(source)await source.fd.close().catch(()=>{})}
 }
 // No automatic discard, source promotion, or deletion API. A caller must never
 // describe an interrupted copy as completed. Even after success, leave source intact.
 return Object.freeze({reserve,openPayload,ready,list,copy,prepareMove,markConsumed});
}
module.exports={createRecoveryJournal};
