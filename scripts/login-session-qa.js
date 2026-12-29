'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {createLoginSessionStore}=require('../electron/vault/login-session-store.js');
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-login-qa-'));
 try{
  // Fail closed when the operating system cannot protect restored logins.
  let wrote=0;const file=path.join(profile,'unavailable.json');
  const manager=createLoginSessionStore({session:{cookies:{on(){},get:async()=>{wrote++;return[]},flushStore:async()=>{}},flushStorageData(){}},safeStorage:{isEncryptionAvailable:()=>false},file});
  await manager.checkpoint();assert.equal(fs.existsSync(file),false);assert.equal(wrote,0);
  for(const stage of ['seed','verify','logout','cleared','disabled']){
   const result=spawnSync(require('electron'),['--no-sandbox','--disable-gpu','--ozone-platform=headless',path.join(__dirname,'login-session-runtime.js'),profile,stage],{encoding:'utf8',timeout:20000});
   if(result.status!==0||!result.stdout.includes('PASS login restart fixture: '+stage))throw Error(stage+': '+result.stdout+'\n'+result.stderr);
   console.log(result.stdout.trim());
  }
 }finally{fs.rmSync(profile,{recursive:true,force:true})}
})().catch(error=>{console.error(error.stack);process.exitCode=1});
