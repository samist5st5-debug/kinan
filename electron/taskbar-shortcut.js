'use strict';
// A shortcut pinned to the taskbar keeps the icon it was pinned with, and Windows draws the program's own entry
// in the jump list from it. After an update the old logo stayed there (and a hand-made icon change was undone
// when Windows rebuilt the entry). On each start KINAN rewrites only its own pinned shortcuts, in place so they
// stay pinned, to point at this installation's program and icon, keeping any arguments and the description.
const path=require('node:path');

function pinnedDirectory(env=process.env){
  return env.APPDATA?path.join(env.APPDATA,'Microsoft','Internet Explorer','Quick Launch','User Pinned','TaskBar'):'';
}
const same=(a,b)=>String(a||'').replace(/\//g,'\\').toLowerCase()===String(b||'').replace(/\//g,'\\').toLowerCase();

// Returns the names of the shortcuts that were rewritten.
function refreshPinnedShortcuts({shell,fs,execPath,appId,directory=pinnedDirectory()}){
  const changed=[];
  if(!directory||!execPath)return changed;
  let names;
  try{names=fs.readdirSync(directory)}catch{return changed}
  for(const name of names){
    if(!/\.lnk$/i.test(name))continue;
    const file=path.join(directory,name);
    let link;
    try{link=shell.readShortcutLink(file)}catch{continue}
    // A pinned site app also points at KINAN's program, but it has its own identity, icon and
    // --kinan-site-app argument (electron/site-apps.js): never rewrite it as the browser itself.
    if(String(link.appUserModelId||'').startsWith('com.kinan.siteapp.')||
      String(link.args||'').split(/\s+/).some(arg=>arg.startsWith('--kinan-site-app=')))continue;
    // Only KINAN's own: its app identity, or its program.
    if(link.appUserModelId!==appId&&!same(link.target,execPath))continue;
    const current=same(link.target,execPath)&&same(link.icon,execPath)&&(link.iconIndex||0)===0&&link.appUserModelId===appId;
    if(current)continue;
    try{
      const ok=shell.writeShortcutLink(file,'update',{target:execPath,cwd:path.dirname(execPath),icon:execPath,iconIndex:0,appUserModelId:appId,
        ...(link.args?{args:link.args}:{}),description:link.description||'KINAN Browser'});
      if(ok)changed.push(name);
    }catch{}
  }
  return changed;
}

// What the window tells Windows about its own program, so the entry made from it has the right name and icon.
function appDetails({execPath,appId}){
  return{appId,appIconPath:execPath,appIconIndex:0,relaunchCommand:'"'+execPath+'"',relaunchDisplayName:'KINAN Browser'};
}
// The portable build runs from a random %TEMP% folder that is deleted on exit; Windows must
// relaunch the portable EXE itself, and must never point a pin of the installed copy there.
function launcherPath(env=process.env,execPath=process.execPath){return env.PORTABLE_EXECUTABLE_FILE||execPath}
function isPortable(env=process.env){return !!env.PORTABLE_EXECUTABLE_FILE}
module.exports={refreshPinnedShortcuts,appDetails,launcherPath,isPortable};
