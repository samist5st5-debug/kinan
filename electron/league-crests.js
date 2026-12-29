'use strict';
// Crests for «My clubs»: provider PNGs only (the league service names the allowed URLs), fetched at runtime, kept in
// memory and in a small folder under the profile so they show at once on the next launch and offline. Nothing is
// bundled. The folder is capped (files and bytes, oldest used first out) and every file is checked to be a real PNG.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const PNG=Buffer.from([137,80,78,71,13,10,26,10]),MAX_FILE=1048576,REFRESH=14*86400000;
function createLeagueCrests(getSources,fetcher=global.fetch,{dir=null,maxFiles=300,maxBytes=20*1048576,clock=Date.now,maxMemoryBytes=16*1048576}={}){
 const memory=new Map(),pending=new Map(),failed=new Map(),waiters=[];let active=0;
 let memoryBytes=0;
 const cost=src=>src.length*2; // Account for a possible two-byte JS string representation.
 function remember(url,src){
  const prior=memory.get(url);if(prior){memory.delete(url);memoryBytes-=cost(prior)}
  if(cost(src)>maxMemoryBytes)return;
  memory.set(url,src);memoryBytes+=cost(src);
  while(memory.size>400||memoryBytes>maxMemoryBytes){
   const key=memory.keys().next().value;memoryBytes-=cost(memory.get(key));memory.delete(key);
  }
 }
 const acquire=()=>active<4?(active++,Promise.resolve()):new Promise(resolve=>waiters.push(resolve));
 const release=()=>{const next=waiters.shift();if(next)next();else active--};
 const fileOf=url=>dir?path.join(dir,crypto.createHash('sha256').update(url).digest('hex').slice(0,32)+'.png'):null;
 const dataURL=bytes=>'data:image/png;base64,'+bytes.toString('base64');
 const isPNG=bytes=>bytes.length>8&&bytes.length<=MAX_FILE&&bytes.subarray(0,8).equals(PNG);
 // Sequence disk hits and writes with pruning so an eviction cannot race a
 // cache touch or another writer. Network concurrency stays separate.
 let diskQueue=Promise.resolve();
 function diskTask(run){
  const task=diskQueue.then(run);diskQueue=task.catch(()=>{});return task;
 }
 async function readDisk(url){
  const file=fileOf(url);if(!file)return null;
  let handle;
  try{
   handle=await fs.open(file,'r');const st=await handle.stat();
   if(!st.isFile()||st.size<=8||st.size>MAX_FILE)return null;
   const bytes=Buffer.alloc(st.size+1);let size=0;
   while(size<bytes.length){
    const {bytesRead}=await handle.read(bytes,size,bytes.length-size,size);if(!bytesRead)break;size+=bytesRead;
   }
   if(size!==st.size||!isPNG(bytes.subarray(0,size)))return null;
   const t=new Date(clock());await handle.utimes(t,t).catch(()=>{});
   return {bytes:bytes.subarray(0,size),stored:st.birthtimeMs||st.ctimeMs};
  }catch{return null}finally{await handle?.close().catch(()=>{})}
 }
 async function listFiles(filter){
  const files=[];
  for(const name of await fs.readdir(dir)){
   if(!filter.test(name))continue;
   const p=path.join(dir,name);
   try{const s=await fs.stat(p);if(s.isFile())files.push({p,size:s.size,used:s.mtimeMs})}catch{}
  }
  return files;
 }
 async function prune(){
  const files=(await listFiles(/^[0-9a-f]{32}[.]png$/)).sort((a,b)=>b.used-a.used);
  let count=0,bytes=0;
  for(const f of files){count++;bytes+=f.size;if(count>maxFiles||bytes>maxBytes)await fs.unlink(f.p).catch(()=>{})}
 }
 async function writeDisk(url,bytes){
  const file=fileOf(url);if(!file)return;
  const tmp=file+'.'+process.pid+'.tmp';
  try{await fs.mkdir(dir,{recursive:true});await fs.writeFile(tmp,bytes);await fs.rename(tmp,file);await prune()}
  catch{await fs.rm(tmp,{force:true}).catch(()=>{})}
 }
 async function download(url){
  await acquire();try{
   const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok||!/^image\/png(?:;|$)/i.test(r.headers.get('content-type')||''))throw Error('crest-response');
   if(Number(r.headers.get('content-length')||0)>MAX_FILE)throw Error('crest-large');
   const reader=r.body.getReader();let size=0;const chunks=[];
   while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>MAX_FILE){await reader.cancel();throw Error('crest-large')}chunks.push(value)}
   const bytes=Buffer.concat(chunks);if(!isPNG(bytes))throw Error('crest-not-png');return bytes;
  }finally{release()}
 }
 // One URL: memory, then disk (refreshed quietly after two weeks), then the network.
 function load(url){
  const hit=memory.get(url);if(hit){remember(url,hit);return Promise.resolve(hit)}
  if((failed.get(url)||0)>clock())return Promise.resolve('');
  failed.delete(url);if(pending.has(url))return pending.get(url);
  const promise=(async()=>{
   const disk=dir?await diskTask(()=>readDisk(url)):null;
   if(disk){const data=dataURL(disk.bytes);remember(url,data);if(clock()-disk.stored>REFRESH)download(url).then(bytes=>{remember(url,dataURL(bytes));return diskTask(()=>writeDisk(url,bytes))}).catch(()=>{});return data}
   try{const bytes=await download(url),data=dataURL(bytes);remember(url,data);if(dir)await diskTask(()=>writeDisk(url,bytes));return data}
   catch{failed.set(url,clock()+3600000);if(failed.size>400)failed.delete(failed.keys().next().value);return ''}
  })().finally(()=>pending.delete(url));
  pending.set(url,promise);return promise;
 }
 // A key gives its candidates in order (dark variant first when asked); the first that loads wins.
 async function get(key){
  const sources=await getSources(String(key||''));
  for(const s of sources||[]){const src=await load(s.url);if(src)return {src,variant:s.variant}}
  return '';
 }
 async function usage(){
  if(!dir)return {files:0,bytes:0};
  try{const files=await diskTask(()=>listFiles(/[.]png$/));return {files:files.length,bytes:files.reduce((n,f)=>n+f.size,0)}}
  catch{return {files:0,bytes:0}}
 }
 return {get,usage};
}
module.exports={createLeagueCrests};
