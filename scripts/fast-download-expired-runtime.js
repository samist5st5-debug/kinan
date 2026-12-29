'use strict';
// Real Electron: a fast download through a signed link (/dl redirects to /f.bin?sig=N) is stopped by a quit; the
// link expires (403). After the restart, resuming says "link expired" (no Resume, Retry instead) and keeps the bytes;
// Retry fetches the page's link again, which now redirects to a fresh signature, and that download continues the
// same list item from the kept bytes.   npm run check:download-expired
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),fsp=fs.promises,os=require('node:os'),path=require('node:path'),http=require('node:http');
const {createDownloadsController}=require('../electron/downloads-controller');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-expired-'));app.setPath('userData',path.join(root,'profile'));app.disableHardwareAcceleration();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(20)}throw Error('runtime wait timed out')}
const MiB=1048576,size=8*MiB+5,payload=Buffer.alloc(size);for(let i=0;i<size;i++)payload[i]=(i*13+5)&0xff;
let sig=1,served=0;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/page'){res.setHeader('content-type','text/html');return res.end('<title>Signed download</title>')}
 if(u.pathname==='/dl'){res.writeHead(302,{location:'/f.bin?sig='+sig});return res.end()}
 if(u.searchParams.get('sig')!==String(sig)){res.writeHead(403,{'content-length':0});return res.end()}
 const m=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],size-1):size-1;
 res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="setup.bin"','content-length':end-start+1,etag:'"signed"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
 let at=start;const timer=setInterval(()=>{if(at>end){clearInterval(timer);res.end();return}const next=Math.min(end+1,at+32768);res.write(payload.subarray(at,next));served+=next-at;at=next},8);res.on('close',()=>clearInterval(timer));
});
app.whenReady().then(async()=>{let win;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;const ses=session.fromPartition('persist:expired-runtime');
 win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true}});const profile={win,tabs:[{view:{webContents:win.webContents}}],private:false,networkSession:ses};
 const store={downloads:[],downloadScan:false,multiDownloadAllowed:[base]};
 const make=()=>createDownloadsController({getStore:()=>store,app:{getPath:()=>root},dialog:{showMessageBox:async()=>({response:0}),showSaveDialog:async()=>({canceled:true})},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u)});
 let ctl=make();ctl.setupDownloads(ses);await win.loadURL(base+'/page');win.webContents.downloadURL(base+'/dl');
 const live=await until(()=>[...ctl.activeDownloads.values()].find(x=>x.item.fast&&x.record.received>2*MiB));const id=live.record.id,file=live.record.path;
 await ctl.stopFastDownloads();assert.ok(fs.existsSync(file+'.kinanpart.json'),'manifest kept on quit');
 sig=2; // the signed link the item holds is now refused
 ses.removeAllListeners('will-download');ctl=make();ctl.setupDownloads(ses);
 const restored=ctl.activeDownloads.get(id);assert.ok(restored?.item.canResume(),'listed as resumable after the restart');
 await restored.item.resume();
 const expired=await until(()=>store.downloads.find(d=>d.id===id&&d.status==='interrupted'&&d.expired));
 const row=ctl.downloadList(profile).find(d=>d.id===id);assert.equal(row.canResume,false,'no Resume for an expired link (Retry instead)');assert.equal(row.expired,true);
 assert.ok(fs.existsSync(file+'.kinanpart')&&fs.existsSync(file+'.kinanpart.json'),'bytes kept');assert.equal(expired.sourceUrl,base+'/dl');
 const kept=JSON.parse(fs.readFileSync(file+'.kinanpart.json','utf8')).segments.reduce((a,x)=>a+x.received,0);const servedBefore=served;
 win.webContents.downloadURL(expired.sourceUrl); // what Retry does (download-ipc.js download-retry)
 const done=await until(()=>store.downloads.find(d=>d.id===id&&d.status==='completed'));
 assert.equal(done.path,file);assert.deepEqual(await fsp.readFile(file),payload);
 assert.equal(store.downloads.filter(d=>d.filename===done.filename).length,1,'one list item, not a second copy');
 assert.ok(served-servedBefore<=size-kept+65536,'continued from the kept bytes ('+(served-servedBefore)+' sent, '+(size-kept)+' missing)');
 console.log('PASS expired signed link: bytes kept, Retry from the page continued the same item from '+kept+' bytes');
}finally{if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections?.();await new Promise(r=>server.close(r));try{fs.rmSync(root,{recursive:true,force:true})}catch{/* Windows keeps the profile locked while Electron runs */}}
}).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
