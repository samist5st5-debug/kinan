'use strict';
// A website (or a proxy) asked for a user name and password (HTTP Basic/Digest/NTLM: routers, intranet pages, some
// company sites). Before 2026-11 nothing answered Electron's 'login' event for pages, so the request was cancelled and
// the tab showed the site's bare "401" page with no way to sign in. Now, like Chrome, KINAN asks in its own box with a
// user name and a password field. Only for a page in a KINAN tab; the browser VPN's own proxy sign-in is left to
// browser-vpn-setup.js. Nothing typed here is saved or logged. The same host and realm asked several times at once
// (a page and its images) share one box; after MAX_TRIES refusals in a minute the tab gets the site's error page.
const MAX_TRIES=5,TRY_WINDOW_MS=60000;
function createHttpAuth({dialog,nativeText,resolvePage,vpnHandles=()=>false,now=()=>Date.now()}){
 const waiting=new Map(); // tab|proxy|host|realm -> [callback]
 const tries=new Map(); // same key -> {count, since}
 const text=(key,values)=>{let s=String(nativeText(key)||key);for(const [k,v] of Object.entries(values||{}))s=s.split('{'+k+'}').join(v).split('{'+(k==='site'?'الموقع':k)+'}').join(v);return s};
 function onLogin(event,wc,details,authInfo,callback){
  try{if(vpnHandles(authInfo))return}catch{}
  let owner=null;try{owner=resolvePage(wc)}catch{}
  const p=owner?.p,t=owner?.tab;
  if(!p||!t||!p.win||p.win.isDestroyed()||typeof callback!=='function')return; // Electron's default: cancelled
  event.preventDefault();
  const host=String(authInfo?.host||'').slice(0,255)+(authInfo?.port&&![80,443].includes(Number(authInfo.port))?':'+authInfo.port:'');
  const key=t.id+'|'+(authInfo?.isProxy?'proxy':'site')+'|'+host+'|'+String(authInfo?.realm||'');
  const list=waiting.get(key);
  if(list){list.push(callback);return}
  const seen=tries.get(key);
  const count=seen&&now()-seen.since<TRY_WINDOW_MS?seen.count+1:1;
  tries.set(key,{count,since:count===1?now():seen.since});
  if(count>MAX_TRIES){callback();return}
  waiting.set(key,[callback]);
  const answer=(user,password)=>{const all=waiting.get(key)||[];waiting.delete(key);for(const cb of all)try{user===undefined?cb():cb(user,password)}catch{}};
  const insecure=!authInfo?.isProxy&&/^http:/i.test(String(details?.url||''));
  const realm=String(authInfo?.realm||'').trim().slice(0,120);
  Promise.resolve(dialog.showMessageBox(p.win,{type:'question',noLink:true,buttons:[nativeText('cancel'),nativeText('authSignIn')],defaultId:1,cancelId:0,
   title:nativeText('authTitle'),message:nativeText('authTitle'),site:host,icon:'key',...(insecure?{note:{tone:'warn',text:nativeText('authInsecure')}}:{}),
   detail:[text(authInfo?.isProxy?'authProxyDetail':'authDetail',{site:host}),realm?'«'+realm+'»':''].filter(Boolean).join('\n'),
   fields:[{name:'username',label:nativeText('authUser'),type:'text'},{name:'password',label:nativeText('authPassword'),type:'password'}]}))
   .then(result=>{
    if(result?.response===1&&result.values&&typeof result.values.username==='string')answer(result.values.username,String(result.values.password||''));
    else answer();
   },()=>answer());
 }
 return {onLogin};
}
module.exports={createHttpAuth,MAX_TRIES};
