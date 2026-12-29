'use strict';
// Files opened in KINAN's editor from anywhere on the computer (owner 2026-12-12): «فتح باستخدام» (Windows Open with),
// a picture in Downloads or the media panel, the picture chosen in the editor's own picker. The shell is handed a token
// for each file, never its path: saving the edited picture, pinning it and reading its text ask main for the file by
// that token, and main alone knows where it is. A token is made here only for a file main itself chose (a launch
// argument, a download KINAN recorded, a file picked in a system dialog), so the shell can never name a file of its own.
const crypto=require('node:crypto');
const path=require('node:path');
const fs=require('node:fs');
const {imageDimensions}=require('./capture/image-dimensions.js');
// The pictures the editor opens (Chromium draws every one of these in the shell), and the PDF it hands to the PDF editor.
const PICTURE=/\.(png|jpe?g|jfif|webp|gif|bmp)$/i;
const PDF=/\.pdf$/i;
const MIME={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',jfif:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp'};
const MAX_BYTES=60*1024*1024;
const MAX_FILES=200;
const TOKEN=/^kf-[0-9a-f]{24}$/;
const files=new Map();// token -> absolute path
function kindOf(filePath){const name=String(filePath||'');return PICTURE.test(name)?'picture':PDF.test(name)?'pdf':''}
function register(filePath){
 const full=path.resolve(String(filePath||''));
 for(const [token,known] of files)if(known===full)return token;
 const token='kf-'+crypto.randomBytes(12).toString('hex');
 files.set(token,full);
 // The oldest go first: a token is only needed while that picture is open in the editor.
 while(files.size>MAX_FILES)files.delete(files.keys().next().value);
 return token;
}
function pathOf(token){return typeof token==='string'&&TOKEN.test(token)?files.get(token)||null:null}
const isToken=value=>typeof value==='string'&&TOKEN.test(value);
// The picture as the shell's editor opens it: its bytes as a data: address of its own type, its name and its token.
async function readPicture(filePath){
 const full=path.resolve(String(filePath||''));
 if(kindOf(full)!=='picture')return{ok:false,error:'not-picture'};
 let fd,bytes;
 try{
  fd=await fs.promises.open(full,'r');
  const st=await fd.stat();
  if(!st.isFile())return{ok:false,error:'missing'};
  if(!st.size||st.size>MAX_BYTES)return{ok:false,error:'too-large'};
  const buffer=Buffer.alloc(st.size);
  let at=0;
  while(at<buffer.length){
   const {bytesRead}=await fd.read(buffer,at,buffer.length-at,at);
   if(!bytesRead)break;
   at+=bytesRead;
  }
  bytes=buffer.subarray(0,at);
 }catch{return{ok:false,error:'failed'}}
 finally{if(fd)await fd.close().catch(()=>{})}
 const size=imageDimensions(bytes);
 if(!size)return{ok:false,error:'failed'};
 if(size.width<1||size.height<1||size.width>16384||size.height>16384||size.width*size.height>64000000)
  return{ok:false,error:'too-large'};
 return{ok:true,dataUrl:'data:'+MIME[size.kind]+';base64,'+bytes.toString('base64'),name:path.basename(full),token:register(full)};
}
// Where an edit of this file is written: beside it, «<name>-edit.<ext>», «-edit (2)» when that is taken; never over it.
// A JPEG stays a JPEG (the person's photo keeps its kind and size on disk); everything else is written as PNG.
// transparent: the picture has a removed background (KINAN Editor «إزالة الخلفية»), so a JPEG original gets a PNG beside it.
function editTarget(original,{transparent=false}={}){
 const dir=path.dirname(original),ext=path.extname(original),base=path.basename(original,ext);
 const jpeg=!transparent&&/^\.(jpe?g|jfif)$/i.test(ext),out=jpeg?ext:'.png';
 for(let n=1;n<1000;n++){
  const candidate=path.join(dir,base+'-edit'+(n>1?' ('+n+')':'')+out);
  if(!fs.existsSync(candidate))return{filePath:candidate,jpeg};
 }
 return null;
}
module.exports={register,pathOf,isToken,kindOf,readPicture,editTarget,PICTURE,PDF};
