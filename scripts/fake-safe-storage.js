'use strict';
// A stand-in for Electron's safeStorage in QA scripts (owner 2026-12-07: the async API only). It writes and reads
// Chromium's "v10" format with the fixed Linux key (AES-128-CBC, PBKDF2-SHA1 "peanuts"/"saltysalt", IV of 16 spaces),
// the format Electron 45.5.0's encryptString wrote here, so blobs saved by the old synchronous API (scripts/safe-crypto-qa.js
// fixtures) read back through it. The deprecated synchronous calls throw: code under test must not use them.
const crypto=require('node:crypto');
const KEY=crypto.pbkdf2Sync('peanuts','saltysalt',1,16,'sha1'),IV=Buffer.alloc(16,32);
function v10Encrypt(text){const c=crypto.createCipheriv('aes-128-cbc',KEY,IV);return Buffer.concat([Buffer.from('v10'),c.update(String(text),'utf8'),c.final()])}
function v10Decrypt(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.subarray(0,3).toString()!=='v10')throw Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.');
 const d=crypto.createDecipheriv('aes-128-cbc',KEY,IV);return Buffer.concat([d.update(bytes.subarray(3)),d.final()]).toString('utf8');
}
// available: what isAsyncEncryptionAvailable answers; backend: getSelectedStorageBackend; delay: ms each async call takes.
// failEncrypt / failDecrypt (and available) may be functions, read on every call.
function fakeSafeStorage({available=true,backend='gnome_libsecret',delay=0,failEncrypt=false,failDecrypt=false}={}){
 const flag=v=>typeof v==='function'?v():v;
 const wait=()=>delay?new Promise(r=>setTimeout(r,delay)):Promise.resolve();
 const calls={available:0,encrypt:0,decrypt:0};
 const sync=name=>()=>{throw Error('deprecated synchronous safeStorage.'+name+' called')};
 return {calls,
  isAsyncEncryptionAvailable:async()=>{calls.available++;await wait();return flag(available)},
  getSelectedStorageBackend:()=>backend,
  encryptStringAsync:async text=>{calls.encrypt++;await wait();if(flag(failEncrypt)||!flag(available))throw Error('Encryption is not available.');return v10Encrypt(text)},
  decryptStringAsync:async bytes=>{calls.decrypt++;await wait();if(flag(failDecrypt))throw Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.');return {shouldReEncrypt:false,result:v10Decrypt(bytes)}},
  isEncryptionAvailable:sync('isEncryptionAvailable'),encryptString:sync('encryptString'),decryptString:sync('decryptString')};
}
module.exports={fakeSafeStorage,v10Encrypt,v10Decrypt};
