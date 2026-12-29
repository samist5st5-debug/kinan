'use strict';
const {liveStore}=require('../live-store.js');
// VPN IPC (Cloudflare WARP, the browser tunnel, KINAN VPN profiles and Windows VPN profiles), moved out of main.js with the handler code unchanged. Only the channel glue moved: the VPN services, their setup and their lifecycle stay in main.js, and each channel still refuses private windows and busy states exactly as before.
const {readBoundedFile}=require('../bounded-input.js');
const {MAX_CONFIG_BYTES}=require('./config-limits.js');
const path = require('node:path');
const {verifyBrowserTunnel}=require('./cloudflare-warp.js');
const {normalizeSplitRules,splitChange,splitRulesEqual,listSplitRules,MAX_SPLIT_RULES}=require('./vpn-split.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
// onVpnChange()   called after a VPN action settles, so encrypted DNS can pause while one is up
function registerVpnIpc({handle,getStore,storeWriter,getBrowserTunnel,getBrowserVpn,getKinanVpn,dialog,shell,freeWarp,nativeText,notify,persist,profiles,windowsVpn,onVpnChange=()=>undefined}){
 const store=liveStore(getStore);
 // Acquire before the first asynchronous provider check, prompt or write;
 // otherwise even two individually validated actions can race.
 let encryptedActionBusy=false;
 const withProviderLock=(action,busyResult={ok:false,error:'busy'})=>async(...args)=>{
  if(encryptedActionBusy)return busyResult;
  encryptedActionBusy=true;
  try{return await action(...args)}
  finally{encryptedActionBusy=false}
 };

handle('warp-status',async p=>{const result={...await freeWarp.status()};if(result.status==='connected'&&result.verified===true)result.verified=await verifyBrowserTunnel(p.networkSession);return result});
handle('warp-open-download',async()=>process.platform==='win32'?
  shell.openExternal(freeWarp.downloadUrl).then(()=>true,()=>false):false);
handle('warp-open-client',async()=>{
  const exe=freeWarp.guiPath();
  if(!exe)return false;
  return shell.openPath(exe).then(error=>!error,()=>false);
});
handle('warp-action',withProviderLock(async(p,action)=>{
  if(!['connect','disconnect'].includes(action))return{ok:false,error:'unsupported'};
  if(!freeWarp.installed())return{ok:false,error:'missing'};
  if(action==='connect'&&((await getKinanVpn().state(store.kinanVpn)).profiles.some(x=>['connected','connecting'].includes(x.status))||getBrowserVpn()?.active()))return{ok:false,error:'other-provider-active'};
  const prompt=await dialog.showMessageBox(p.win,{
    type:'question',title:nativeText('kxWarpTitle'),
    message:nativeText(action==='connect'?'kxWarpConnectConfirm':'kxWarpDisconnectConfirm'),
    detail:nativeText('kxWarpSystemWide'),
    buttons:[nativeText('cancel'),nativeText(action==='connect'?'kxVpnConnect':'kxVpnDisconnect')],
    cancelId:0,defaultId:0,noLink:true
  });
  if(prompt.response!==1)return{ok:false,error:'cancelled'};
  const result=await freeWarp.change(action);
  if(action==='connect'&&result.ok){await p.networkSession.clearHostResolverCache();}
  if(action==='connect'&&result.ok&&!await verifyBrowserTunnel(p.networkSession)){
    const recovery=await freeWarp.change('disconnect');
    return{ok:false,error:'browser-unreachable',state:recovery.state||result.state};
  }
  try{onVpnChange()}catch{}
  return result;
}));
// verify:false reads the state as it stands, with no trace request: network diagnostics (feature 133) only reads.
async function encryptedState(p,{verify=true}={}){
 const personal=await getKinanVpn().state(store.kinanVpn);
 const active=personal.profiles.find(x=>['connected','connecting'].includes(x.status));
 let selection=typeof store.vpnSelection==='string'?store.vpnSelection:'';
 if(active)selection='wireguard:'+active.id;
 if(getBrowserVpn()&&(getBrowserVpn().active()||getBrowserVpn().state().status!=='disconnected'))selection='kinan';
 // The in-browser VPN needs no setup, so it is the default once it is bundled.
 if(!selection)selection=getBrowserTunnel()?.available()?'kinan':personal.profiles.length?'wireguard:'+personal.profiles[0].id:'warp';
 if(selection==='kinan'){
  const b=getBrowserVpn()?getBrowserVpn().state():{status:'disconnected',verified:null,registered:false,available:false};
  return{supported:true,installed:!!b.available,provider:'kinan',selection,status:b.status,verified:b.verified,registered:b.registered,error:b.error||''};
 }
 if(selection.startsWith('wireguard:')){
  const profile=personal.profiles.find(x=>x.id===selection.slice(10));
  return{supported:personal.supported,installed:personal.runtimeAvailable&&!!profile,provider:'wireguard',selection,status:profile?.status||'disconnected',verified:profile?.verified===true,name:profile?.name||''};
 }
 const warp={...await freeWarp.status()};
 if(verify&&warp.status==='connected'&&warp.verified===true)warp.verified=await verifyBrowserTunnel(p.networkSession);
 return{...warp,provider:'warp',selection:'warp'};
}
handle('encrypted-status',p=>encryptedState(p));
handle('encrypted-select',withProviderLock(async(p,selection)=>{
 if(typeof selection!=='string')return false;
 const personal=await getKinanVpn().state(store.kinanVpn);
 if(personal.profiles.some(x=>['connected','connecting'].includes(x.status))||(await freeWarp.status()).status==='connected'||getBrowserVpn()?.active())return false;
 if(selection!=='warp'&&selection!=='kinan'&&!personal.profiles.some(x=>'wireguard:'+x.id===selection))return false;
 return storeWriter.update({apply:s=>{s.vpnSelection=selection},notify:()=>{for(const profile of profiles.values())notify(profile)}}).ok;
},false));
handle('encrypted-toggle',withProviderLock(async p=>{
 // The VPN covers every window, private ones included, so its button works from any window.
 try{
  const state=await encryptedState(p);if(!state.installed)return{ok:false,error:'setup-required'};
  if(state.provider==='kinan'){
   if(state.status==='connected')return await getBrowserVpn().disconnect();
   const personal=await getKinanVpn().state(store.kinanVpn);
   if(personal.profiles.some(x=>['connected','connecting'].includes(x.status))||(await freeWarp.status()).status==='connected')return{ok:false,error:'other-provider-active'};
   return await getBrowserVpn().connect({primary:p.networkSession});
  }
  const action=state.status==='connected'?'disconnect':'connect';
  if(action==='connect'&&getBrowserVpn()?.active())return{ok:false,error:'other-provider-active'};
  if(!['connected','disconnected'].includes(state.status))return{ok:false,error:'unverified'};
  if(state.provider==='wireguard'){
   if(action==='connect'&&(await freeWarp.status()).status==='connected')return{ok:false,error:'other-provider-active'};
   const result=await getKinanVpn().change(store.kinanVpn,action,state.selection.slice(10),()=>false);
   if(result.ok){await p.networkSession.closeAllConnections();await p.networkSession.clearHostResolverCache();}
   return result;
  }
  // System-wide WARP is driven through Cloudflare's own installed client. (The
  // in-browser VPN above registers only after the user accepts Cloudflare's terms.)
  const result=await freeWarp.change(action);
  if(result.ok){await p.networkSession.closeAllConnections();await p.networkSession.clearHostResolverCache();}
  if(action==='connect'&&result.ok&&!await verifyBrowserTunnel(p.networkSession)){
    const recovery=await freeWarp.change('disconnect');
    return{ok:false,error:'browser-unreachable',state:recovery.state||result.state};
  }
  return result;
 }finally{for(const profile of profiles.values())notify(profile);try{onVpnChange()}catch{}}
}));
handle('browser-vpn-state',async p=>{
 if(!getBrowserVpn())return{available:false,status:'disconnected',selected:false};
 const state=await encryptedState(p);return{...getBrowserVpn().state(),selected:state.provider==='kinan'};
});
handle('browser-vpn-reset',withProviderLock(async p=>{if(!getBrowserVpn())return{ok:false,error:'busy'};return getBrowserVpn().reset()}));
// Split tunnelling, KINAN in-browser VPN only: a named site goes direct,
// everything else stays on the tunnel. WARP and Windows VPN are system-wide
// and never see these rules. The rules live in the profile (vpnSplitRules)
// and are applied to every session; changing one reloads only the open tabs
// whose route changed. The store is written first and the sessions second;
// if applying fails, the prior store value is restored where possible.
handle('vpn-split-state',async()=>{
 const vpn=getBrowserVpn();
 if(!vpn)return{supported:false,provider:'kinan',active:false,rules:[],maxRules:MAX_SPLIT_RULES};
 const splitSafety=vpn.state?.().splitSafety;
 return{supported:true,provider:'kinan',active:!!vpn.active?.(),...(splitSafety?{splitSafety}:{}),rules:listSplitRules(store.vpnSplitRules).map(host=>({host,route:'direct'})),maxRules:MAX_SPLIT_RULES};
});
handle('vpn-split-set',withProviderLock(async(p,host,route)=>{
 const vpn=getBrowserVpn();
 if(!vpn)return{ok:false,error:'unsupported'};
 if(vpn.busy?.())return{ok:false,error:'busy'};
 const splitSafety=vpn.state?.().splitSafety;
 if(splitSafety)return{ok:false,error:splitSafety};
 const current=normalizeSplitRules(store.vpnSplitRules);
 const change=splitChange(current,host,route);
 if(!change.ok)return change;
 if(splitRulesEqual(current,change.rules))return{ok:true,host:change.host,route:change.route,changed:false,applied:!!vpn.active?.(),reloaded:0};
 const saved=storeWriter.update({apply:s=>{s.vpnSplitRules=change.rules},notify:()=>{for(const profile of profiles.values())notify(profile)}});
 if(!saved.ok)return{ok:false,error:'persist-failed'};
 const applied=await vpn.setSplitRules(change.rules);
 if(!applied||!applied.ok){
  const rolledBack=storeWriter.update({apply:s=>{s.vpnSplitRules=current},notify:()=>{for(const profile of profiles.values())notify(profile)}}).ok;
  return{ok:false,error:applied?.error||'apply-failed',stored:!rolledBack,...(applied?.rollbackFailed?{rollbackFailed:true}:{})};
 }
 return{ok:true,host:change.host,route:change.route,changed:true,applied:applied.applied,reloaded:applied.reloaded||0};
}));
handle('kinan-vpn-free-config',()=>shell.openExternal('https://protonvpn.com/support/wireguard-configurations').then(()=>true,()=>false));
handle('kinan-vpn-state',async p=>{
  if(!getKinanVpn())return{supported:false,runtimeAvailable:false,profiles:[],protectionAvailable:false};
  return getKinanVpn().state(store.kinanVpn);
});
handle('kinan-vpn-import',withProviderLock(async p=>{
  if(!getKinanVpn())return{ok:false,error:'unsupported'};
  const picked=await dialog.showOpenDialog(p.win,{title:nativeText('kxKinanVpnImport'),properties:['openFile'],filters:[{name:'WireGuard',extensions:['conf','txt']}]});
  if(picked.canceled||picked.filePaths.length!==1)return{ok:false,error:'cancelled'};
  let text;try{text=(await readBoundedFile(picked.filePaths[0],MAX_CONFIG_BYTES)).toString('utf8')}catch(error){return{ok:false,error:error?.code==='EFBIG'?'invalid-config':'read-failed'}}
  const result=await getKinanVpn().importProfile(store.kinanVpn,path.basename(picked.filePaths[0],path.extname(picked.filePaths[0])),text,encoded=>{store.kinanVpn=encoded;return persist()});
  if(result.ok)for(const profile of profiles.values())notify(profile);
  return result;
}));
handle('kinan-vpn-action',withProviderLock(async(p,action,id)=>{
  if(!getKinanVpn())return{ok:false,error:'unsupported'};
  if(action==='connect'&&((await freeWarp.status()).status==='connected'||getBrowserVpn()?.active()))return{ok:false,error:'other-provider-active'};
  const result=await getKinanVpn().change(store.kinanVpn,action,String(id||''),encoded=>{store.kinanVpn=encoded;return persist()});
  if(result.ok){await p.networkSession.closeAllConnections();await p.networkSession.clearHostResolverCache();}
  if(result.ok)for(const profile of profiles.values())notify(profile);
  if(result.ok){try{onVpnChange()}catch{}}
  return result;
}));
handle('kinan-vpn-remove',withProviderLock(async(p,id)=>{
  if(!getKinanVpn())return{ok:false,error:'unsupported'};
  const result=await getKinanVpn().removeProfile(store.kinanVpn,String(id||''),encoded=>{store.kinanVpn=encoded;return persist()});
  if(result.ok)for(const profile of profiles.values())notify(profile);
  return result;
}));
handle('vpn-profiles',()=>windowsVpn.list());
handle('vpn-action',withProviderLock(async(_p,action,name)=>{const result=await windowsVpn.change(action,name);try{onVpnChange()}catch{}return result}));
handle('vpn-open-settings',()=>process.platform==='win32'?
  shell.openExternal('ms-settings:network-vpn').then(()=>true,()=>false):false);
 return{encryptedState};
}
module.exports={registerVpnIpc};
