'use strict';
const {liveStore}=require('./live-store.js');
// Wallpaper folder IPC: the user picks a folder, KINAN lists its images and hands the shell one image at a time,
// scaled to the screen and re-encoded as a JPEG data URL. Only image files directly inside the chosen folder are
// read; the folder path never reaches the page (the shell sees its name and image count only).
const fs=require('node:fs');
const path=require('node:path');
const {imageDimensions,pictureFits,DEFAULT_LIMITS}=require('./capture/image-dimensions.js');
const IMAGE=/\.(jpe?g|png|webp)$/i;
const MAX_FILE=40*1024*1024;

async function readBoundedFile(file,maxBytes){
 let handle;
 try{
  handle=await fs.promises.open(file,'r');
  const before=await handle.stat();
  if(!before.isFile()||!Number.isSafeInteger(before.size)||before.size<0||before.size>maxBytes)return null;
  const bytes=Buffer.alloc(before.size);
  for(let offset=0;offset<bytes.length;){
   const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
   if(!bytesRead)return null;
   offset+=bytesRead;
  }
  const after=await handle.stat();
  if(after.size!==before.size||after.mtimeMs!==before.mtimeMs)return null;
  return bytes;
 }catch{return null}
 finally{if(handle)await handle.close().catch(()=>{})}
}

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use)
function registerWallpaperFolderIpc({handle,getStore,storeWriter,dialog,nativeImage,pictureLimits=null}){
 const store=liveStore(getStore);
 const bounds={...DEFAULT_LIMITS,...(pictureLimits||{})};
 const maxBytes=Number.isSafeInteger(pictureLimits?.maxBytes)&&pictureLimits.maxBytes>0?pictureLimits.maxBytes:MAX_FILE;
 const folder=()=>typeof store.wallpaperFolder==='string'?store.wallpaperFolder:'';
 // Folder reads are asynchronous so a slow or network drive never blocks the main process.
 async function images(){
  const dir=folder();if(!dir)return[];
  try{return (await fs.promises.readdir(dir,{withFileTypes:true})).filter(entry=>entry.isFile()&&IMAGE.test(entry.name)).map(entry=>entry.name).sort((a,b)=>a.localeCompare(b))}
  catch{return[]}
 }
 const state=async()=>({chosen:!!folder(),name:folder()?path.basename(folder()):'',count:(await images()).length});
handle('wallpaper-folder-state',()=>state());
handle('wallpaper-folder-choose',async p=>{
  if(p.private)return state();
  const result=await dialog.showOpenDialog(p.win,{properties:['openDirectory']});
  if(result.canceled||!result.filePaths?.[0])return state();
  storeWriter.update({apply:s=>{s.wallpaperFolder=result.filePaths[0]}});
  return state();
});
handle('wallpaper-folder-clear',p=>{
  return storeWriter.update({apply:s=>{s.wallpaperFolder=''}}).ok;
});
handle('wallpaper-folder-image',async(p,index,size)=>{
  const files=await images();if(!files.length)return null;
  const at=((Number.isInteger(index)?index:0)%files.length+files.length)%files.length;
  const file=path.join(folder(),files[at]);
  try{
    const stat=await fs.promises.stat(file);
    if(stat.size>maxBytes)return null;
    const bytes=await readBoundedFile(file,maxBytes);
    if(!bytes)return null;
    const header=imageDimensions(bytes);
    if(header&&!pictureFits(header,bounds))return null;
    let image=nativeImage.createFromBuffer(bytes);
    if(image.isEmpty())return null;
    // 'preview' is the small Home preview card, 'thumb' a picker thumbnail; anything else is the wallpaper itself.
    const thumb=size==='thumb';
    const [maxW,maxH]=thumb?[360,225]:size==='preview'?[640,400]:[2560,1600];
    const {width,height}=image.getSize(),scale=Math.min(1,maxW/width,maxH/height);
    if(scale<1)image=image.resize({width:Math.round(width*scale),height:Math.round(height*scale),quality:'good'});
    return{index:at,count:files.length,data:'data:image/jpeg;base64,'+image.toJPEG(thumb?70:82).toString('base64')};
  }catch{return null}
});
}
module.exports={registerWallpaperFolderIpc,MAX_FILE};
