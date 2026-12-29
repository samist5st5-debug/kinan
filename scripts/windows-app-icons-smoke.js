'use strict';
// Native Windows icon QA, isolated from browser profiles and user app data.
const {app,shell,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {extractWindowsIcon}=require('../electron/windows-icon-resource.js');
app.disableHardwareAcceleration();
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-icons-'));
const deadline=setTimeout(()=>{console.error('Windows icon smoke timed out');app.exit(1)},60000);
app.whenReady().then(async()=>{
 assert.equal(process.platform,'win32');
 const executable=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const resource=path.join(process.env.SystemRoot,'System32','shell32.dll');
 const shortcut=path.join(folder,"Kinan icon ' quote.lnk");
 assert(shell.writeShortcutLink(shortcut,{target:executable,icon:resource,iconIndex:3}));
 const details=shell.readShortcutLink(shortcut);
 assert.equal(details.iconIndex,3,'Shortcut custom icon index is retained');
 const extracted=await extractWindowsIcon(resource,3);
 assert(extracted.startsWith('data:image/png;base64,'),'ExtractIconEx must read a real indexed Windows icon');
 assert(!nativeImage.createFromDataURL(extracted).isEmpty());
 // systemAppIcon moved from main.js into electron/app-icons.js; test the module main.js uses.
 const {createAppIcons}=require('../electron/app-icons.js');
 const getIcon=createAppIcons({getStore:()=>({apps:[]}),app,shell,appIconCache:new Map(),notify:()=>{},persist:()=>true,profiles:new Map()}).systemAppIcon;
 for(const file of [executable,shortcut]){
  const icon=await getIcon(file);assert(icon.startsWith('data:image/png;base64,'));
  assert.deepEqual(nativeImage.createFromDataURL(icon).getSize(),{width:48,height:48});
  assert.equal(await getIcon(file),icon,'Repeat reads reuse the icon cache');
 }
 assert.equal(await getIcon(path.join(folder,'missing.exe')),'','Missing file uses fallback');
 console.log('PASS real Windows exe/lnk icons, custom DLL resource index, PNG48 conversion, cache and missing-file fallback.');
}).then(()=>{clearTimeout(deadline);fs.rmSync(folder,{recursive:true,force:true});app.exit(0)},err=>{console.error(err);fs.rmSync(folder,{recursive:true,force:true});app.exit(1)});
