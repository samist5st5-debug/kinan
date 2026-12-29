'use strict';
const {liveStore}=require('../live-store.js');
// The in-browser VPN (free WARP over a userspace WireGuard tunnel, no installer, no administrator rights, browser traffic only):
// the stored account, the terms prompt and the setup of the tunnel and the VPN object, moved out of main.js with the code
// unchanged. setupBrowserVpn() returns the two objects it creates; main keeps them (browserTunnel, browserVpn) for the VPN channels.
const path=require('node:path');
const {createBrowserTunnel}=require('./browser-tunnel.js');
const {createBrowserVpn,createTraceVerifier}=require('./browser-vpn.js');
const {normalizeSplitRules}=require('./vpn-split.js');
const {registerWarp,TERMS_URL:WARP_TERMS_URL}=require('./warp-registration.js');
const HARK=require('../hark-panel.js');
const SAFE=require('../safe-crypto.js');

// getStore() current profile data; persist() saves it; safeStorage, BrowserWindow, dialog, shell, app, session, net are Electron's
// profiles, pageOwners, accountSessions, harkContents   the windows, pages and sessions the VPN has to cover
// nativeText, notify, serviceFetch   dialog text, telling every window, and main's network fetch for services
// onVpnChange()   called whenever the tunnel's state changes, so encrypted DNS can pause while it is up
function createBrowserVpnSetup({getStore,persist,persistAccountReset=persist,safeStorage,BrowserWindow,dialog,shell,app,session,net,profiles,pageOwners,accountSessions,harkContents,floatingContents=()=>[],nativeText,notify,serviceFetch,onVpnChange=()=>undefined}){
 const store=liveStore(getStore);
 let browserTunnel=null,browserVpn=null;
// In-browser VPN: free WARP over a userspace WireGuard tunnel, no installer,
// no administrator rights, browser traffic only.
// The account is kept encrypted through safe-crypto.js (the async safeStorage API). browserVpnAccount() answers what is
// already decrypted (main decrypts it at start; for the "registered" state); browserVpnAccountAsync() decrypts it.
const parseAccount=text=>{try{return text===undefined?null:JSON.parse(text)}catch{return null}};
function browserVpnAccount(){
  if(typeof store.browserVpnAccount!=='string'||!store.browserVpnAccount||!SAFE.available(safeStorage))return null;
  return parseAccount(SAFE.peek(safeStorage,store.browserVpnAccount));
}
async function browserVpnAccountAsync(){
  if(typeof store.browserVpnAccount!=='string'||!store.browserVpnAccount)return null;
  try{return parseAccount(await SAFE.decrypt(safeStorage,store.browserVpnAccount))}catch{return null}
}
async function saveBrowserVpnAccount(account){
  if(!account){
    const profile=getStore(),had=Object.prototype.hasOwnProperty.call(profile,'browserVpnAccount'),previous=profile.browserVpnAccount;
    delete profile.browserVpnAccount;
    // Reset is explicit: main supplies the durable writer rather than the background scheduler.
    try{if(await persistAccountReset(profile)&&getStore()===profile&&!Object.prototype.hasOwnProperty.call(profile,'browserVpnAccount'))return true}catch{}
    // If persistence was refused, keep the previous encrypted registration in memory.
    // A replaced profile or intervening account must never be overwritten by rollback.
    if(getStore()===profile&&had&&!Object.prototype.hasOwnProperty.call(profile,'browserVpnAccount'))profile.browserVpnAccount=previous;
    return false;
  }
  // Never keep the WireGuard private key unencrypted on disk.
  let blob;try{blob=await SAFE.encrypt(safeStorage,JSON.stringify(account))}catch{return false}
  store.browserVpnAccount=blob;return persist();
}
async function confirmWarpTerms(){
  const parent=BrowserWindow.getFocusedWindow()||[...profiles.values()][0]?.win;
  for(;;){
    const options={type:'question',title:nativeText('kxBrowserVpnTitle'),message:nativeText('kxBrowserVpnTermsMessage'),
      detail:nativeText('kxBrowserVpnTermsDetail'),buttons:[nativeText('cancel'),nativeText('kxBrowserVpnTermsAccept'),nativeText('kxBrowserVpnTermsRead')],
      cancelId:0,defaultId:1,noLink:true};
    const {response}=parent&&!parent.isDestroyed()?await dialog.showMessageBox(parent,options):await dialog.showMessageBox(options);
    if(response===2){await shell.openExternal(WARP_TERMS_URL).catch(()=>{});continue}
    return response===1;
  }
}
function setupBrowserVpn(){
  const executable=app.isPackaged?path.join(process.resourcesPath,'vpn','wireproxy.exe'):
    path.join(__dirname,'..','build','vpn',process.platform==='win32'?'wireproxy.exe':'wireproxy');
  browserTunnel=createBrowserTunnel({executable,onExit:()=>browserVpn?.tunnelExited()});
  browserVpn=createBrowserVpn({tunnel:browserTunnel,register:()=>registerWarp({fetchImpl:serviceFetch}),
    loadAccount:browserVpnAccount,loadAccountAsync:browserVpnAccountAsync,saveAccount:saveBrowserVpnAccount,confirmTerms:confirmWarpTerms,
    sessions:()=>[session.defaultSession,...[...profiles.values()].map(p=>p.networkSession),...accountSessions.values(),
      ...['kinan-services','kinan-site-icons',HARK.HARK_PARTITION].map(name=>session.fromPartition(name))],
    contents:()=>[...[...pageOwners.values()].map(o=>o?.tab?.view?.webContents).filter(Boolean),...harkContents,...floatingContents()],
    // Lazy reload after a route change: a tab page is in front when it is its window's active tab or a pane of
    // the active split view. Pages that are not tabs (Hark panel, floating browser) count as shown and reload at once.
    isShown:wc=>{
      const owner=pageOwners.get(wc.id),p=owner?.p,tab=owner?.tab;
      if(!p||!tab)return true;
      return tab.id===p.activeId||(!!p.split?.ids?.includes(p.activeId)&&p.split.ids.includes(tab.id));
    },
    verify:createTraceVerifier(net),onChange:()=>{for(const profile of profiles.values())notify(profile);try{onVpnChange()}catch{}},
    // Split tunnelling reads the live store on every apply, so a rule the
    // user adds in Settings reaches the sessions without a reconnect.
    getSplitRules:()=>normalizeSplitRules(store.vpnSplitRules)});
  app.on('login',(event,_contents,_details,authInfo,callback)=>{
    const credentials=browserVpn?.credentialsFor(authInfo);
    if(credentials){event.preventDefault();callback(credentials.username,credentials.password)}
  });
  return {browserTunnel,browserVpn};
}
return {setupBrowserVpn,browserVpnAccount,browserVpnAccountAsync,saveBrowserVpnAccount};
}
module.exports={createBrowserVpnSetup};
