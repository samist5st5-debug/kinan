'use strict';

const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const text=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const start=text.indexOf("  app.on('before-quit',event=>{");
const stop=text.indexOf('    if(!lifecycle.isQuitting&&!confirmCloseWithDownloads',start);
assert(start>=0&&stop>start);
function harness(disposeAll){
 const callbacks=new Map(),warnings=[];
 let handler,id=0,quits=0;
 const app={on:(_event,listener)=>{handler=listener},quit:()=>{quits++}};
 const lifecycle={isQuitting:false,storageFlushedForQuit:false};
 vm.runInNewContext(text.slice(start,stop)+'  });',{
  app,lifecycle,SAFE_MODE:true,services:{disposeAll},
  fileErrorCode:require('../electron/error-log.js').fileErrorCode,
  disposeHarkEvents(){},disposeWindowEvents(){},QUIT_FLUSH_MS:3000,
  setTimeout(fn,delay){assert.equal(delay,3000);callbacks.set(++id,fn);return id},
  clearTimeout(key){callbacks.delete(key)},
  console:{warn(message){warnings.push(message)}}
 });
 return {quit:()=>quits,attempt:()=>{let blocked=false;handler({preventDefault(){blocked=true}});return blocked},
  fire(){for(const cb of callbacks.values())cb()},callbacks,warnings};
}
(async()=>{
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 let resolve;
 const hanging=harness(()=>new Promise(finish=>{resolve=finish}));
 assert.equal(hanging.attempt(),true);
 assert.equal(hanging.attempt(),true);
 await tick();assert.equal(hanging.callbacks.size,1);
 hanging.fire();assert.equal(hanging.quit(),1);assert.equal(hanging.attempt(),false);
 resolve();await tick();assert.equal(hanging.quit(),1);assert.equal(hanging.callbacks.size,0);
 const failure=harness(()=>{throw Error('mock disposal failed')});
 assert.equal(failure.attempt(),true);
 await tick();assert.equal(failure.quit(),1);assert.equal(failure.callbacks.size,0);
 assert.equal(failure.warnings.length,1);
 console.log('PASS safe mode quit: optional timeout, single continuation, late completion, failed disposal');
})().catch(error=>{console.error(error);process.exitCode=1});
