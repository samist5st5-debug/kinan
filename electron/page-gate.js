'use strict';
// The start-up page gate (hark/startup): the window and its shell open first; every website page load waits here
// until the saved sign-ins are restored, the ad blocker is ready (capped) and Widevine is ready (its own 5 s cap).
// open() is given what to wait for; a step that fails opens the gate too, so a broken step never leaves pages blank.
function createPageGate(){
 let opened=false,given=false,release;
 const ready=new Promise(resolve=>{release=resolve});
 return{
  wait:()=>ready,
  isOpen:()=>opened,
  open(promise){
   if(given)return ready;given=true;
   Promise.resolve(promise).catch(()=>{}).then(()=>{opened=true;release()});
   return ready;
  }
 };
}
// Waits for promise at most ms: 'ready', 'failed' or 'timeout'. The promise itself is left running.
function waitAtMost(promise,ms){
 let timer;
 const limit=new Promise(resolve=>{timer=setTimeout(()=>resolve('timeout'),ms)});
 return Promise.race([Promise.resolve(promise).then(()=>'ready',()=>'failed'),limit]).finally(()=>clearTimeout(timer));
}
// Stop scheduling restoration work when the startup gate's budget runs out.
async function restoreLoginsAtMost(restore,ms=5000){
 const controller=new AbortController();
 const outcome=await waitAtMost(Promise.resolve().then(()=>restore(controller.signal)),ms);
 if(outcome!=='ready')controller.abort();
 return outcome;
}
module.exports={createPageGate,waitAtMost,restoreLoginsAtMost};
