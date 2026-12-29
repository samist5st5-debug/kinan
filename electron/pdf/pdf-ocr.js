'use strict';
// «Extract text» on a scanned page of the PDF editor (batch 2 item 10): a page with no text layer, drawn as a PNG by
// the editor, is read on this computer by Windows' own OCR (createOcr in capture-extras.js: Windows.Media.Ocr through
// PowerShell, offline, nothing installed). The picture goes into a temporary folder of its own, removed after.
//   available()      -> true where Windows has an OCR language (false on other systems)
//   readPage(bytes)  -> {ok, width, height, lines:[{text, x, y, w, h}]} in the pixels of the picture as read
//                       | {ok:false, error:'bad-bytes'|'unavailable'|'empty'|'failed'}
// setBackend() swaps the reader (the runtime tests use a fake one with the same available/readLines).
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

const MAX_BYTES=60*1024*1024;
let windows=null,backend=null;
const reader=()=>backend||(windows||=require('../capture/capture-extras.js').createOcr());
function setBackend(b){backend=b&&typeof b.available==='function'&&typeof b.readLines==='function'?b:null}
async function available(){try{return !!await reader().available()}catch{return false}}
const isPng=b=>b instanceof Uint8Array&&b.length>8&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47;
const num=v=>Number.isFinite(Number(v))?Number(v):0;
async function readPage(bytes){
 if(!isPng(bytes)||bytes.length>MAX_BYTES)return {ok:false,error:'bad-bytes'};
 if(!await available())return {ok:false,error:'unavailable'};
 let dir='';
 try{
  dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),'kinan-ocr-'));
  const file=path.join(dir,'page.png');
  await fs.promises.writeFile(file,bytes);
  const r=await reader().readLines(file);
  if(!r?.ok)return {ok:false,error:['unavailable','empty'].includes(r?.error)?r.error:'failed'};
  const lines=(Array.isArray(r.lines)?r.lines:[]).slice(0,2000).map(l=>({text:String(l?.text??'').slice(0,4000),x:num(l?.x),y:num(l?.y),w:num(l?.w),h:num(l?.h)})).filter(l=>l.text.trim()&&l.w>0&&l.h>0);
  const width=num(r.width),height=num(r.height);
  return lines.length&&width>0&&height>0?{ok:true,width,height,lines}:{ok:false,error:'empty'};
 }catch{return {ok:false,error:'failed'}}
 finally{if(dir)fs.promises.rm(dir,{recursive:true,force:true}).catch(()=>{})}
}
module.exports={available,readPage,setBackend,MAX_BYTES};
