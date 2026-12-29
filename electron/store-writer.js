'use strict';
// One way to change the saved profile: apply the change, save it, and only then tell anyone.
//   update({apply, notify, soon, source})
//     apply(draft)  makes the change on a draft of the current store; returning false means "nothing to do".
//                   The draft remembers every top-level key apply reads or writes and keeps a copy of it first,
//                   so a failed save puts exactly those keys back (nested changes included) without anyone
//                   having to list them.
//     notify()      runs only after a successful save (tell the windows that asked).
//     source        who made the change, passed to the internal events (internal-events.js); after notify, a
//                   successful save of a key listed in KEY_EVENTS fires its event (theme.changed, language.changed).
//                   A deferred (soon) change fires none: it is not saved yet.
//     soon          for frequent low-value changes: saved shortly by persistSoon, no rollback, no reply wait.
//   → {ok:true,changed}  |  {ok:false,error:'saveFailed',rolledBack:true}  |  {ok:false,error:'unchanged'}
// persist() (main.js) hands the change to the debounced background writer, which always writes the newest store
// (saveSequence), so an older change can never land after a newer one; a failed background write is reported and
// retried rather than rolled back here (a false return still rolls back). The writer reads the store through getStore() on every call,
// so a store replaced by restore or reset is always the one changed.
function createStoreWriter({getStore,persist,persistSoon=()=>{},onChange=()=>{},events=null}){
 if(typeof getStore!=='function'||typeof persist!=='function')throw TypeError('store-writer needs getStore and persist');
 let depth=0;
 function update({apply,notify,soon=false,source='store'}={}){
  if(typeof apply!=='function')throw TypeError('store-writer update needs apply');
  if(depth)throw Error('store-writer updates cannot be nested'); // one change, one save, one rollback
  const store=getStore(),copies=new Map();
  const keep=key=>{if(typeof key==='string'&&!copies.has(key))copies.set(key,Object.prototype.hasOwnProperty.call(store,key)?{had:true,value:structuredClone(store[key])}:{had:false})};
  const draft=new Proxy(store,{
   get:(target,key)=>{keep(key);return target[key]},
   set:(target,key,value)=>{keep(key);target[key]=value;return true},
   deleteProperty:(target,key)=>{keep(key);delete target[key];return true},
   has:(target,key)=>key in target
  });
  const restore=()=>{for(const [key,copy] of copies){if(copy.had)store[key]=copy.value;else delete store[key]}};
  let result;depth++;
  try{result=apply(draft)}catch(error){restore();throw error}finally{depth--}
  if(result===false){restore();return{ok:false,error:'unchanged'}}
  const changedKeys=[...copies].filter(([key,copy])=>!copy.had?Object.prototype.hasOwnProperty.call(store,key):JSON.stringify(copy.value)!==JSON.stringify(store[key])).map(([key])=>key);
  if(soon){persistSoon();if(changedKeys.length)onChange(changedKeys);notify?.();return{ok:true,changed:changedKeys.length>0,deferred:true}}
  if(!persist()){restore();return{ok:false,error:'saveFailed',rolledBack:true}}
  if(changedKeys.length)onChange(changedKeys);
  notify?.();
  if(changedKeys.length)events?.emitForKeys(source,changedKeys);
  return{ok:true,changed:changedKeys.length>0};
 }
 return{update};
}
module.exports={createStoreWriter};
