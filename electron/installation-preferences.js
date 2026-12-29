'use strict';
const fs=require('node:fs'),path=require('node:path');
// Shortcut choices the installer wrote beside the program (kinan-install.ini).
function readInstallationPreferences(exe=process.execPath){
 try{
  const file=path.join(path.dirname(exe),'kinan-install.ini');
  if(fs.statSync(file).size>4096)return null;
  const bytes=fs.readFileSync(file),text=bytes.toString(bytes[0]===0xff&&bytes[1]===0xfe?'utf16le':'utf8').replace(/^\uFEFF/,'');
  const read=key=>new RegExp('^'+key+'=(0|1)\\s*$','m').exec(text)?.[1];
  const desktop=read('DesktopShortcut'),start=read('StartMenuShortcut');
  if(desktop===undefined&&start===undefined)return null;
  return{desktopShortcut:desktop==='1',startMenuShortcut:start==='1'};
 }catch{return null}
}
// Setups up to 0.9.169 offered an opt-in switch that nothing ever read, and the profile kept a copy of it.
const REMOVED_CHOICE='anonymousUsageData';
function forgetUsageConsent(store){
 const saved=store&&store.installationPreferences;
 if(!saved||typeof saved!=='object'||!Object.prototype.hasOwnProperty.call(saved,REMOVED_CHOICE))return false;
 delete saved[REMOVED_CHOICE];return true;
}
module.exports={readInstallationPreferences,forgetUsageConsent};
