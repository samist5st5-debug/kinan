'use strict';
// Fixed in-process service management, not a loader or a security sandbox.
const copy=value=>structuredClone(value);
function abortError(){return Object.assign(Error('service-aborted'),{name:'AbortError'})}
function createResourceScope(){
 const controller=new AbortController(),cleanups=new Set();let disposed=false;
 function own(fn){if(disposed){fn();return()=>{}}cleanups.add(fn);return()=>cleanups.delete(fn)}
 function on(target,event,listener){target.on(event,listener);own(()=>target.removeListener(event,listener));return listener}
 function timeout(fn,ms){let unregister;const id=setTimeout(()=>{unregister?.();if(!disposed)fn()},ms);unregister=own(()=>clearTimeout(id));return id}
 function interval(fn,ms){const id=setInterval(()=>{if(!disposed)fn()},ms);own(()=>clearInterval(id));return id}
 function dispose(){
  if(disposed)return;disposed=true;controller.abort();let failed=false;
  for(const cleanup of [...cleanups].reverse())try{cleanup()}catch{failed=true}
  cleanups.clear();if(failed)throw Error('resource-cleanup-failed');
 }
 return{signal:controller.signal,abort:()=>controller.abort(),own,on,timeout,interval,dispose,get disposed(){return disposed},get size(){return cleanups.size}};
}
function abortable(promise,signal){
 return new Promise((resolve,reject)=>{
  const aborted=()=>{signal.removeEventListener('abort',aborted);reject(abortError())};
  if(signal.aborted){reject(abortError());return}
  signal.addEventListener('abort',aborted,{once:true});
  Promise.resolve(promise).then(value=>{signal.removeEventListener('abort',aborted);resolve(value)},error=>{signal.removeEventListener('abort',aborted);reject(error)});
 });
}
// onStateChange({id,scope,windowId,state,previous}) is told every time a service's state really changes.
function createServiceManager({onError=()=>{},onStateChange=()=>{},safeMode=false}={}){
 const records=new Map();
 const record=id=>{const r=records.get(id);if(!r)throw Error('unknown-service');return r};
 const settings=r=>copy(r.adapter.getSettings?.()||{});
 const enabled=r=>settings(r).enabled!==false;
 const snapshot=r=>({id:r.definition.id,category:r.definition.category,scope:r.definition.scope,enabled:enabled(r),state:r.state,generation:r.generation,disposed:r.disposed});
 const result=r=>({ok:true,state:snapshot(r)});
 function log(r,operation){try{onError({id:r.definition.id,operation,code:'service-operation-failed'})}catch{}}
 function enqueue(r,operation,work){
  const run=async()=>{try{return await work()}catch{r.state='failed';log(r,operation);return{ok:false,error:'operation-failed',state:snapshot(r)}}};
  r.queue=r.queue.then(run,run);return r.queue;
 }
 function cancel(r){r.generation++;r.resources?.abort();try{r.adapter.cancel?.()}catch{r.dirty=true}}
 async function stopNow(r){
  r.state='stopping';
  let failed=false;
  try{await r.adapter.stop?.()}catch{failed=true}
  try{r.resources?.dispose()}catch{failed=true}
  r.resources=null;
  if(failed){r.dirty=true;throw Error('service-cleanup-failed')}
  r.dirty=false;r.state=enabled(r)?'stopped':'disabled';return result(r);
 }
 async function startNow(r,generation=r.generation){
  if(r.disposed||r.closing)return{ok:false,error:'disposed',state:snapshot(r)};
  if(generation!==r.generation)return result(r);
  // Safe mode keeps the registry intact so the rest of the app can still read service state and dispose
  // cleanly, but no optional service (network filtering, VPN, Hark, floating) starts.
  if(safeMode)return{ok:false,error:'safe-mode',state:snapshot(r)};
  if(r.dirty)return{ok:false,error:'cleanup-required',state:snapshot(r)};
  if(!enabled(r)){r.state='disabled';return result(r)}
  if(r.state==='ready')return result(r);
  if((r.definition.dependencies||[]).some(id=>records.get(id)?.state!=='ready'))return{ok:false,error:'dependency-unavailable',state:snapshot(r)};
  if((r.definition.conflicts||[]).some(id=>['ready','starting','degraded'].includes(records.get(id)?.state)))return{ok:false,error:'conflict',state:snapshot(r)};
  const resources=createResourceScope();r.resources=resources;r.state='starting';
  const context={signal:resources.signal,resources,generation,isCurrent:()=>!resources.signal.aborted&&r.generation===generation&&!r.closing};
  try{
   await abortable(r.adapter.start?.(context),resources.signal);
   if(!context.isCurrent())return await stopNow(r);
   r.state='ready';return result(r);
  }catch(error){
   await stopNow(r);
   if(error?.name==='AbortError')return result(r);
   throw error;
  }
 }
 function register(definition,adapter){
  if(!definition||!/^[-\w.]+$/.test(definition.id)||!adapter||typeof adapter.start!=='function'||typeof adapter.stop!=='function')throw Error('invalid-service');
  if(records.has(definition.id))throw Error('duplicate-service');
  if(definition.lifecycle&&!['application','native-agent'].includes(definition.lifecycle))throw Error('invalid-service');
  // One owner per native agent: a second native-agent service for the same category is refused.
  if(definition.lifecycle==='native-agent'&&[...records.values()].some(r=>r.definition.lifecycle==='native-agent'&&r.definition.category===definition.category))throw Error('duplicate-native-agent');
  const r={definition:copy(definition),adapter,generation:0,queue:Promise.resolve(),resources:null,disposed:false,closing:false,dirty:false};
  let state=enabled(r)?'stopped':'disabled';
  Object.defineProperty(r,'state',{enumerable:true,get:()=>state,set:next=>{
   if(next===state)return;const previous=state;state=next;
   try{onStateChange({id:r.definition.id,scope:r.definition.scope,windowId:r.definition.windowId??null,state:next,previous})}catch{}
  }});
  records.set(definition.id,r);return definition.id;
 }
 function start(id){const r=record(id),generation=r.generation;return enqueue(r,'start',()=>startNow(r,generation))}
 function stop(id){const r=record(id);cancel(r);return enqueue(r,'stop',()=>r.disposed?result(r):stopNow(r))}
 function change(id,operation,value){
  const r=record(id);
  return enqueue(r,operation,async()=>{
   if(r.closing||r.disposed)return{ok:false,error:'disposed',state:snapshot(r)};
   if(safeMode)return{ok:false,error:'safe-mode',state:snapshot(r)};
   const method=r.adapter[operation];if(typeof method!=='function')return{ok:false,error:'unsupported',state:snapshot(r)};
   const changed=await method.call(r.adapter,value);
   if(changed===false||changed?.ok===false)return{ok:false,error:changed?.error||'save-failed',state:snapshot(r)};
   let outcome;
   if(enabled(r)&&r.state==='ready'){r.adapter.cancel?.();outcome=result(r)}
   else{cancel(r);outcome=enabled(r)?await startNow(r):await stopNow(r)}
   if(!outcome.ok)return outcome;
   await r.adapter.settingsChanged?.();return{...outcome,settings:settings(r)};
  });
 }
 function dispose(id){
  const r=record(id);r.closing=true;cancel(r);
  return enqueue(r,'dispose',async()=>{
   if(r.disposed)return result(r);
   await stopNow(r);await r.adapter.dispose?.();r.disposed=true;return result(r);
  });
 }
 return{register,start,stop,dispose,getState:id=>snapshot(record(id)),getSettings:id=>settings(record(id)),
  updateSettings:(id,patch)=>change(id,'updateSettings',patch),reset:id=>change(id,'reset'),
  exportSettings:id=>{const r=record(id);return r.adapter.exportSettings?copy(r.adapter.exportSettings()):{ok:false,error:'unsupported'}},
  importSettings:(id,data)=>change(id,'importSettings',data),
  disposeTab:(windowId,tabId)=>{
   const pending=[];
   for(const r of [...records.values()]){
    if(r.definition.scope==='tab'&&r.definition.windowId===windowId&&r.definition.tabId===tabId)pending.push(dispose(r.definition.id).then(value=>{if(value.ok)records.delete(r.definition.id);return value}));
    else r.adapter.disposeTab?.(windowId,tabId);
   }
   return Promise.all(pending);
  },
  disposeWindow:windowId=>{
   const pending=[];
   for(const r of [...records.values()]){
    if(['window','tab'].includes(r.definition.scope)&&r.definition.windowId===windowId)pending.push(dispose(r.definition.id).then(value=>{if(value.ok)records.delete(r.definition.id);return value}));
    else r.adapter.disposeWindow?.(windowId);
   }
   return Promise.all(pending);
  },
  // Application-lifecycle services only (definition.lifecycle==='application'): checked and stopped outside the
  // queue, because a quit or a dead tunnel cannot wait behind a slow start.
  healthCheck:id=>{const r=records.get(id);if(!r||r.definition.lifecycle!=='application'||typeof r.adapter.healthCheck!=='function')return{ok:false,error:'unsupported'};try{return r.adapter.healthCheck()}catch{log(r,'healthCheck');return{ok:false,error:'operation-failed'}}},
  emergencyStop:id=>{const r=records.get(id);if(!r||r.definition.lifecycle!=='application'||typeof r.adapter.emergencyStop!=='function')return Promise.resolve({ok:false,error:'unsupported'});cancel(r);
   try{r.resources?.dispose()}catch{}r.resources=null;
   let pending;try{pending=r.adapter.emergencyStop()}catch(error){pending=Promise.reject(error)} // called now, not after a microtask
   return Promise.resolve(pending).then(()=>{r.state='stopped';return result(r)},()=>{log(r,'emergencyStop');r.state='failed';return{ok:false,error:'operation-failed',state:snapshot(r)}})},
  // Native-agent services only: heartbeat observes the agent, handover gives it the work when KINAN leaves.
  heartbeat:id=>{const r=records.get(id);if(!r||r.definition.lifecycle!=='native-agent'||typeof r.adapter.heartbeat!=='function')return{ok:false,error:'unsupported'};try{return r.adapter.heartbeat()}catch{log(r,'heartbeat');return{ok:false,error:'operation-failed'}}},
  has:id=>records.has(id),
  // A native agent is handed over last, after every other service (none is registered since the reminder agent was removed).
  disposeAll:async()=>{
   const all=[...records.values()],agents=all.filter(r=>r.definition.lifecycle==='native-agent');
   const first=await Promise.all(all.filter(r=>!agents.includes(r)).map(r=>dispose(r.definition.id)));
   return[...first,...await Promise.all(agents.map(r=>dispose(r.definition.id)))];
  },list:()=>[...records.values()].map(snapshot)};
}
module.exports={createServiceManager,createResourceScope};
