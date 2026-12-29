'use strict';
// Protected video (Netflix, Prime Video, Disney+, Shahid...) needs the Widevine CDM. KINAN runs on castlabs'
// Electron for Content Security, which installs the CDM through Chromium's component updater: on the first
// start it is downloaded, later starts find it at once and check for an update in the background. castlabs
// asks apps to wait for it before opening a window; KINAN's website pages wait for it instead (main.js pageGate,
// hark/startup), so the window itself may open first. The wait is capped: a slow or offline first start must
// never hold KINAN's window back, and playback that needs the CDM simply fails on that start.
function waitForWidevine({components,timeoutMs=5000,log=()=>{}}={}){
  if(!components||typeof components.whenReady!=='function'){log('Widevine: not available in this Electron build');return Promise.resolve(false)}
  let timer;
  const limit=new Promise(resolve=>{timer=setTimeout(()=>resolve('timeout'),timeoutMs)});
  return Promise.race([Promise.resolve().then(()=>components.whenReady()).then(()=>'ready'),limit])
    .then(result=>{
      if(result==='ready'){log('Widevine: ready');return true}
      log('Widevine: not ready after '+timeoutMs+'ms, continuing');return false;
    },()=>{log('Widevine: not ready, continuing (COMPONENT_FAILED)');return false})
    .finally(()=>clearTimeout(timer));
}
module.exports={waitForWidevine};
