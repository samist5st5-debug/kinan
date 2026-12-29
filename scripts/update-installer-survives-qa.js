'use strict';
// The installer KINAN starts must outlive KINAN: KINAN quits right after starting it. Real processes, real default
// launcher of electron/update-feed-ipc.js; only the program started is swapped for a small Node "installer" that writes
// a marker two seconds later. execFile silently ignores `detached`, so on Windows the installer died with KINAN within
// a second and no in-app update ever installed (seen 2026-11-28, 0.9.162 -> 0.9.163).
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const [role,marker]=process.argv.slice(2);
if(role==='installer'){setTimeout(()=>fs.writeFileSync(marker,'installed'),2000);return}
if(role==='kinan'){
 const swap=original=>(file,args,options)=>original(process.execPath,[__filename,'installer',marker],options);
 cp.spawn=swap(cp.spawn);cp.execFile=swap(cp.execFile); // before the module takes its reference
 const {registerUpdateFeedIpc}=require('../electron/update-feed-ipc.js'),handlers={};
 const candidate=Object.freeze({file:'C:\\updates\\setup.exe',version:'9.9.9'});
 registerUpdateFeedIpc({handle:(name,fn)=>{handlers[name]=fn},app:{on(){},removeListener(){},quit(){}},profiles:new Map(),nativeText:key=>key,
  dialog:{showMessageBox:async()=>({response:0})},autoCheck:false,getAutoUpdate:()=>true,
  updateServiceFactory:()=>({state:()=>({phase:'ready',available:{version:'9.9.9'}}),verifiedInstaller:async()=>candidate,check:async()=>({}),download:async()=>({}),cancel:()=>({})}),
  setTimeoutImpl:()=>({unref(){}})});
 handlers['update-feed-install']({win:{isDestroyed:()=>false}},{userInitiated:true,confirmed:true}).then(result=>setTimeout(()=>process.exit(result.ok?0:1),500)); // KINAN quits
 return;
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-installer-survives-')),done=path.join(dir,'marker');
const kinan=cp.spawnSync(process.execPath,[__filename,'kinan',done],{stdio:'inherit',timeout:30000});
assert.equal(kinan.status,0,'the install request was accepted');
const end=Date.now()+8000;
(function wait(){
 if(fs.existsSync(done)){fs.rmSync(dir,{recursive:true,force:true});console.log('PASS update installer survives: the installer KINAN starts keeps running after KINAN exits.');return}
 if(Date.now()>end){fs.rmSync(dir,{recursive:true,force:true});console.error('UPDATE INSTALLER SURVIVES QA FAILED: the installer died when KINAN exited');process.exit(1)}
 setTimeout(wait,200);
})();
