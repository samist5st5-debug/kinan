'use strict';
// Whether safeStorage can encrypt (B15). Electron 45 deprecates the sync safeStorage.isEncryptionAvailable() in favour of
// isAsyncEncryptionAvailable(). Code that needs a sync answer (the VPN account and the personal WireGuard profiles) reads the
// cached result here: main primes it once after app ready with prepareEncryption(safeStorage). Until the async answer is
// known the answer is "not available" (never plain text) and the check is started. A runtime without the async API counts
// as unavailable (owner 2026-12-07: no deprecated sync safeStorage call is left; encryption goes through safe-crypto.js).
const known=new WeakMap(),pending=new WeakMap();
function prepareEncryption(safeStorage){
 if(!safeStorage||typeof safeStorage!=='object')return Promise.resolve(false);
 if(known.has(safeStorage))return Promise.resolve(known.get(safeStorage));
 if(pending.has(safeStorage))return pending.get(safeStorage);
 if(typeof safeStorage.isAsyncEncryptionAvailable!=='function'){known.set(safeStorage,false);return Promise.resolve(false)}
 const promise=Promise.resolve().then(()=>safeStorage.isAsyncEncryptionAvailable()).then(value=>!!value,()=>false)
  .then(value=>{known.set(safeStorage,value);pending.delete(safeStorage);return value});
 pending.set(safeStorage,promise);
 return promise;
}
function encryptionAvailable(safeStorage){
 if(!safeStorage||typeof safeStorage!=='object')return false;
 if(typeof safeStorage.isAsyncEncryptionAvailable!=='function')return false;
 if(known.has(safeStorage))return known.get(safeStorage);
 void prepareEncryption(safeStorage);
 return false;
}
module.exports={prepareEncryption,encryptionAvailable};
