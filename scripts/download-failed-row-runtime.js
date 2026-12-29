'use strict';
// Real Electron: a download that fails and cannot resume keeps ONE row in the list, and Retry restarts it in that row.
//  A. A link the server refuses (401) is clicked three times: one failed row, not three. A different link gets its own.
//  B. Retry (what download-ipc.js download-retry does: the row's first address again, from the window) once the server
//     answers again: the same row (same id) finishes with the right bytes, still one row.
//  C. The same through the fast engine's fallback: Chromium's first request is answered, every later one refused
//     (a one-time link); clicking again keeps one row, and Retry finishes it in that row.
//  D. A fast download that fails after some bytes (the server stops answering ranges) keeps its bytes and stays live:
//     live Retry refuses without touching retained bytes. Explicit Cancel finishes first, then terminal Retry
//     restarts from the source in the same row with the right bytes; Resume, on a second failure, continues from the
//     kept bytes.
//  E. The connection closes mid-file (Chromium: net::ERR_CONTENT_LENGTH_MISMATCH) and keeps closing: the engine retries,
//     then the row keeps the written bytes and offers Resume and Retry; Resume finishes byte-exact, no partial files.
//     npm run check:download-failed-row
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),fsp=fs.promises,os=require('node:os'),path=require('node:path'),http=require('node:http');
const {createDownloadsController}=require('../electron/downloads-controller');
const {registerDownloadIpc}=require('../electron/download-ipc.js'),{resumeAvailable}=require('../electron/download-state.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-failedrow-'));app.setPath('userData',path.join(root,'profile'));app.disableHardwareAcceleration();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(25)}throw Error('runtime wait timed out')}
const MiB=1048576,size=6*MiB+7,payload=Buffer.alloc(size);for(let i=0;i<size;i++)payload[i]=(i*31+7)&0xff;
let fixed=false,firstUsed=false,flakyDown=false,flakyServed=0,truncDown=false,truncServed=0;const truncOpen=new Set();const flakyOpen=new Set();
function send(req,res,name){
 const m=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],size-1):size-1;
 res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-disposition':`attachment; filename="${name}"`,'accept-ranges':'bytes','content-length':end-start+1,etag:'"v1"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
 res.end(payload.subarray(start,end+1));
}
const refuse=res=>{res.writeHead(401,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="Hark-Setup.exe"','content-length':0});res.end()};
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/page'){res.setHeader('content-type','text/html');return res.end('<title>Account</title>')}
 if(u.pathname==='/download/windows')return fixed?send(req,res,'Hark-Setup.exe'):refuse(res);
 if(u.pathname==='/download/mac')return refuse(res);
 if(u.pathname==='/flaky'){ // streams slowly; once flakyDown is set, open transfers are reset and every new request gets 503 (the server is down: bytes and manifest kept)
  if(flakyDown){res.writeHead(503,{'content-length':0,'retry-after':'0'});return res.end()}
  const m=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],size-1):size-1;
  res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="Flaky-Setup.exe"','accept-ranges':'bytes','content-length':end-start+1,etag:'"f1"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
  flakyOpen.add(res);let at=start;const timer=setInterval(()=>{if(at>end){clearInterval(timer);res.end();return}const next=Math.min(end+1,at+32768);res.write(payload.subarray(at,next));flakyServed+=next-at;at=next},6);
  res.on('close',()=>{clearInterval(timer);flakyOpen.delete(res)});return;
 }
 if(u.pathname==='/trunc'){ // like /flaky, but a drop closes the socket cleanly mid-body (Content-Length not met), and while down every answer is cut after its headers
  const m=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],size-1):size-1;
  res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="Trunc-Setup.exe"','accept-ranges':'bytes','content-length':end-start+1,etag:'"t1"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
  if(truncDown){res.flushHeaders();setTimeout(()=>res.socket?.destroy(),20);return}
  truncOpen.add(res);let at=start;const timer=setInterval(()=>{if(at>end){clearInterval(timer);res.end();return}const next=Math.min(end+1,at+32768);res.write(payload.subarray(at,next));truncServed+=next-at;at=next},6);
  res.on('close',()=>{clearInterval(timer);truncOpen.delete(res)});return;
 }
 if(u.pathname==='/once'){if(fixed||!firstUsed){firstUsed=true;return send(req,res,'Once-Setup.exe')}return refuse(res)}
 res.writeHead(404);res.end();
});
app.whenReady().then(async()=>{let win;const failures=[];try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;const ses=session.fromPartition('persist:failed-row-runtime');
 win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true}});const profile={win,tabs:[{view:{webContents:win.webContents}}],private:false,networkSession:ses};
 const store={downloads:[],downloadScan:false,multiDownloadAllowed:[base]};
 const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>root},dialog:{showMessageBox:async()=>({response:0}),showSaveDialog:async()=>({canceled:true})},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u)});
 ctl.setupDownloads(ses);await win.loadURL(base+'/page');
 const ipc=new Map();registerDownloadIpc({handle:(name,fn)=>ipc.set(name,fn),getStore:()=>store,storeWriter:{update:()=>({ok:true})},notifyAll(){},activeDownloads:ctl.activeDownloads,
  downloadPreview:{},resumeAvailable,state:()=>({}),openTab(){},safeWebURL:u=>/^https?:/.test(u),shell:{},nativeImage:{},app:{getPath:()=>root},isInstallGate:ctl.isInstallGate,reserveDownloadRetry:ctl.reserveDownloadRetry,isRetryReserved:ctl.isRetryReserved});
 const rowsOf=url=>ctl.downloadList(profile).filter(d=>d.sourceUrl===url);
 const settled=(url,n,status)=>until(()=>{const r=rowsOf(url);return r.length===n&&r.every(d=>!ctl.activeDownloads.has(d.id)&&(!status||d.status===status))?r:null}).catch(()=>rowsOf(url));
 const check=async(label,fn)=>{try{await fn();console.log('PASS '+label)}catch(e){failures.push(label);console.log('FAIL '+label+': '+e.message)}};
 const clickFails=async(url,times)=>{let first=null;for(let i=0;i<times;i++){const before=ctl.downloadList(profile).map(d=>d.id+d.at).join();win.webContents.downloadURL(url);
  await until(()=>ctl.downloadList(profile).map(d=>d.id+d.at).join()!==before&&!rowsOf(url).some(d=>ctl.activeDownloads.has(d.id))).catch(()=>{});await delay(150);first=first||rowsOf(url)[0]?.id}return first};
 const win1=base+'/download/windows',mac=base+'/download/mac',once=base+'/once';
 let id='';
 await check('A refused link clicked three times leaves one failed row',async()=>{
  id=await clickFails(win1,3);const r=await settled(win1,1,'interrupted');
  assert.equal(r.length,1,'rows for the link: '+r.length);assert.equal(r[0].canResume,false,'cannot resume');assert.equal(r[0].id,id,'the first row is the one kept');
  await clickFails(mac,1);assert.equal((await settled(mac,1,'interrupted')).length,1,'a different link has its own row');assert.equal(rowsOf(win1).length,1);
 });
 await check('B Retry restarts the failed download in the same row',async()=>{
  fixed=true;win.webContents.downloadURL(rowsOf(win1)[0]?.sourceUrl||win1);
  const r=await settled(win1,1,'completed');assert.equal(r.length,1,'rows: '+r.length);assert.equal(r[0].status,'completed');assert.equal(r[0].id,id,'same row id');
  assert.deepEqual(await fsp.readFile(r[0].path),payload);fixed=false;
 });
 await check('C one-time link through the fast engine: click again keeps one row, Retry finishes it there',async()=>{
  const oid=await clickFails(once,2);let r=await settled(once,1,'interrupted');assert.equal(r.length,1,'rows after two clicks: '+r.length);
  fixed=true;win.webContents.downloadURL(once);r=await settled(once,1,'completed');assert.equal(r.length,1,'rows after Retry: '+r.length);assert.equal(r[0].id,oid,'same row id');
  assert.deepEqual(await fsp.readFile(r[0].path),payload);
 });
 await check('D live Retry preserves partial; explicit Cancel then terminal Retry restarts in its row, Resume continues',async()=>{
  const flaky=base+'/flaky',breakAt=async()=>{await until(()=>rowsOf(flaky).find(d=>d.fast&&d.received>2*MiB&&d.status==='progressing'));flakyDown=true;for(const r of flakyOpen)r.socket?.resetAndDestroy?.();
   const r=await until(()=>rowsOf(flaky).find(d=>d.status==='interrupted'&&(d.canResume===true||!ctl.activeDownloads.has(d.id))),30000);flakyDown=false;return r};
  win.webContents.downloadURL(flaky);let row=await breakAt();const fid=row.id;
  assert.equal(row.canResume,true,'kept bytes: Resume ('+row.status+', '+row.received+' bytes)');assert.ok(ctl.activeDownloads.has(fid),'stays live');assert.ok(row.received>0&&fs.existsSync(row.path+'.kinanpart.json'),'bytes and manifest kept');
  // Retry itself must not cancel or start another transfer while the row is live.
  const partial=row.path+'.kinanpart',manifest=row.path+'.kinanpart.json',originalPartial=await fsp.readFile(partial),originalManifest=await fsp.readFile(manifest),originalEntry=ctl.activeDownloads.get(fid),beforeRefusal=flakyServed;
  assert.equal(await ipc.get('download-retry')({win,private:false},fid),false,'live Retry is refused without destructive cancel');
  assert.equal(ctl.activeDownloads.get(fid),originalEntry,'same live owner');
  assert.deepEqual(await fsp.readFile(partial),originalPartial,'retained partial byte-exact');assert.deepEqual(await fsp.readFile(manifest),originalManifest,'manifest byte-exact');assert.equal(flakyServed,beforeRefusal,'no new request');
  // The fixture explicitly chooses to discard its synthetic partial by Cancel, then waits for terminal state.
  assert.equal(await ipc.get('download-control')({win,private:false},fid,'cancel'),true,'explicit Cancel accepted');
  await until(()=>!ctl.activeDownloads.has(fid)&&rowsOf(flaky).some(d=>d.id===fid&&d.status==='cancelled'),30000);
  assert.ok(!fs.existsSync(partial)&&!fs.existsSync(manifest),'explicit Cancel cleans its own synthetic partial');
  const before=flakyServed;assert.equal(await ipc.get('download-retry')({win,private:false},fid),true,'terminal Retry accepted');
  row=await until(()=>{const r=rowsOf(flaky);return r.length===1&&r[0].status==='completed'&&!ctl.activeDownloads.has(r[0].id)?r[0]:null},30000).catch(()=>null);
  const r1=rowsOf(flaky);assert.ok(row,'Retry completes: '+JSON.stringify(r1.map(d=>[d.id,d.status,d.received])));assert.equal(r1.length,1,'one row');assert.equal(row.id,fid,'same row id');
  assert.deepEqual(await fsp.readFile(row.path),payload);assert.ok(flakyServed-before>=size,'restarted from the source ('+(flakyServed-before)+' sent)');
  assert.ok(!fs.existsSync(row.path+'.kinanpart')&&!fs.existsSync(row.path+'.kinanpart.json'),'no partial files left');
  await fsp.rm(row.path,{force:true});store.downloads=store.downloads.filter(d=>d.id!==fid);
  // Resume: a new failure with kept bytes continues from them.
  win.webContents.downloadURL(flaky);row=await breakAt();const kept=row.received,rid=row.id,before2=flakyServed;
  assert.equal(await ipc.get('download-control')({win,private:false},rid,'resume'),true,'Resume accepted');
  row=await until(()=>rowsOf(flaky).find(d=>d.id===rid&&d.status==='completed'),30000);assert.deepEqual(await fsp.readFile(row.path),payload);
  assert.ok(flakyServed-before2<=size-kept+4*65536,'continued from the kept bytes ('+(flakyServed-before2)+' sent, '+(size-kept)+' missing)');
 });
 await check('E the connection closes mid-file (ERR_CONTENT_LENGTH_MISMATCH): bytes kept, Resume and Retry, Resume finishes byte-exact',async()=>{
  const trunc=base+'/trunc';win.webContents.downloadURL(trunc);
  await until(()=>rowsOf(trunc).find(d=>d.fast&&d.received>2*MiB&&d.status==='progressing'));truncDown=true;for(const r of truncOpen)r.socket?.destroy();
  let row=await until(()=>rowsOf(trunc).find(d=>d.status==='interrupted'&&(d.canResume===true||!ctl.activeDownloads.has(d.id))),60000);truncDown=false;const tid=row.id;
  assert.equal(row.canResume,true,'kept bytes: Resume ('+row.status+', '+row.received+' bytes)');assert.ok(ctl.activeDownloads.has(tid),'stays live');
  assert.ok(row.received>0&&fs.existsSync(row.path+'.kinanpart')&&fs.existsSync(row.path+'.kinanpart.json'),'bytes and manifest kept');
  const kept=row.received,before=truncServed;assert.equal(await ipc.get('download-control')({win,private:false},tid,'resume'),true,'Resume accepted');
  row=await until(()=>rowsOf(trunc).find(d=>d.id===tid&&d.status==='completed'&&!ctl.activeDownloads.has(d.id)),30000);
  const got=await fsp.readFile(row.path);assert.equal(got.length,size,'bytes');assert.equal(require('node:crypto').createHash('sha256').update(got).digest('hex'),require('node:crypto').createHash('sha256').update(payload).digest('hex'),'sha256');
  assert.ok(truncServed-before<=size-kept+4*65536,'continued from the kept bytes ('+(truncServed-before)+' sent, '+(size-kept)+' missing)');
  assert.ok(!fs.existsSync(row.path+'.kinanpart')&&!fs.existsSync(row.path+'.kinanpart.json'),'no partial files left');assert.equal(rowsOf(trunc).length,1,'one row');
 });
 assert.deepEqual(failures,[],'failed: '+failures.join(', '));
}finally{if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections?.();await new Promise(r=>server.close(r));try{fs.rmSync(root,{recursive:true,force:true})}catch{}}
}).then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)});
