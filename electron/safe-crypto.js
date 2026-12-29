'use strict';
// Electron's safeStorage through its async API (owner 2026-12-07). Electron 45.5.0 deprecates the synchronous
// encryptString / decryptString; their async replacements read and write the same format, so nothing stored before has
// to be converted:
// - electron.d.ts (45.5.0): "Data encrypted with safeStorage.encryptString can be decrypted with
//   safeStorage.decryptStringAsync."
// - Windows: the async encryptor is Chromium's os_crypt_async with its DPAPIKeyProvider, which reads the same key as the
//   sync OSCrypt (Local State "os_crypt.encrypted_key", DPAPI-protected) and tags data "v10", the sync prefix
//   (components/os_crypt/async/browser/dpapi_key_provider.cc: "must match kEncryptionVersionPrefix in os_crypt_win.cc to
//   ensure data is compatible"; Electron registers it in shell/browser/browser_process_impl.cc CreateOSCryptAsync).
// - Measured here (Linux, Electron 45.5.0): a blob written by encryptString reads back with decryptStringAsync and the
//   other way round, both "v10" (scripts/safe-crypto-qa.js keeps such blobs as fixtures).
// Nothing is ever written without the system's protection: when it is unavailable encrypt() refuses (fail closed), and a
// "basic_text" backend (a fixed key, no protection) counts as unavailable on every platform, as it did for the sync API. A
// safeStorage without the async API (older Electron) counts as unavailable too: no deprecated sync call is left.
// Synchronous readers (the vault, field memory, VPN account, subtitle keys) read what this module already decrypted
// (peek); main decrypts every stored blob once at start (warm) before the first window, and every blob written here is
// remembered with its text, so a read right after a write sees it. A blob not decrypted yet reads as "locked" (never as
// empty), and is decrypted in the background.
const {prepareEncryption,encryptionAvailable}=require('./safe-storage-check.js');
const MEMO_LIMIT=24;
const memos=new WeakMap();
function memoOf(safeStorage){let m=memos.get(safeStorage);if(!m){m=new Map();memos.set(safeStorage,m)}return m}
function remember(safeStorage,blob,text){
 const m=memoOf(safeStorage);m.delete(blob);m.set(blob,text);
 while(m.size>MEMO_LIMIT)m.delete(m.keys().next().value);
}
const hasAsync=s=>typeof s?.encryptStringAsync==='function'&&typeof s?.decryptStringAsync==='function';
// Chromium's plain-text backend names itself wherever it runs (Windows and macOS answer "unknown"), so a storage that
// says basic_text is refused on every platform, not only on Linux: the sign-in checkpoint check asks the same question
// on every platform and must stay fail-closed there.
function weakBackend(safeStorage){
 try{return safeStorage.getSelectedStorageBackend?.()==='basic_text'}catch{return false}
}
// Whether encryption is really available (async answer, then the backend).
async function ready(safeStorage){
 if(!safeStorage||typeof safeStorage!=='object'||!hasAsync(safeStorage))return false;
 let ok=false;try{ok=await prepareEncryption(safeStorage)}catch{ok=false}
 return !!ok&&!weakBackend(safeStorage);
}
// The same answer synchronously, once ready() (or prepareEncryption) has run; "no" until then.
function available(safeStorage){return hasAsync(safeStorage)&&encryptionAvailable(safeStorage)&&!weakBackend(safeStorage)}
// text -> base64 ciphertext. Throws when the system's protection is unavailable (never returns plain text).
// {remember:false} for large data no synchronous reader needs (the sign-in checkpoints).
async function encrypt(safeStorage,text,{remember:keep=true}={}){
 if(typeof text!=='string')throw TypeError('safe-crypto: text must be a string');
 if(!await ready(safeStorage))throw Error('safe-crypto: encryption unavailable');
 const bytes=await safeStorage.encryptStringAsync(text);
 if(!Buffer.isBuffer(bytes)||(!bytes.length&&text.length))throw Error('safe-crypto: encryption failed');
 const blob=bytes.toString('base64');if(keep)remember(safeStorage,blob,text);return blob;
}
// base64 ciphertext -> text. Throws when it cannot be decrypted (the blob stays untouched for the caller, and is marked
// failed: peek no longer retries it in the background; an explicit decrypt tries again).
const pending=new WeakMap(),failures=new WeakMap();
function failedSet(safeStorage){let s=failures.get(safeStorage);if(!s){s=new Set();failures.set(safeStorage,s)}return s}
// Whether the last decrypt of this blob failed (then it is unreadable, not merely "not decrypted yet").
function failed(safeStorage,blob){return !!safeStorage&&!!failures.get(safeStorage)?.has(blob)}
async function decrypt(safeStorage,blob,{remember:keep=true}={}){
 if(typeof blob!=='string'||!blob)throw Error('safe-crypto: no data');
 const known=peek(safeStorage,blob,{start:false});if(known!==undefined)return known;
 let byBlob=pending.get(safeStorage);if(!byBlob){byBlob=new Map();pending.set(safeStorage,byBlob)}
 if(byBlob.has(blob))return byBlob.get(blob);
 const run=(async()=>{
  if(!await ready(safeStorage))throw Error('safe-crypto: encryption unavailable');
  const bytes=Buffer.from(blob,'base64');
  let text;
  try{text=(await safeStorage.decryptStringAsync(bytes))?.result}catch(error){failedSet(safeStorage).add(blob);throw error}
  if(typeof text!=='string'){failedSet(safeStorage).add(blob);throw Error('safe-crypto: decryption failed')}
  failures.get(safeStorage)?.delete(blob);
  if(keep)remember(safeStorage,blob,text);return text;
 })();
 byBlob.set(blob,run);
 run.then(()=>byBlob.delete(blob),()=>byBlob.delete(blob));
 return run;
}
// What decrypt() already answered for this blob, or undefined (then a background decrypt starts).
function peek(safeStorage,blob,{start=true}={}){
 if(!safeStorage||typeof blob!=='string'||!blob)return undefined;
 const m=memos.get(safeStorage);
 if(m&&m.has(blob)){const text=m.get(blob);m.delete(blob);m.set(blob,text);return text}
 if(start&&!failed(safeStorage,blob))void decrypt(safeStorage,blob).catch(()=>{});
 return undefined;
}
// Decrypts these blobs now (start-up, before the first window); failures stay unreadable, never empty.
async function warm(safeStorage,blobs){
 const list=[...new Set((blobs||[]).filter(b=>typeof b==='string'&&b))];
 const results=await Promise.allSettled(list.map(b=>decrypt(safeStorage,b)));
 return results.filter(r=>r.status==='fulfilled').length;
}
module.exports={ready,available,encrypt,decrypt,peek,warm,failed,weakBackend,MEMO_LIMIT};
