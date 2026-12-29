'use strict';
// The real capture path, in a real Electron process (screenshot-pro, phase 1 and 1b): a window showing a known
// picture, the module's own channel handlers, what would reach the clipboard read back and compared, and both PDF kinds written.
// Run with: npx electron scripts/capture-runtime.js
// The clipboard is an in-memory stand-in and the window stays off screen (capture-quiet-env.js).
const {app,BrowserWindow,clipboard,ClipboardItem,nativeImage,shell}=require('electron');
// Never the person's clipboard, and test windows stay off screen.
require('./capture-quiet-env.js');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-capture-runtime-'));
app.setPath('userData',path.join(temp,'profile'));
app.setPath('downloads',path.join(temp,'downloads'));
app.commandLine.appendSwitch('disable-gpu');
const {registerCaptureIpc}=require('../electron/capture/capture-ipc.js');
const {createWebpEncoder}=require('../electron/capture/webp-encode.js');
const folder=path.join(temp,'downloads','KINAN Screenshots');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const pdfText=buffer=>buffer.toString('latin1');
// Electron 45 reads the clipboard as ClipboardItem objects; the picture comes back as a Blob of image/png.
async function clipboardImage(){
  try{
    for(const item of await clipboard.read()){
      let blob=null;
      try{blob=await item.getType('image/png')}catch{continue}
      if(!blob||typeof blob.arrayBuffer!=='function')continue;
      const image=nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
      if(image&&!image.isEmpty())return image;
    }
  }catch{}
  return null;
}
(async()=>{
 let win=null;
 try{
  await app.whenReady();
  // The module records every saved file in the download list, so the test profile needs one.
  const setAfter=after=>{store={captureAfter:after,downloads:[]}};
  let store={captureAfter:'both',downloads:[]};
  const channels={};
  registerCaptureIpc({
   handle:(name,fn)=>{channels[name]=fn},
   getStore:()=>store,
   clipboard,
   ClipboardItem,
   Blob,
   webpEncoder:createWebpEncoder({BrowserWindow}),
   storeWriter:{update:({apply})=>{apply(store);return{ok:true}}},
   notifyAll:()=>{},
   app,
   shell,
   nativeImage,
   resizeView:()=>{},
  });
  win=new BrowserWindow({show:false,x:-4200,y:60,width:400,height:300,webPreferences:{sandbox:true,contextIsolation:true}});
  await win.loadURL('data:text/html,'+encodeURIComponent('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#123456}div{position:absolute;left:10px;top:10px;width:200px;height:150px;background:#ffffff}</style><div></div>'));
  win.showInactive();
  await delay(400);
  const p={private:false,tabs:[{id:1,view:{webContents:win.webContents}}],activeId:1,win};

  // 1. «both»: the region is copied and saved, and the clipboard holds exactly the saved picture.
  clipboard.clear();
  const both=await channels['capture-screenshot'](p,{mode:'region',rect:{x:10,y:10,width:200,height:150}});
  assert.equal(both.ok,true,'a region capture succeeds: '+JSON.stringify(both));
  assert.equal(both.copied,true,'«both» copies');
  assert.equal(both.saved,true,'«both» saves');
  assert.equal(both.files.length,1,'one file');
  assert(/\.png$/.test(both.files[0]),'a PNG file: '+both.files[0]);
  const savedPath=path.join(folder,both.files[0]);
  assert(fs.existsSync(savedPath),'the PNG is on disk');
  const savedSize=nativeImage.createFromPath(savedPath).getSize();
  assert(savedSize.width>0&&savedSize.height>0,'the saved picture is not empty');
  const pasted=await clipboardImage();
  assert(pasted,'the clipboard holds an image');
  assert.deepEqual(pasted.getSize(),savedSize,'the clipboard picture is exactly the saved capture');
  assert.equal(typeof both.thumb,'string','the corner card gets a thumbnail');
  assert(both.thumb.startsWith('data:image/jpeg;base64,'),'the thumbnail is a small JPEG');

  // 2. «save»: nothing is sent to the clipboard, the file is written.
  setAfter('save');
  clipboard.clear();
  const saved=await channels['capture-screenshot'](p,{mode:'region',rect:{x:20,y:20,width:120,height:90}});
  assert.equal(saved.copied,false,'«save» does not copy');
  assert.equal(saved.copyReason,'save-mode','and says why');
  assert.equal(saved.saved,true,'«save» saves');
  assert.equal(await clipboardImage(),null,'the clipboard was left alone');

  // 2b. JPG and WebP files: the saved file is that format, and the clipboard still receives a lossless PNG of it.
  setAfter('both');
  for(const encoding of ['jpg','webp']){
    const picture=await channels['capture-screenshot'](p,{mode:'region',rect:{x:0,y:0,width:80,height:60},encoding});
    assert.equal(picture.ok,true,encoding+' capture succeeds: '+JSON.stringify(picture));
    assert.equal(picture.encoding,encoding,encoding+' is reported back');
    assert(new RegExp('\\.'+encoding+'$').test(picture.files[0]),'a .'+encoding+' file: '+picture.files[0]);
    const filePath=path.join(folder,picture.files[0]);
    assert(fs.existsSync(filePath),'the '+encoding+' file is on disk');
    assert(picture.copied===true,encoding+' still copies');
    const bytes=fs.readFileSync(filePath);
    if(encoding==='jpg')assert.equal(bytes.subarray(0,2).toString('latin1'),'\u00ff\u00d8','a real JPEG file');
    if(encoding==='webp')assert.equal(bytes.subarray(0,4).toString('latin1'),'RIFF','a real WebP container');
    const clip=await clipboardImage();
    assert(clip,'the clipboard holds the '+encoding+' capture as an image');
    assert.deepEqual(clip.getSize(),{width:picture.width,height:picture.height},'the clipboard PNG is the same picture');
    if(encoding==='jpg')assert.deepEqual(nativeImage.createFromPath(filePath).getSize(),{width:picture.width,height:picture.height},'the JPG file has the same size');
  }

  // 3. «copy»: the clipboard gets it and no new file is written.
  setAfter('copy');
  const before=fs.existsSync(folder)?fs.readdirSync(folder).length:0;
  const copied=await channels['capture-screenshot'](p,{mode:'region',rect:{x:40,y:40,width:100,height:80}});
  assert.equal(copied.copied,true,'«copy» copies');
  assert.equal(copied.saved,false,'«copy» writes no file');
  assert.equal(fs.existsSync(folder)?fs.readdirSync(folder).length:0,before,'the folder gained nothing');
  const copiedImage=await clipboardImage();
  assert(copiedImage,'the clipboard holds the new region');
  const shape=copiedImage.getSize();
  assert(Math.abs(shape.width/shape.height-100/80)<0.05,'the copied picture is the 100x80 region ('+shape.width+'x'+shape.height+')');

  // 4. A private window copies and writes nothing, whatever the preference says.
  setAfter('both');
  const privateBefore=fs.readdirSync(folder).length;
  const priv=await channels['capture-screenshot']({...p,private:true},{mode:'region',rect:{x:0,y:0,width:60,height:50}});
  assert.equal(priv.copied,true,'a private window still copies');
  assert.equal(priv.saved,false,'a private window writes nothing');
  assert.equal(fs.readdirSync(folder).length,privateBefore,'the folder gained nothing from the private capture');

  // 5. «Image PDF»: one page, exactly the picture's size, and a file that starts with %PDF.
  setAfter('both');
  const imagePdf=await channels['capture-screenshot'](p,{mode:'region',rect:{x:10,y:10,width:200,height:150},format:'pdf',pdfKind:'image'});
  assert.equal(imagePdf.ok,true,'the image PDF is written: '+JSON.stringify(imagePdf));
  assert.equal(imagePdf.format,'pdf');assert.equal(imagePdf.pdfKind,'image');
  assert(/\.pdf$/.test(imagePdf.files[0]),'a .pdf file: '+imagePdf.files[0]);
  const imagePdfBytes=fs.readFileSync(path.join(folder,imagePdf.files[0]));
  assert.equal(imagePdfBytes.subarray(0,5).toString('latin1'),'%PDF-','the file starts with %PDF');
  assert(imagePdfBytes.length>1000,'the document holds the picture ('+imagePdfBytes.length+' bytes)');
  const mediaBox=(pdfText(imagePdfBytes).match(/\/MediaBox \[0 0 (\d+) (\d+)\]/)||[]).slice(1).map(Number);
  assert.equal(mediaBox[0],savedSize.width,'the page is the picture width');
  assert.equal(mediaBox[1],savedSize.height,'the page is the picture height');

  // 6. «Page PDF»: a real page from Chromium's print engine, not a picture of it.
  const pagePdf=await channels['capture-screenshot'](p,{mode:'full',format:'pdf'});
  assert.equal(pagePdf.ok,true,'the page PDF is written: '+JSON.stringify(pagePdf));
  assert.equal(pagePdf.pdfKind,'page');
  const pageBytes=fs.readFileSync(path.join(folder,pagePdf.files[0]));
  assert.equal(pageBytes.subarray(0,5).toString('latin1'),'%PDF-','the page PDF starts with %PDF');
  assert(pageBytes.length>1000,'the page document has content ('+pageBytes.length+' bytes)');
  assert(/\/Type\s*\/Page\b/.test(pdfText(pageBytes)),'it has a page object');

  // 7. The preference is writable from a normal window only.
  const set=await channels['capture-prefs-set'](p,{after:'copy'});
  assert.deepEqual(set,{ok:true,after:'copy'},'capture-prefs-set saves the choice');
  assert.equal(store.captureAfter,'copy','the profile holds it');
  const refused=await channels['capture-prefs-set']({...p,private:true},{after:'both'});
  assert.equal(refused.ok,false,'a private window cannot change the shared preference');
  assert.equal(store.captureAfter,'copy','and the profile is untouched');
  assert.deepEqual(await channels['capture-prefs'](p),{folder,after:'copy'},'capture-prefs answers folder and choice');

  console.log('PASS capture runtime: region copied and read back from the clipboard at the saved size, «both»/«save»/«copy» honoured, private copies only, image PDF and page PDF written from real bytes.');
  app.exit(0);
 }catch(error){
  console.error(error&&error.stack||error);
  app.exit(1);
 }finally{
  try{if(win&&!win.isDestroyed())win.destroy()}catch{}
 }
})();
