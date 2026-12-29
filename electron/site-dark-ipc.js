'use strict';
// Site dark mode channels (site-dark.js). A private window may read the shared settings; its changes are refused by
// the channel policy (channel-policy.js) and again here, so no path writes the profile from a private window.
// The engine is the one main.js made; it is passed in, not required here, so the contract test can hand in a fake.
function registerSiteDarkIpc({handle,siteDark}={}){
 const engine=siteDark||{};
 handle('site-dark-set',(p,payload)=>engine.setSite?.(payload&&typeof payload==='object'?payload:{},{private:!!p?.private})||{ok:false,error:'private'});
 handle('site-dark-mode',(p,mode)=>engine.setMode?.(mode,{private:!!p?.private})||{ok:false,error:'private'});
 handle('site-dark-sites',(p)=>{
  if(!engine.state)return {mode:'auto',sites:[]};
  const state=engine.state();
  return p?.private?{mode:state.mode,sites:[]}:state;
 });
}
module.exports={registerSiteDarkIpc};
