'use strict';
// Spatial canvas «اللوح المكاني»: image clips kept out of the profile file.
// Every board image is a PNG/JPEG/WebP data URL of up to ~700KB; storing them in kinan-data.json made every profile
// write and backup carry megabytes. They now live in canvas-media.json next to the profile and the board keeps a
// small reference (img: m + hex). Reading the boards puts the data URL back, so the shell never sees the difference.
// Nothing here throws: if the sidecar cannot be written the boards keep their data URLs (the profile still works).
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const FILE='canvas-media.json',LIMIT=12*1024*1024,MEDIA_REF=/^m[0-9a-z]{1,24}$/;

function filePath(storePath){return storePath?path.join(path.dirname(storePath),FILE):''}

function read(storePath){
  const file=filePath(storePath);if(!file)return {};
  try{
    const raw=JSON.parse(fs.readFileSync(file,'utf8'));
    const items=raw&&raw.items&&typeof raw.items==='object'?raw.items:{};
    const out={};let size=0;
    for(const [id,src] of Object.entries(items)){
      if(!MEDIA_REF.test(id)||typeof src!=='string'||size+src.length>LIMIT)continue;
      out[id]=src;size+=src.length;
    }
    return out;
  }catch{return {}}
}

function write(storePath,items){
  const file=filePath(storePath);if(!file)return false;
  try{
    const tmp=file+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify({version:1,items}),'utf8');
    fs.renameSync(tmp,file);
    return true;
  }catch{return false}
}

// Boards as the store saves them (image src → img reference) and the sidecar written in one go.
// An image that already carries a reference keeps it, so saving a board twice does not reshuffle its file.
function pack(storePath,boards){
  const items=read(storePath),next={},out=[];
  for(const board of boards){
    const images=[];
    for(const image of Array.isArray(board?.images)?board.images:[]){
      const src=typeof image?.src==='string'?image.src:'';
      const kept=MEDIA_REF.test(String(image?.img||''))?image.img:'';
      // The reference is a hash of the picture: saving the same board again keeps the same file entry.
      const id=kept&&items[kept]?kept:(src?'m'+crypto.createHash('sha1').update(src).digest('hex').slice(0,16):'');
      const data=items[id]||src;
      if(!id||!data)continue;
      next[id]=data;
      const rest={...image,img:id};delete rest.src;
      images.push(rest);
    }
    out.push({...board,images});
  }
  // A save that changed no picture leaves the sidecar untouched (its data URLs are megabytes).
  const same=Object.keys(next).length===Object.keys(items).length&&Object.entries(next).every(([id,src])=>items[id]===src);
  return same||write(storePath,next)?out:null;
}

// Boards as the shell draws them: every reference gets its data URL back; a picture whose file is gone is dropped.
function hydrate(storePath,boards){
  const items=read(storePath);
  return boards.map(board=>({...board,images:(Array.isArray(board?.images)?board.images:[]).map(image=>{
    if(typeof image?.src==='string'&&image.src)return image;
    const src=MEDIA_REF.test(String(image?.img||''))?items[image.img]:'';
    return src?{...image,src}:null;
  }).filter(Boolean)}));
}

module.exports={pack,hydrate,read,write,MEDIA_REF};
