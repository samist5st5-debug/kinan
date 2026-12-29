'use strict';
const {fileErrorCode}=require('../error-log.js');
const {liveStore}=require('../live-store.js');
// Field memory (see field-history.js): values typed into form fields, per site and field, suggested again
// while typing in the same field. Kept decrypted only in memory; on disk it is encrypted with the system's
// protection, and when that is unavailable it is not written at all (like the vault).
// Moved out of main.js with the code unchanged; main reads and replaces the memory only through this object.
const VAULT=require('./secure-vault.js');
const FIELD_HISTORY=require('./field-history.js');
const SAFE=require('../safe-crypto.js');

// getStore() is current profile data; persist() saves it now, persistSoon() saves it soon; safeStorage is Electron's
function createFieldMemory({getStore,persist,persistSoon,safeStorage}){
 const store=liveStore(getStore);
let fieldMemory={},fieldMemoryTimer=null,fieldMemoryReadable=true;
function loadFieldMemory(){
  const raw=store.fieldHistory;
  fieldMemoryReadable=!raw;
  if(!raw)return {};
  if(raw.method!=='safeStorage'||typeof raw.data!=='string'||!VAULT.encryptionAvailable(safeStorage))return {};
  // Decrypted by main at start (safe-crypto.js warm, the async safeStorage API); not decrypted = unreadable, never empty.
  const text=SAFE.peek(safeStorage,raw.data);if(text===undefined)return {};
  try{
    const parsed=JSON.parse(text);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return {};
    const memory=FIELD_HISTORY.normalize(parsed);fieldMemoryReadable=true;return memory;
  }catch{return {}}
}
// Async (safeStorage.encryptStringAsync through safe-crypto.js). save(true) resolves to whether it was saved; save()
// schedules a write in 1.5 s. Writes run one after another, each with the memory as it is when it starts.
let fieldMemoryQueue=Promise.resolve(false);
function saveFieldMemory(now=false){
  if(fieldMemoryTimer){clearTimeout(fieldMemoryTimer);fieldMemoryTimer=null}
  const write=async()=>{
    if(!fieldMemoryReadable||!VAULT.encryptionAvailable(safeStorage))return false;
    const memory=fieldMemory,previous=store.fieldHistory;
    try{
      const text=JSON.stringify(memory);
      if(Buffer.byteLength(text)>FIELD_HISTORY.MAX_MEMORY_BYTES)return false;
      const next=Object.keys(memory).length?{version:1,method:'safeStorage',data:await SAFE.encrypt(safeStorage,text)}:undefined;
      if(next)store.fieldHistory=next;else delete store.fieldHistory;
      if(!now){persistSoon();return true}
      if(await persist())return true;
    }catch(error){console.warn('Field history save failed:',fileErrorCode(error));return false}
    if(previous===undefined)delete store.fieldHistory;else store.fieldHistory=previous;
    return false;
  };
  const queued=()=>(fieldMemoryQueue=fieldMemoryQueue.catch(()=>false).then(write));
  if(now)return queued();
  fieldMemoryTimer=setTimeout(()=>{fieldMemoryTimer=null;void queued()},1500);
  return Promise.resolve(true);
}
 return {
  get memory(){return fieldMemory},
  set memory(value){fieldMemory=value},
  get readable(){return fieldMemoryReadable},
  // Read from disk into memory (at startup) and write what is pending (when the application quits; resolves when written).
  reload(){fieldMemory=loadFieldMemory()},
  save:saveFieldMemory,
  flush(){return fieldMemoryTimer?saveFieldMemory(true):fieldMemoryQueue.catch(()=>false)},
  // Remembered only in normal windows, and only while the user keeps it on.
  enabledFor:p=>!!p&&!p.private&&store.fieldHistoryEnabled!==false
 };
}
module.exports={createFieldMemory};
