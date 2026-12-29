'use strict';
const {fileErrorCode}=require('./error-log.js');
const {liveStore}=require('./live-store.js');
// Application shortcuts and site icons IPC (home apps, icons), moved out of main.js with the handler code unchanged.
const fs = require('node:fs');
const {readBoundedFile}=require('./bounded-input.js');
const path = require('node:path');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function registerAppsIpc({handle,getStore,getSiteIconService,dialog,shell,nativeImage,nativeText,notify,persist,profiles,safeWebURL,systemAppIcon}){
 const store=liveStore(getStore);
 const writer=require('./store-writer.js').createStoreWriter({getStore,persist});
 const changeApps=apply=>writer.update({apply,notify:()=>{
  for(const profile of profiles.values())notify(profile);
 }}).ok;
handle('site-icon',async(_p,url)=>{
  if(typeof url!=='string'||url.length>2048)return '';
  return getSiteIconService()?.getIcon(url)||'';
});
handle('add-app',async p=>{
  const res=await dialog.showOpenDialog(p.win,{title:nativeText('selectApp'),properties:['openFile'],
    filters:[{name:nativeText('apps'),extensions:['exe','lnk']}]});
  if(res.canceled||!res.filePaths.length)return null;
  const chosen=res.filePaths[0];
  if(!/\.(exe|lnk)$/i.test(chosen))return null;
  let customIcon='';
  const iconPick=await dialog.showOpenDialog(p.win,{title:nativeText('selectCustomIcon'),properties:['openFile'],
    filters:[{name:nativeText('iconFiles'),extensions:['png','jpg','jpeg','webp','ico']}]});
  if(!iconPick.canceled&&iconPick.filePaths.length){
    try{
      const buffer=await readBoundedFile(iconPick.filePaths[0],2*1024*1024);
      const image=nativeImage.createFromBuffer(buffer);
      if(!image.isEmpty())customIcon=image.resize({width:48,height:48,quality:'best'}).toDataURL();
    }catch(error){console.warn('Custom app icon could not be read:',fileErrorCode(error))}
  }
  const entry={id:Date.now().toString(36),name:path.basename(chosen).replace(/\.(exe|lnk)$/i,''),path:chosen,icon:customIcon||await systemAppIcon(chosen),customIcon:!!customIcon,iconVersion:4};
  return changeApps(draft=>{draft.apps.push(entry)})?entry:null;
});
handle('launch-app',async(_p,id)=>{
  const entry=store.apps.find(a=>a.id===id);
  if(!entry||!fs.existsSync(entry.path))return nativeText('appMissing');
  return shell.openPath(entry.path);
});
handle('remove-app',(p,id)=>changeApps(draft=>{
  const index=draft.apps.findIndex(a=>a.id===id);
  if(index<0)return false;
  draft.apps.splice(index,1);
}));
handle('site-icon-cached',(p,url)=>{
  if(!safeWebURL(url))return '';
  try{const icon=getSiteIconService()?.cache?.[new URL(url).hostname.toLowerCase().replace(/\.$/,'')];
    return typeof icon==='string'&&icon.length<450000&&icon.startsWith('data:image/png;base64,')?icon:''}catch{return ''}
});
}
module.exports={registerAppsIpc};
