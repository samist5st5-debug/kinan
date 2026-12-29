'use strict';
// Download row previews: a real thumbnail for images, the system file icon for everything else.
// Every failure (missing, unreadable or oversized file, undecodable image) falls back silently:
// first to the system icon, then to an empty string, which the UI shows as its generic file icon.
const path=require('node:path');
const {imageDimensions,pictureFits,DEFAULT_LIMITS}=require('../ui/image-dimensions.js');
const IMAGE_TYPES=new Set(['.jpg','.jpeg','.png','.webp','.gif','.bmp']);
const MAX_IMAGE_BYTES=15*1024*1024,MAX_RESULT_BYTES=96*1024,THUMB=64,CACHE_LIMIT=60;
function previewKind(file){return IMAGE_TYPES.has(path.extname(String(file||'')).toLowerCase())?'image':'icon'}
function createDownloadPreview({fs,nativeImage,app,limits=DEFAULT_LIMITS}){
  const cache=new Map();
  const remember=(key,value)=>{cache.delete(key);cache.set(key,value);while(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value);return value};
  // Keep full-width Windows file IDs and sub-millisecond timestamps.
  const metadata={bigint:true};
  const same=(a,b)=>b.isFile()&&!b.isSymbolicLink()&&a.dev===b.dev&&a.ino===b.ino&&
    a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
  const unchanged=async(file,stat)=>same(stat,await fs.promises.lstat(file,metadata));
  async function readImage(file,stat){
    // The caller caps stat.size. Never follow a growing file past that snapshot.
    const handle=await fs.promises.open(file,'r');
    try{
      if(!same(stat,await handle.stat(metadata))||!await unchanged(file,stat))return null;
      const bytes=Buffer.alloc(Number(stat.size));
      for(let offset=0;offset<bytes.length;){
        const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
        if(!bytesRead)return null;
        offset+=bytesRead;
      }
      const after=await handle.stat(metadata);
      if(!same(stat,after))return null;
      return bytes;
    }finally{await handle.close()}
  }
  async function thumbnail(file,stat){
    let image;
    try{
      const bytes=await readImage(file,stat);
      if(!bytes)return '';
      const size=imageDimensions(bytes);
      if(size&&!pictureFits(size,limits))return '';
      // Unlike createFromPath, buffer decoding needs the filename scale explicitly.
      const suffix=/@(1\.25|1\.33|1\.4|1\.5|1\.8|2|2\.5|3|4|5)x$/.exec(path.parse(file).name);
      image=nativeImage.createFromBuffer(bytes,{scaleFactor:suffix?Number(suffix[1]):1});
    }catch{return ''}
    if((!image||image.isEmpty())&&typeof nativeImage.createThumbnailFromPath==='function'){
      // The OS thumbnail API accepts only a path. Check it on both sides of the call.
      if(!await unchanged(file,stat))return '';
      try{image=await nativeImage.createThumbnailFromPath(file,{width:THUMB*2,height:THUMB*2})}catch{image=null}
    }
    if(!image||image.isEmpty())return '';
    const {width,height}=image.getSize();
    if(!width||!height)return '';
    // The shorter side becomes 64px; the row crops the rest with object-fit: cover.
    const scale=Math.max(THUMB/width,THUMB/height);
    const small=scale<1?image.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale)),quality:'good'}):image;
    const data=small.toJPEG(82);
    return data.length&&data.length<=MAX_RESULT_BYTES?'data:image/jpeg;base64,'+data.toString('base64'):'';
  }
  async function preview(file){
    try{
      const stat=await fs.promises.lstat(file,metadata);
      if(!stat.isFile()||stat.isSymbolicLink())return '';
      const kind=previewKind(file),key=[file,stat.dev,stat.ino,stat.mtimeNs,stat.ctimeNs,stat.size,kind].join('|');
      if(cache.has(key))return remember(key,cache.get(key));
      let result='';
      if(kind==='image'&&stat.size<=MAX_IMAGE_BYTES)result=await thumbnail(file,stat);
      if(kind==='image'&&stat.size<=MAX_IMAGE_BYTES&&!await unchanged(file,stat))return '';
      if(!result){
        const icon=await app.getFileIcon(file,{size:'normal'});
        result=icon&&!icon.isEmpty()?icon.toDataURL():'';
      }
      return remember(key,result);
    }catch{return ''}
  }
  return{preview};
}
module.exports={createDownloadPreview,previewKind,MAX_IMAGE_BYTES,MAX_RESULT_BYTES};
