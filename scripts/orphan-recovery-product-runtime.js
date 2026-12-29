'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {app,safeStorage}=require('electron');
const {openProtectedRecoveryJournal}=require('../electron/orphan-recovery-key');
const {createClipRecorder,webmWithDuration}=require('../electron/capture/media-clip-recorder');
const root=process.env.KINAN_ORPHAN_FIXTURE,mode=process.env.KINAN_ORPHAN_MODE;
if(!root||!mode)throw Error('fixture required');
app.setPath('userData',path.join(root,'profile'));
const bytes=Buffer.from('1a45dfa38018538067ff1549a96680','hex'),fixed=webmWithDuration(bytes,1),expected=Buffer.concat([fixed.head,bytes.subarray(fixed.consumed)]);
const output=path.join(root,mode+'.webm'),p={private:mode==='private',win:{isDestroyed:()=>false,webContents:{send(){}}}};
let step=0;
const wc={isDestroyed:()=>false,getTitle:()=> 'Synthetic clip',executeJavaScriptInIsolatedWorld:async(_world,[{code}])=>{if(code.includes('window.__kinanClip=null;return true'))return true;return [{ok:true,ext:'webm',mime:'video/webm',duration:20},{ok:true},{state:'done',span:1,data:bytes.toString('base64')}][step++]}};
app.whenReady().then(async()=>{
 if(mode==='legacy-bootstrap'){
  const dir=path.join(app.getPath('userData'),'clip-recovery-v1');fs.mkdirSync(dir);const key=require('node:crypto').randomBytes(32);
  try{const encrypted=await require('../electron/safe-crypto.js').encrypt(safeStorage,key.toString('hex'),{remember:false});const fd=fs.openSync(path.join(dir,'key-v1'),'wx');try{fs.writeFileSync(fd,encrypted);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}finally{key.fill(0)}
  console.log('PASS legacy async envelope created');app.quit();return;
 }
 if(mode==='locked'){
  await assert.rejects(openProtectedRecoveryJournal({profileDir:app.getPath('userData'),safeStorage}));
  const recorder=createClipRecorder({dialog:{showMessageBox:async()=>{throw Error('unexpected dialog')}},app,getRecoveryJournal:async()=>null});
  assert.deepEqual(await recorder.recover(p),{ok:false,error:'mediaClipRecoveryUnavailable'});console.log('PASS corrupt protected key fails closed, no recovery dialog');app.exit(0);return;
 }
 const journal=await openProtectedRecoveryJournal({profileDir:app.getPath('userData'),safeStorage});
 let calls=0;const recorder=createClipRecorder({dialog:{showSaveDialog:async()=>({filePath:output}),showMessageBox:async()=>{calls++;return{response:0}}},app,getRecoveryJournal:async()=>journal});
 if(mode==='recover-refuse'){assert.equal((await journal.list()).length,0);assert.equal((await recorder.recover(p)).ok,false);assert.equal(calls,0);assert(!fs.existsSync(output));console.log('PASS false-name same-bytes intermediate replacement not offered');app.exit(0);return;}
 if(mode==='recover'){
  const items=await journal.list();assert.equal(items.length,1);assert.equal(items[0].kind,'fix');
  assert.equal((await recorder.recover({...p,private:true})).ok,false);assert.equal(calls,0);
  assert.deepEqual(await recorder.recover(p),{ok:true});assert.equal(calls,1);
  assert(fs.readFileSync(output).equals(expected));assert.equal((await journal.list()).length,1);console.log('PASS actual Electron restarted OS-protected key, native recovery contract, explicit independent copy, private denied');app.exit(0);return;
 }
 const before=fs.readdirSync(path.join(root,'profile','clip-recovery-v1')).length;
 if(mode==='crash'||mode==='crash-after'){
  const rename=fs.promises.rename;
  fs.promises.rename=async function(from,to){if(from.includes('.kinan-recovery-')){if(mode==='crash-after')await rename(from,to);console.log('READY-CRASH');return new Promise(()=>{})}return rename(from,to)};
  setInterval(()=>{},1000);
 }
 if(mode==='swap-before-final'||mode==='fail-final'){
  const rename=fs.promises.rename,lstat=fs.promises.lstat;let intermediate='',reads=0,preserved='';
  fs.promises.rename=async function(from,to){
   if(mode==='fail-final'&&to===output)throw Object.assign(Error('synthetic final rename failure'),{code:'EACCES'});
   const result=await rename(from,to);if(from.includes('.kinan-recovery-'))intermediate=to;return result;
  };
  fs.promises.lstat=async function(name,...args){
   if(mode==='swap-before-final'&&intermediate&&name===intermediate&&++reads===2){
    preserved=intermediate+'.preserved';await rename(intermediate,preserved);await fs.promises.copyFile(preserved,intermediate,fs.constants.COPYFILE_EXCL);
   }
   return lstat(name,...args);
  };
  const result=await recorder.record(p,wc,{start:0,end:1});assert.equal(result.ok,false);assert(!fs.existsSync(output));assert(intermediate&&fs.existsSync(intermediate));
  if(mode==='swap-before-final'){assert(preserved&&fs.existsSync(preserved));assert.notEqual(fs.statSync(intermediate,{bigint:true}).ino,fs.statSync(preserved,{bigint:true}).ino);assert.equal((await journal.list()).length,0);console.log('PASS final precheck rejects same-bytes path swap, both artifacts preserved')}
  else{assert.equal((await journal.list()).length,1);console.log('PASS final rename error retains authenticated intermediate')}
  app.exit(0);return;
 }
 const result=await recorder.record(p,wc,{start:0,end:1});assert.equal(result.ok,true);assert(fs.readFileSync(output).equals(expected));
 const after=fs.readdirSync(path.join(root,'profile','clip-recovery-v1')).length;
 if(mode==='private'){assert.equal(after,before);console.log('PASS actual Electron private clip no journal record')}
 else{assert.equal(after,before+1);assert.equal((await journal.list()).length,0);const names=fs.readdirSync(path.join(root,'profile','clip-recovery-v1')).filter(s=>/^[a-f0-9]{32}$/.test(s));assert(names.some(s=>fs.existsSync(path.join(root,'profile','clip-recovery-v1',s,'consumed'))));console.log('PASS actual Electron normal WebM exact bytes, same-volume publication, consumed not offered')}
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
