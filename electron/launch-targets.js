'use strict';
// What a launch of KINAN asks it to open, as Chrome reads its command line (owner 2026-12-09): web addresses, and files
// or folders on the computer chosen with «Open with», a double-click when KINAN is the default for the type, a file
// dropped on KINAN's icon, or a path typed after the program name. Windows hands those over as a plain path
// ("C:\Users\…\صفحة محفوظة.html", a UNC path "\\server\share\x.pdf", or one relative to the folder the launch came
// from), never as a file:// address. Each becomes the file:// address Chromium loads, every unsafe character encoded
// (space %20, «#» %23, «%» %25, Arabic letters as UTF-8), so a name is never cut at «#» or decoded twice.
// Not opened: switches (anything that starts with «-», as Chromium's own and KINAN's --kinan-* flags), the program and,
// in development (`electron .`/`electron script.js`), the app path that follows it, and a path that does not exist (an
// argument Chrome would have searched for is not a file to open here).
const nodePath=require('node:path');
const {pathToFileURL,fileURLToPath}=require('node:url');
const fs=require('node:fs');
const MAX_TARGETS=50,MAX_LENGTH=4096;
// The file:// address of a path that exists on this computer, or '' (relative paths against `cwd`).
function fileTarget(value,{cwd=process.cwd(),platform=process.platform,stat=fs.statSync}={}){
 const text=String(value??'').trim();
 if(!text||text.length>MAX_LENGTH||/[\u0000-\u001f]/.test(text))return '';
 const windows=platform==='win32',paths=windows?nodePath.win32:nodePath.posix;
 let full='';
 if(/^file:/i.test(text)){
  try{full=fileURLToPath(new URL(text),{windows})}catch{return ''}
 }else{
  // A scheme other than a drive letter («C:») is not a path (mailto:, kinan-pdf:, https: is read elsewhere).
  if(/^[a-z][a-z0-9+.-]+:/i.test(text))return '';
  full=paths.resolve(String(cwd||''),text);
 }
 // A network share (\\server\share\…) is not asked first: a server that does not answer would hold KINAN for seconds;
 // Chromium shows its own «file not found» page then, as Chrome does.
 const share=windows&&/^\\\\[^\\?.]/.test(full);
 if(!share)try{const info=stat(full);if(!info||!(info.isFile?.()||info.isDirectory?.()))return ''}catch{return ''}
 try{return pathToFileURL(full,{windows}).href}catch{return ''}
}
// The launch's command line → the addresses to open, in order, without repeats.
// skip: how many positional entries are the program itself (1 packaged; 2 in development, the app path).
function launchTargets(argv,{skip=1,cwd,platform=process.platform,stat=fs.statSync,isWeb=()=>false}={}){
 const out=[];
 // Electron permits Chromium switches before the development app path: `electron --no-sandbox .`.
 // Skip the first positional argument after the executable, not a switch occupying its array index.
 let remaining=Math.max(0,skip-1);
 for(const raw of Array.isArray(argv)?argv.slice(1):[]){
  if(out.length>=MAX_TARGETS)break;
  const value=String(raw??'').trim();
  if(!value||value.startsWith('-'))continue;
  if(remaining){remaining--;continue}
  let target='';
  if(/^https?:\/\//i.test(value))target=isWeb(value)?value:'';
  else target=fileTarget(value,{cwd,platform,stat});
  if(target&&!out.includes(target))out.push(target);
 }
 return out;
}
const isFileURL=value=>{try{return new URL(String(value)).protocol==='file:'}catch{return false}};
module.exports={launchTargets,fileTarget,isFileURL};
