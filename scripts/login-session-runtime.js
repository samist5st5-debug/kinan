'use strict';
// Child process fixture. Uses only synthetic cookies in a fresh throwaway
// profile. A test-only cipher exercises the OS-protection adapter on headless
// Linux; the production code always uses Electron safeStorage/Windows DPAPI.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {app,session}=require('electron');
const {createLoginSessionStore}=require('../electron/vault/login-session-store.js');
const [profile,stage]=process.argv.slice(-2);
const deadline=setTimeout(()=>{console.error('Session fixture timed out');app.exit(1)},10000);
app.setPath('userData',profile);
const key=crypto.createHash('sha256').update('KINAN synthetic session fixture only').digest();
// The async safeStorage API only (owner 2026-12-07); the deprecated synchronous calls throw.
const storage={
 isAsyncEncryptionAvailable:async()=>true,getSelectedStorageBackend:()=> 'fixture',
 encryptStringAsync:async value=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data])},
 decryptStringAsync:async raw=>{const decipher=crypto.createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));decipher.setAuthTag(raw.subarray(12,28));return {shouldReEncrypt:false,result:Buffer.concat([decipher.update(raw.subarray(28)),decipher.final()]).toString('utf8')}},
 isEncryptionAvailable(){throw Error('deprecated sync call')},encryptString(){throw Error('deprecated sync call')},decryptString(){throw Error('deprecated sync call')}
};
app.whenReady().then(async()=>{
 const ses=session.defaultSession,file=path.join(profile,'session-fixture.json');
 const manager=createLoginSessionStore({session:ses,safeStorage:storage,file});
 await manager.restore();
 if(stage==='seed'){
  await ses.cookies.set({url:'https://example.test/',name:'login-session',value:'synthetic-login-value',httpOnly:true,secure:true,sameSite:'strict'});
  await ses.cookies.set({url:'https://example.test/',name:'persistent',value:'synthetic-persistent',expirationDate:Date.now()/1000+3600,secure:true});
  const privateSession=session.fromPartition('private-fixture');
  await privateSession.cookies.set({url:'https://example.test/',name:'private-only',value:'never-save'});
  await manager.flush();
  const raw=fs.readFileSync(file,'utf8');assert(!raw.includes('synthetic-login-value'));assert(!raw.includes('private-only'));
 }else if(stage==='verify'){
  const cookies=await ses.cookies.get({url:'https://example.test/'});
  const login=cookies.find(c=>c.name==='login-session');
  assert(login,'Session login survives a real process restart');
  assert.equal(login.value,'synthetic-login-value');assert.equal(login.session,true,'Never invent an expiry date');assert.equal(login.httpOnly,true);assert.equal(login.sameSite,'strict');assert.equal(login.hostOnly,true);
  assert(cookies.find(c=>c.name==='persistent'));assert(!cookies.find(c=>c.name==='private-only'));
  await ses.cookies.remove('https://example.test/','login-session');await manager.flush();
 }else if(stage==='logout'){
  assert(!(await ses.cookies.get({name:'login-session'})).length,'Logging out must not resurrect on restart');
  manager.purge();await ses.clearStorageData({storages:['cookies']});await manager.flush();
 }else if(stage==='cleared'){
  assert.equal((await ses.cookies.get({})).length,0,'Clear cookies must survive restart');
  await ses.cookies.set({url:'https://example.test/',name:'do-not-restore',value:'fixture'});
  manager.purge();
 }else if(stage==='disabled'){
  const disabled=createLoginSessionStore({session:ses,safeStorage:storage,file,enabled:()=>false});
  await disabled.restore();assert.equal(fs.existsSync(file),false);
 }
 clearTimeout(deadline);console.log('PASS login restart fixture: '+stage);app.quit();
}).catch(error=>{console.error(error.stack);app.exit(1)});
