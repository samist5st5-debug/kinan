'use strict';
// Behaviour of the backup IPC module on its own (moved out of main.js): export writes one file, restore asks first, replaces
// main's data only when the save worked (and puts it back when it did not), tells every window, and private windows are refused.
const assert=require('node:assert/strict'),path=require('node:path');
const {registerBackupIpc}=require('../electron/backup-ipc.js');
(async()=>{
 const channels={},events=[];let store={language:'ar',adBlockEnabled:true,adBlockCookies:false,bookmarks:[]},persistOk=true,answer=1,pick={canceled:false,filePaths:['in.json']},saved=null,fileSize=2,fileText='{}',readError=null,writeError=null;
 const win={isDestroyed:()=>false,setTitle:t=>events.push('title:'+t),webContents:{send:(c,v)=>events.push(c+':'+v)}};
 const BACKUP={MAX_BYTES:100,build:s=>({built:s.language}),parse:text=>text==='bad'?null:{ok:true},plan:()=>({n:1}),summary:()=>({bookmarks:1}),apply:()=>({language:'en',adBlockEnabled:false,adBlockCookies:true})};
 registerBackupIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,setStore:next=>{store=next},persist:()=>persistOk,backupValidators:{},
  profiles:new Map([[1,{win,private:false}]]),notify:()=>events.push('notify'),events:{emit:(name,e)=>events.push(name+':'+e.source+':'+e.changedKeys.join()),emitForKeys:(source,keys)=>events.push('keys:'+source+':'+keys.join())},services:{updateSettings:async(id,v)=>events.push('service:'+id+':'+v.enabled)},getAdBlocker:()=>({setCookieBlocking:v=>events.push('cookies:'+v)}),
  nativeText:x=>x,BACKUP,APPLICATION_VERSION:'t',path,app:{getPath:()=>'/dl'},
  fs:{promises:{writeFile:async(f,data)=>{if(writeError)throw writeError;saved={f,data}},stat:async()=>({size:fileSize}),readFile:async()=>{if(readError)throw readError;return fileText}}},
  dialog:{showSaveDialog:async()=>({canceled:false,filePath:'/dl/out.json'}),showOpenDialog:async()=>pick,showMessageBox:async()=>({response:answer})}});
 assert.deepEqual(Object.keys(channels).sort(),['backup-export','backup-import'],'the same two channels as before the move');
 const normal={private:false,win:{}},priv={private:true,win:{}};
 assert.equal((await channels['backup-export'](priv)).status,'unavailable');assert.equal((await channels['backup-import'](priv)).status,'unavailable');
 assert.equal((await channels['backup-export'](normal)).status,'saved');assert.equal(JSON.parse(saved.data).built,'ar','the export is built from the live data');
 pick={canceled:true,filePaths:[]};assert.equal((await channels['backup-import'](normal)).status,'cancelled');pick={canceled:false,filePaths:['in.json']};
 fileSize=1000;assert.equal((await channels['backup-import'](normal)).status,'invalid','an oversized file is refused');fileSize=2;fileText='bad';assert.equal((await channels['backup-import'](normal)).status,'invalid');fileText='{}';
 const before=store;answer=0;assert.equal((await channels['backup-import'](normal)).status,'cancelled');assert.equal(store,before,'declining the confirmation changes nothing');
 answer=1;persistOk=false;assert.equal((await channels['backup-import'](normal)).status,'failed');assert.equal(store,before,'a failed save puts the previous data back');assert.deepEqual(events,[]);
 persistOk=true;const done=await channels['backup-import'](normal);assert.equal(done.status,'restored');assert.equal(store,before,'restore patches the shared object without replacing it');assert.equal(store.language,'en');
 assert(events.includes('service:kinan.adblock:false')&&events.includes('cookies:true'),'ad blocker settings follow the restored data');
 assert(events.includes('store.replaced:backup-import:language,adBlockEnabled,adBlockCookies')&&events.includes('keys:backup-import:language,adBlockEnabled,adBlockCookies')&&events.indexOf('keys:backup-import:language,adBlockEnabled,adBlockCookies')<events.indexOf('notify'),'store.replaced and the restored keys\' events fire, then every window is told');
 // Error messages carry a safe diagnostic code, never a local path (audit B-ش7): a fake file whose
 // failure message contains the user's path is logged as its errno code only, and a failed export
 // answers 'failed' without logging the destination.
 const warnings=[],warn=console.warn;console.warn=(...args)=>warnings.push(args.join(' '));
 try{
  pick={canceled:false,filePaths:['C:\\Users\\fake\\Documents\\secret-backup.json']};
  readError=Object.assign(Error("EACCES: permission denied, open 'C:\\Users\\fake\\Documents\\secret-backup.json'"),{code:'EACCES'});
  assert.equal((await channels['backup-import'](normal)).status,'invalid','an unreadable fake backup is invalid');
  writeError=Object.assign(Error("ENOSPC: no space left, open '/dl/out.json'"),{code:'ENOSPC'});
  assert.equal((await channels['backup-export'](normal)).status,'failed','a failed export answers failed');
 }finally{console.warn=warn;readError=null;writeError=null}
 assert.deepEqual(warnings,['Backup file not read: EACCES'],'only the safe diagnostic code is logged');
 assert(!warnings.join(' ').includes('secret-backup')&&!warnings.join(' ').includes('/dl/'),'no local path is logged');
 // Real backup rules, with no bookmarks, preferences or other items: site styles must reach
 // confirmation and restore, and a declined or failed save must never change the current rule.
 {
  const styles=require('../electron/site-styles.js'),BACKUP=require('../electron/backup.js');
  const makeRule=color=>({options:{color},createdAt:1,updatedAt:1});
  const v={cleanName:(x,n)=>String(x||'').slice(0,n),webUrl:()=>true,sessions:()=>[],notes:()=>({}),sites:()=>[],readerPrefs:x=>x,shortcuts:x=>x,styles:styles.normalizeStyles};
  let data=BACKUP.build({siteStyles:{sites:{'new.example':makeRule('#123456'),'mine.example':makeRule('#000000')}}});
  const existing=styles.normalizeStyles({defaultTextScale:120,sites:{'mine.example':makeRule('#ffffff')}});
  let profile={siteStyles:existing},accept=0,confirmations=[],save=true,notifications=0,onConfirm=()=>{};
  const handlers={};
  registerBackupIpc({handle:(name,fn)=>handlers[name]=require('./contracts/enforced.js')(name,fn),getStore:()=>profile,persist:async()=>save,
   backupValidators:v,profiles:new Map([[1,{win,private:false}]]),notify:()=>notifications++,events:{emit(){},emitForKeys(){}},
   services:{updateSettings:async()=>{}},getAdBlocker:()=>null,nativeText:x=>x,BACKUP,APPLICATION_VERSION:'t',path,app:{getPath:()=>'/dl'},
   fs:{promises:{stat:async()=>({size:JSON.stringify(data).length}),readFile:async()=>JSON.stringify(data)}},
   dialog:{showOpenDialog:async()=>({canceled:false,filePaths:['synthetic.json']}),showMessageBox:async(_win,options)=>{confirmations.push(options.detail);onConfirm();return{response:accept}}}});
  assert.equal((await handlers['backup-import'](normal)).status,'cancelled','siteStyles-only file reaches confirmation');
  assert.equal(confirmations[0],'siteStyles: 1','confirmation identifies the actual missing site style');
  assert.deepEqual(profile.siteStyles,existing);
  accept=1;save=false;assert.equal((await handlers['backup-import'](normal)).status,'failed');assert.deepEqual(profile.siteStyles,existing);assert.equal(notifications,0);
  save=true;const restored=await handlers['backup-import'](normal);assert.equal(restored.status,'restored');assert.equal(restored.count.siteStyles,1);
  assert.deepEqual(profile.siteStyles.sites['mine.example'],existing.sites['mine.example'],'existing rule untouched');
  assert.equal(profile.siteStyles.sites['new.example'].options.color,'#123456');
  assert.equal(profile.siteStyles.defaultTextScale,120,'restore leaves an existing general text size unchanged');
  assert.equal(notifications,1);
  assert.equal((await handlers['backup-import'](normal)).status,'nothing','a repeat restore should not ask or save');
  assert.equal(confirmations.length,3);
  // A file containing only site dark settings (no per-site appearance rules) follows
  // the same native confirmation and idempotence contract.
  data=BACKUP.build({siteDark:{mode:'always',sites:{'dark.example':{on:false}}}});
  accept=0;assert.equal((await handlers['backup-import'](normal)).status,'cancelled','siteDark-only file reaches confirmation');
  assert.equal(confirmations.at(-1),'siteDarkTitle: 1');assert.equal(profile.siteDark,undefined);
  accept=1;save=false;assert.equal((await handlers['backup-import'](normal)).status,'failed');assert.equal(profile.siteDark,undefined);
  save=true;const darkResult=await handlers['backup-import'](normal);
  assert.equal(darkResult.status,'restored');assert.equal(darkResult.count.siteDark,1);
  assert.deepEqual(profile.siteDark,{mode:'always',sites:{'dark.example':{on:false}}});
  assert.deepEqual(profile.siteStyles,styles.normalizeStyles({defaultTextScale:120,sites:{...existing.sites,'new.example':makeRule('#123456')}}));
  assert.equal((await handlers['backup-import'](normal)).status,'nothing','unchanged site dark settings are not restored twice');
  assert.equal(confirmations.length,6);
  // The confirmed plan is rechecked against the current store: another writer
  // saving that same site during the dialog must win, not the older backup.
  data=BACKUP.build({siteStyles:{sites:{'race.example':makeRule('#123456')}}});
  const priorNotifications=notifications;
  onConfirm=()=>{profile.siteStyles=styles.normalizeStyles({...profile.siteStyles,sites:{...profile.siteStyles.sites,'race.example':makeRule('#abcdef')}})};
  assert.equal((await handlers['backup-import'](normal)).status,'nothing');
  assert.equal(profile.siteStyles.sites['race.example'].options.color,'#abcdef');
  assert.equal(notifications,priorNotifications,'a changed plan does not emit a restore success');


 }
 console.log('PASS backup IPC module: two channels as before, export from live data, restore asks first, size and format checked, failed save rolls back, ad blocker and language follow, private windows refused, error messages carry a safe code and no local path.');
})().catch(error=>{console.error(error);process.exitCode=1});
