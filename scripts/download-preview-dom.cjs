'use strict';
// Windows Electron. No desktop input and no substitution of download IPC or preview code.
const {app,BrowserWindow,webContents,nativeImage}=require('electron');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'bw9-png-'));
for(const key of ['userData','sessionData','downloads']){
  const dir=path.join(root,key);fs.mkdirSync(dir);app.setPath(key,dir);
}
app.setAppLogsPath(path.join(root,'logs'));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.on('browser-window-created',(_,win)=>{win.show=win.showInactive=()=>{};win.webContents.setBackgroundThrottling(false)});
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch').createServiceFetch=()=>global.fetch;
require('../electron/kinan-dialog').showMessageBox=async()=>({response:0});
const clip=require('../electron/clipboard-ipc'),register=clip.registerClipboardIpc;
clip.registerClipboardIpc=opts=>register({...opts,clipboard:{readText:async()=>'',writeText:async()=>{}}});
const name='bw9.png';
let stage='startup';
const fail=e=>{console.error('BW9 FAIL',stage,String(e).slice(0,200));app.exit(1)};
setTimeout(()=>fail('timeout'),20000);
require('../electron/main');
async function until(label,fn){
  stage=label;
  for(let i=0;i<150;i++){const result=await fn();if(result)return result;await new Promise(r=>setTimeout(r,50))}
  throw Error(label);
}
(async()=>{
  await app.whenReady();
  const pixels=Buffer.alloc(192*128*4);
  for(let i=0;i<pixels.length;i+=4)pixels.writeUInt32LE((i/4)%192<96?0xffe62724:0xff1275ce,i);
  const png=nativeImage.createFromBitmap(pixels,{width:192,height:128}).toPNG();
  const expected=nativeImage.createFromBuffer(png).resize({width:96,height:64,quality:'good'}).toJPEG(82);
  const server=http.createServer((req,res)=>{
    if(req.url==='/')return res.end('<!doctype html><title>BW9</title>');
    if(req.url!=='/'+name){res.writeHead(404);return res.end()}
    res.writeHead(200,{'Content-Type':'image/png','Content-Disposition':'attachment; filename="bw9.png"','Content-Length':png.length});
    res.end(png);
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')&&!w.webContents.isLoading()));
  const js=code=>win.webContents.executeJavaScript(code,true);
  await until('bridge',()=>js('typeof kinan!=="undefined"'));
  await js('kinan.newTab('+JSON.stringify(url)+')');
  const tab=await until('loopback',()=>webContents.getAllWebContents().find(c=>c.getURL()===url&&!c.isLoading()));
  tab.downloadURL(url+name);
  const done=await until('download',()=>js('kinan.state().then(s=>s.downloads.find(d=>d.filename==="bw9.png"&&d.status==="completed"))'));
  assert.equal(done.path,path.join(root,'downloads',name));
  assert.ok(fs.readFileSync(done.path).equals(png));
  await js('if(document.getElementById("downloadsPopover").hidden)document.getElementById("downloadsToolbar").click();true');
  const readRow=id=>{
    const panel=document.getElementById('downloadsPopover');
    const row=[...panel.querySelectorAll('.recent-download-row')].find(r=>r.dataset.dlRow===id);
    const img=row?.querySelector('[data-file-icon] img.is-preview');
    if(panel.hidden||!img?.complete||!img.naturalWidth||img.parentElement.dataset.fileIcon!==id)return null;
    const box=img.getBoundingClientRect();
    if(!box.width||!box.height)return null;
    return {src:img.currentSrc,width:img.naturalWidth,height:img.naturalHeight,box:[box.width,box.height]};
  };
  const {src,...dom}=await until('DOM preview',()=>js('('+readRow.toString()+')('+JSON.stringify(done.id)+')'));
  stage='compare';
  assert.equal(dom.width,96);assert.equal(dom.height,64);
  assert.ok(src==='data:image/jpeg;base64,'+expected.toString('base64'));
  assert.ok(src===await js('kinan.downloadIcon('+JSON.stringify(done.id)+')'));
  console.log('BW9 PASS',JSON.stringify({platform:process.platform,electron:process.versions.electron,png:png.length,...dom,ipcEqualsDOM:true,expectedJPEG:true,sha256:crypto.createHash('sha256').update(expected).digest('hex')}));
  server.close();app.exit(0);
})().catch(fail);
