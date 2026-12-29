'use strict';
const {fileErrorCode}=require('./error-log.js');
const {liveStore}=require('./live-store.js');
// Application icons (the icon of a program or shortcut from Windows, and filling in icons for programs saved by older versions), moved out of main.js with the code unchanged.
const {extractWindowsIcon}=require('./windows-icon-resource.js');
const fs = require('node:fs');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createAppIcons({getStore,app,shell,appIconCache,notify,persist,profiles}){
 const store=liveStore(getStore);
async function systemAppIcon(filePath){
  const stamp=(()=>{try{return fs.statSync(filePath).mtimeMs}catch{return 0}})();
  const cached=appIconCache.get(filePath);
  if(cached&&cached.stamp===stamp&&(cached.icon||Date.now()-cached.at<60000))return cached.icon;
  // Resolve a .lnk's real executable/icon target instead of relying on the
  // generic Windows shortcut icon. Keep source paths local to this device.
  const candidates=[filePath];
  if(/\.lnk$/i.test(filePath)){
    try{
      const shortcut=shell.readShortcutLink(filePath);
      if(shortcut?.target)candidates.unshift(shortcut.target);
      if(shortcut?.icon){
        const resource=shortcut.icon.replace(/,-?\d+$/,'').replace(/%([^%]+)%/g,(match,key)=>process.env[key]||match);
        const suffix=shortcut.icon.match(/,(-?\d+)$/);
        const index=Number.isInteger(shortcut.iconIndex)?shortcut.iconIndex:Number(suffix?.[1]||0);
        const extracted=await extractWindowsIcon(resource,index);
        if(extracted){const icon=require('electron').nativeImage.createFromDataURL(extracted).resize({width:48,height:48,quality:'best'}).toDataURL();appIconCache.set(filePath,{stamp,icon,at:Date.now()});return icon}
        candidates.unshift(resource);
      }
    }catch(error){console.warn('Unable to resolve shortcut icon:',fileErrorCode(error))}
  }
  const seen=new Set();
  for(const candidate of candidates){
    if(!candidate||typeof candidate!=='string')continue;
    const resolved=candidate.replace(/%([^%]+)%/g,(match,key)=>process.env[key]||match);
    if(seen.has(resolved)||!fs.existsSync(resolved))continue;
    seen.add(resolved);
    try{
      if(/\.(exe|dll|lnk)$/i.test(resolved)){const extracted=await extractWindowsIcon(resolved,0);if(extracted){const icon=require('electron').nativeImage.createFromDataURL(extracted).resize({width:48,height:48,quality:'best'}).toDataURL();appIconCache.set(filePath,{stamp,icon,at:Date.now()});return icon}}
      const directIcon=/\.(ico|png|webp)$/i.test(resolved)?
        require('electron').nativeImage.createFromPath(resolved):null;
      const native=directIcon&&!directIcon.isEmpty()?directIcon:
        await app.getFileIcon(resolved,{size:'large'});
      if(native.isEmpty())continue;
      // Resize and encode a compact PNG instead of dropping legitimate icons
      // merely because their original data URL exceeds an arbitrary threshold.
      const compact=native.resize({width:48,height:48,quality:'best'}).toDataURL();
      if(compact.startsWith('data:image/png;base64,')&&compact.length<450000){appIconCache.set(filePath,{stamp,icon:compact,at:Date.now()});return compact;}
    }catch(error){console.warn('Windows icon extraction failed:',fileErrorCode(error))}
  }
  appIconCache.set(filePath,{stamp,icon:'',at:Date.now()});
  return '';
}
async function refreshMissingAppIcons(){
  let changed=false;
  for(const entry of store.apps){
    if(entry.customIcon&&entry.icon?.startsWith('data:image/png;base64,'))continue;
    // v2 upgrades older saved icons even if those images were generic .lnk symbols.
    if(entry.iconVersion===4 && entry.icon?.startsWith('data:image/png;base64,')
       && entry.icon.length<450000)continue;
    const icon=await systemAppIcon(entry.path);
    if(icon){entry.icon=icon;entry.iconVersion=4;changed=true}
  }
  if(changed){
    persist();for(const profile of profiles.values())notify(profile);
  }
}
return {systemAppIcon,refreshMissingAppIcons};
}
module.exports={createAppIcons};
