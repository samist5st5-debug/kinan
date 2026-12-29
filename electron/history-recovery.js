'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const protection=require('./profile-protection.js');
const limit=96*1024*1024,manifestLimit=1024*1024;
const profileNames=new Set(['kinan-data.json','kinan-data.json.bak','kinan-data.json.protected.bak']);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function check(ok){if(!ok)throw Error('unsafe-history-recovery')}
function stat(file){return fs.lstatSync(file,{throwIfNoEntry:false})}
function directory(file){
 const s=stat(file);
 check(s?.isDirectory()&&!s.isSymbolicLink()&&path.resolve(fs.realpathSync.native(file))===path.resolve(file));
}
function read(file,max=limit){
 const s=stat(file);
 check(s?.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=max);
 const bytes=fs.readFileSync(file);
 check(bytes.length===s.size);
 return bytes;
}
function writeNew(file,bytes){
 const fd=fs.openSync(file,'wx',0o600);
 try{
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }catch(error){
  try{fs.unlinkSync(file)}catch{}
  throw error;
 }
}
const temporary=file=>file+'.'+crypto.randomUUID()+'.tmp';
function replaceManifest(file,data){
 const temp=temporary(file),bytes=Buffer.from(JSON.stringify(data,null,2));
 check(bytes.length<=manifestLimit);
 writeNew(temp,bytes);
 try{
  check(read(temp,manifestLimit).equals(bytes));
  fs.renameSync(temp,file);
 }finally{if(stat(temp))fs.unlinkSync(temp)}
}
// Only versioned KINAN slots and exact profile entries bound to their manifest.
// Pending entries allow a retry after a locked file without breaking startup verification.
function snapshots(root){
 const parent=path.join(root,'recovery'),groups=[];
 if(!stat(parent))return groups;
 directory(parent);
 for(const slot of fs.readdirSync(parent)){
  const match=/^(\d+\.\d+\.\d+)(?:-(profile-protection-v1(?:-populated)?))?$/.exec(slot);
  if(!match)continue;
  const dir=path.join(parent,slot),file=path.join(dir,'manifest.json');
  directory(dir);
  if(!stat(file))continue;
  const bytes=read(file,manifestLimit),data=JSON.parse(bytes.toString());
  check(data.version===match[1]&&(data.migration??null)===(match[2]??null)&&Array.isArray(data.files));
  const pending=data.pendingHistoryRemoval??[];
  check(Array.isArray(pending)&&pending.every(e=>profileNames.has(e.name)));
  const entries=data.files.filter(e=>profileNames.has(e.name)).concat(pending);
  check(new Set(entries.map(e=>e.name)).size===entries.length);
  const targets=[];
  for(const entry of entries){
   const target=path.join(dir,entry.name);
   if(pending.includes(entry)&&!stat(target))continue;
   const raw=read(target);
   check(raw.length===entry.bytes&&hash(raw)===entry.sha256);
   targets.push(entry);
  }
  if(targets.length)groups.push({file,dir,data,targets,digest:hash(bytes)});
 }
 return groups;
}
function removeGroup(group){
 const {dir,file,data,targets}=group;
 directory(dir);
 check(hash(read(file,manifestLimit))===group.digest);
 // Commit the reduced list first. A crash must not leave a required file missing.
 data.files=data.files.filter(e=>!profileNames.has(e.name));
 data.pendingHistoryRemoval=targets;
 replaceManifest(file,data);
 const remaining=[];
 for(const entry of targets){
  try{
   const target=path.join(dir,entry.name);
   check(hash(read(target))===entry.sha256);
   fs.unlinkSync(target);
  }catch{remaining.push(entry)}
 }
 if(remaining.length)data.pendingHistoryRemoval=remaining;
 else delete data.pendingHistoryRemoval;
 replaceManifest(file,data);
 return remaining.length===0;
}
function plan(file){
 const rolling=[];
 for(const suffix of ['.bak','.protected.bak']){
  const name=file+suffix;
  if(!stat(name))continue;
  const bytes=read(name),value=JSON.parse(bytes.toString().replace(/^\uFEFF/,''));
  check(protection.profileObject(value));
  if(protection.isProtectedProfile(value))check(value.version===protection.VERSION&&value.method==='safeStorage'&&typeof value.data==='string'&&value.data.length);
  else check(suffix==='.bak'&&['history','bookmarks','floatingHistory','downloads'].some(k=>Array.isArray(value[k])));
  rolling.push({name,digest:hash(bytes)});
 }
 return {rolling,groups:snapshots(path.dirname(file))};
}
async function renewHistoryRecovery({file,safeStorage,current,confirm}){
 const temp=temporary(file),backup=file+'.protected.bak';
 let created=false,committed=false;
 try{
  check(current()&&path.basename(file)==='kinan-data.json');
  directory(path.dirname(file));
  const bytes=read(file),stored=JSON.parse(bytes.toString());
  check(protection.isProtectedProfile(stored));
  const source=await protection.unprotectProfile(stored,safeStorage);
  check(Array.isArray(source.history)&&!source.history.length&&
   (source.floatingHistory===undefined||(Array.isArray(source.floatingHistory)&&!source.floatingHistory.length)));
  check(current());
  writeNew(temp,bytes);created=true;
  const candidate=read(temp);
  check(candidate.equals(bytes));
  const verified=await protection.unprotectProfile(JSON.parse(candidate.toString()),safeStorage);
  check(JSON.stringify(verified)===JSON.stringify(source)&&current());
  const before=plan(file);
  const count=before.rolling.length+before.groups.reduce((n,g)=>n+g.targets.length,0);
  if(count&&(await confirm(count))!==true)return 'cancelled';
  // No await between the generation check and publication/removal.
  check(current());
  directory(path.dirname(file));
  check(read(file).equals(bytes)&&read(temp).equals(bytes));
  check(JSON.stringify(plan(file))===JSON.stringify(before));
  fs.renameSync(temp,backup);committed=true;
  check(read(backup).equals(bytes));
  let complete=true;
  if(before.rolling.some(item=>item.name===file+'.bak')){
   try{fs.unlinkSync(file+'.bak')}catch{complete=false}
  }
  for(const group of before.groups){
   try{if(!removeGroup(group))complete=false}catch{complete=false}
  }
  return complete?'done':'partial';
 }catch{return committed?'partial':'failed'}
 finally{if(created&&!committed)try{fs.unlinkSync(temp)}catch{}}
}
module.exports={renewHistoryRecovery};
