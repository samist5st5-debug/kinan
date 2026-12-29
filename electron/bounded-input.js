'use strict';
const fs=require('node:fs');
const {isUint8Array}=require('node:util').types;
const fail=(code,message)=>Object.assign(Error(message),{code});
const tooLarge=()=>fail('EFBIG','input-too-large');
// Open a stable regular-file descriptor, check its size before allocation, and
// read only that snapshot plus a one-byte growth probe. Never invoke readFile
// after a size check: it can allocate the entire file if the source has grown.
// Nonblocking open on POSIX also avoids blocking on a FIFO swapped into the path.
const flags=fs.constants.O_RDONLY|(process.platform==='win32'?0:fs.constants.O_NONBLOCK);
function checkFile(stat,limit){
 if(!stat.isFile())throw fail('EINVAL','input-not-regular-file');
 if(stat.size>limit)throw tooLarge();
}
function checkUnchanged(before,after,bytes,extra,limit){
 checkFile(after,limit);
 if(extra&&before.size===limit)throw tooLarge();
 if(extra||bytes!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs)
  throw fail('EBUSY','input-changed');
}
async function readBoundedFile(file,limit){
 checkFile(await fs.promises.stat(file),limit);
 const handle=await fs.promises.open(file,flags);
 try{
  const before=await handle.stat();checkFile(before,limit);
  const bytes=Buffer.allocUnsafe(before.size);let offset=0;
  while(offset<bytes.length){
   const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
   if(!bytesRead)break;
   offset+=bytesRead;
  }
  const {bytesRead:extra}=await handle.read(Buffer.allocUnsafe(1),0,1,before.size);
  checkUnchanged(before,await handle.stat(),offset,extra,limit);
  return bytes;
 }finally{await handle.close()}
}
function readBoundedFileSync(file,limit){
 checkFile(fs.statSync(file),limit);
 const fd=fs.openSync(file,flags);
 try{
  const before=fs.fstatSync(fd);checkFile(before,limit);
  const bytes=Buffer.allocUnsafe(before.size);let offset=0;
  while(offset<bytes.length){
   const got=fs.readSync(fd,bytes,offset,bytes.length-offset,offset);
   if(!got)break;
   offset+=got;
  }
  const extra=fs.readSync(fd,Buffer.allocUnsafe(1),0,1,before.size);
  checkUnchanged(before,fs.fstatSync(fd),offset,extra,limit);
  return bytes;
 }finally{fs.closeSync(fd)}
}
// Content-Length is only an early rejection hint. Chunked/misdeclared bodies
// must satisfy the byte limit too. We never call arrayBuffer()/text() here.
async function cancelBody(response){
 try{await response.body?.cancel()}catch{}
}
async function readBoundedResponse(response,limit){
 const declared=response.headers.get('content-length');
 if(typeof declared==='string'&&/^\d+$/.test(declared.trim())&&Number(declared)>limit){
  await cancelBody(response);throw tooLarge();
 }
 if(!response.body)return Buffer.alloc(0);
 const reader=response.body.getReader();
 const chunks=[];let total=0,complete=false;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done){complete=true;break}
   if(!isUint8Array(value))throw fail('EINVAL','invalid-input-body');
   if(value.byteLength>limit-total)throw tooLarge();
   chunks.push(Buffer.from(value));total+=value.byteLength;
  }
  return Buffer.concat(chunks,total);
 }finally{
  if(!complete){try{await reader.cancel()}catch{}}
  reader.releaseLock();
 }
}
module.exports={readBoundedFile,readBoundedFileSync,readBoundedResponse,cancelBody};
