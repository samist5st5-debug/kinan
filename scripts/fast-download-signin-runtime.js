'use strict';
// Real Electron: downloads that Chromium's own downloader finishes must not fail once KINAN's fast engine takes them.
//  A. A sign-in-gated link: /app/dl needs the site's sign-in cookie (SameSite=Lax, the default for most sites) and
//     answers 401 without it, the way an account page's "download the app" button does.
//  B. A one-time link: /dl redirects to /once.bin?t=N, and that address is good for a single request only.
// Each must finish with the right bytes and leave one completed row.   npm run check:download-signin
const {app,BrowserWindow,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),fsp=fs.promises,os=require('node:os'),path=require('node:path'),http=require('node:http');
const {createDownloadsController}=require('../electron/downloads-controller');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-signin-'));app.setPath('userData',path.join(root,'profile'));app.disableHardwareAcceleration();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(25)}throw Error('runtime wait timed out')}
const MiB=1048576,size=6*MiB+7,payload=Buffer.alloc(size);for(let i=0;i<size;i++)payload[i]=(i*31+7)&0xff;
let token=0;const used=new Set();
function send(req,res,name){
 const m=/bytes=(\d+)-(\d+)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m?Math.min(+m[2],size-1):size-1;
 res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-disposition':`attachment; filename="${name}"`,'accept-ranges':'bytes','content-length':end-start+1,etag:'"v1"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
 res.end(payload.subarray(start,end+1));
}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/page'){res.setHeader('set-cookie','sid=ok; Path=/; HttpOnly; SameSite=Lax');res.setHeader('content-type','text/html');return res.end('<title>Account</title>')}
 if(u.pathname==='/app/dl'){if(!/(^|;\s*)sid=ok/.test(req.headers.cookie||'')){res.writeHead(401,{'content-length':0});return res.end()}return send(req,res,'Signed-Setup.bin')}
 if(u.pathname==='/dl'){token++;res.writeHead(302,{location:'/once.bin?t='+token});return res.end()}
 if(u.pathname==='/once.bin'){const t=u.searchParams.get('t');if(used.has(t)){res.writeHead(401,{'content-length':0});return res.end()}used.add(t);return send(req,res,'Once-Setup.bin')}
 res.writeHead(404);res.end();
});
app.whenReady().then(async()=>{let win;const failures=[];try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;const ses=session.fromPartition('persist:signin-runtime');
 win=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true}});const profile={win,tabs:[{view:{webContents:win.webContents}}],private:false,networkSession:ses};
 const store={downloads:[],downloadScan:false,multiDownloadAllowed:[base]};
 const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>root},dialog:{showMessageBox:async()=>({response:0}),showSaveDialog:async()=>({canceled:true})},forcedImageDownloads:new Map(),forcedPositions:new Map(),mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u)});
 ctl.setupDownloads(ses);await win.loadURL(base+'/page');
 for(const [label,link,name] of [['A sign-in cookie (SameSite=Lax)','/app/dl','Signed-Setup.bin'],['B one-time link','/dl','Once-Setup.bin']]){
  win.webContents.downloadURL(base+link);
  let row;try{row=await until(()=>store.downloads.find(d=>d.filename===name&&['completed','interrupted','cancelled'].includes(d.status)&&!ctl.activeDownloads.has(d.id)))}catch{row=null}
  const rows=store.downloads.filter(d=>d.filename===name);
  try{
   assert.ok(row,'finished');assert.equal(row.status,'completed','status');assert.deepEqual(await fsp.readFile(row.path),payload);
   assert.equal(rows.length,1,'one row');console.log('PASS '+label+(row.fast?' (fast engine)':' (Chromium downloader)'));
  }catch(e){failures.push(label);console.log('FAIL '+label+': '+(row?row.status+(row.expired?' expired':''):'no result')+', rows='+rows.length+' — '+e.message)}
 }
 assert.deepEqual(failures,[],'failed: '+failures.join(', '));
}finally{if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections?.();await new Promise(r=>server.close(r));try{fs.rmSync(root,{recursive:true,force:true})}catch{}}
}).then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)});
