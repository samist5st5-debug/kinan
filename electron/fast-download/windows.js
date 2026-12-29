'use strict';
const fs=require('node:fs').promises,path=require('node:path');
const ioPath=file=>process.platform==='win32'?path.toNamespacedPath(path.resolve(file)):file;
async function renameWithRetry(from,to,rename=fs.rename,wait=ms=>new Promise(r=>setTimeout(r,ms))){
 for(let n=0;;n++){try{return await rename(ioPath(from),ioPath(to))}catch(e){if(!['EBUSY','EPERM'].includes(e.code))throw e;if(n>=5){e.transient=true;throw e;}await wait(Math.min(1000,50*2**n))}}
}
async function preallocate(handle,total,file){
 if(!Number.isSafeInteger(total)||total<=0)return;
 const current=await handle.stat();const stats=await fs.statfs(ioPath(path.dirname(file)));if(stats.bavail*stats.bsize<Math.max(0,total-current.size))throw Object.assign(new Error('download-disk-full'),{code:'ENOSPC'});
 await handle.truncate(total);
}
async function writeAll(handle,buffer,position){
 let at=0;while(at<buffer.length){const {bytesWritten}=await handle.write(buffer,at,buffer.length-at,position+at);if(!bytesWritten)throw Object.assign(new Error('download-write-failed'),{code:'EIO'});at+=bytesWritten}
}
module.exports={ioPath,renameWithRetry,preallocate,writeAll};
