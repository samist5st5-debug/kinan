'use strict';
// Pages wait on the main process; this guards the two things that kept it busy on every page load:
// a site icon fetched, decoded and saved again although cached, and the synchronous profile save.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createWebsiteIconService}=require('../electron/site-icons.js');
const {saveProfileStore,saveProfileStoreAsync,loadProfileStore}=require('../electron/profile-store.js');
(async()=>{
 // 1. Site icons: one fetch per icon address, no save when nothing changed.
 const png='data:image/png;base64,'+Buffer.from('icon').toString('base64');
 const image={isEmpty:()=>false,resize:()=>({toDataURL:()=>png})};
 let fetches=0,saves=0;
 const fetcher=async()=>{fetches++;return new Response(Buffer.from('\x89PNG'),{status:200,headers:{'content-type':'image/png'}})};
 const icons=createWebsiteIconService({createFromBuffer:()=>image},{},()=>saves++,fetcher);
 const [a,b]=await Promise.all([icons.remember('https://example.com/a','https://example.com/favicon.ico'),icons.remember('https://example.com/b','https://example.com/favicon.ico')]);
 assert.equal(a,png);assert.equal(b,png);assert.equal(fetches,1,'concurrent reports share one fetch');assert.equal(saves,1);
 await icons.remember('https://example.com/c','https://example.com/favicon.ico');
 assert.equal(fetches,1,'a cached icon from the same address is not fetched again');
 await icons.remember('https://example.com/d','https://example.com/new.png');
 assert.equal(fetches,2,'a new icon address is fetched');assert.equal(saves,1,'an identical icon is not saved again');
 // 2. Background save: same file format, superseded writes leave the newer file alone.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-wait-')),file=path.join(dir,'kinan-data.json');
 try{
  saveProfileStore(file,{n:1});
  assert.equal(await saveProfileStoreAsync(file,{n:2}),true);
  assert.deepEqual(loadProfileStore(file).value,{n:2});
  assert.deepEqual(JSON.parse(fs.readFileSync(file+'.bak','utf8')),{n:1},'the previous good file is the backup');
  let current=true;const pending=saveProfileStoreAsync(file,{n:3},undefined,()=>current);
  current=false;saveProfileStore(file,{n:4});
  assert.equal(await pending,false,'an older background write does not replace a newer save');
  assert.deepEqual(loadProfileStore(file).value,{n:4});
  // A file changed outside KINAN is checked again: a corrupt one is quarantined, never backed up.
  fs.writeFileSync(file,'{broken');
  assert.equal(await saveProfileStoreAsync(file,{n:5}),true);
  assert.deepEqual(loadProfileStore(file).value,{n:5});
  assert.ok(fs.readdirSync(dir).some(name=>name.includes('.corrupt-')));
  assert.deepEqual(fs.readdirSync(dir).filter(name=>name.endsWith('.tmp')),[],'no temporary files left');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 // 3. main.js: background saves never block pages, and quitting awaits the pending checkpoint.
 const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8').replace(/\r\n/g,'\n');
 assert.ok(main.includes('persistTimer=setTimeout(()=>{persistTimer=null;persistTimerDue=0;persistInBackground()},delay)'),'a queued save clears its deadline and calls the background writer');
 const flush=main.split('async function flushPersist(){')[1]?.split('function saveFailed')[0]||'';
 assert.match(flush,/^if\(SAFE_MODE\)return true;/,'safe mode never queues a persistent flush');
 assert.match(flush,/if\(persistTimer\|\|backgroundSave\|\|backgroundFailures\)return persistNow\(\);if\(durablePending\)return durableSave;/,
  'quit returns the bounded encrypted checkpoint or waits for the durable write already in flight');
 assert.ok(main.includes("errorLog.write('main-stall'"));
 assert.ok(main.includes('late>=200&&late<STALL_SLEEP_MS'),'a sleeping computer is not logged as a stall');
 assert.ok(!/siteIconSaveTimer=null;persist\(\)\},900/.test(main),'site icons do not force a synchronous save');
 console.log('OK pages do not wait on cached icons or background profile saves.');
})().catch(error=>{console.error(error);process.exit(1)});
