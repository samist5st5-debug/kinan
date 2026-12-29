'use strict';
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),vm=require('node:vm');
const {createDownloadsController}=require('../electron/downloads-controller');
const {registerDownloadIpc}=require('../electron/download-ipc');
const {resumeAvailable}=require('../electron/download-state');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-corrupt-resume-'));app.setPath('userData',path.join(root,'profile'));app.setPath('sessionData',path.join(root,'session'));app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP fixture.test 127.0.0.1, MAP * ~NOTFOUND');app.commandLine.appendSwitch('no-proxy-server');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(20)}throw Error('runtime wait timed out')}
const bytes=Buffer.alloc(5*1024*1024+7,29);let requests=0;
const server=http.createServer((req,res)=>{requests++;const m=/bytes=(\d+)-(\d*)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m&&m[2]?Math.min(+m[2],bytes.length-1):bytes.length-1;res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="test.bin"','content-length':end-start+1,etag:'"fixture"',...(m?{'content-range':`bytes ${start}-${end}/${bytes.length}`}:{})});res.end(bytes.subarray(start,end+1))});
app.whenReady().then(async()=>{let win;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://fixture.test:'+server.address().port+'/file';const ses=session.fromPartition('persist:corrupt-fixture');
 win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true}});const profile={win,tabs:[],private:false,networkSession:ses};
 const dest=path.join(root,'test.bin'),part=dest+'.kinanpart',manifest=part+'.json',old=Buffer.from('untrusted kept bytes'),bad=Buffer.from('{malformed checkpoint');fs.writeFileSync(part,old);fs.writeFileSync(manifest,bad);
 const id='fixture-corrupt',store={downloads:[{id,filename:'test.bin',status:'interrupted',url,sourceUrl:url,path:dest,fast:true,fastSessionPath:ses.storagePath,received:old.length,total:bytes.length}],downloadScan:false};
 const make=()=>createDownloadsController({getStore:()=>store,app:{getPath:()=>root},dialog:{showMessageBox:async()=>({response:0}),showSaveDialog:async()=>({canceled:true})},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u),downloadSafety:{platform:'linux',mark:async()=>true}});
 let ctl=make();ctl.setupDownloads(ses);
 let chans={};const register=()=>registerDownloadIpc({handle:(n,f)=>{chans[n]=f},getStore:()=>store,storeWriter:require('../electron/store-writer').createStoreWriter({getStore:()=>store,persist:()=>true}),notifyAll(){},activeDownloads:ctl.activeDownloads,resumeAvailable,state:p=>({downloads:ctl.downloadList(p)}),openTab(){},safeWebURL:u=>/^https?:/.test(u),shell:{},nativeImage:{},app:{getPath:()=>root},isInstallGate:ctl.isInstallGate,reserveDownloadRetry:ctl.reserveDownloadRetry,isRetryReserved:ctl.isRetryReserved});
 register();assert.equal(ctl.activeDownloads.get(id).item.canResume(),true);
 assert.equal(chans['download-control'](profile,id,'resume'),true);
 const failed=await until(()=>{const row=ctl.downloadList(profile).find(d=>d.id===id);return row?.status==='interrupted'&&row});
 assert.equal(requests,0,'invalid resume never requests network');assert.deepEqual(fs.readFileSync(part),old);assert.deepEqual(fs.readFileSync(manifest),bad);assert.ok(!fs.existsSync(dest));
 const ui={browser:{private:false},t:k=>k,locale:'en',downloadBytes:n=>String(n),rowIcon:(a,k)=>a+' '+k,esc:x=>x,validURL:()=>true};vm.createContext(ui);vm.runInContext(fs.readFileSync(path.join(__dirname,'../ui/features/downloads-ui.js'),'utf8').split('let recentDownloadShape=')[0]+'\nthis.result={downloadDetail,downloadActions};',ui);
 console.log('BASELINE/RESULT after corrupt resume',JSON.stringify({canResume:failed.canResume,invalid:failed.resumeInvalid||false,status:failed.status,text:ui.result.downloadDetail(failed)[0],actions:ui.result.downloadActions(failed,'data-action'),requests}));
 if(failed.canResume){assert.equal(chans['download-control'](profile,id,'resume'),true);await until(()=>ctl.activeDownloads.get(id)?.item.snapshot().error==='download-resume-invalid');console.log('REPRO repeated Resume failed before HTTP');}
 assert.equal(failed.canResume,false,'corrupt manifest cannot be resumed');assert.equal(failed.resumeInvalid,true,'specific failure flag');
 assert.equal(ui.result.downloadDetail(failed)[0],'downloadResumeInvalid');assert.match(ui.result.downloadActions(failed,'data-action'),/data-action="retry"/);assert.doesNotMatch(ui.result.downloadActions(failed,'data-action'),/data-action="resume"/);
 assert.equal(chans['download-control'](profile,id,'resume'),false);
 // Session restart does not recreate the invalid resumable item.
 ses.removeAllListeners('will-download');ctl=make();ctl.setupDownloads(ses);chans={};register();assert.equal(ctl.activeDownloads.has(id),false);assert.equal(ctl.downloadList(profile).find(d=>d.id===id).resumeInvalid,true);
 assert.equal(await chans['download-retry'](profile,id),true);
 const done=await until(()=>store.downloads.find(d=>d.status==='completed'&&d.id!==id));assert.notEqual(done.path,dest);assert.deepEqual(fs.readFileSync(done.path),bytes);assert.deepEqual(fs.readFileSync(part),old);assert.deepEqual(fs.readFileSync(manifest),bad);assert.ok(!fs.existsSync(dest));assert.equal(store.downloads.find(d=>d.id===id).resumeInvalid,true);
 console.log('PASS native controller+IPC retry: fresh distinct destination, byte-exact, old part and manifest unchanged, invalid row persists, no resume loop');
 const missingDest=path.join(root,'missing-part.bin'),missingManifest=missingDest+'.kinanpart.json',missingData=JSON.stringify({version:2,url,dest:missingDest,total:bytes.length,validator:{etag:'"fixture"'},segments:[{start:0,length:bytes.length,received:old.length}]});
 fs.writeFileSync(missingManifest,missingData);const missingId='missing-part';store.downloads.push({id:missingId,filename:'missing-part.bin',status:'interrupted',url,sourceUrl:url,path:missingDest,fast:true,fastSessionPath:ses.storagePath,received:old.length,total:bytes.length});
 ses.removeAllListeners('will-download');ctl=make();ctl.setupDownloads(ses);chans={};register();const previous=requests;
 assert.equal(chans['download-control'](profile,missingId,'resume'),true);const missing=await until(()=>{const row=ctl.downloadList(profile).find(d=>d.id===missingId);return row?.status==='interrupted'&&row});
 assert.equal(missing.resumeInvalid,true);assert.equal(missing.canResume,false);assert.equal(requests,previous);assert.equal(fs.readFileSync(missingManifest,'utf8'),missingData);assert.ok(!fs.existsSync(missingDest+'.kinanpart'));console.log('PASS missing companion file: no HTTP, no recreation or modification, not resumable');
 }finally{if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections?.();await new Promise(r=>server.close(r));try{fs.rmSync(root,{recursive:true,force:true})}catch{}}
}).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
