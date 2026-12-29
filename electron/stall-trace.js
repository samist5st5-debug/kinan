'use strict';
// Optional stall trace for the main process, off by default. KINAN already notes in its error log every second the
// main process fell 200 ms or more behind ('main-stall'), but not what held it. Started with --kinan-stall-trace
// (or the environment variable KINAN_STALL_TRACE=1), every timer callback (setTimeout, setInterval, setImmediate)
// and every event an emitter delivers (Electron's sessions, web contents and ipcMain are emitters) is timed, and one
// that runs LIMIT_MS or longer is written to the same log as 'main-stall-trace': what it was (the timer kind, or the
// emitter and event, with the IPC channel when there is one), how long it ran, and for a timer the place in the code
// that scheduled it. Work that continues after an await is not covered (it shows only as 'main-stall').
// Nothing leaves the computer; the log is userData/logs/kinan-errors.log. Costs a little on every timer while on.
const LIMIT_MS=200;
function enabled({argv=process.argv,env=process.env}={}){
 return (Array.isArray(argv)&&argv.includes('--kinan-stall-trace'))||env?.KINAN_STALL_TRACE==='1';
}
function install({write,limitMs=LIMIT_MS,now=()=>performance.now(),timers=globalThis,emitterPrototype=require('node:events').EventEmitter.prototype}={}){
 if(typeof write!=='function')throw TypeError('stall-trace needs write');
 const restore=[];
 const report=(label,ms,site)=>{try{write('main-stall-trace',label+' '+Math.round(ms/50)*50+'ms',...(site?[site]:[]))}catch{}};
 // Where a timer was scheduled: the first frames outside this file.
 const site=()=>String(new Error().stack||'').split('\n').slice(1).map(line=>line.trim()).filter(line=>line&&!line.includes('stall-trace.js')).slice(0,3).join(' < ');
 const timed=(label,where,fn)=>function(...args){
  const start=now();
  try{return fn.apply(this,args)}
  finally{const ms=now()-start;if(ms>=limitMs)report(label,ms,where)}
 };
 for(const name of ['setTimeout','setInterval','setImmediate']){
  const original=timers[name];if(typeof original!=='function')continue;
  const wrapped=function(fn,...rest){return original.call(this,typeof fn==='function'?timed(name,site(),fn):fn,...rest)};
  // Keep what hangs off the original (util.promisify.custom and the like).
  for(const key of Reflect.ownKeys(original))if(!['length','name','prototype','arguments','caller'].includes(key)){try{Object.defineProperty(wrapped,key,Object.getOwnPropertyDescriptor(original,key))}catch{}}
  timers[name]=wrapped;restore.push(()=>{timers[name]=original});
 }
 if(emitterPrototype&&typeof emitterPrototype.emit==='function'){
  const emit=emitterPrototype.emit,own=Object.prototype.hasOwnProperty.call(emitterPrototype,'emit');
  emitterPrototype.emit=function(event,...args){
   const start=now();
   try{return emit.call(this,event,...args)}
   finally{
    const ms=now()-start;
    if(ms>=limitMs){
     // An IPC message carries its channel among the first arguments; name it so the handler can be found.
     const channel=typeof event==='string'&&/ipc/i.test(event)?args.slice(0,3).find(value=>typeof value==='string'):'';
     report((this?.constructor?.name||'emitter')+' '+String(event)+(channel?' '+channel:''),ms,'');
    }
   }
  };
  restore.push(()=>{if(own)emitterPrototype.emit=emit;else delete emitterPrototype.emit});
 }
 return{uninstall(){for(const undo of restore.reverse())undo()}};
}
module.exports={enabled,install,LIMIT_MS};
