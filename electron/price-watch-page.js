'use strict';
// Price watcher background reader for shops a plain request cannot read: the page is loaded in a hidden window of its
// own (its own cookie-less partition, no preload, no node, images/media/fonts blocked, popups and permissions refused)
// and the same price extraction the toolbar uses runs in an isolated world until a price shows up or the time is up.
// Plain HTTP is tried first by the caller; this is the fallback, because a window costs far more than a request.
const WORLD=1977,STEP_MS=700,LIMIT_MS=26000;
const BLOCKED=new Set(['image','media','font']);

function createPageReader({BrowserWindow,getSession,extract,userAgent=''}){
 let wired=null;
 const prepare=async()=>{
  const ses=await getSession();
  if(wired!==ses){
   wired=ses;
   ses.setPermissionRequestHandler((_wc,_permission,done)=>done(false));
   ses.setPermissionCheckHandler(()=>false);
   ses.on('will-download',(event)=>event.preventDefault());
   ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,done)=>done({cancel:BLOCKED.has(details.resourceType)}));
  }
  return ses;
 };
 return async function readPage(url){
  const ses=await prepare();
  const win=new BrowserWindow({show:false,width:1280,height:900,skipTaskbar:true,focusable:false,webPreferences:{
   session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false,spellcheck:false,autoplayPolicy:'user-gesture-required'}});
  const wc=win.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.setAudioMuted(true);
  const started=Date.now();
  let last=null;
  try{
   wc.loadURL(url,userAgent?{userAgent}:undefined).catch(()=>{});
   while(Date.now()-started<LIMIT_MS&&!win.isDestroyed()){
    await new Promise(resolve=>setTimeout(resolve,STEP_MS));
    if(win.isDestroyed()||wc.isLoading()&&Date.now()-started<4000)continue;
    let result=null;
    try{result=await wc.executeJavaScriptInIsolatedWorld(WORLD,[{code:extract}])}catch{}
    if(result){last=result;if(result.ok&&(result.price!=null||result.available===false))break}
   }
  }finally{try{if(!win.isDestroyed())win.destroy()}catch{}}
  return last;
 };
}
module.exports={createPageReader,WORLD};
