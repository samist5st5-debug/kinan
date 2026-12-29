'use strict';
const {createTempDir}=require('./fixtures/temp-dir');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {loadProfileStore,saveProfileStore}=require('../electron/profile-store.js');
function tests(){
 const {dir,dispose}=createTempDir('kinan-profile-qa-');
 const file=path.join(dir,'kinan-data.json');
 try{
  assert.equal(loadProfileStore(file).status,'new');
  const first={bookmarks:[{url:'https://example.org/',title:'Existing'}],
   history:[{url:'https://example.org/',at:1}],apps:[{id:'old'}],
   sitePermissions:{'https://example.org':{notifications:'allow'}},language:'ar'};
  saveProfileStore(file,first);
  assert.deepEqual(loadProfileStore(file).value,first);
  const second={...first,searchEngine:'duckduckgo'};
  saveProfileStore(file,second);
  assert.deepEqual(loadProfileStore(file).value,second);
  assert.deepEqual(JSON.parse(fs.readFileSync(file+'.bak','utf8')),first);
  fs.writeFileSync(file,'{"bookmarks":[{"url":"TRUNCATED"}', 'utf8');
  const recovered=loadProfileStore(file);
  assert.equal(recovered.status,'recovered');
  assert.deepEqual(recovered.value,first);
  // The next write quarantines corrupt bytes and recovers without losing data.
  saveProfileStore(file,{...recovered.value,searchEngine:'bing'});
  assert(fs.readdirSync(dir).some(name=>name.startsWith('kinan-data.json.corrupt-')));
  assert.equal(loadProfileStore(file).value.bookmarks[0].url,'https://example.org/');
  assert.deepEqual(JSON.parse(fs.readFileSync(file+'.bak','utf8')),first);
  fs.writeFileSync(file,'{invalid');
  fs.writeFileSync(file+'.bak','{invalid');
  assert.throws(()=>loadProfileStore(file),e=>e.code==='KINAN_PROFILE_RECOVERY_REQUIRED');
  assert.equal(fs.readFileSync(file,'utf8'),'{invalid');
  assert.equal(fs.readFileSync(file+'.bak','utf8'),'{invalid');
  assert.throws(()=>saveProfileStore(file,[]),/invalid-profile/);
  // A crashed save leaves temp files; load removes those of dead processes, keeps a live one's.
  fs.writeFileSync(file,JSON.stringify(first));
  const dead=path.join(dir,'kinan-data.json.999999.0123456789.tmp'),deadBak=path.join(dir,'kinan-data.json.bak.999999.abcdefabcd.tmp');
  const live=path.join(dir,'kinan-data.json.'+process.pid+'.0123456789.tmp'),other=path.join(dir,'kinan-data.json.notes.tmp');
  for(const f of [dead,deadBak,live,other])fs.writeFileSync(f,'x');
  assert.equal(loadProfileStore(file).status,'primary');
  assert(!fs.existsSync(dead)&&!fs.existsSync(deadBak),'stale temps of a dead process are removed');
  assert(fs.existsSync(live)&&fs.existsSync(other),'own temps and unrelated files are kept');
  // Windows: a briefly locked file (EPERM/EBUSY) is retried instead of failing the save.
  const realRename=fs.renameSync;let locked=2;
  fs.renameSync=(a,b)=>{if(locked-->0)throw Object.assign(Error('locked'),{code:'EPERM'});return realRename(a,b)};
  try{saveProfileStore(file,{...first,language:'en'})}finally{fs.renameSync=realRename}
  assert.equal(loadProfileStore(file).value.language,'en');
  fs.renameSync=()=>{throw Object.assign(Error('locked'),{code:'EBUSY'})};
  try{assert.throws(()=>saveProfileStore(file,{...first,language:'ar'}),e=>e.code==='EBUSY')}finally{fs.renameSync=realRename}
  assert.equal(loadProfileStore(file).value.language,'en','a lock that never clears still fails closed');
  console.log('PASS profile persistence: atomic write, verified predecessor, backup restore, corrupt quarantine, fail-closed.');
 }finally{dispose()}
}
tests();// Background save: a briefly locked file is retried there too (it is the most frequent save).
(async()=>{
 const {saveProfileStoreAsync}=require('../electron/profile-store.js');
 const {dir,dispose}=createTempDir('kinan-profile-async-');const file=path.join(dir,'kinan-data.json');
 try{
  saveProfileStore(file,{language:'ar'});
  const realRename=fs.renameSync;let locked=2;
  fs.renameSync=(a,b)=>{if(locked-->0)throw Object.assign(Error('locked'),{code:'EBUSY'});return realRename(a,b)};
  try{assert.equal(await saveProfileStoreAsync(file,{language:'en'}),true)}finally{fs.renameSync=realRename}
  assert.equal(loadProfileStore(file).value.language,'en');
  // main.js: nothing is saved before the profile was read, a failed background save is retried and flushed at
  // quit, and a start that fails before the profile is read quits instead of waiting for a second launch.
  const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8').replace(/\r\n/g,'\n');
  assert(/function persist\(\)\{\n\s*if\(!profileReady\)return false;[\s\S]{0,240}?if\(SAFE_MODE\)return true;/.test(main)&&/function persistNow\(\{stillCurrent=\(\)=>true\}=\{\}\)\{\n\s*if\(!profileReady\)return false;[\s\S]{0,240}?if\(SAFE_MODE\)return true;/.test(main)&&/function persistInBackground\(\)\{\n\s*if\(!profileReady\|\|SAFE_MODE\)return;/.test(main),'no save before the profile is read, and safe mode never writes');
  assert(/second-instance[^\n]*--kinan-quit[^\n]*\{app\.quit\(\);return\}if\(!profileReady\|\|!launchesReady\)\{launchQueue\.enqueue\(argv,data,_cwd\);return\}/.test(main),'a second launch cannot open a window on an unread profile (it waits, queued with its folder for relative file paths, until startup is done)');
  const warnings=[],pendingLaunches=[];
  const queue=require('../electron/startup/launch-queue.js').createLaunchQueue(value=>warnings.push(value));
  for(let i=0;i<80;i++)queue.enqueue([String(i)],null,'fixture-dir');
  queue.drain((...args)=>pendingLaunches.push(args));
  assert.equal(pendingLaunches.length,64,'startup launch queue is bounded without releasing the profile gate');
  assert.deepEqual(pendingLaunches.map(([argv])=>argv[0]),Array.from({length:64},(_,i)=>String(i)),'preserve FIFO order');
  assert(pendingLaunches.every(([,data,cwd])=>data===null&&cwd==='fixture-dir'),'preserve data and relative path context');
  queue.drain(()=>pendingLaunches.push('duplicate'));
  assert.equal(pendingLaunches.length,64,'drained launches are not replayed twice');
  assert.equal(warnings.length,1,'queue saturation is recorded only once');
  assert(/backgroundFailures\+\+;persistSoon\(/.test(main)&&/async function flushPersist\(\)\{if\(SAFE_MODE\)return true;if\(persistTimer\|\|backgroundSave\|\|backgroundFailures\)return persistNow\(\);if\(durablePending\)return durableSave;return true\}/.test(main),'failed background saves are retried and written at quit unless safe mode is on');
  assert(/\}\)\.catch\(error=>\{[\s\S]{0,400}if\(!profileReady\)\{[^\n]*app\.exit\(1\)\}/.test(main),'a failed start quits');
  console.log('PASS profile background save: lock retry, no save before load, retried after failure, failed start quits.');
 }finally{dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
