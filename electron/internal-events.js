'use strict';
// A small fixed set of main-process events, so a change made in one place reaches the parts that follow it
// (Hark cards, window titles, the jump list) without the changing channel knowing who they are.
//   theme.changed           uiPreferences saved (theme, color, layout)
//   language.changed        language saved
//   store.replaced          the whole profile replaced (backup restore)
//   service.state-changed   a registered service moved between stopped/starting/ready/... (service-lifecycle.js)
// Payload: {source, changedKeys, windowScope} plus event fields ('all' or a window id for windowScope).
// Store events are fired by the store writer (or the restore) synchronously, only after the save succeeded.
// on() returns dispose; a listener that throws is logged and never stops the others or the change.
const EVENTS=Object.freeze(['theme.changed','language.changed','store.replaced','service.state-changed']);
// Saved top-level keys and the event a successful save of each one fires.
const KEY_EVENTS=Object.freeze({uiPreferences:'theme.changed',language:'language.changed'});
function createInternalEvents({warn=(...a)=>console.warn(...a)}={}){
 const listeners=new Map(EVENTS.map(name=>[name,new Set()]));
 const known=name=>{const set=listeners.get(name);if(!set)throw Error('unknown internal event: '+name);return set};
 function on(name,fn){
  if(typeof fn!=='function')throw TypeError('internal event listener must be a function');
  const set=known(name),entry={fn};set.add(entry);
  return()=>set.delete(entry);
 }
 function emit(name,payload={}){
  const event=Object.freeze({source:'unknown',changedKeys:[],windowScope:'all',...payload,name});
  for(const entry of [...known(name)])try{entry.fn(event)}catch(error){warn('internal event '+name+' listener failed:',error?.message||error)}
 }
 // The events a saved set of top-level keys fires, in a fixed order.
 function emitForKeys(source,changedKeys,windowScope='all'){
  const keys=[...changedKeys];
  for(const [key,name] of Object.entries(KEY_EVENTS))if(keys.includes(key))emit(name,{source,changedKeys:keys,windowScope});
 }
 return{on,emit,emitForKeys,count:name=>known(name).size};
}
module.exports={EVENTS,KEY_EVENTS,createInternalEvents};
