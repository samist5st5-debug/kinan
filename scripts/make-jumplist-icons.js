'use strict';
// Draws the Windows jump-list icons (windows/jumplist/*.ico) from the A3 icon library (ui/kinan-icons.js):
// New window, Private window and Floating browser. Run with Electron when an icon changes:
//   npx electron scripts/make-jumplist-icons.js
// The .ico files are committed and packaged as resources/jumplist (Windows reads a jump-list icon from a real
// file, never from inside app.asar). Each .ico holds PNG images at 16, 20, 24, 32, 40, 48 and 64 px.
// The line and the soft tone use KINAN's violet, which reads on both the light and the dark jump list.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path');
global.window=globalThis;require('../ui/kinan-icons.js');
const ICONS={'new-window':'new-window','private-window':'private-window','floating-browser':'floating-browser'};
const SIZES=[16,20,24,32,40,48,64];
const out=path.join(__dirname,'..','windows','jumplist');
function ico(pngs){
 const header=Buffer.alloc(6);header.writeUInt16LE(0,0);header.writeUInt16LE(1,2);header.writeUInt16LE(pngs.length,4);
 const dir=[],data=[];let offset=6+16*pngs.length;
 for(const {size,png} of pngs){
  const e=Buffer.alloc(16);e.writeUInt8(size>=256?0:size,0);e.writeUInt8(size>=256?0:size,1);e.writeUInt8(0,2);e.writeUInt8(0,3);
  e.writeUInt16LE(1,4);e.writeUInt16LE(32,6);e.writeUInt32LE(png.length,8);e.writeUInt32LE(offset,12);
  dir.push(e);data.push(png);offset+=png.length;
 }
 return Buffer.concat([header,...dir,...data]);
}
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const win=new BrowserWindow({show:false,width:64,height:64,transparent:true,frame:false,webPreferences:{offscreen:true}});
 for(const [file,name] of Object.entries(ICONS)){
  const pngs=[];
  for(const size of SIZES){
   // Thicker lines at the small sizes, so the 16 px icon is not a blur.
   const stroke=size<=20?2.4:size<=32?2.1:2;
   const svg=globalThis.KinanIcons.svg(name,{size}).replace('stroke-width="2"','stroke-width="'+stroke+'"');
   const html='<!doctype html><html><body style="margin:0;background:transparent"><div style="color:#5f4ff0;width:'+size+'px;height:'+size+'px">'+
    svg.replace('<svg ','<svg style="display:block" ')+'</div><style>.ki-tone{fill:#5f4ff0;stroke:#5f4ff0;opacity:.32}.ki-tone-line{fill:none}</style></body></html>';
   win.setContentSize(size,size);
   await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
   await new Promise(r=>setTimeout(r,60));
   const image=await win.webContents.capturePage({x:0,y:0,width:size,height:size});
   pngs.push({size,png:image.resize({width:size,height:size}).toPNG()});
  }
  fs.writeFileSync(path.join(out,file+'.ico'),ico(pngs));
  console.log('wrote windows/jumplist/'+file+'.ico');
 }
 app.exit(0);
});
