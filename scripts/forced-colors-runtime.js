'use strict';
// Chromium media emulation only. Never change the Windows contrast theme.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-forced-colors-'));
const paths={userData:profile,sessionData:path.join(profile,'sessions'),downloads:path.join(profile,'downloads')};
for(const [key,dir] of Object.entries(paths)){
  fs.mkdirSync(dir,{recursive:true});
  app.setPath(key,dir);
}
require('./capture-quiet-env.js');
const {clipboard,nativeImage}=require('electron');
Object.defineProperty(clipboard,'readImage',{value:()=>nativeImage.createEmpty()});
const sessions=new Set();
app.on('session-created',ses=>{
  ses.setDownloadPath(paths.downloads);
  sessions.add(ses);
});
async function verifyIsolation(){
  for(const [key,dir] of Object.entries(paths))assert.equal(app.getPath(key),dir);
  assert.ok(sessions.size);
  for(const ses of sessions){
    if(ses.storagePath)assert.ok(path.resolve(ses.storagePath).startsWith(paths.sessionData+path.sep)||ses.storagePath===paths.sessionData);
  }
  assert.deepEqual(fs.readdirSync(paths.downloads),[]);
  assert.ok(fs.existsSync(path.join(profile,'kinan-data.json')));
  assert.equal(await clipboard.readText(),'');
  console.log('PASS isolation',JSON.stringify(paths),'sessions',sessions.size);
}
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
setTimeout(()=>{console.error('Shell timeout');app.exit(1)},45000);

function sample(){
  const controls=['newtab','reload','address'].map(id=>{
    const el=document.getElementById(id),rect=el.getBoundingClientRect(),style=getComputedStyle(el);
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    return {id,visible:el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&el.contains(hit),
      color:style.color,background:style.backgroundColor};
  });
  return {active:matchMedia('(forced-colors: active)').matches,dark:matchMedia('(prefers-color-scheme: dark)').matches,controls};
}

async function run(){
  await clipboard.writeText('forced-colors-qa');
  assert.equal(await clipboard.readText(),'forced-colors-qa');
  clipboard.clear();
  await app.whenReady();
  let win;
  while(!win){
    await pause(100);
    win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')&&!w.webContents.isLoading());
  }
  const wc=win.webContents,cdp=wc.debugger;
  await pause(1200);
  await verifyIsolation();
  cdp.attach('1.3');
  try{
    for(const scheme of ['light','dark']){
      let baseline;
      for(const value of ['none','active','none']){
        await cdp.sendCommand('Emulation.setEmulatedMedia',{features:[
          {name:'forced-colors',value},{name:'prefers-color-scheme',value:scheme}
        ]});
        await pause(450);
        const row=await wc.executeJavaScript('('+sample.toString()+')()');
        console.log(JSON.stringify(row));
        assert.equal(row.active,value==='active');
        assert.equal(row.dark,scheme==='dark');
        for(const c of row.controls)assert.ok(c.visible,c.id+' obscured');
        if(!baseline)baseline=row.controls;
        else if(row.active)row.controls.forEach((c,i)=>assert.notEqual(c.color,baseline[i].color,c.id));
        else assert.deepEqual(row.controls,baseline);
      }
    }
  }finally{
    await cdp.sendCommand('Emulation.setEmulatedMedia',{features:[]});
    cdp.detach();
    await verifyIsolation();
  }
}
run().then(()=>{console.log('PASS forced colors emulation');app.exit(0)},error=>{console.error(error);app.exit(1)});
