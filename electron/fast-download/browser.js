'use strict';
const {EventEmitter}=require('node:events');
const {createFastDownload}=require('./engine');
function eligible({url,total,method,encoding,mime='',direct=false}) {
 try{return /^https?:$/.test(new URL(url).protocol)&&Number.isSafeInteger(total)&&total>=4*1048576&&method==='GET'&&encoding==='identity'&&(!/^video\//i.test(mime)||direct)}catch{return false}
}
function requestHeaders(referrer){try{const u=new URL(referrer);if(!/^https?:$/.test(u.protocol))return {};u.username='';u.password='';u.hash='';return {Referer:u.href}}catch{return {}}}
function createFastItem(options) {
 const item=new EventEmitter();let ended=false,started=false,job=null,dest=options.dest;
 let snapshot={received:0,total:options.total||0,phase:options.resumeExisting?'paused':'idle',...(options.initial||{})};
 function settle(){snapshot=job.snapshot();if(ended||!['done','failed','cancelled'].includes(job.phase))return;ended=true;item.emit('done',{},job.phase==='done'?'completed':job.phase==='cancelled'?'cancelled':'interrupted')}
 const run=promise=>promise.then(settle,settle);
 const durable=()=>require('node:fs').existsSync(dest+'.kinanpart.json');
 const canRetryResume=()=>snapshot.phase==='failed'&&!['download-link-expired','download-resume-invalid'].includes(snapshot.error)&&durable();
 function resume(){
  if(canRetryResume()){
   ended=false;started=false;job=null;options={...options,resumeExisting:true};
  }
  if(ended)return;
  if(!started){snapshot.phase='idle';return begin()}
  if(!job){
   snapshot.phase='queued';item.emit('updated',{},'progressing');return;
  }
  if(snapshot.phase!=='paused')return;
  if(!options.queue)return run(job.resume());
  snapshot.phase='queued';item.emit('updated',{},'progressing');
  return options.queue.run(()=>!ended&&snapshot.phase==='queued'?run(job.resume()):undefined);
 }
 function begin(){
  if(started||ended)return;started=true;
  const launch=()=>{if(ended||snapshot.phase==='paused'){started=false;return}job=createFastDownload({...options,dest,onProgress:s=>{snapshot=s;options.onProgress?.(s);item.emit('updated',{},s.phase==='failed'?'interrupted':'progressing')}});return run(job.start())};
  if(options.queue){snapshot={...snapshot,phase:'queued'};item.emit('updated',{},'progressing');return options.queue.run(launch)}return launch();
 }

 Object.assign(item,{
  fast:true,restored:!!options.resumeExisting,begin,
  getFilename:()=>options.filename,getURL:()=>options.url,getURLChain:()=>[options.url],getMimeType:()=>options.mime||'application/octet-stream',
  getTotalBytes:()=>snapshot.total,getReceivedBytes:()=>snapshot.received,getSavePath:()=>dest,
  setSavePath:p=>{if(started)throw Error('download-already-started');dest=p},
  getState:()=>snapshot.phase==='done'?'completed':snapshot.phase==='failed'?'interrupted':snapshot.phase==='cancelled'?'cancelled':'progressing',
  isPublishing:()=>job?.publishing===true,
  isPaused:()=>snapshot.phase==='paused',isQueued:()=>snapshot.phase==='queued',canResume:()=>snapshot.phase==='paused'||canRetryResume(),pause:()=>{if(ended)return false;if(job&&snapshot.phase!=='queued')return job.pause();snapshot.phase='paused';item.emit('updated',{},'progressing');return true},resume,
  async cancel(){if(job?.publishing||job?.phase==='cancelled'||(ended&&snapshot.phase!=='failed'))return false;ended=false;if(job){try{return await job.cancel()}catch{return false}finally{settle()}}ended=true;snapshot.phase='cancelled';item.emit('done',{},'cancelled');return true},
  // Publication cannot be suspended once committed. Report the engine's final outcome
  // after the serialized suspend settles; settle() is suppressed by ended.
  async interrupt(){ended=true;try{if(job)await job.suspend()}finally{if(job)snapshot=job.snapshot();item.emit('done',{},snapshot.phase==='done'?'completed':'interrupted')}},
  snapshot:()=>snapshot
 });Object.defineProperty(item,'job',{get:()=>job});return item;
}
module.exports={eligible,createFastItem,requestHeaders};
