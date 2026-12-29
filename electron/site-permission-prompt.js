'use strict';
// A website asked for the camera, the microphone, its location, notifications or reading the clipboard. Before
// 2026-11 these were refused without a word unless the person had found the site in Settings > Site permissions
// first, so a video call or a map just failed. Now, like Chrome, KINAN asks once in its own box ("<site> wants to use
// your camera") and keeps the answer per site in sitePermissions (Allow or Block, each with its time, so Settings >
// Site permissions and "Clear browsing data" reset them). A private window's answers last for that private session only.
// Asked only for a page in the tab in front (a background tab is refused for now and asked again later), one
// question at a time per tab; the same question already on screen answers every repeat of it.
const {displayHost}=require('./prompt-display-host.js');
const ASKABLE=new Set(['notifications','geolocation','media','clipboard-read']);
// resolvePage(wc) -> {p, tab} for a tab's page, else null. remember(origin, permission, value) saves for good;
// isPersistent(session) tells a private window's session apart.
function createPermissionPrompt({dialog,nativeText,getStore,remember,resolvePage,isPersistent=()=>true}){
 const privateAnswers=new WeakMap(); // session -> Map(origin|permission -> 'allow'|'block')
 const open=new Map(); // tab -> {key, promise}
 const AR={site:'الموقع',page:'الصفحة'}; // Arabic strings name their placeholders in Arabic
 const text=(key,values)=>{let s=String(nativeText(key)||key);for(const [k,v] of Object.entries(values||{}))s=s.split('{'+k+'}').join(v).split('{'+(AR[k]||k)+'}').join(v);return s};
 function saved(ses,origin,permission){
  const kept=getStore()?.sitePermissions?.[origin]?.[permission];
  if(kept==='allow'||kept==='block')return kept;
  return ses&&!isPersistent(ses)?privateAnswers.get(ses)?.get(origin+'|'+permission):undefined;
 }
 function question(permission,details){
  if(permission==='media'){
   const types=Array.isArray(details?.mediaTypes)?details.mediaTypes:[];
   const video=types.includes('video'),audio=types.includes('audio');
   return video&&audio||(!video&&!audio)?'permAskCameraMic':video?'permAskCamera':'permAskMic';
  }
  return {notifications:'permAskNotifications',geolocation:'permAskLocation','clipboard-read':'permAskClipboard'}[permission];
 }
 // Resolves true or false; never throws.
 function ask(wc,permission,origin,details={}){
  if(!ASKABLE.has(permission)||!origin)return Promise.resolve(false);
  const ses=wc?.session;
  const kept=saved(ses,origin,permission);
  if(kept)return Promise.resolve(kept==='allow');
  let owner=null;try{owner=resolvePage(wc)}catch{}
  const p=owner?.p,t=owner?.tab;
  if(!p||!t||!p.win||p.win.isDestroyed())return Promise.resolve(false);
  if(p.activeId!==t.id&&!(p.split?.ids||[]).includes(t.id))return Promise.resolve(false);
  const key=origin+'|'+permission+'|'+question(permission,details);
  const current=open.get(t);
  if(current)return current.key===key?current.promise:Promise.resolve(false);
  const host=displayHost(origin);
  let top='';try{top=displayHost(wc.getURL())}catch{}
  const embedded=top&&host&&top!==host;
  const icon={media:'video-camera',geolocation:'location',notifications:'bell','clipboard-read':'clipboard'}[permission]||'site-info';
  const promise=Promise.resolve(dialog.showMessageBox(p.win,{type:'question',noLink:true,site:host,icon,
   buttons:[nativeText('permBlock'),nativeText('permAllow')],defaultId:1,cancelId:0,
   title:text('permAskTitle',{site:host}),message:text(question(permission,details),{site:host}),
   detail:embedded?text('permAskEmbedded',{site:host,page:top}):text('permAskDetail',{site:host})}))
   .then(({response})=>{
    const value=response===1?'allow':'block';
    if(ses&&!isPersistent(ses)){let m=privateAnswers.get(ses);if(!m)privateAnswers.set(ses,m=new Map());m.set(origin+'|'+permission,value)}
    else try{remember(origin,permission,value)}catch{}
    return value==='allow';
   },()=>false)
   .finally(()=>{if(open.get(t)?.promise===promise)open.delete(t)});
  open.set(t,{key,promise});
  return promise;
 }
 return {ask,saved,ASKABLE};
}
module.exports={createPermissionPrompt};
