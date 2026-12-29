'use strict';
// Real KINAN on an isolated synthetic profile. No browser navigation or real data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const plain='https://migration-fixture.test/path?view=list#top';
const legacy='https://fixture-user:synthetic-placeholder@migration-fixture.test/path?view=list#top';
const keep='https://ordinary-fixture.test/path';
async function parent(){
 const {spawn}=require('node:child_process');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-history-migrate-'));
 const primary=path.join(root,'kinan-data.json'),external=path.join(root,'portable-recovery-fixture.json');
 const history=[{url:legacy,title:'Open '+legacy,at:Date.now()},{url:keep,title:'Keep this label',at:Date.now()-1000}];
 const payload=JSON.stringify({startupMode:'home',language:'en',history});
 fs.writeFileSync(primary,payload);fs.writeFileSync(external,payload);
 const run=phase=>new Promise((resolve,reject)=>{
  const args=[__filename];if(phase==='safe')args.push('--kinan-safe-mode');
  const child=spawn(require('electron'),args,{stdio:'inherit',env:{...process.env,KINAN_QA_HISTORY_PHASE:phase,KINAN_QA_HISTORY_PROFILE:root}});
  const timer=setTimeout(()=>child.kill(),50000);
  child.once('error',error=>{clearTimeout(timer);reject(error)});
  child.once('exit',(code,signal)=>{clearTimeout(timer);code===0?resolve():reject(Error(phase+' process exited '+code+' '+signal))});
 });
 try{
  await run('safe');
  assert.equal(fs.readFileSync(primary,'utf8'),payload,'safe-mode kept the primary profile byte-for-byte');
  for(const phase of ['normal','reopen']){
   await run(phase);
   const saved=JSON.parse(fs.readFileSync(primary,'utf8'));
   assert.equal(saved.format,'kinan-profile','normal launch saves the active profile with system protection');
   assert(!fs.readFileSync(primary,'utf8').includes('fixture-user')&&!fs.readFileSync(primary,'utf8').includes('synthetic-placeholder'),'saved protected profile has no URL credentials');
   assert.equal(fs.readFileSync(external,'utf8'),payload,'migration does not rewrite a portable recovery fixture');
  }
  console.log('PASS Windows active history migration: read-only safe mode, clean normal read, durable protected save, unchanged ordinary history, clean reopen.');
 }finally{
  const resolved=fs.realpathSync(root),tmp=fs.realpathSync(os.tmpdir());
  assert.equal(path.dirname(resolved).toLowerCase(),tmp.toLowerCase());
  assert(/^kinan-history-migrate-[a-z0-9]+$/i.test(path.basename(resolved)));
  fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function worker(phase){
 const {app,BrowserWindow}=require('electron');
 const root=fs.realpathSync(process.env.KINAN_QA_HISTORY_PROFILE);
 assert.equal(path.dirname(root).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
 assert(/^kinan-history-migrate-[a-z0-9]+$/i.test(path.basename(root)));
 assert(['safe','normal','reopen'].includes(phase));
 app.setPath('userData',root);
 const setId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>setId('com.kinan.qa.history-migrate');
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
 require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
 require('../electron/main.js');await app.whenReady();
 const deadline=Date.now()+15000;
 let win=null;
 while(Date.now()<deadline){
  const current=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));
  if(current&&await current.webContents.executeJavaScript('typeof browser!=="undefined"&&!!browser.activeId').catch(()=>false)){win=current;break}
  await new Promise(r=>setTimeout(r,60));
 }
 assert(win,'test profile reached the real browser shell');
 if(phase!=='safe'){
  const visits=await win.webContents.executeJavaScript('kinan.historyQuery("fixture.test")');
  assert.deepEqual(visits.map(({url,title})=>({url,title})),[{url:plain,title:'Open '+plain},{url:keep,title:'Keep this label'}]);
 }
 app.quit();
}
const phase=process.env.KINAN_QA_HISTORY_PHASE;
(phase?worker(phase):parent()).catch(err=>{console.error(err);if(phase)require('electron').app.exit(1);else process.exitCode=1;});
