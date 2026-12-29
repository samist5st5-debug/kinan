'use strict';
// KINAN's existing kinan-data.json stays the canonical store. This layer only
// makes writes crash-safe and keeps a verified last-known-good predecessor.
const fs=require('node:fs');
const {readBoundedFile,readBoundedFileSync}=require('./bounded-input.js');
const {fileErrorCode}=require('./error-log.js');
const path=require('node:path');
const PROTECTION=require('./profile-protection.js');
const MAX_PROFILE_BYTES=64*1024*1024;
// Encrypted envelopes are base64 text: allow room for the wrapper, while the plaintext document
// itself stays under MAX_PROFILE_BYTES.
const MAX_STORED_BYTES=Math.ceil(MAX_PROFILE_BYTES*1.4)+4096;
function profileObject(json){
 return !!json&&typeof json==='object'&&!Array.isArray(json);
}
function refuseFutureEnvelope(value){
 // Reserved format marker plus an integer newer than our writer, not arbitrary legacy metadata.
 if(PROTECTION.isProtectedProfile(value)&&Number.isSafeInteger(value.version)&&value.version>PROTECTION.VERSION)
  throw Object.assign(Error('KINAN_PROFILE_VERSION_UNSUPPORTED'),{code:'KINAN_PROFILE_VERSION_UNSUPPORTED'});
}
function readProfileBytesSync(file,limit){
 try{return readBoundedFileSync(file,limit)}catch(error){if(error.code==='EFBIG')throw Error('profile-too-large');throw error}
}
async function readProfileBytes(file){
 try{return await readBoundedFile(file,MAX_STORED_BYTES)}catch(error){if(error.code==='EFBIG')throw Error('profile-too-large');throw error}
}
// An oversized/unreadable changing slot cannot be classified as corrupt and
// overwritten during save. Leave its original bytes untouched.
const refuseUnverifiedInput=error=>error.message==='profile-too-large'||['EBUSY','EINVAL'].includes(error.code);
function readValidated(file,validate=profileObject){
 const raw=readProfileBytesSync(file,MAX_PROFILE_BYTES);
 const value=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
 if(!profileObject(value))throw Error('profile-not-object');
 refuseFutureEnvelope(value);
 if(PROTECTION.isProtectedProfile(value))throw Error('profile-protection-required');
 if(!validate(value))throw Error('profile-invalid-schema');
 return value;
}
async function readStoredAsync(file,validate=profileObject,options={}){
 return decodeStoredAsync(await readProfileBytes(file),validate,options);
}
async function decodeStoredAsync(raw,validate,{safeStorage=null,sanitize=true,details=false}={}){
 if(raw.length>MAX_STORED_BYTES)throw Error('profile-too-large');
 const stored=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
 if(!profileObject(stored))throw Error('profile-not-object');
 refuseFutureEnvelope(stored);
 let value=stored;
 if(PROTECTION.isProtectedProfile(stored)){
  try{
   if(!safeStorage)throw Error('profile-protection-required');
   value=await PROTECTION.unprotectProfile(stored,safeStorage);
  }catch(cause){throw Object.assign(Error('KINAN_PROFILE_PROTECTION_LOCKED'),{code:'KINAN_PROFILE_PROTECTION_LOCKED',cause})}
 }else if(sanitize)value=PROTECTION.sanitizeProfile(value);
 if(!profileObject(value))throw Error('profile-not-object');
 if(!validate(value))throw Error('profile-invalid-schema');
 return details?{value,protectedProfile:PROTECTION.isProtectedProfile(stored)}:value;
}
function present(file){
 try{fs.statSync(file);return true}
 catch(e){if(e.code==='ENOENT')return false;throw e}
}
function loadProfileStore(file,validate=profileObject){
 const backup=file+'.bak';
 removeStaleTemps(file);
 if(!present(file)&&!present(backup))return{value:null,status:'new'};
 try{return{value:readValidated(file,validate),status:'primary'}}
 catch(primaryError){
  if(primaryError.code==='KINAN_PROFILE_VERSION_UNSUPPORTED')throw primaryError;
  try{
   return{value:readValidated(backup,validate),status:'recovered',primaryError:primaryError.message};
  }catch(backupError){
   if(backupError.code==='KINAN_PROFILE_VERSION_UNSUPPORTED')throw backupError;
   const failure=Error('KINAN_PROFILE_RECOVERY_REQUIRED');
   failure.code='KINAN_PROFILE_RECOVERY_REQUIRED';
   failure.cause={primary:primaryError.message,backup:backupError.message};
   throw failure;
  }
 }
}
// Only structural corruption is eligible for intentional older recovery. A locked or
// future-version primary/backup is not permission to overwrite it with stale data.
const recoverableCorruption=error=>error instanceof SyntaxError||[
 'profile-too-large','profile-not-object','profile-invalid-schema','profile-protection-required'
].includes(error.message)||error.code==='ENOENT';
const recoveryRequired=(primaryError,backupError)=>Object.assign(Error('KINAN_PROFILE_RECOVERY_REQUIRED'),{
 code:'KINAN_PROFILE_RECOVERY_REQUIRED',cause:{primary:primaryError.message,backup:backupError.message}
});
// Read precisely the bytes being approved, with a bounded snapshot, and never follow
// an unexpected symlink. A changed file aborts recovery instead of adopting stale data.
async function recoverySource(file){
 let stat;
 try{stat=await fs.promises.lstat(file)}catch(error){if(error.code==='ENOENT')return null;throw error}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_STORED_BYTES)throw Error('unsafe-recovery-source');
 const handle=await fs.promises.open(file,'r');
 try{
  const opened=await handle.stat();
  if(!opened.isFile()||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.size!==stat.size)throw Error('unsafe-recovery-source');
  const bytes=Buffer.alloc(stat.size);
  let offset=0;
  while(offset<bytes.length){
   const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
   if(!bytesRead)throw Error('profile-recovery-changed');
   offset+=bytesRead;
  }
  const current=await fs.promises.lstat(file);
  if(current.dev!==stat.dev||current.ino!==stat.ino||current.size!==stat.size||current.mtimeMs!==stat.mtimeMs)throw Error('profile-recovery-changed');
  return bytes;
 }finally{await handle.close()}
}
const sameRecoverySource=(before,after)=>before===null?after===null:after!==null&&before.equals(after);
// Never remove an existing destination when exclusive creation fails. If writing,
// flushing or closing an owned candidate fails, discard just that incomplete copy.
async function writeRecoveryCopy(file,bytes){
 const handle=await fs.promises.open(file,'wx',0o600);
 try{
  try{await handle.writeFile(bytes);await handle.sync()}finally{await handle.close()}
 }catch(error){
  await fs.promises.unlink(file).catch(e=>{if(e.code!=='ENOENT')console.warn('Temporary recovery cleanup failed:',fileErrorCode(e))});
  throw error;
 }
}
async function confirmStillCorrupt(bytes,validate,options,protectedSlot=false){
 if(bytes===null)return;
 try{
  const candidate=await decodeStoredAsync(bytes,validate,{...options,details:true});
  if(protectedSlot&&!candidate.protectedProfile)throw Error('profile-protection-required');
 }catch(error){if(recoverableCorruption(error))return;throw error}
 throw Error('profile-recovery-changed');
}
// Reserve an exclusive directory, not an archive filename that rename() could overwrite.
// The destination is inside this new, privately owned namespace, and never reused.
function reserveRecoveryArchive(protectedBackup){
 for(let attempt=0;attempt<8;attempt++){
  const dir=protectedBackup+'.corrupt-'+Date.now()+'-'+require('node:crypto').randomUUID();
  try{fs.mkdirSync(dir,{mode:0o700});return path.join(dir,path.basename(protectedBackup))}
  catch(error){if(error.code!=='EEXIST'||attempt===7)throw error}
 }
}
async function tryRestoreRecoveryArchive(archive,protectedBackup){
 // Restore from a separate, flushed copy without ever modifying the archive. A
 // direct hard link to it would leave nlink=2 and prevent a later safe retry.
 const temp=protectedBackup+'.'+process.pid+'.'+require('node:crypto').randomBytes(5).toString('hex')+'.tmp';
 let owned=false;
 try{
  const bytes=await recoverySource(archive);
  if(bytes===null)throw Error('profile-recovery-changed');
  await writeRecoveryCopy(temp,bytes);owned=true;
  if(!sameRecoverySource(bytes,await recoverySource(temp)))throw Error('profile-verification-failed');
  // A late destination still refuses publication. The archive remains retrievable.
  await fs.promises.link(temp,protectedBackup);
  await syncParentDirectoryAsync(protectedBackup);
 }catch(error){console.warn('Profile recovery archive retained:',fileErrorCode(error))}
 finally{if(owned)await fs.promises.unlink(temp).catch(e=>{if(e.code!=='ENOENT')console.warn('Temporary recovery cleanup failed:',fileErrorCode(e))})}
}
// Explicit fallback only. The approved older file remains byte-for-byte untouched.
// Publish the verified encrypted candidate without replacement. The occupied slot is
// first moved into an exclusively reserved archive, not overwritten or deleted.
// If a writer changed that slot between check and move, the moved bytes remain in
// the archive. No late destination can be replaced, even during restoration.
async function recoverOlderProfile(file,validate,options,confirmOlderRecovery){
 if(typeof confirmOlderRecovery!=='function')throw Error('older-recovery-needs-consent');
 const backup=file+'.bak',protectedBackup=file+'.protected.bak';
 const primaryBytes=await recoverySource(file),protectedBytes=await recoverySource(protectedBackup),olderBytes=await recoverySource(backup);
 if(olderBytes===null)throw Error('older-recovery-missing');
 await confirmStillCorrupt(primaryBytes,validate,options);
 await confirmStillCorrupt(protectedBytes,validate,options,true);
 const value=await decodeStoredAsync(olderBytes,validate,options);
 if(await confirmOlderRecovery()!==true)throw Object.assign(Error('KINAN_PROFILE_RECOVERY_CANCELLED'),{code:'KINAN_PROFILE_RECOVERY_CANCELLED'});
 const envelope=await PROTECTION.protectProfile(value,options.safeStorage),text=JSON.stringify(envelope,null,2);
 if(Buffer.byteLength(text)>MAX_STORED_BYTES)throw Error('profile-too-large');
 const suffix='.'+process.pid+'.'+require('node:crypto').randomBytes(5).toString('hex')+'.tmp';
 const temp=protectedBackup+suffix;
 let ownTemp=false;
 const unchangedSources=async()=>
  sameRecoverySource(primaryBytes,await recoverySource(file))&&
  sameRecoverySource(olderBytes,await recoverySource(backup));
 const unchanged=async()=>await unchangedSources()&&sameRecoverySource(protectedBytes,await recoverySource(protectedBackup));
 try{
  await writeRecoveryCopy(temp,text);ownTemp=true;
  const expected=PROTECTION.sanitizeProfile(value);
  const verified=await readStoredAsync(temp,validate,{safeStorage:options.safeStorage,sanitize:false});
  if(JSON.stringify(verified)!==JSON.stringify(expected))throw Error('profile-verification-failed');
  if(!await unchanged())throw Error('profile-recovery-changed');
  let archive=null,moved=false;
  try{
   if(protectedBytes!==null){
    archive=reserveRecoveryArchive(protectedBackup);
    if(!await unchanged())throw Error('profile-recovery-changed');
    // Only the newly created archive directory is ours. Do not enter an
    // unexpectedly occupied destination, even inside this namespace.
    try{fs.lstatSync(archive);throw Error('profile-recovery-changed')}catch(error){if(error.code!=='ENOENT')throw error}
    fs.renameSync(protectedBackup,archive);moved=true;
    await syncParentDirectoryAsync(archive);
    await syncParentDirectoryAsync(protectedBackup);
    if(!sameRecoverySource(protectedBytes,await recoverySource(archive)))throw Error('profile-recovery-changed');
   }
   if(!await unchangedSources()||await recoverySource(protectedBackup)!==null)throw Error('profile-recovery-changed');
   // Hard link publishes the already flushed candidate atomically without ever
   // replacing another file. EEXIST is a refusal, not permission to overwrite.
   await fs.promises.link(temp,protectedBackup);
  }catch(error){
   if(moved)await tryRestoreRecoveryArchive(archive,protectedBackup);
   throw error.code==='EEXIST'?Error('profile-recovery-changed'):error;
  }
  await syncParentDirectoryAsync(protectedBackup);
  return expected;
 }finally{
  if(ownTemp)await fs.promises.unlink(temp).catch(e=>{if(e.code!=='ENOENT')console.warn('Temporary recovery cleanup failed:',fileErrorCode(e))});
 }
}
// The protected recovery file is preferred. Older plaintext is never adopted without
// an explicit decision, and locked/future encrypted envelopes always fail closed.
async function loadProfileStoreAsync(file,{safeStorage=null,validate=profileObject,sanitize=true,confirmOlderRecovery=null}={}){
 const backup=file+'.bak',protectedBackup=file+'.protected.bak',options={safeStorage,sanitize};
 removeStaleTemps(file);
 if(!await presentAsync(file)&&!await presentAsync(backup)&&!await presentAsync(protectedBackup))return{value:null,status:'new'};
 try{
  return{value:await readStoredAsync(file,validate,options),status:'primary'};
 }catch(primaryError){
  if(primaryError.code==='KINAN_PROFILE_PROTECTION_LOCKED'||primaryError.code==='KINAN_PROFILE_VERSION_UNSUPPORTED')throw primaryError;
  const hasProtected=await presentAsync(protectedBackup);
  try{
   const recovery=hasProtected?protectedBackup:backup;
   const candidate=await readStoredAsync(recovery,validate,{...options,details:true});
   if(hasProtected&&!candidate.protectedProfile)throw Error('profile-protection-required');
   if(!candidate.protectedProfile){
    if(!recoverableCorruption(primaryError))throw primaryError;
    return{value:await recoverOlderProfile(file,validate,options,confirmOlderRecovery),status:'recovered',primaryError:primaryError.message};
   }
   return{value:candidate.value,status:'recovered',primaryError:primaryError.message};
  }catch(backupError){
   if(backupError.code==='KINAN_PROFILE_VERSION_UNSUPPORTED'||backupError.code==='KINAN_PROFILE_RECOVERY_CANCELLED')throw backupError;
   if(hasProtected&&recoverableCorruption(primaryError)&&recoverableCorruption(backupError)){
    try{return{value:await recoverOlderProfile(file,validate,options,confirmOlderRecovery),status:'recovered',primaryError:primaryError.message}}
    catch(olderError){
     if(olderError.code==='KINAN_PROFILE_VERSION_UNSUPPORTED'||olderError.code==='KINAN_PROFILE_RECOVERY_CANCELLED')throw olderError;
     throw recoveryRequired(primaryError,olderError);
    }
   }
   throw recoveryRequired(primaryError,backupError);
  }
 }
}
// Windows: an antivirus scan or our own background backup copy can hold the file for a
// moment, and the rename then fails with EPERM/EBUSY. Retry briefly before giving up.
const RENAME_RETRY_MS=[15,40,90];
function renameWithRetry(from,to){
 for(let attempt=0;;attempt++){
  try{return fs.renameSync(from,to)}
  catch(error){
   if(!['EPERM','EBUSY'].includes(error.code)||attempt>=RENAME_RETRY_MS.length)throw error;
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,RENAME_RETRY_MS[attempt]);
  }
 }
}
// A save interrupted by a crash or power loss leaves <file>.<pid>.<hex>.tmp (and the same
// next to .bak). They are never read; remove those of processes that are no longer running.
function removeStaleTemps(file){
 const dir=path.dirname(file),names=[path.basename(file),path.basename(file)+'.bak',path.basename(file)+'.protected.bak'];
 let entries=[];try{entries=fs.readdirSync(dir)}catch{return 0}
 let removed=0;
 for(const entry of entries){
  const match=names.map(name=>entry.startsWith(name+'.')&&/^\.(\d+)\.[0-9a-f]{10}\.tmp$/.exec(entry.slice(name.length))).find(Boolean);if(!match)continue;
  const pid=Number(match[1]);
  if(pid===process.pid)continue;
  try{process.kill(pid,0);continue}catch(error){if(error.code==='EPERM')continue} // still running
  try{fs.unlinkSync(path.join(dir,entry));removed++}catch(error){console.warn('Stale profile temp not removed:',fileErrorCode(error))}
 }
 return removed;
}
function syncParentDirectory(file){
 // fsync of directories is unsupported on some Windows filesystems. File
 // contents themselves are always flushed before the atomic rename.
 try{const fd=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
 catch{}
}
// The file this process last wrote and verified: its size and time. While they still
// match, the next save skips re-reading and re-parsing the whole profile before the backup.
const knownGood=new Map();
function rememberWritten(file){try{const st=fs.statSync(file);knownGood.set(file,st.size+':'+st.mtimeMs)}catch{knownGood.delete(file)}}
function stillKnownGood(file){try{const st=fs.statSync(file);return knownGood.get(file)===st.size+':'+st.mtimeMs}catch{return false}}
// The same checks for the background save, without holding the main thread on the disk (periodic-jank, 2026-12).
async function presentAsync(file){
 try{await fs.promises.stat(file);return true}
 catch(e){if(e.code==='ENOENT')return false;throw e}
}
async function stillKnownGoodAsync(file){try{const st=await fs.promises.stat(file);return knownGood.get(file)===st.size+':'+st.mtimeMs}catch{return false}}
async function rememberWrittenAsync(file){try{const st=await fs.promises.stat(file);knownGood.set(file,st.size+':'+st.mtimeMs)}catch{knownGood.delete(file)}}
async function syncParentDirectoryAsync(file){
 try{const fd=await fs.promises.open(path.dirname(file),'r');try{await fd.sync()}finally{await fd.close()}}
 catch{}
}
// A rename Windows briefly holds (antivirus, backup copy) is retried after a short asynchronous wait instead of
// Atomics.wait, which froze the whole main process for up to 145 ms on every such save. stillCurrent() is checked
// right before every attempt and the rename itself stays synchronous, so no newer save can land between the check
// and the rename, and an older background save never replaces a newer one that was written while it waited.
async function renameWhenCurrent(from,to,stillCurrent){
 for(let attempt=0;;attempt++){
  if(!stillCurrent())return false;
  try{fs.renameSync(from,to);return true}
  catch(error){
   if(!['EPERM','EBUSY'].includes(error.code)||attempt>=RENAME_RETRY_MS.length)throw error;
   await require('node:timers/promises').setTimeout(RENAME_RETRY_MS[attempt]);
  }
 }
}
function writeDurable(file,text){
 const fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,text,'utf8');fs.fsyncSync(fd)}
 finally{fs.closeSync(fd)}
}
async function writeDurableAsync(file,text){
 const fd=await fs.promises.open(file,'wx',0o600);
 try{await fd.writeFile(text,'utf8');await fd.sync()}
 finally{await fd.close()}
}
function saveProfileStore(file,value,validate=profileObject){
 if(!profileObject(value))throw Error('invalid-profile');
 if(!validate(value))throw Error('profile-invalid-schema');
 const json=JSON.stringify(value,null,2);
 if(Buffer.byteLength(json)>MAX_PROFILE_BYTES)throw Error('profile-too-large');
 const backup=file+'.bak';
 const suffix='.'+process.pid+'.'+require('node:crypto').randomBytes(5).toString('hex')+'.tmp';
 const temp=file+suffix;
 const tempBackup=backup+suffix;
 let hadExisting=present(file);
 try{
  if(hadExisting){
   try{
    if(!stillKnownGood(file))readValidated(file,validate);
    // Never replace a good backup with invalid/corrupted profile bytes.
    fs.copyFileSync(file,tempBackup,fs.constants.COPYFILE_EXCL);
    const bd=fs.openSync(tempBackup,'r+');try{fs.fsyncSync(bd)}finally{fs.closeSync(bd)}
    renameWithRetry(tempBackup,backup);
   }catch(error){
    if(error instanceof SyntaxError||['profile-too-large','profile-not-object','profile-invalid-schema'].includes(error.message)){
     // A corrupt primary was previously recovered from .bak. Quarantine its
     // bytes rather than silently deleting potentially recoverable user data.
     fs.renameSync(file,file+'.corrupt-'+Date.now());
     hadExisting=false;
    }else throw error;
   }
  }
  writeDurable(temp,json);
  renameWithRetry(temp,file);
  rememberWritten(file);
  syncParentDirectory(file);
  return true;
 }finally{
  for(const filePath of [temp,tempBackup]){
   try{fs.unlinkSync(filePath)}catch(e){if(e.code!=='ENOENT')console.warn('Temporary profile cleanup failed:',fileErrorCode(e))}
  }
 }
}
// The same crash-safe save with the disk work (backup copy, write, fsync) off the main
// thread, for frequent background saves. The snapshot is taken at once; the rename
// happens only while stillCurrent() says no newer save has started since.
async function saveProfileStoreAsync(file,value,validate=profileObject,stillCurrent=()=>true,options={}){
 if(options&&Object.hasOwn(options,'safeStorage'))return saveProtectedProfileAsync(file,value,validate,stillCurrent,options.safeStorage);
 if(!profileObject(value))throw Error('invalid-profile');
 if(!validate(value))throw Error('profile-invalid-schema');
 const json=JSON.stringify(value,null,2);
 if(Buffer.byteLength(json)>MAX_PROFILE_BYTES)throw Error('profile-too-large');
 const fsp=fs.promises,backup=file+'.bak';
 const suffix='.'+process.pid+'.'+require('node:crypto').randomBytes(5).toString('hex')+'.tmp';
 const temp=file+suffix,tempBackup=backup+suffix;
 try{
  if(await presentAsync(file)){
   if(!await stillKnownGoodAsync(file)){
    // A file this process did not write is checked synchronously, the rare slow path.
    try{readValidated(file,validate)}
    catch(error){if(error instanceof SyntaxError||['profile-too-large','profile-not-object','profile-invalid-schema'].includes(error.message))return saveProfileStore(file,value,validate);throw error}
   }
   await fsp.copyFile(file,tempBackup,fs.constants.COPYFILE_EXCL);
   const bd=await fsp.open(tempBackup,'r+');try{await bd.sync()}finally{await bd.close()}
   if(!await renameWhenCurrent(tempBackup,backup,stillCurrent))return false;
  }
  const fd=await fsp.open(temp,'wx',0o600);
  try{await fd.writeFile(json,'utf8');await fd.sync()}finally{await fd.close()}
  if(!await renameWhenCurrent(temp,file,stillCurrent))return false;
  await rememberWrittenAsync(file);
  await syncParentDirectoryAsync(file);
  return true;
 }finally{
  for(const filePath of [temp,tempBackup])await fsp.unlink(filePath).catch(e=>{if(e.code!=='ENOENT')console.warn('Temporary profile cleanup failed:',fileErrorCode(e))});
 }
}
// Encrypted save used by KINAN's live profile. Order: encrypt, write temp + fsync, verify the
// temp by decrypting and validating it, then rotate a protected backup, then replace the primary.
// Any failure before the last rename leaves the original primary and the last good backup intact.
// Existing legacy .bak files are left byte-for-byte untouched; a newly created backup is protected.
async function saveProtectedProfileAsync(file,value,validate,stillCurrent,safeStorage){
 if(!profileObject(value))throw Error('invalid-profile');
 const clean=PROTECTION.sanitizeProfile(value);
 if(!validate(clean))throw Error('profile-invalid-schema');
 const plainJSON=JSON.stringify(clean);
 if(Buffer.byteLength(plainJSON)>MAX_PROFILE_BYTES)throw Error('profile-too-large');
 const envelope=await PROTECTION.protectProfile(clean,safeStorage);
 const json=JSON.stringify(envelope,null,2);
 if(Buffer.byteLength(json)>MAX_STORED_BYTES)throw Error('profile-too-large');
 const fsp=fs.promises,legacyBackup=file+'.bak';
 const suffix='.'+process.pid+'.'+require('node:crypto').randomBytes(5).toString('hex')+'.tmp';
 const temp=file+suffix;
 let backup=legacyBackup,tempBackup=null;
 const primaryExists=await presentAsync(file);
 let primary=null;
 if(primaryExists){
  try{
   const raw=JSON.parse((await readProfileBytes(file)).toString('utf8').replace(/^\uFEFF/,''));
   refuseFutureEnvelope(raw);
   if(!profileObject(raw))primary={valid:false,corrupt:true};
   else if(PROTECTION.isProtectedProfile(raw)){
    let current;
    try{current=await PROTECTION.unprotectProfile(raw,safeStorage)}
    catch(cause){throw Object.assign(Error('KINAN_PROFILE_PROTECTION_LOCKED'),{code:'KINAN_PROFILE_PROTECTION_LOCKED',cause})}
    primary=profileObject(current)&&validate(current)?{valid:true,legacy:false,value:current}:{valid:false,corrupt:true};
   }else{
    const current=PROTECTION.sanitizeProfile(raw);
    primary=validate(current)?{valid:true,legacy:true,value:current}:{valid:false,corrupt:true};
   }
  }catch(error){
   if(error.code==='KINAN_PROFILE_PROTECTION_LOCKED'||error.code==='KINAN_PROFILE_VERSION_UNSUPPORTED'||refuseUnverifiedInput(error))throw error;
   primary={valid:false,corrupt:true};
  }
 }
 try{
  // 1. Write and flush the new primary candidate. Nothing else changes yet.
  await writeDurableAsync(temp,json);
  // 2. Verify the candidate by reading, decrypting and validating it before any replacement.
  const verified=await readStoredAsync(temp,validate,{safeStorage,sanitize:false});
  if(JSON.stringify(verified)!==plainJSON)throw Error('profile-verification-failed');
  if(!await stillCurrent())return false;
  // 3. Prepare a protected backup of the previous good primary.
  let backupText=null;
  if(primaryExists&&primary?.valid){
   // Keep an original legacy .bak unchanged, but never leave it as the only recovery point.
   if(await presentAsync(legacyBackup)){
    let existingProtected=false;
    try{const old=JSON.parse((await readProfileBytes(legacyBackup)).toString("utf8").replace(/^\uFEFF/,""));refuseFutureEnvelope(old);existingProtected=PROTECTION.isProtectedProfile(old)}catch(error){if(error.code==="KINAN_PROFILE_VERSION_UNSUPPORTED"||refuseUnverifiedInput(error))throw error}
    if(!existingProtected)backup=file+".protected.bak";
   }
   if(await presentAsync(file+".protected.bak"))backup=file+".protected.bak";
   if(backup!==legacyBackup&&await presentAsync(backup)){
    try{await readStoredAsync(backup,validate,{safeStorage,sanitize:false})}catch(error){
     if(error.code==="KINAN_PROFILE_VERSION_UNSUPPORTED"||error.code==="KINAN_PROFILE_PROTECTION_LOCKED"||refuseUnverifiedInput(error))throw error;
     // A well-formed primary can refresh corrupted recovery bytes, not an inaccessible envelope.
     if(error.code&&error.code!=="ENOENT")throw error;
    }
   }
   if(primary.legacy){const oldEnvelope=await PROTECTION.protectProfile(primary.value,safeStorage);backupText=JSON.stringify(oldEnvelope,null,2)}
   else backupText=(await readProfileBytes(file)).toString("utf8");
  }
  if(backupText!==null){
   tempBackup=backup+suffix;
   if(Buffer.byteLength(backupText)>MAX_STORED_BYTES)throw Error('profile-too-large');
   await writeDurableAsync(tempBackup,backupText);
   await readStoredAsync(tempBackup,validate,{safeStorage,sanitize:false});
   if(!await stillCurrent())return false;
   if(!await renameWhenCurrent(tempBackup,backup,stillCurrent))return false;
  }
  // 4. Quarantine a corrupt primary only after the new candidate and backup are verified.
  if(primaryExists&&primary?.corrupt){
   if(!await stillCurrent())return false;
   await renameWithRetry(file,file+'.corrupt-'+Date.now());
  }
  // 5. Final atomic replacement of the primary.
  if(!await renameWhenCurrent(temp,file,stillCurrent))return false;
  await rememberWrittenAsync(file);
  await syncParentDirectoryAsync(file);
  return true;
 }finally{
  for(const filePath of [temp,tempBackup].filter(Boolean))await fsp.unlink(filePath).catch(e=>{if(e.code!=='ENOENT')console.warn('Temporary profile cleanup failed:',fileErrorCode(e))});
 }
}
module.exports={loadProfileStore,loadProfileStoreAsync,saveProfileStore,saveProfileStoreAsync};
