'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vault=require('../electron/vault/secure-vault.js');
const chrome=require('../electron/chrome-import.js');

const {fakeSafeStorage}=require('./fake-safe-storage.js');
(async()=>{
// The async safeStorage API (owner 2026-12-07): encode is async, read answers what is decrypted (warmed at start).
const fakeStorage=fakeSafeStorage();
const first=vault.normalizeEntry({category:'password',origin:'https://example.com/login',username:'u',password:'p'});
assert(first&&first.origin==='https://example.com/login');
const encoded=await vault.encode([first],fakeStorage);
assert.equal(encoded.method,'safeStorage');
assert.equal(vault.decode(encoded,fakeStorage)[0].password,'p','written blob reads back at once');
// A fresh process: the stored vault is locked (never empty) until decrypted, then reads.
{const fresh=fakeSafeStorage();await require('../electron/safe-storage-check.js').prepareEncryption(fresh);
 const raw={...encoded,data:(await vault.encode([first],fakeSafeStorage())).data};
 const before=vault.read(raw,fresh);assert.equal(before.ok,false);assert.equal(before.error,'KINAN_VAULT_LOCKED');
 const after=await vault.readAsync(raw,fresh);assert.equal(after.ok,true);assert.equal(after.entries[0].password,'p');}
// Unreadable ciphertext stays a recovery case, never an empty vault.
{const broken=fakeSafeStorage({failDecrypt:true});await require('../electron/safe-storage-check.js').prepareEncryption(broken);
 const r=await vault.readAsync({version:1,method:'safeStorage',data:Buffer.from('v10garbage').toString('base64')},broken);
 assert.equal(r.ok,false);assert.equal(r.error,'KINAN_VAULT_RECOVERY_REQUIRED');}
// JSON parse errors may quote the decrypted input. Diagnostics must never print those fragments.
{
 const storage=fakeSafeStorage();
 await require('../electron/safe-storage-check.js').prepareEncryption(storage);
 const data=require('./fake-safe-storage.js').v10Encrypt('VAULT42').toString('base64');
 const warnings=[],warn=console.warn;
 try{
  console.warn=(...args)=>warnings.push(args.join(' '));
  const result=await vault.readAsync({version:1,method:'safeStorage',data},storage);
  assert.equal(result.error,'KINAN_VAULT_RECOVERY_REQUIRED');
 }finally{console.warn=warn}
 assert(warnings.length>0&&warnings.every(line=>!line.includes('VAULT42')),'redact corrupt vault data in warnings');
}
const full=Array.from({length:vault.MAX_ENTRIES},(_,i)=>({category:'password',origin:'https://capacity.example',username:'saved-'+i,password:'fixture'}));
const atCapacity=vault.mergeImported(full,[{category:'password',origin:'https://capacity.example',username:'new',password:'fixture'}]);
assert.equal(atCapacity.entries.length,vault.MAX_ENTRIES);
assert.equal(atCapacity.added,0,'only entries kept on disk are reported as added');
assert.equal(atCapacity.skipped,1,'an entry not stored because of the cap is reported as skipped');
const merged=vault.mergeImported([first],[{category:'password',origin:'https://new.example',username:'n',password:'q'}]);
assert.equal(merged.added,1);assert.equal(merged.entries.length,2);
const stored={...first,title:'Saved label',notes:'Saved note',lastUsedAt:123};
const conflicting={category:'password',origin:'https://EXAMPLE.com:443',username:'u',password:'new password',title:'Imported label'};
const conflict=vault.mergeImported([stored],[conflicting]);
assert.equal(conflict.skipped,1);
assert.equal(conflict.entries.length,1,'a legacy path and its canonical origin do not create a competing entry');
assert.equal(conflict.entries[0].password,stored.password);
assert.equal(conflict.entries[0].notes,stored.notes);
const missing=vault.mergeImported([{...stored,password:''}],[conflicting]);
assert.equal(missing.updated,1);
assert.equal(missing.entries[0].password,conflicting.password);
for(const name of ['id','createdAt','lastUsedAt','title','notes','origin'])assert.equal(missing.entries[0][name],stored[name],name+' remains unchanged');
const duplicate=vault.mergeImported([stored,{...stored,id:'older',password:''}],[conflicting]);
assert.equal(duplicate.skipped,1,'an empty duplicate cannot compete with a saved password');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vault-'));
try{
 const csv=path.join(dir,'passwords.csv');
 fs.writeFileSync(csv,'name,url,username,password\nExample,https://example.com,alice,secret\n');
 const imported=chrome.parseChromePasswordsCsv(csv);assert.equal(imported[0].username,'alice');
 const bookmarks=path.join(dir,'Bookmarks');
 fs.writeFileSync(bookmarks,JSON.stringify({roots:{bookmark_bar:{children:[{type:'url',name:'Example',url:'https://example.com'}]},other:{children:[]}}}));
 const parsed=chrome.parseChromeBookmarksFile(bookmarks);assert.equal(parsed.bookmarks.length,1);
}finally{fs.rmSync(dir,{recursive:true,force:true})}
console.log('OK secure vault, Chrome import parsing, merge and encrypted round-trip.');
})().catch(e=>{console.error(e);process.exit(1)});
