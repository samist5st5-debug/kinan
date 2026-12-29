'use strict';
// Runs KINAN Snap.exe (windows/snap-assist.cs, 0.9.84): Windows' own snap for a half or a quarter of KINAN's window,
// so Snap Assist offers the other apps for the rest of the screen. Resolves false (KINAN then places the window
// itself) off Windows, when the helper is not built (running from source), or when it fails or the window is not
// in front. No shell: the window handle and the fixed step names are the only arguments.
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const STEPS=new Set(['left','right','up','down']);
function windowHandle(win){
 const h=win.getNativeWindowHandle();
 return(h.length>=8?h.readBigUInt64LE(0):BigInt(h.readUInt32LE(0))).toString();
}
function createNativeSnap({platform=process.platform,resourcesPath=process.resourcesPath||'',runner=execFile,exists=fs.existsSync}={}){
 const file=()=>[path.join(resourcesPath,'snap','KINAN Snap.exe'),path.join(__dirname,'..','build','snap','KINAN Snap.exe')].find(f=>exists(f))||'';
 return(p,steps)=>new Promise(resolve=>{
  if(platform!=='win32'||!Array.isArray(steps)||!steps.length||steps.length>2||!steps.every(s=>STEPS.has(s)))return resolve(false);
  const exe=file();if(!exe)return resolve(false);
  let hwnd;try{hwnd=windowHandle(p.win)}catch{return resolve(false)}
  if(!/^[1-9]\d*$/.test(hwnd))return resolve(false);
  runner(exe,[hwnd,...steps],{windowsHide:true,timeout:5000,shell:false},error=>resolve(!error));
 });
}
module.exports={createNativeSnap};
