'use strict';
// On-device page translation, Arabic <-> English. The engine (bergamot-translator, WebAssembly, MPL-2.0) runs in a
// worker thread of the main process and Mozilla's models (MPL-2.0) ship with the app in resources/translation
// (scripts/build-translation.js). Nothing leaves the device. The worker starts on the first translation and stops
// after 60 idle seconds, so the ~330 MB it holds is only used while the user translates (it used to wait 90 s, and
// five minutes before that). It also stops at once when free memory runs low or the PC sleeps/locks (trim()).
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');

const BATCH=64;           // texts per engine call at most: big enough to be fast, small enough to stop soon on restore
const FIRST_BATCH=8;      // the first calls are small so the top of the page changes within a moment, then they double
const MAX_TEXT=4000;      // maximum plain-text segment, not a limit on a paragraph
const IDLE_MS=60*1000;
const EXTRA_IDLE_MS=45*1000;   // the second worker holds ~270 MB more: it goes soon after the big job that needed it
const MEMORY=20000;            // translations kept in memory (menus and buttons repeat on a page and across pages)
// One worker by default. Two translate about twice the lines a second (512 lines in 6.8 s against 13 s) but held
// ~640 MB together on a big page (RAM audit 0.9.165); a caller may still pass lanes:2.
const DEFAULT_LANES=1;
const PRESSURE_CHECK_MS=15*1000;
// Low memory: less than 768 MB or 8% of RAM free. An idle engine is unloaded then instead of waiting for its timer.
const lowMemory=(free,total)=>free<Math.max(768e6,0.08*total);
const gunzip=require('node:util').promisify(zlib.gunzip);
// scripts/build-translation.js marks the engine's worker once its file paths are fixed for Windows. A worker without
// the mark (an old or hand-copied component) cannot find its WebAssembly file in "KINAN Browser" (a path with a
// space): it is reported as unavailable, so the user is offered Google Translate instead of a silent failure.
const PATCH_MARK='KINAN-PATCH file-url';
const MANIFEST_RETRY_MS=60000;

function componentRoot({app,appRoot}){
 if(app?.isPackaged)return path.join(process.resourcesPath||'','translation');
 return path.join(appRoot||path.join(__dirname,'..','..'),'build','translation');
}

// extraPairs(): pairs from downloaded language packs (language-packs.js), each with its own folder in `base`.
function createLocalTranslator({root,WorkerClass=require('node:worker_threads').Worker,idleMs=IDLE_MS,verify=true,extraPairs=()=>({}),lanes=DEFAULT_LANES,freeMemory=()=>os.freemem(),totalMemory=()=>os.totalmem(),pressureCheckMs=PRESSURE_CHECK_MS}={}){
 let manifest=null,manifestMissAt=-Infinity,serial=0;
 // One lane is one engine worker with its own queue; a job takes the least busy one, so a second worker starts only
 // when two jobs are waiting at once. In memory only, cleared when the engine stops.
 const pool=Array.from({length:Math.max(1,lanes)},()=>({worker:null,timer:null,chain:Promise.resolve(),jobs:0,pending:new Map(),loaded:new Set()}));
 const memory=new Map();
 let characters=0;
 function remember(key,value){
  const size=key.length+value.length;
  if(size>16384||memory.has(key))return;
  memory.set(key,value);characters+=size;
  while(memory.size>MEMORY||characters>4*1024*1024){
   const oldest=memory.keys().next().value;
   characters-=oldest.length+memory.get(oldest).length;memory.delete(oldest);
  }
 }
 function readManifest(){
  if(manifest)return manifest;
  // A missing or broken manifest was read from disk again on every call (each page's subtitle scan asks),
  // a sync file read on the main thread per frame while many tabs load. A miss is remembered for a minute.
  const at=Date.now();if(at-manifestMissAt<MANIFEST_RETRY_MS)return null;
  try{manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'))}catch{manifest=null}
  if(!manifest)manifestMissAt=at;
  return manifest;
 }
 const pairOf=(from,to)=>{const key=from+'-'+to;if(readManifest()?.pairs?.[key])return manifest.pairs[key];
  try{return extraPairs()?.[key]||null}catch{return null}};
 // route(from,to): the models to run, [{from,to}] or through English [{from,'en'},{'en',to}].
 const route=(from,to)=>{if(from===to)return null;if(pairOf(from,to))return [{from,to}];
  if(from!=='en'&&to!=='en'&&pairOf(from,'en')&&pairOf('en',to))return [{from,to:'en'},{from:'en',to}];return null};
 let workerReady=null;
 function workerPatched(){
  if(workerReady===null){try{workerReady=fs.readFileSync(path.join(root,'engine','translator-worker.js'),'utf8').includes(PATCH_MARK)}catch{workerReady=false}}
  return workerReady;
 }
 const available=(from,to)=>!!route(from,to)&&workerPatched();
 function stopLane(lane,reason=Error('translation engine stopped')){
  clearTimeout(lane.timer);lane.timer=null;lane.loaded.clear();
  for(const {reject} of lane.pending.values())reject(reason);
  lane.pending.clear();
  if(lane.worker){const w=lane.worker;lane.worker=null;try{w.terminate()}catch{}}
  if(pool.every(l=>!l.worker)){memory.clear();characters=0;clearInterval(pressureTimer);pressureTimer=null}
 }
 function stop(){for(const lane of pool)stopLane(lane);memory.clear();characters=0}
 const running=()=>pool.some(l=>!!l.worker);
 // trim(): unload every lane that has no job waiting (a running job finishes first). Returns whether one was loaded.
 function trim(){let any=false;for(const lane of pool){if(!lane.worker||lane.jobs)continue;any=true;
   const end=()=>{if(!lane.jobs)stopLane(lane)};lane.chain=lane.chain.then(end,end)}
  return any}
 let pressureTimer=null;
 function watchPressure(){if(pressureTimer||!pressureCheckMs)return;
  pressureTimer=setInterval(()=>{let low=false;try{low=lowMemory(freeMemory(),totalMemory())}catch{}if(low)trim()},pressureCheckMs);
  pressureTimer.unref?.()}
 function touch(lane){clearTimeout(lane.timer);const end=()=>{if(!lane.jobs)stopLane(lane);else touch(lane)};
  lane.timer=setTimeout(()=>{lane.chain=lane.chain.then(end,end)},lane===pool[0]?idleMs:Math.min(idleMs,EXTRA_IDLE_MS));lane.timer.unref?.()}
 function call(lane,name,...args){return send(lane,name,args)}
 function send(lane,name,args,transfer=[]){
  return new Promise((resolve,reject)=>{const id=++serial;
   const timeout=setTimeout(()=>stopLane(lane,Error('translation timed out')),120000);
   lane.pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value)},reject:error=>{clearTimeout(timeout);reject(error)}});
   try{lane.worker.postMessage({id,name,args},transfer)}catch(error){stopLane(lane,error)}});
 }
 async function start(lane){
  if(lane.worker)return;
  const worker=lane.worker=new WorkerClass(path.join(root,'engine','translator-worker.js'));watchPressure();
  const gone=error=>{if(lane.worker===worker)stopLane(lane,error)};
  worker.on('message',({id,result,error}={})=>{
   const entry=lane.pending.get(id);if(!entry)return;lane.pending.delete(id);
   if(error)entry.reject(Object.assign(Error(error.message||'translation failed'),{name:error.name||'Error'}));else entry.resolve(result);
  });
  worker.on('error',gone);
  worker.on('exit',()=>gone(Error('translation worker exited')));
  try{await call(lane,'initialize',{cacheSize:0})}
  catch(error){gone(error);throw error}
 }
 // Read and unpacked off the main thread: done in place it held the whole browser for ~150 ms per worker.
 async function readPart(pair,part){
  const entry=pair.files[part],data=await fs.promises.readFile(path.join(pair.base||path.join(root,'models',pair.from+'-'+pair.to),entry.file));
  if(verify&&crypto.createHash('sha256').update(data).digest('hex')!==entry.sha256)throw Error('translation model file is damaged');
  const raw=await gunzip(data);
  return raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
 }
 async function load(lane,from,to){
  const key=from+'-'+to;if(lane.loaded.has(key))return;
  const pair=pairOf(from,to);if(!pair)throw Error('no model for '+key);
  const [model,shortlist,vocab]=await Promise.all(['model','lex','vocab'].map(part=>readPart(pair,part)));
  // readPart returns fresh owned ArrayBuffers; after this call only the worker uses them.
  await send(lane,'loadTranslationModel',[{from,to},{model,shortlist,vocabs:[vocab]}],[model,shortlist,vocab]);
  lane.loaded.add(key);
 }
 // translate(texts,from,to,onBatch): texts in, translations out, in order. onBatch(start,results) fires after each
 // batch so the page can show progress. Calls on one lane are queued one after another.
 function translate(texts,from,to,onBatch){
  if(texts.some(t=>!t?.html&&String(t?.text??t??'').length>MAX_TEXT)){
   return (async()=>{
    const out=[];
    for(const item of texts){
     const raw=String(item?.text??item??'');
     let result='';
     if(item?.html||raw.length<=MAX_TEXT)result=(await translate([item],from,to))[0];
     else for(let start=0;start<raw.length;){
      let end=Math.min(start+MAX_TEXT,raw.length);
      if(end<raw.length){
       const space=Math.max(raw.lastIndexOf(' ',end-1),raw.lastIndexOf('\n',end-1));
       if(space>start+MAX_TEXT/2)end=space+1;
       else if(/[\uD800-\uDBFF]/.test(raw[end-1]))end--;
      }
      const segment=raw.slice(start,end),body=segment.trim();
      if(body){
       const translated=(await translate([body],from,to))[0];
       if(!translated)throw Error('empty translation');
       result+=segment.replace(body,()=>translated);
      }else result+=segment;
      start=end;
     }
     if(onBatch)await onBatch(out.length,[result]);
     out.push(result);
    }
    return out;
   })();
  }
  const lane=freeMemory()<3e9?pool[0]:pool.reduce((best,l)=>l.jobs<best.jobs?l:best);
  const run=async()=>{
   const models=available(from,to)&&route(from,to);
   if(!models)throw Error('no model for '+from+'-'+to);
   await start(lane);for(const m of models)await load(lane,m.from,m.to);touch(lane);
   const out=[];
   for(let i=0,size=FIRST_BATCH;i<texts.length;i+=size,size=Math.min(BATCH,size*2)){
    // A text is a string, or {text,html:true} for a paragraph sent with its inline tags (page-translation.js keeps
    // those under MAX_TEXT itself, since cutting markup would break it).
    const slice=texts.slice(i,i+size).map(text=>text&&typeof text==='object'&&text.html
     ?{text:String(text.text||''),html:true}:{text:String(text?.text??text??''),html:false});
    const keys=slice.map(x=>(x.html?'h':'t')+from+'-'+to+'\n'+x.text),found=new Map(),misses=new Map();
    keys.forEach((key,k)=>{if(memory.has(key))found.set(key,memory.get(key));else misses.set(key,slice[k])});
    if(misses.size){
     const responses=await call(lane,'translate',{models,texts:[...misses.values()]});
     [...misses.keys()].forEach((key,k)=>{const value=String(responses[k]?.target?.text||'');found.set(key,value);if(value)remember(key,value)});
    }
    const results=keys.map(key=>found.get(key));
    out.push(...results);touch(lane);
    if(onBatch)await onBatch(i,results);
   }
   return out;
  };
  lane.jobs++;
  const job=lane.chain.then(run,run);lane.chain=job.then(()=>{lane.jobs--},()=>{lane.jobs--});return job;
 }
 return {available,translate,stop,trim,running,pressureTimerActive:()=>!!pressureTimer,root,get lanes(){return freeMemory()<3e9?1:pool.length}};
}

// Which way to translate. The page reports its lang attribute and a text sample; Arabic script wins, then a declared
// language, then a count of very common English words. Anything else is not something the two models can do.
const ENGLISH=new Set(['the','and','of','to','in','is','for','on','with','that','you','this','are','was','it','as','be','by','or','from','at','your','have','not','we','can']);
function detectDirection({lang,sample}={}){
 const text=String(sample||'').slice(0,6000);
 const letters=(text.match(/\p{L}/gu)||[]).length;
 const arabic=(text.match(/\p{Script=Arabic}/gu)||[]).length;
 if(letters<20)return null;
 if(arabic/letters>0.3)return {from:'ar',to:'en'};
 const declared=String(lang||'').toLowerCase().split(/[-_]/)[0];
 if(declared==='en')return {from:'en',to:'ar'};
 if(declared&&declared!=='en')return null;
 const words=text.toLowerCase().match(/[a-z']+/g)||[];
 if(words.length<8)return null;
 const common=words.filter(w=>ENGLISH.has(w)).length;
 return common/words.length>=0.08?{from:'en',to:'ar'}:null;
}

// A selection is often a few words, too short for the page test above: Arabic script still wins, a long enough
// selection takes the page test, and a short one that is mostly Latin letters is taken as English.
function detectTextDirection(text){
 const value=String(text||'').slice(0,6000);
 const letters=(value.match(/\p{L}/gu)||[]).length;if(!letters)return null;
 const arabic=(value.match(/\p{Script=Arabic}/gu)||[]).length;
 if(arabic/letters>0.3)return {from:'ar',to:'en'};
 if((value.toLowerCase().match(/[a-z']+/g)||[]).length>=8)return detectDirection({sample:value});
 return (value.match(/[A-Za-z]/g)||[]).length/letters>0.8?{from:'en',to:'ar'}:null;
}

module.exports={createLocalTranslator,componentRoot,detectDirection,detectTextDirection,lowMemory,BATCH,FIRST_BATCH,MAX_TEXT,PATCH_MARK,DEFAULT_LANES};
