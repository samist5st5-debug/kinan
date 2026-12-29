'use strict';
// Real Electron: a fast download on an HTTP/1.1 site uses more than 4 connections (cap 8; Chromium opens at most 6
// sockets per host), and the page on that same site still gets its requests through quickly while it runs
// (the download makes room as soon as the page sends one).   npm run check:download-page-share
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {createDownloadsController}=require('../electron/downloads-controller');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-share-'));app.setPath('userData',path.join(root,'profile'));app.disableHardwareAcceleration();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(20)}throw Error('runtime wait timed out')}
const MiB=1048576,size=96*MiB,rate=2*MiB,payload=Buffer.alloc(size,23);let open=0,peak=0;
const server=http.createServer((req,res)=>{
 if(req.url==='/page'){res.setHeader('content-type','text/html');return res.end('<title>page</title>')}
 if(req.url.startsWith('/small')){res.setHeader('content-type','text/plain');res.setHeader('cache-control','no-store');return res.end('ok')}
 const m=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],size-1):size-1;
 const ranged=m&&end>start;if(ranged){open++;peak=Math.max(peak,open);res.on('close',()=>open--)}
 res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-length':end-start+1,etag:'"share"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
 let at=start;const began=Date.now();
 const pump=()=>{if(res.destroyed)return;while(at<=end){const allowed=(Date.now()-began)/1000*rate-(at-start);if(allowed<65536&&end-at+1>allowed)return void setTimeout(pump,10);const next=Math.min(end+1,at+65536);res.write(payload.subarray(at,next));at=next}res.end()};pump();
});
app.whenReady().then(async()=>{let win;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;const ses=session.fromPartition('persist:page-share');
 win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true}});const profile={win,tabs:[{view:{webContents:win.webContents}}],private:false,networkSession:ses};const store={downloads:[],downloadScan:false};
 const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>root},dialog:{showMessageBox:async()=>({response:0}),showSaveDialog:async()=>({canceled:true})},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u)});
 ctl.setupDownloads(ses);await win.loadURL(base+'/page');win.webContents.downloadURL(base+'/big.bin');
 const live=await until(()=>[...ctl.activeDownloads.values()].find(x=>x.item.fast&&x.record.received>MiB));
 await delay(1200);const before=peak;
 assert.ok(before>=6,'the download uses more than 4 connections on an HTTP/1.1 site (peak '+before+')');
 const times=[];for(let i=0;i<5;i++){const t=Date.now();const r=await win.webContents.executeJavaScript(`Promise.race([fetch('/small?${i}').then(r=>r.text()),new Promise(r=>setTimeout(()=>r('TIMEOUT'),5000))])`);times.push(Date.now()-t);assert.equal(r,'ok');await delay(250)}
 assert.ok(live.record.status==='progressing'&&live.record.received<size,'the download was still running during the page requests');
 const slowest=Math.max(...times);assert.ok(slowest<600,'page requests on the same site answered in '+times.join('/')+' ms (each under 600 ms)');
 await live.item.cancel();
 console.log('PASS cap 8 on one site (peak '+before+' sockets) and the page on that site answered in '+times.join('/')+' ms');
}finally{if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections?.();await new Promise(r=>server.close(r));try{fs.rmSync(root,{recursive:true,force:true})}catch{/* Windows keeps the profile locked while Electron runs */}}
}).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
