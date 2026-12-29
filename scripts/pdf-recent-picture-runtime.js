'use strict';
// Run with Electron. Exercise the actual recent-picture renderer with a local
// download stub and real Chromium bitmap/canvas APIs, without a user profile.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-preview-'));
app.setPath('userData',profile);
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false});
 await win.loadURL('about:blank');
 const source=fs.readFileSync(path.join(__dirname,'../ui/pdf-editor/pdf-editor.js'),'utf8');
 const draw=source.slice(source.indexOf('async function drawRecentThumb('),source.indexOf('function recentMeta('));
 const fixture=require('./pdf-image-fixtures').webp;
 const result=await win.webContents.executeJavaScript(`(async()=>{
  ${fs.readFileSync(path.join(__dirname,'../ui/image-dimensions.js'),'utf8')}
  const RECENT_THUMB={w:168,h:150},bytes=Uint8Array.from(atob('${fixture}'),c=>c.charCodeAt(0));
  const api={downloadThumb:async()=>({ok:true,kind:'image',mime:'image/webp',bytes})};
  let cap,canvases=0,closed=0;
  const fitsPicture=size=>window.KinanImageDimensions.pictureFits(size,{maxPixels:cap});
  const h=(tag,attrs)=>{canvases++;return Object.assign(document.createElement(tag),attrs)};
  const createImageBitmap=async blob=>{
   if(!cap)throw new DOMException('Decode failed','InvalidStateError');
   const bm=await window.createImageBitmap(blob),close=bm.close.bind(bm);
   bm.close=()=>{closed++;close()};return bm;
  };
  ${draw}
  const rows=[];
  for(cap of [1199,1200,0]){
   canvases=closed=0;
   const r=await drawRecentThumb(1);
   rows.push([cap,canvases,closed,!!r.blob]);
  }
  return rows;
 })()`);
 console.log(JSON.stringify(result));
 require('node:assert/strict').deepEqual(result,[[1199,0,1,false],[1200,1,1,true],[0,0,0,false]]);
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
