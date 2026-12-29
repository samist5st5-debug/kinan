'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const SAFE=require('./safe-crypto.js'),DPAPI=require('./orphan-recovery-dpapi.js');
const {createRecoveryJournal}=require('./orphan-recovery-journal.js');
const KEY_LIMIT=8192;
function directory(dir){const s=fs.lstatSync(dir,{bigint:true});if(!s.isDirectory()||s.isSymbolicLink()||!s.ino)throw Error('recovery-directory-invalid');return [s.dev,s.ino,s.birthtimeNs].map(String).join(':')}
function same(a,b){return ['dev','ino','birthtimeNs','size','mtimeNs','ctimeNs'].every(k=>a[k]===b[k])&&a.nlink===1n&&b.nlink===1n}
function readKey(file){
 const expected=fs.lstatSync(file,{bigint:true});if(!expected.isFile()||expected.nlink!==1n||expected.size>BigInt(KEY_LIMIT)||expected.size<1n)throw Error('recovery-key-invalid');
 const fd=fs.openSync(file,'r');try{
  if(!same(expected,fs.fstatSync(fd,{bigint:true})))throw Error('recovery-key-changed');
  const b=Buffer.alloc(Number(expected.size));let n=0;while(n<b.length){const got=fs.readSync(fd,b,n,b.length-n,n);if(!got)throw Error('recovery-key-short');n+=got}
  if(!same(expected,fs.fstatSync(fd,{bigint:true}))||!same(expected,fs.lstatSync(file,{bigint:true})))throw Error('recovery-key-changed');
  return b.toString('utf8');
 }finally{fs.closeSync(fd)}
}
async function openProtectedRecoveryJournal({profileDir,safeStorage,helperPath}){
 if(process.platform!=='win32'&&!await SAFE.ready(safeStorage))throw Error('recovery-key-unavailable');
 const profileId=directory(profileDir),root=path.join(profileDir,'clip-recovery-v1'),keyFile=path.join(root,'key-v1');
 try{fs.mkdirSync(root,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
 const rootId=directory(root);
 let encrypted;
 try{encrypted=readKey(keyFile)}catch(e){
  if(e.code!=='ENOENT')throw e;
  // A missing key alongside existing records is not a fresh store. Never overwrite
  // or generate a replacement that would lock these records permanently.
  if(fs.readdirSync(root).length)throw Error('recovery-key-missing');
  const key=crypto.randomBytes(32);try{encrypted=process.platform==='win32'?await DPAPI.protect(key,helperPath):await SAFE.encrypt(safeStorage,key.toString('hex'),{remember:false})}finally{key.fill(0)}
  if(directory(profileDir)!==profileId||directory(root)!==rootId)throw Error('recovery-directory-changed');
  let fd;try{fd=fs.openSync(keyFile,'wx',0o600);fs.writeFileSync(fd,encrypted);fs.fsyncSync(fd)}finally{if(fd!==undefined)fs.closeSync(fd)}
 }
 if(directory(profileDir)!==profileId||directory(root)!==rootId)throw Error('recovery-directory-changed');
 let key;if(encrypted.startsWith(DPAPI.PREFIX))key=await DPAPI.unprotect(encrypted,helperPath);else{const hex=await SAFE.decrypt(safeStorage,encrypted,{remember:false});if(!/^[a-f0-9]{64}$/.test(hex))throw Error('recovery-key-invalid');key=Buffer.from(hex,'hex')}
 if(directory(profileDir)!==profileId||directory(root)!==rootId)throw Error('recovery-directory-changed');
 try{if(key.length!==32)throw Error('recovery-key-invalid');return createRecoveryJournal({root,key})}finally{key.fill(0)}
}
module.exports={openProtectedRecoveryJournal};
