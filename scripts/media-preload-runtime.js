'use strict';
// Launch Electron with --user-data-dir pointing to a fresh temporary directory.
const {app,BrowserWindow,ipcMain,nativeImage,net}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {registerMediaPanelIpc}=require('../electron/media-panel-ipc');
const {createSessionFetch}=require('../electron/session-fetch');
const {createImageDecoder}=require('../electron/image-decoder');
const root=app.commandLine.getSwitchValue('user-data-dir');
if(!root||!path.isAbsolute(root)||!path.basename(root).startsWith('kinan-a18-'))app.exit(1);
else {
 app.setPath('userData',root);
 app.setPath('sessionData',root);
 app.setPath('downloads',root);
 app.disableHardwareAcceleration();
 app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
 let origin;
 app.on('session-created',ses=>{
  ses.webRequest.onBeforeRequest(({url},done)=>done({cancel:!(/^(data|blob):/.test(url)||url.startsWith(origin+'/'))}));
 });
 setTimeout(()=>{console.error('Media timeout');app.exit(1)},45000);
 app.whenReady().then(run).then(()=>app.exit(0),err=>{console.error(err.stack);app.exit(1)});
 async function run(){
  const fixture=name=>fs.readFileSync(path.join(__dirname,'fixtures/media-panel',name));
  const webp=fixture('photo.webp'),png=fixture('icon20.png'),jpg=fixture('wide-1x.jpg');
  const data='data:image/png;base64,'+png.toString('base64');
  const server=http.createServer((req,res)=>{
   if(req.url==='/photo.webp'){
    res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'no-store'});
    res.write(webp.subarray(0,100));
    return res.end(webp.subarray(100));
   }
   res.writeHead(200,{'Content-Type':'text/html'});
   res.end('<img src="/photo.webp"><img src="'+data+'"><img id="local">');
  });
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
  origin='http://127.0.0.1:'+server.address().port;
  const prefs={sandbox:true,contextIsolation:true,nodeIntegration:false,spellcheck:false};
  const page=new BrowserWindow({show:false,webPreferences:{...prefs,partition:'media-page'}});
  const shell=new BrowserWindow({show:false,webPreferences:{...prefs,partition:'media-shell',preload:path.resolve(__dirname,'../electron/preload.js')}});
  await shell.loadURL('data:text/html,<title>Fixture</title>');
  await page.loadURL(origin+'/');
  const blob=await page.webContents.executeJavaScript(`(async()=>{
   const img=document.getElementById('local');
   img.src=URL.createObjectURL(new Blob([Uint8Array.from(atob("${jpg.toString('base64')}"),c=>c.charCodeAt(0))],{type:"image/jpeg"}));
   await img.decode();
   return img.src;
  })()`);
  const profile={win:shell,activeId:1,tabs:[{id:1,view:page}]};
  const file=path.join(root,'media.zip');
  registerMediaPanelIpc({app,nativeImage,imageDecoder:createImageDecoder(BrowserWindow),
   sessionFetch:createSessionFetch({net}),mediaCatalog:{list:()=>[]},
   dialog:{showSaveDialog:async()=>({canceled:false,filePath:file})},
   handle(channel,fn){
    if(!['media-panel-list','media-panel-image-data','media-panel-save-zip'].includes(channel))return;
    ipcMain.handle('kinan:'+channel,(event,...args)=>{
     assert.equal(event.sender,shell.webContents);
     assert.equal(event.senderFrame,shell.webContents.mainFrame);
     return fn(profile,...args);
    });
   }});
  const call=(method,...args)=>shell.webContents.executeJavaScript('window.kinan.'+method+'(...'+JSON.stringify(args)+')');
  const list=await call('mediaPanelList');
  assert.equal(list.ok,true);
  const urls=list.images.map(x=>x.url);
  const expected=new Map([[origin+'/photo.webp',webp],[data,png],[blob,jpg]]);
  assert.equal(urls.length,3);
  for(const url of urls){
   assert(expected.has(url));
   for(const thumb of [true,false]){
    const result=await call('mediaPanelImageData',thumb?{url,thumb}:{url});
    assert.equal(result.ok,true,result.error);
    const decoded=nativeImage.createFromDataURL(result.dataUrl);
    assert(!decoded.isEmpty());
    if(!thumb)assert.deepEqual(decoded.getSize(),{width:result.width,height:result.height});
   }
  }
  const saved=await call('mediaPanelSaveZip',{urls,title:'Save media'});
  assert.deepEqual(saved,{ok:true,count:3,total:3,skipped:0,file});
  const zip=fs.readFileSync(file);
  let pos=0;
  for(const url of urls){
   assert.equal(zip.readUInt32LE(pos),0x04034b50);
   const start=pos+30+zip.readUInt16LE(pos+26)+zip.readUInt16LE(pos+28);
   pos=start+zip.readUInt32LE(pos+18);
   assert(zip.subarray(start,pos).equals(expected.get(url)));
  }
  assert.equal(zip.readUInt32LE(pos),0x02014b50);
  assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
  assert.equal(zip.readUInt16LE(zip.length-12),3);
  server.close();
  console.log('PASS',process.platform,process.versions.electron,'list 3, previews 3, full 3, ZIP 3 byte matches');
 }
}
