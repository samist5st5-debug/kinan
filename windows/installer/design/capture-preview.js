'use strict';
// Renders preview.html (design preview, an HTML recreation of setup-ui.cpp; not a Windows capture) to PNGs at 2x.
// xvfb-run -a -s "-screen 0 2400x1600x24" npx electron windows/installer/design/capture-preview.js <output folder>
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');
app.commandLine.appendSwitch('force-device-scale-factor','2');
const out=path.resolve(process.argv[process.argv.length-1]),html=path.join(__dirname,'preview.html');
const names={ready:'installer-options',remove:'uninstall-1-confirm',progress:'uninstall-2-progress',done:'uninstall-3-done'};
app.whenReady().then(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const w=new BrowserWindow({width:760,height:560,show:false,useContentSize:true});
 for(const screen of Object.keys(names))for(const lang of ['ar','en']){
  await w.loadURL('file://'+html+'?screen='+screen+'&lang='+lang);
  await w.webContents.executeJavaScript('new Promise(r=>{const t=()=>window.previewReady?setTimeout(r,150):setTimeout(t,50);t()})');
  const file=path.join(out,names[screen]+'-'+lang+'.png');
  fs.writeFileSync(file,(await w.webContents.capturePage({x:0,y:0,width:760,height:560})).toPNG());console.log(file);
 }
 app.quit();
}).catch(e=>{console.error(e);app.exit(1)});
