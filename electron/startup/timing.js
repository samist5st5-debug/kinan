'use strict';
// Startup timings (hark/startup): how long each step of app.whenReady took on this PC, so a slow start can be read
// from the user's own machine. Local only: one JSON line per start in <userData>/logs/startup-timing.jsonl, the
// newest MAX_RUNS starts kept, nothing sent anywhere, no page addresses or profile data. Never throws: a log that
// cannot be written does not change how KINAN starts.
const fs=require('node:fs'),path=require('node:path');
const MAX_RUNS=20,FINISH_AFTER_MS=30000,MAX_LOG_BYTES=65536;
const queues=new Map();

async function recentLines(io,file){
 let fd;
 try{
  fd=await io.open(file,'r');
  const stat=await fd.stat();
  if(!stat.isFile()||!Number.isSafeInteger(stat.size)||stat.size<=0)return [];
  const size=Math.min(stat.size,MAX_LOG_BYTES),start=stat.size-size,data=Buffer.alloc(size);
  let n=0;
  while(n<size){const {bytesRead}=await fd.read(data,n,size-n,start+n);if(!bytesRead)break;n+=bytesRead}
  const first=start?data.subarray(0,n).indexOf(10):0;
  if(first<0)return [];
  return data.toString('utf8',start?first+1:0,n).split('\n').filter(line=>{
   if(!line)return false;
   try{return !!JSON.parse(line)?.steps}catch{return false}
  }).slice(-(MAX_RUNS-1));
 }catch{return []}
 finally{if(fd)await fd.close().catch(()=>{})}
}
function saveLater(file,entry,io){
 const task=(queues.get(file)||Promise.resolve()).then(async()=>{
  const dir=path.dirname(file);
  await io.mkdir(dir,{recursive:true});
  const lines=await recentLines(io,file);
  const temp=await io.mkdtemp(path.join(dir,'.startup-timing-'));
  const next=path.join(temp,'next.jsonl');
  try{
   await io.writeFile(next,[...lines,entry].join('\n')+'\n');
   await io.rename(next,file);
  }finally{await io.rm(temp,{recursive:true,force:true}).catch(()=>{})}
 }).catch(()=>{});
 queues.set(file,task);
 void task.then(()=>{if(queues.get(file)===task)queues.delete(file)});
 return task;
}
function createStartupTiming({file,version='',now=()=>performance.now(),fsModule=fs,log=null,onFinish=null}={}){
 const steps=[];let finished=false,timer=null,write=Promise.resolve();
 // ms since the process started (performance.now() in the main process counts from its start).
 function mark(step){
  if(finished||typeof step!=='string'||!step||steps.some(s=>s[0]===step))return false;
  steps.push([step.slice(0,40),Math.round(now())]);return true;
 }
 function entry(extra){return {at:new Date().toISOString(),version:String(version),steps:Object.fromEntries(steps),...extra}}
 function finish(extra={}){
  if(finished)return null;finished=true;if(timer){clearTimeout(timer);timer=null}
  const line=entry(extra);
  try{onFinish?.()}catch{}
  // A diagnostic write must not hold up the newly visible window or its first page.
  try{if(typeof file==='string'&&file)write=saveLater(file,JSON.stringify(line),fsModule.promises)}catch{}
  try{if(typeof log==='function')log('KINAN startup: '+steps.map(([k,v])=>k+' '+v+'ms').join(', '))}catch{}
  return line;
 }
 // A start that never reaches its last step (no window shown, a page that never loads) is still written.
 function finishLater(ms=FINISH_AFTER_MS){if(!finished&&!timer){timer=setTimeout(()=>finish({incomplete:true}),ms);timer.unref?.()}}
 function finishWhenMarked(required){
  if(finished||!Array.isArray(required)||!required.length||!required.every(name=>steps.some(([step])=>step===name)))return null;
  return finish();
 }
 return{mark,finish,finishWhenMarked,finishLater,flushed:()=>write,steps:()=>steps.map(([name,ms])=>({name,ms})),finished:()=>finished};
}
// A newly created WebContents can finish loading a blank document before it is attached to a tab.
function watchFirstStartupPage(app,findOwner,onPage){
 const pending=new Map();
 function forget(wc){
  const entry=pending.get(wc);if(!entry)return;
  pending.delete(wc);wc.removeListener('did-finish-load',entry.load);wc.removeListener('destroyed',entry.destroyed);
 }
 function stop(){
  app.removeListener('web-contents-created',watch);
  for(const wc of pending.keys())forget(wc);
 }
 function watch(_event,wc){
  const load=()=>{
   if(wc.isDestroyed?.())return forget(wc);
   const owner=findOwner(wc),url=wc.getURL();
   if(!owner||owner.p?.private||!url||url==='about:blank')return;
   stop();onPage();
  };
  const destroyed=()=>forget(wc);
  pending.set(wc,{load,destroyed});wc.on('did-finish-load',load);wc.once('destroyed',destroyed);
 }
 app.on('web-contents-created',watch);
 return stop;
}
module.exports={createStartupTiming,watchFirstStartupPage,MAX_RUNS};
