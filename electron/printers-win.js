'use strict';
// Windows printer facts for the print preview (print-preview.js): which printer Windows defaults to, whether it is
// reachable, and what it can do (colour, duplex, paper sizes). Electron 45 removed WebContents' isDefault, and the
// order of getPrintersAsync is not the user's choice, so the default is read from Windows itself. Every call passes
// the printer name as an argument vector (execFile argv, or one encoded PowerShell script whose only free text is a
// correctly quoted string literal) — never inside a shell command line. Facts are cached for a moment: the preview
// re-reads after the printer's own Preferences window closes (it can change colour, duplex and paper).
const CHILD=require('node:child_process');
const {fileErrorCode}=require('./error-log.js');
// execFile embeds the command arguments in Error.message, including the device name.
function preferenceErrorCode(error){
 const code=error?.code;
 return Number.isInteger(code)&&code>0&&code<=0xffffffff?'exit-'+code:fileErrorCode(error);
}
const CACHE_MS=30000,PS_TIMEOUT=10000;
// One PowerShell call, encoded. The printer name never appears in the script as text: it travels as a base64 literal
// (only A-Z a-z 0-9 + / =, inside single quotes), PowerShell decodes it into a variable, escapes it for WQL (\ and ')
// and the filter is built by concatenation — so quotes, $(), backticks or newlines in a name stay data. Returns JSON or ''.
function psScript(name){
 const token=Buffer.from(String(name),'utf8').toString('base64');
 return [
  '$ErrorActionPreference="SilentlyContinue"',
  `$n=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${token}'))`,
  String.raw`$w=$n.Replace('\','\\').Replace("'","\'")`,
  `$p=Get-CimInstance Win32_Printer -Filter ("DeviceId='"+$w+"'")`,
  'if(-not $p){exit}',
  '$c=Get-PrintConfiguration -PrinterName $p.Name',
  '$out=[ordered]@{name=$p.Name;workOffline=[bool]$p.WorkOffline;status=$p.PrinterStatus;papers=@($p.PrinterPaperNames)}',
  'if($c){$out.config=[ordered]@{color=$c.Color;duplex=[string]$c.DuplexOption;paper=[string]$c.PaperSize.PaperSizeName;quality=$c.PrintQuality}}',
  // Get-PrintConfiguration.Color is the current default, not the printer's ability to print colour.
  'try{Add-Type -AssemblyName System.Printing;$srv=[System.Printing.LocalPrintServer]::new();$q=$srv.GetPrintQueue($p.Name);try{$out.colorModes=@($q.GetPrintCapabilities().OutputColorCapability|ForEach-Object {[string]$_})}finally{$q.Dispose();$srv.Dispose()}}catch{}',
  '$out|ConvertTo-Json -Compress'
 ].join('; ');
}
function enc(script){return Buffer.from(script,'utf16le').toString('base64')}
function createPrintersWin({execFile:run=CHILD.execFile,cacheMs=CACHE_MS}={}){
 const cache=new Map();
 const sh=(file,args,extra={})=>new Promise(resolve=>{
  try{run(file,args,{windowsHide:true,timeout:PS_TIMEOUT,encoding:'utf8',...extra},
   (error,stdout,stderr)=>resolve({error,stdout:String(stdout||''),stderr:String(stderr||'')}))}
  catch(error){resolve({error,stdout:'',stderr:''})}
 });
 // The default printer: the registry value Windows keeps (HKCU\...\Windows «Device» = "Name,winspool,Port:"),
 // then PowerShell's Default flag as the fallback. Both fail quietly off Windows (the checks run on Linux too).
 async function defaultPrinter(){
  const reg=await sh('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows','/v','Device']);
  const m=/Device\s+REG_SZ\s+"?([^"\r\n,]+)"?/.exec(reg.stdout);
  if(m&&m[1].trim())return m[1].trim();
  const ps=await sh('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
   enc('(Get-CimInstance Win32_Printer -Filter "Default=true" | Select-Object -First 1).Name')]);
  return ps.stdout.trim().split(/\r?\n/)[0].trim()||'';
 }
 function readCache(name){
  const hit=cache.get(name);
  if(hit&&Date.now()-hit.at<cacheMs)return hit.facts;
  return null;
 }
 // Colour, duplex, paper sizes and reachability of one printer. Anything Windows does not say stays undefined and the
 // bar keeps its control neutral instead of guessing.
 async function capabilities(name){
  const key=String(name||'').trim();
  if(!key)return {};
  const hit=readCache(key);
  if(hit)return hit;
  const ps=await sh('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',enc(psScript(key))]);
  let facts={};
  try{
   const data=JSON.parse(ps.stdout);
   const offline=data.workOffline===true||data.status===7;
   const modes=Array.isArray(data.colorModes)?data.colorModes:typeof data.colorModes==='string'?[data.colorModes]:[];
   const known=modes.filter(mode=>['Color','Grayscale','Monochrome'].includes(mode));
   // A grayscale default must never disable colour on a colour-capable device. If probing
   // capabilities failed, a colour default proves support; a grayscale default proves nothing.
   const color=known.length?known.includes('Color'):data.config?.color===true?true:undefined;
   facts={online:!offline,color,defaultColor:typeof data.config?.color==='boolean'?data.config.color:undefined,
    duplex:({OneSided:'none',TwoSidedLongEdge:'long',TwoSidedShortEdge:'short'})[data.config?.duplex],
    paper:data.config?.paper||'',sizes:Array.isArray(data.papers)?data.papers.filter(s=>s&&typeof s==='string'):[]};
  }catch{}
  cache.set(key,{at:Date.now(),facts});
  return facts;
 }
 async function status(name){const {online}=await capabilities(name);return {online:online!==false}}
 function forget(name){if(name)cache.delete(String(name));else cache.clear()}
 // The driver's own «Printing Preferences» window, the same one Windows shows behind «Preferences».
 async function openPreferences(name,windowHide=true){
  const key=String(name||'').trim();
  if(!key)return {ok:false,reason:'no-printer'};
  return new Promise(resolve=>{
   try{run('rundll32.exe',['printui.dll,PrintUIEntry','/e','/n',key],{windowsHide:windowHide},
    error=>resolve({ok:!error,reason:error?preferenceErrorCode(error):''}))}
   catch(error){resolve({ok:false,reason:preferenceErrorCode(error)})}
  });
 }
 return {defaultPrinter,capabilities,status,forget,openPreferences};
}
module.exports={createPrintersWin,psScript,enc};
