'use strict';
// The ad blocker as a managed application service. The blocking engine itself (ad-blocker.js, adblock-engine.js) is unchanged;
// this adapter gives it the lifecycle every other service has: it starts when blocking is on, stops when it is turned off,
// and is disposed with the application, one start or stop at a time through the service manager.
//
// Why sessions are remembered here: a session (a private window's, an account's) can be created while blocking is off.
// The engine does not exist yet then, so the session is recorded and given the engine when blocking is switched on.
function createAdBlockService({createEngine,getSettings,saveSettings,getCookieBlocking,defaultSession,onEngine=()=>{}}){
 let engine=null,starting=null;
 const privateOn=new Set();
 const seen=new WeakSet(),refs=new Set();
 function attachNow(ses){try{return engine?.attach(ses)}catch{return false}}
 function attach(ses){
  if(!ses?.webRequest)return false;
  if(!seen.has(ses)){seen.add(ses);refs.add(new WeakRef(ses))}
  return engine?attachNow(ses):false;
 }
 function attachAll(){
  for(const ref of [...refs]){const ses=ref.deref();if(!ses){refs.delete(ref);continue}attachNow(ses)}
 }
 async function ensureRunning(){
  if(!engine){engine=createEngine();onEngine(engine)}
  engine.setEnabled(true);
  if(starting)return starting;
  engine.hold?.();
  if(defaultSession)attach(defaultSession);
  attachAll();
  starting=Promise.resolve(engine.initialize({cookies:getCookieBlocking()===true})).then(()=>{engine.setCookieBlocking(getCookieBlocking()===true)}).finally(()=>{starting=null});
  return starting;
 }
 const stopIfIdle=()=>{if(!privateOn.size&&getSettings().enabled===false)engine?.setEnabled(false)};
 return{
  // ---- the adapter the service manager drives
  getSettings:()=>({enabled:getSettings().enabled!==false}),
  updateSettings(patch){
   if(!patch||typeof patch.enabled!=='boolean')return false;
   return saveSettings({enabled:patch.enabled})!==false;
  },
  async start(){await ensureRunning()},
  async setPrivate(ses,on){
   if(!ses?.webRequest)return false;
   if(on){privateOn.add(ses);attach(ses);try{await ensureRunning();return true}catch{privateOn.delete(ses);stopIfIdle();return false}}
   privateOn.delete(ses);stopIfIdle();return true;
  },
  releasePrivate(ses){privateOn.delete(ses);stopIfIdle()},
  // Stopping turns blocking off. The engine and the listeners it put on sessions stay (a listener cannot be taken back
  // without a session restart) and let every request through while it is off.
  stop(){if(!privateOn.size)engine?.setEnabled(false)},
  dispose(){privateOn.clear();engine?.setEnabled(false)},
  // ---- for main.js
  attach,
  engine:()=>engine
 };
}
module.exports={createAdBlockService};
