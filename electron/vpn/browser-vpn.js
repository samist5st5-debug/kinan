'use strict';
// Route browser sessions through the authenticated local tunnel. Keep its proxy
// configured after tunnel loss so pages fail closed until the user disconnects.
// Split tunnelling (vpn-split.js) is the same proxy with a bypass list: a site
// the user names goes direct, everything else stays on the tunnel. A direct
// site never becomes the default, and the trace host is never bypassed.
const {normalizeSplitRules,routeForHost,splitBypassRules,splitRulesEqual,listSplitRules}=require('./vpn-split.js');
const TRACE_URL='https://www.cloudflare.com/cdn-cgi/trace';

// loadAccount() answers synchronously (the "registered" state), loadAccountAsync() reads it for a connection, and
// saveAccount(account|null) may answer a promise (the account is encrypted with the async safeStorage API).
// isShown(wc) answers whether a page is in front now (the active tab of its window, or either pane of a split
// view); main calls pageShown(wc) when a tab comes to the front. Without isShown every page counts as shown,
// so a route change reloads every open page at once (the behaviour before the lazy reload).
function createBrowserVpn({tunnel,register,loadAccount,loadAccountAsync=async()=>loadAccount(),saveAccount,sessions,contents,confirmTerms,verify,onChange=()=>{},getSplitRules=()=>({}),isShown=()=>true}){
 let status='disconnected',verified=null,error='',busy=false,proxy=null,revision=0,splitSafety=null;
 // The rules for the current route revision. In-flight apply/rollback cannot
 // read the profile store again: the IPC caller restores it after a failed apply.
 let lastRules=normalizeSplitRules(getSplitRules());
 const routes=new WeakMap();
 // Pages left on an old route: webContents id -> the route revision they were marked at. One mark per page,
 // however many route changes happen before it is shown, so it reloads once.
 const stale=new Map(),watched=new WeakSet();
 const snapshot=()=>({status,verified,error,registered:!!loadAccount(),available:tunnel.available(),splitDirect:splitSafety?[]:listSplitRules(lastRules),...(splitSafety?{splitSafety}:{})});
 const changed=()=>{try{onChange(snapshot())}catch{}};
 async function applySession(ses){
  if(!ses?.setProxy)return;
  for(;;){
   const version=revision;
   let route=routes.get(ses);
   if(!route||route.version!==version){
    const config=proxy?{proxyRules:'http://127.0.0.1:'+proxy.port,proxyBypassRules:splitSafety?'':splitBypassRules(lastRules)}:{mode:'direct'};
    const previous=route?.promise;
    route={version,promise:(async()=>{
     await previous?.catch(()=>{});
     await ses.setProxy(config);
     await ses.closeAllConnections?.();await ses.clearHostResolverCache?.();
    })()};
    routes.set(ses,route);
   }
   try{await route.promise}catch(cause){if(routes.get(ses)===route)routes.delete(ses);throw cause}
   if(version===revision)return;
  }
 }
 function applyContents(wc){
  try{if(wc&&!wc.isDestroyed?.())wc.setWebRTCIPHandlingPolicy(proxy?'disable_non_proxied_udp':'default')}catch(cause){console.warn('KINAN VPN webrtc-policy:',cause?.message||cause)}
 }
 // closeAllConnections does not end an open WebSocket, so a page loaded on the old route keeps
 // talking over it until the page reloads. Reloading every open web page at once moved them all to the
 // new route, but reloaded dozens of background tabs (lost scroll and form input, a burst of traffic)
 // on each connect and disconnect. The reload is lazy instead: the pages in front (the active tab of each
 // window, both panes of a split view) and any tab playing sound reload now; every other web page is marked
 // stale and reloads once, the moment it is shown (pageShown). The tradeoff: a background tab with a live
 // WebSocket keeps the old route until it is opened (new requests from it already take the new route,
 // since closeAllConnections ended its pooled connections). A page that navigates by itself, or is closed,
 // drops its mark; a sleeping tab has no page and loads fresh on the current route when woken.
 const webPage=wc=>/^https?:/i.test(wc.getURL?.()||'');
 function forget(id){stale.delete(id)}
 function watch(wc){
  if(watched.has(wc)||typeof wc.on!=='function')return;
  watched.add(wc);
  const id=wc.id;
  try{
   // Electron 45 passes a details object first; older builds pass (event,url,isSameDocument,isMainFrame).
   // A same-document navigation (history.pushState) keeps the page and its sockets, so it keeps the mark.
   let navigationRevision;
   wc.on('did-start-navigation',(...args)=>{
    const d=args[0]?.url!==undefined?args[0]:{isSameDocument:args[2],isMainFrame:args[3]};
    if(d.isMainFrame===true&&!d.isSameDocument)navigationRevision=stale.get(id);
   });
   // A provisional main-frame navigation can fail. Only a committed replacement
   // can discharge its mark, and never a newer mark assigned after it began.
   wc.on('did-navigate',()=>{
    if(navigationRevision!==undefined&&stale.get(id)===navigationRevision)forget(id);
    navigationRevision=undefined;
   });
   wc.once?.('destroyed',()=>forget(id));
  }catch{}
 }
 function reloadPages(){
  for(const wc of contents()){
   try{
    if(!wc||wc.isDestroyed?.()||!webPage(wc))continue;
    stale.set(wc.id,revision);watch(wc);
    if(isShown(wc)||wc.isCurrentlyAudible?.())pageShown(wc)
   }catch{}
  }
 }
 // A tab came to the front: a page marked stale reloads once onto the current route.
 function pageShown(wc){
  try{
   if(!wc||!stale.has(wc.id))return false;
   if(wc.isDestroyed?.()||!webPage(wc)){forget(wc.id);return false}
   wc.reload();forget(wc.id);return true;
  }catch{return false}
 }
 // A split-rule change reloads only the open pages whose route actually
 // changed (tunnel to direct or direct to tunnel); every other tab is left
 // alone, with its scroll position and its form input untouched.
 function reloadChanged(oldRules,newRules){
  // Only defer on a confirmed pure addition of bypasses. A page can have sockets
  // to other hosts, so even a mixed update with a removal stays eager.
  const canDefer=verified===true&&Object.keys(oldRules).every(host=>newRules[host]==='direct');
  let reloaded=0;
  for(const wc of contents()){
   try{
    if(!wc||wc.isDestroyed?.())continue;
    const url=wc.getURL?.()||'';
    if(!/^https?:/i.test(url))continue;
    const host=new URL(url).hostname,old=routeForHost(oldRules,host),next=routeForHost(newRules,host);
    if(old!==next){
     // A previously stale page may still have an older route. Only untouched hidden,
     // quiet pages may keep the old tunnel until they are shown.
     const eager=!canDefer||next==='tunnel'||stale.has(wc.id)||isShown(wc)||wc.isCurrentlyAudible?.();
     stale.set(wc.id,revision);watch(wc);if(eager&&pageShown(wc))reloaded++;
    }
   }catch{}
  }
  return reloaded;
 }
 // A failed multi-session update can leave some sessions on the new list.
 // Reapply the previous snapshot to every session before releasing the lock.
 async function setSplitRules(next){
  if(busy)return {ok:false,error:'busy'};
  if(splitSafety)return {ok:false,error:splitSafety};
  const rules=normalizeSplitRules(next),old=lastRules;
  if(splitRulesEqual(old,rules))return {ok:true,changed:false,applied:!!proxy,reloaded:0};
  lastRules=rules;
  if(!proxy)return {ok:true,changed:true,applied:false,reloaded:0};
  busy=true;
  const affected=new Set(sessions());
  revision++;
  try{
   await applyAll(affected);
   return {ok:true,changed:true,applied:true,reloaded:reloadChanged(old,rules)};
  }catch(cause){
   lastRules=old;revision++;
   try{await applyAll(affected)}catch{
    // Quarantine the failed route change: retain the local proxy but stop the tunnel so traffic cannot
    // reach the upstream through a new fallback route. Remove explicit bypasses; preserve Chromium's
    // built-in loopback protections. A session that refuses this config remains explicitly unverified.
    splitSafety='split-route-unknown';revision++;
    const containment=await Promise.allSettled([applyAll(affected),Promise.resolve().then(()=>tunnel.stop())]);
    if(containment.some(result=>result.status==='rejected')){
     await Promise.allSettled([...affected].map(async ses=>{await ses?.closeAllConnections?.()}));
    }else splitSafety='split-quarantined';
    error=splitSafety;verified=false;
    reloadChanged({...old,...rules},{});
    changed();
    return {ok:false,error:splitSafety,rollbackFailed:true};
   }
   return {ok:false,error:'apply-failed',cause:cause?.message||String(cause)};
  }finally{busy=false}
 }
 async function applyAll(previouslyAffected=new Set()){
  for(const ses of sessions())previouslyAffected.add(ses);
  const results=await Promise.allSettled([...previouslyAffected].map(applySession));
  for(const wc of contents())applyContents(wc);
  const failed=results.find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
 }
 function credentialsFor(authInfo){
  if(!proxy||!authInfo?.isProxy)return null;
  if(!['127.0.0.1','localhost'].includes(String(authInfo.host))||Number(authInfo.port)!==proxy.port)return null;
  return {username:proxy.username,password:proxy.password};
 }
 function result(code='',cause,blocked=false){
  error=code;status=blocked?'connected':code?'disconnected':status;verified=blocked?false:code?null:verified;
  if(cause)console.warn('KINAN VPN '+code+':',cause.message);
  changed();return code?{ok:false,error:code}:{ok:true,status};
 }
 async function teardown(){
  await tunnel.stop();
  const previous=proxy;
  proxy=null;revision++;
  try{await applyAll();splitSafety=null}catch(cause){
   // Retain the dead proxy and credentials when rollback fails; Disconnect can retry.
   proxy=previous;revision++;
   await applyAll().catch(rollback=>console.warn('KINAN VPN rollback:',rollback?.message||rollback));
   throw cause;
  }
 }
 async function transition(next,action){
  if(busy)return {ok:false,error:'busy'};
  busy=true;error='';status=next;verified=null;changed();
  try{return await action()}catch(cause){
   try{await teardown()}catch(cleanup){return result('engine-failed',cleanup,true)}
   return result('engine-failed',cause);
  }finally{busy=false}
 }
 async function connect({primary}){
  if(busy)return {ok:false,error:'busy'};
  if(status==='connected')return {ok:true,status};
  if(!tunnel.available())return {ok:false,error:'engine-missing'};
  return transition('connecting',async()=>{
   let account=await loadAccountAsync();
   if(!account){
    if(!await confirmTerms())return result('cancelled');
    try{account=await register()}catch(e){return result('registration-failed',e)}
    if(!await saveAccount(account))return result('protection');
   }
   proxy=await tunnel.start(account);revision++;
   lastRules=normalizeSplitRules(getSplitRules());
   await applyAll();
   verified=await verify(primary,proxy).catch(()=>false);
   if(verified!==true){await teardown();return result('browser-unreachable')}
   status='connected';reloadPages();return result();
  });
 }
 async function disconnect(){
  return transition('disconnecting',async()=>{await teardown();status='disconnected';reloadPages();return result()});
 }
 function tunnelExited(){
  if(status!=='connected'&&status!=='connecting')return;
  status='connected';verified=false;error=splitSafety||'tunnel-stopped';changed();
 }
 async function reset(){
  if(busy)return {ok:false,error:'busy'};
  if(status!=='disconnected'){const disconnected=await disconnect();if(!disconnected.ok)return disconnected}
  if(busy||status!=='disconnected')return {ok:false,error:'busy'};
  busy=true;
  try{
   if(!await saveAccount(null))return result('protection');
   error='';changed();return {ok:true};
  }catch{return result('protection')}finally{busy=false}
 }
 return {connect,disconnect,reset,state:snapshot,credentialsFor,applySession,applyContents,tunnelExited,active:()=>!!proxy||status==='connected',setSplitRules,busy:()=>busy,splitRules:()=>({...lastRules}),pageShown,staleCount:()=>stale.size};
}
// Requests the Cloudflare trace through the session (and therefore the
// tunnel). WARP answers warp=on or warp=plus when traffic really exits there.
function createTraceVerifier(net){
 return (ses,proxy)=>new Promise(resolve=>{
  let body='',done=false;const finish=v=>{if(!done){done=true;clearTimeout(timer);resolve(v)}};
  const request=net.request({url:TRACE_URL,session:ses,useSessionCookies:false,redirect:'error',cache:'no-store'});
  const timer=setTimeout(()=>{try{request.abort()}catch{}finish(false)},12000);
  request.on('login',(authInfo,callback)=>{if(authInfo.isProxy&&proxy)callback(proxy.username,proxy.password);else callback()});
  request.on('response',response=>{
   if(response.statusCode!==200){finish(false);return}
   response.on('data',chunk=>{body+=chunk;if(body.length>8192)finish(false)});
   response.on('end',()=>finish(body.split(/\r?\n/).some(line=>/^warp=(?:on|plus)$/.test(line.trim()))));
  });
  request.on('error',()=>finish(false));request.end();
 });
}
module.exports={createBrowserVpn,createTraceVerifier,TRACE_URL};
