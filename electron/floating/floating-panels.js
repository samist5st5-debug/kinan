'use strict';
// The floating bar's tool panels (owner report 2026-12-16: «the tools do nothing», «bookmarks must drop down», «the page
// settings button does nothing»). Each is a small Glassline card under the button that opened it, like the downloads and
// history cards, and each acts on the floating window's own page with the main browser's own handlers (the same shared
// settings), reached through floating-controls.js with the floating page as a one-tab stand-in profile:
//   bookmarks   the saved bookmarks (store.bookmarks, by folder); a row opens in the floating window.
//   site        site information as in the address field of a tab (site-info.js): the connection, floating document zoom, this site's permissions (site-permission-get/-set) and clearing its
//               data (clear-site-data), the page reloading after a clear as in a tab.
//   adblock     the block report (adblock-report): the shared on/off switch, blocking on this site (adblock-site-off, the
//               page reloads), what was blocked on this page, and the excluded sites in the main browser's Settings.
//   video-skip  the shared SponsorBlock switch (video-skip-set) and the current video's state (video-skip-current).
//   screenshot  region, visible part or full page of the floating page (capture-select-region, capture-screenshot), copied
//               and/or saved by the capture preference exactly as from a tab; the bar says what happened.
const KINDS=Object.freeze(['bookmarks','site','adblock','video-skip','screenshot']);
const COMMON=['surface-fit','panel-close','panel-state'];
const ACTIONS=Object.freeze({
 bookmarks:new Set([...COMMON,'bookmark-open']),
 site:new Set([...COMMON,'site-permission','site-zoom','site-clear']),
 adblock:new Set([...COMMON,'adblock-toggle','adblock-site','adblock-manage']),
 'video-skip':new Set([...COMMON,'video-skip-toggle','video-skip-settings']),
 screenshot:new Set([...COMMON,'capture'])
});
const PERMISSIONS=Object.freeze(['notifications','geolocation','media','clipboard-read','popups','fullscreen']);
const PERMISSION_VALUES=Object.freeze(['default','allow','block']);
const web=url=>/^https?:\/\//i.test(String(url||''));
function siteKey(url){try{return new URL(url).hostname.replace(/^www\./,'')}catch{return ''}}
function createFloatingPanels({getStore,storeWriter,controls,pageTools={}}){
 const store=()=>getStore()||{};
 const language=()=>store().language==='en'?'en':'ar';
 function bookmarks(){
  const folders=(Array.isArray(store().bookmarkFolders)?store().bookmarkFolders:[]).filter(f=>f&&typeof f.id==='string');
  const names=new Map(folders.map(f=>[f.id,String(f.name||'').slice(0,100)]));
  const icons=store().siteIcons||{};
  const list=(Array.isArray(store().bookmarks)?store().bookmarks:[]).filter(b=>b&&web(b.url)).slice(0,2000).map(b=>{
   let icon='';try{icon=icons[new URL(b.url).hostname]||''}catch{}
   return{url:b.url,title:String(b.title||siteKey(b.url)||b.url).slice(0,120),folder:b.folderId&&names.has(b.folderId)?names.get(b.folderId):'',
    icon:typeof icon==='string'&&/^data:image\/png;base64,/.test(icon)&&icon.length<450000?icon:''};
  });
  // Unfiled first (the bookmarks bar's own order), then each folder in its saved order.
  const order=['',...folders.map(f=>names.get(f.id))];
  return list.sort((a,b)=>order.indexOf(a.folder)-order.indexOf(b.folder));
 }
 async function state(kind,{c,standIn}){
  const base={kind,language:language()};
  const url=c.pageURL?.()||'';
  if(kind==='bookmarks')return{...base,items:bookmarks(),current:url};
  if(kind==='site'){
   if(!web(url))return{...base,url:'',host:''};
   const saved=standIn?await controls.invoke('site-permission-get',standIn,url):null;
   const phase=c.state().phase;
   return{...base,url,host:(()=>{try{return new URL(url).hostname}catch{return ''}})(),status:phase==='error'?'unloaded':url.startsWith('https:')?'secure':'insecure',
    permissions:Object.fromEntries(PERMISSIONS.map(p=>[p,PERMISSION_VALUES.includes(saved?.[p])?saved[p]:'default'])),zoom:pageTools.zoomLevel?.()??1};
  }
  if(kind==='adblock'){
   const report=standIn?await controls.invoke('adblock-report',standIn):null;
   return{...base,enabled:report?.enabled===true,site:report?.site||'',siteOff:report?.siteOff===true,count:Number(report?.count)||0,domains:Array.isArray(report?.domains)?report.domains.slice(0,5):[]};
  }
  if(kind==='video-skip'){
   const current=standIn?await controls.invoke('video-skip-current',standIn):null;
   const settings=current?.settings||await controls.invoke('video-skip-settings',standIn||{private:false});
   return{...base,enabled:settings?.enabled===true,supported:current?.supported===true,status:String(current?.status||''),segments:Array.isArray(current?.segments)?current.segments.length:0};
  }
  if(kind==='screenshot')return{...base,page:web(url)&&!!standIn};
  return base;
 }
 // ctx: c (the controller), standIn (the stand-in profile or null), close() closes this panel, openMain(what) opens a
 // main-window page and moves the floating page out of its way, after() re-reads the bar's state.
 async function run(kind,name,data,ctx){
  if(!ACTIONS[kind]?.has(name))return false;
  const {c,standIn}=ctx;
  if(name==='panel-state')return state(kind,ctx);
  if(name==='bookmark-open'){
   const url=typeof data?.url==='string'?data.url:'';
   if(!web(url)||!bookmarks().some(b=>b.url===url))return false;
   ctx.close();return c.navigate(url);
  }
  if(name==='site-permission'){
   const url=c.pageURL(),permission=String(data?.permission||''),value=String(data?.value||'');
   if(!standIn||!web(url)||!PERMISSIONS.includes(permission)||!PERMISSION_VALUES.includes(value))return false;
   return controls.invoke('site-permission-set',standIn,url,permission,value)===true;
  }
  if(name==='site-zoom'){
   const step=Number(data?.step);if(![-1,0,1].includes(step)||typeof pageTools.zoom!=='function')return false;
   return{ok:true,zoom:pageTools.zoom(step)};
  }
  if(name==='site-clear'){
   const url=c.pageURL();if(!standIn||!web(url))return false;
   const ok=await controls.invoke('clear-site-data',standIn,new URL(url).origin,null,null)===true;
   if(ok){ctx.close();c.toast?.('siteInfoCleared');void c.action('reload')}
   return ok;
  }
  if(name==='adblock-toggle'){
   const current=await controls.invoke('adblock-status',standIn||c.profile());
   const ok=await controls.invoke('adblock-set-enabled',standIn||c.profile(),!current?.enabled)===true;
   ctx.after();return ok;
  }
  if(name==='adblock-site'){
   if(!standIn||typeof data?.off!=='boolean')return false;
   const ok=controls.invoke('adblock-site-off',standIn,data.off)===true;
   ctx.after();if(ok)void c.action('reload');
   return ok;
  }
  if(name==='adblock-manage'){ctx.close();return ctx.openMain('settings:privacy')}
  if(name==='video-skip-toggle'){
   const current=await controls.invoke('video-skip-settings',standIn||c.profile());
   const result=await controls.invoke('video-skip-set',standIn||c.profile(),{enabled:!current?.enabled});
   ctx.after();return result?.ok===true;
  }
  if(name==='video-skip-settings'){ctx.close();return ctx.openMain('settings:extensions')}
  if(name==='capture'){
   const mode=['region','visible','full'].includes(data?.mode)?data.mode:'';if(!mode||!standIn)return false;
   // The card closes first: a region is drawn over the page, and the page must have the keyboard for Escape.
   ctx.close();c.expand?.();
   let rect=null;
   if(mode==='region'){
    rect=await controls.invoke('capture-select-region',standIn,{hint:ctx.text?.('screenshotRegionHint')||''});
    if(!rect||rect.error){if(rect?.error)c.toast?.('screenshotFailed');return false}
   }
   const result=await controls.invoke('capture-screenshot',standIn,{mode,...(rect?{rect}:{})});
   if(!result?.ok){c.toast?.(result?.error==='cancelled'?'':result?.error==='too-large'?'screenshotTooLarge':'screenshotFailed');return false}
   c.toast?.(result.copied&&result.saved?'screenshotToastCopiedSaved':result.copied?'screenshotToastCopied':result.copyReason==='too-large'?'screenshotToastTooLarge':'screenshotToastSaved');
   return true;
  }
  return false;
 }
 return{run,state,bookmarks};
}
module.exports={createFloatingPanels,KINDS,ACTIONS,PERMISSIONS};
