'use strict';
// Windows QA: normal application quit with a live fast download, then restore in a new process.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn){for(let n=0;n<300;n++){const x=await fn();if(x)return x;await sleep(50)}throw Error('Fixture timed out');}
async function parent(){
 const {createOrigin,MiB}=require('./fast-download-origin');
 const {spawn}=require('node:child_process');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-audit-quit-'));
 const profile=path.join(root,'profile'),downloads=path.join(root,'downloads'),data=path.join(profile,'kinan-data.json');
 fs.mkdirSync(profile);fs.mkdirSync(downloads);
 const origin=await createOrigin({size:16*MiB+123,rate:2*MiB});
 const destination=path.join(downloads,'f.bin');
 fs.writeFileSync(data,JSON.stringify({language:'en',startupMode:'home',downloadFolder:downloads,downloadAskLocation:false,downloadScan:false}));
 const run=phase=>new Promise((resolve,reject)=>{
  const child=spawn(require('electron'),[__filename],{stdio:'inherit',env:{...process.env,KINAN_QA_QUIT_PHASE:phase,KINAN_QA_QUIT_ROOT:root,KINAN_QA_QUIT_URL:origin.url}});
  const timer=setTimeout(()=>child.kill(),45000);
  child.once('error',err=>{clearTimeout(timer);reject(err)});
  child.once('exit',(code,signal)=>{clearTimeout(timer);code===0?resolve():reject(Error(phase+' exit '+code+' '+signal))});
 });
 try{
  await run('quit');
  assert(!fs.existsSync(destination),'quit must not publish an incomplete file');
  const manifest=JSON.parse(fs.readFileSync(destination+'.kinanpart.json','utf8'));
  const kept=manifest.segments.reduce((sum,seg)=>sum+seg.received,0);
  assert(kept>=524288&&kept<origin.size,'saved a genuinely partial download');
  const record=JSON.parse(fs.readFileSync(data,'utf8')).downloads.find(d=>d.filename==='f.bin');
  assert(['interrupted','paused'].includes(record.status),'download is resumable on disk');
  assert.equal(record.path,destination);
  origin.st.ifRange.length=0;const servedBefore=origin.st.served;
  await run('resume');
  assert.deepEqual(fs.readFileSync(destination),origin.bytes());
  assert(!fs.existsSync(destination+'.kinanpart.json'));
  assert(origin.st.ifRange.length&&origin.st.ifRange.every(v=>v==='"v1"'));
  const resumed=origin.st.served-servedBefore;
  assert(resumed<=origin.size-kept+1,'only remaining bytes plus the one-byte range probe: '+JSON.stringify({resumed,kept,size:origin.size}));
  const final=JSON.parse(fs.readFileSync(data,'utf8')).downloads.filter(d=>d.filename==='f.bin');
  assert.equal(final.length,1);assert.equal(final[0].id,record.id);assert.equal(final[0].status,'completed');
  console.log(JSON.stringify({result:'PASS actual application quit and restart',kept,resumed,total:origin.size}));
 }finally{
  await origin.close();
  const resolved=fs.realpathSync(root),tmp=fs.realpathSync(os.tmpdir());
  assert.equal(path.dirname(resolved).toLowerCase(),tmp.toLowerCase());
  assert(/^kinan-audit-quit-[a-z0-9]+$/i.test(path.basename(resolved)));
  fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
async function worker(phase){
 const {app,BrowserWindow}=require('electron');
 const root=fs.realpathSync(process.env.KINAN_QA_QUIT_ROOT);
 assert.equal(path.dirname(root).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
 assert(path.basename(root).startsWith('kinan-audit-quit-'));
 const url=process.env.KINAN_QA_QUIT_URL;
 assert(/^http:\/\/127\.0\.0\.1:\d+\/f\.bin$/.test(url));
 app.setPath('userData',path.join(root,'profile'));app.setPath('downloads',path.join(root,'downloads'));
 const setId=app.setAppUserModelId.bind(app);app.setAppUserModelId=()=>setId('com.kinan.qa.download-quit');
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
 require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
 let ctl,questions=0;
 const controller=require('../electron/downloads-controller.js'),real=controller.createDownloadsController;
 controller.createDownloadsController=opts=>{
  const proxy={showSaveDialog:opts.dialog.showSaveDialog.bind(opts.dialog)};
  proxy.showMessageBox=(...args)=>{
   const o=args.at(-1);
   assert.equal(phase,'quit');assert.equal(o.title,opts.nativeText('downloadsQuitTitle'));
   questions++;return Promise.resolve({response:1});
  };
  return ctl=real({...opts,dialog:proxy});
 };
 require('../electron/main.js');await app.whenReady();
 const win=await waitFor(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 await waitFor(async()=>await win.webContents.executeJavaScript('typeof browser!=="undefined"&&!!browser.activeId').catch(()=>false));
 const entry=()=>[...ctl.activeDownloads.values()].find(x=>x.item.fast&&x.record.filename==='f.bin');
 if(phase==='quit'){
  win.webContents.downloadURL(url);
  await waitFor(()=>entry()?.record.received>=524288);
  app.on('will-quit',()=>{if(questions!==1){console.error('Expected a single quit confirmation, got '+questions);app.exit(1)}});
  app.quit();app.quit();
 }else{
  assert.equal(phase,'resume');
  const restored=await waitFor(entry);
  assert(restored.item.canResume());
  await restored.item.resume();
  const file=path.join(root,'downloads','f.bin');
  await waitFor(()=>fs.existsSync(file)&&!entry());
  app.quit();
 }
}
const phase=process.env.KINAN_QA_QUIT_PHASE;
(phase?worker(phase):parent()).catch(err=>{console.error(err);if(phase)require('electron').app.exit(1);else process.exitCode=1;});
