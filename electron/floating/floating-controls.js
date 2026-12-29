'use strict';
// Reuse existing, reviewed channel implementations without exposing them to remote pages.
// Called only by the trusted floating chrome. VPN keeps its existing provider/action lock.
const ALLOWED=new Set(['adblock-status','adblock-set-enabled','encrypted-status','encrypted-toggle',
 'video-skip-settings','video-skip-set','download-control','download-open-file','download-open','downloads-folder','download-retry',
 // The floating bar's tool cards (floating-panels.js), each with the floating page as a one-tab stand-in profile.
 'adblock-report','adblock-site-off','video-skip-current','site-permission-get','site-permission-set','clear-site-data','capture-screenshot','capture-select-region']);
function createFloatingControls(){
 const handlers=new Map();
 return{
  wrap:handle=>(name,fn)=>{if(ALLOWED.has(name))handlers.set(name,fn);handle(name,fn)},
  invoke:(name,profile,...args)=>{
   if(!ALLOWED.has(name)||!handlers.has(name)||!profile||profile.private)return false;
   return handlers.get(name)(profile,...args);
  }
 };
}
module.exports={createFloatingControls};
