'use strict';
// Windows: real second process notifications to a browser with an isolated test profile.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawn}=require('node:child_process');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn){
 const limit=Date.now()+20000;
 while(Date.now()<limit){const value=await fn();if(value)return value;await pause(40)}
 throw Error('Timed out: '+label);
}
const name='page with # and spaces.html';
const markers=['a','b','c'];
const fixtureUrl=(root,id)=>pathToFileURL(path.join(root,id,name)).href;
function start(root,role,args=[],cwd=__dirname){
 const proc=spawn(require('electron'),[__filename,...args],{
  cwd,stdio:'inherit',windowsHide:true,env:{...process.env,KINAN_QA_STARTUP_ROLE:role,KINAN_QA_STARTUP_ROOT:root}
 });
 const done=new Promise((resolve,reject)=>{
  proc.once('error',reject);
  proc.once('exit',(code,signal)=>code===0?resolve():reject(Error(role+' exit '+code+' '+signal)));
 });
 void done.catch(()=>{});
 return {proc,done};
}
async function parent(){
 assert.equal(process.platform,'win32','this fixture exercises the Windows instance lock');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-startup-native-'));
 let primary;
 try{
  fs.writeFileSync(path.join(root,'kinan-data.json'),JSON.stringify({language:'en',startupMode:'home'}));
  for(const id of markers){
   fs.mkdirSync(path.join(root,id));
   fs.writeFileSync(path.join(root,id,name),'<title>'+id+'</title><p>'+id+'</p>');
  }
  primary=start(root,'primary');
  const deadline=setTimeout(()=>primary.proc.kill(),50000);
  try{
   await until('first window displayed before releasing startup',()=>fs.existsSync(path.join(root,'first-window')));
   for(const id of markers.slice(0,2)){
    const secondary=start(root,'secondary',[name],path.join(root,id));
    const cleanup=setTimeout(()=>secondary.proc.kill(),10000);
    try{await secondary.done}finally{clearTimeout(cleanup)}
    await until('native launch notification '+id,()=>fs.existsSync(path.join(root,'received-'+id)));
   }
   fs.writeFileSync(path.join(root,'release'),'');
   await until('queued file tabs open after startup',()=>fs.existsSync(path.join(root,'drained')));
   const secondary=start(root,'secondary',[name],path.join(root,'c'));
   const cleanup=setTimeout(()=>secondary.proc.kill(),10000);
   try{await secondary.done}finally{clearTimeout(cleanup)}
   await primary.done;
  }finally{clearTimeout(deadline)}
 }finally{
  if(primary?.proc.exitCode===null&&primary.proc.signalCode===null)primary.proc.kill();
  await primary?.done.catch(()=>{});
  const resolved=fs.realpathSync(root);
  assert.equal(path.dirname(resolved).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
  assert.match(path.basename(resolved),/^kinan-startup-native-[a-z0-9]+$/i);
  fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function worker(role){
 const {app,BrowserWindow,webContents}=require('electron');
 const root=fs.realpathSync(process.env.KINAN_QA_STARTUP_ROOT);
 assert.equal(path.dirname(root).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
 assert.match(path.basename(root),/^kinan-startup-native-[a-z0-9]+$/i);
 app.setPath('userData',root);
 if(role==='secondary'){assert.equal(app.requestSingleInstanceLock(),false,'the isolated primary must own its lock');app.exit(0);return}
 assert.equal(role,'primary');
 const setId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>setId('com.kinan.qa.startup-queue');
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
 require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
 let release;
 const startup=new Promise(resolve=>{release=resolve});
 require('../electron/widevine.js').waitForWidevine=()=>startup;
 const received=[];
 app.on('second-instance',(_event,argv,cwd)=>{received.push({argv,cwd})});
 require('../electron/main.js');await app.whenReady();
 const shell=await until('visible KINAN shell',()=>BrowserWindow.getAllWindows().find(w=>w.isVisible()&&w.webContents.getURL().endsWith('/ui/index.html')));
 const expected=markers.map(id=>fixtureUrl(root,id));
 const tabs=()=>shell.webContents.executeJavaScript('typeof browser==="undefined"?[]:browser.tabs.map(t=>t.url)').then(urls=>urls.filter(url=>expected.includes(url)));
 fs.writeFileSync(path.join(root,'first-window'),'');
 for(const [i,id] of markers.slice(0,2).entries()){
  const launch=await until('receive '+id,()=>received[i]);
  assert(launch.argv.includes(name));assert.equal(path.resolve(launch.cwd),path.join(root,id));
  assert.deepEqual(await tabs(),[],'no queued file tab before release of the startup gate');
  fs.writeFileSync(path.join(root,'received-'+id),'');
 }
 await until('parent release marker',()=>fs.existsSync(path.join(root,'release')));
 release();
 const loaded=u=>webContents.getAllWebContents().some(w=>w.getURL()===u&&!w.isLoading());
 await until('queued file tabs',async()=>(await tabs()).length===2&&expected.slice(0,2).every(loaded));
 assert.deepEqual(await tabs(),expected.slice(0,2),'open each queued file once, in arrival order');
 fs.writeFileSync(path.join(root,'drained'),'');
 const late=await until('late native launch',()=>received[2]);
 assert.equal(path.resolve(late.cwd),path.join(root,'c'));
 await until('late file tab',async()=>(await tabs()).length===3&&loaded(expected[2]));
 assert.deepEqual(await tabs(),expected);
 assert.equal(BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('/ui/index.html')).length,1);
 console.log('PASS Windows startup: first window shown before page gate; two native launches queued FIFO; third opens in same window; relative paths resolve against each launch cwd.');
 app.quit();
}
const role=process.env.KINAN_QA_STARTUP_ROLE;
(role?worker(role):parent()).catch(error=>{console.error(error);if(role)require('electron').app.exit(1);else process.exitCode=1});

