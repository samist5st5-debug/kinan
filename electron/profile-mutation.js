'use strict';
const {isDeepStrictEqual}=require('node:util');
// One queue for explicit restores, named sessions and notes. Compute only when this mutation starts.
function createProfileMutation({getStore,persist}){
 let queue=Promise.resolve();
 return build=>{
  const step=queue.then(async()=>{
   const target=getStore(),patch=build(target);
   if(!patch)return null;
   const previous=new Map(),expected=new Map();
   for(const [key,value] of Object.entries(patch)){
    if(isDeepStrictEqual(target[key],value))continue;
    previous.set(key,{exists:Object.hasOwn(target,key),value:target[key]});
    expected.set(key,structuredClone(value));
   }
   if(!previous.size)return {changedKeys:[]};
   for(const key of previous.keys())target[key]=patch[key];
   try{if(await persist())return {changedKeys:[...previous.keys()]}}catch{}
   // Do not put back an old root or replace a key changed by an unrelated writer.
   if(getStore()===target)for(const [key,before] of previous){
    if(!isDeepStrictEqual(target[key],expected.get(key)))continue;
    if(before.exists)target[key]=before.value;
    else delete target[key];
   }
   return null;
  });
  queue=step.catch(()=>{});
  return step;
 };
}
module.exports={createProfileMutation};
