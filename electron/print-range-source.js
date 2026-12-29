'use strict';
const {randomUUID}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const VIEWER='chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';

// Print a real PDF with the requested sheets already selected. Avoid the native custom-range request entirely.
async function openRangePrintSource({webContentsApi,app,fs,path,removeFile,bytes,signal}){
 const file=path.join(app.getPath('temp'),'kinan-print-range-'+randomUUID()+'.pdf');
 let wc,ready=false,wrote=false,closed=false;
 const close=()=>{
  if(closed)return;closed=true;
  signal.removeEventListener('abort',close);
  if(wc&&!wc.isDestroyed())try{wc.close({waitForBeforeUnload:false})}catch{}
  if(wrote)removeFile(file,fs);
 };
 try{
  if(signal.aborted)return null;
  fs.writeFileSync(file,bytes,{flag:'wx'});wrote=true;
  signal.addEventListener('abort',close,{once:true});
  wc=webContentsApi.create({sandbox:true,contextIsolation:true,nodeIntegration:false,plugins:true,partition:'kinan-print-range'});
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  wc.setBackgroundThrottling(false);
  await wc.loadURL(pathToFileURL(file).href);
  const until=Date.now()+10000;
  while(!signal.aborted&&!wc.isDestroyed()&&Date.now()<until){
   const frame=wc.mainFrame?.framesInSubtree.find(f=>String(f.url||'').startsWith(VIEWER));
   if(frame){
    const loaded=await frame.executeJavaScript('Boolean(document.querySelector("pdf-viewer")?.documentDimensions)',false).catch(()=>false);
    if(loaded&&!signal.aborted&&!wc.isDestroyed()){ready=true;return {wc,close}}
   }
   await new Promise(resolve=>setTimeout(resolve,80));
  }
  return null;
 }finally{if(!ready)close()}
}
module.exports={openRangePrintSource};
