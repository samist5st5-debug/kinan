'use strict';
const {renameWithRetry,ioPath}=require('./windows');
const fs=require('node:fs').promises,crypto=require('node:crypto');
const invalid=()=>Object.assign(new Error('download-resume-invalid'),{fatal:true});
const manifestPath=ctx=>ioPath(ctx.dest+'.kinanpart.json');
async function loadManifest(ctx){
 const file=manifestPath(ctx),stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw invalid();
 const fd=await fs.open(file,'r');let data;
 try{
  const opened=await fd.stat();
  if(!opened.isFile()||opened.size>65536||opened.dev!==stat.dev||opened.ino!==stat.ino)throw invalid();
  const bytes=Buffer.alloc(65537);let at=0;
  while(at<bytes.length){const {bytesRead}=await fd.read(bytes,at,bytes.length-at,null);if(!bytesRead)break;at+=bytesRead}
  if(at>65536)throw invalid();
  try{data=JSON.parse(bytes.toString('utf8',0,at))}catch{throw invalid()}
 }finally{await fd.close()}
 if(!data||typeof data!=='object'||Array.isArray(data))throw invalid();
 if(![1,2].includes(data.version)||(typeof data.url!=='string'||!ctx.o.adoptUrl&&data.url!==ctx.o.url)||data.dest!==ctx.dest||!Number.isSafeInteger(data.total)||data.total<=0||!data.validator||typeof data.validator!=='object'||!Array.isArray(data.segments)||!data.segments.length||data.segments.length>64)throw invalid();
 if(Array.isArray(data.validator)||['etag','lastModified','ifRange'].some(key=>data.validator[key]!==undefined&&typeof data.validator[key]!=='string'))throw invalid();
 let at=0,high=0;
 for(const s of data.segments){if(!s||typeof s!=='object'||![s.start,s.received,s.length].every(Number.isSafeInteger)||s.start!==at||s.length<=0||s.received<0||s.received>s.length)throw invalid();if(s.length>data.total-at)throw invalid();at+=s.length;if(s.received)high=Math.max(high,s.start+s.received)}
 const temp=await fs.lstat(ctx.temp);if(at!==data.total||!temp.isFile()||temp.isSymbolicLink()||temp.size>data.total||temp.size<high)throw invalid();return data;
}
async function checkpoint(ctx){
 // Written without a validator too, so a quit or crash still lists the item; such bytes restart from zero on resume.
 if(!ctx.handle||!ctx.segments.length)return false;
 const data={version:2,url:ctx.o.url,dest:ctx.dest,total:ctx.total,validator:ctx.validator||{},segments:ctx.segments.map(s=>({start:s.start,received:s.written,length:s.length}))};
 // Capture committed offsets, then flush those bytes before publishing their manifest.
 await ctx.handle.sync();const target=manifestPath(ctx),temporary=target+'.'+crypto.randomUUID()+'.tmp';let handle;
 try{handle=await fs.open(temporary,'wx');await handle.writeFile(JSON.stringify(data));await handle.sync();await handle.close();handle=null;await renameWithRetry(temporary,target)}finally{if(handle)await handle.close().catch(()=>{});await fs.unlink(temporary).catch(()=>{})}ctx.checkpointError=null;return true;
}
async function removeManifest(ctx){await fs.unlink(manifestPath(ctx)).catch(e=>{if(e.code!=='ENOENT')throw e})}
module.exports={loadManifest,checkpoint,removeManifest,manifestPath};
