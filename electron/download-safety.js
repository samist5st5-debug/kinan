'use strict';
// Download safety, after a file is saved and before it is opened from KINAN's lists:
// - markOfTheWeb(file,url,referrer): every finished download carries Windows' "downloaded from the internet" mark
//   (Zone.Identifier, ZoneId=3) so SmartScreen and Office Protected View check it. Chromium usually writes it; when it
//   did not (or it was lost), KINAN writes it. Not NTFS (FAT32/USB) or not Windows: nothing to mark.
//   markDownload(file,{url,referrer,private}) is the same mark the way Chrome writes it: a private window's file
//   gets ZoneId=3 without ReferrerUrl/HostUrl. The fast engine writes it on its temp file before the final rename.
// - createRealtimeProbe(): asks Windows once, in the background, whether Defender's real-time protection is on
//   (Get-MpComputerStatus). While it is on, Defender scans the file as it is written and again when it runs, and
//   SmartScreen checks the mark. Executable downloads still require an explicit Defender result before KINAN
//   offers them, even with real-time protection on; other files use the background scan when off or unknown.
// - scanner.scan(file): Microsoft Defender's own command-line scanner (MpCmdRun.exe -Scan -ScanType 3 -File) on that one
//   file. Answers {state:'clean'} (exit 0), {state:'threat',threat,removed} (exit 2 with a threat named, Defender
//   quarantines it itself), or {state:'unavailable'} (not Windows, MpCmdRun missing, Defender off because another
//   antivirus is active, or an error/timeout). Scans run one at a time.
// - executableKind(name): true for files that run code when opened (exe, msi, bat, ps1, ...): opening one from the
//   downloads list asks first.
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const {zoneIdentifier}=require('./media-download.js');

const EXECUTABLE=new Set(['exe','msi','msix','msixbundle','appx','appxbundle','bat','cmd','com','ps1','psm1','vbs','vbe','js','jse',
 'wsf','wsh','scr','hta','lnk','pif','cpl','msc','jar','reg','application','gadget','inf','scf','url','dll','sys','iso','img','vhd','vhdx',
 'msp','appref-ms','chm','diagcab','xll']);
function executableKind(name){const ext=path.extname(String(name||'').replace(/[. ]+$/g,'')).slice(1).toLowerCase();return EXECUTABLE.has(ext)}
// The transfer may be finished without being safe to hand off to another application.
function downloadScanBlocked(row,platform=process.platform){
 if(!row)return false;
 if(['scanning','threat','missing'].includes(row.scan)||row.scanRequired&&row.scan!=='clean')return true;
 // History from the older real-time-only path has no explicit verdict. Do not scan or touch old files.
 return platform==='win32'&&row.status==='completed'&&(executableKind(row.filename)||executableKind(row.path))&&!['clean','disabled'].includes(row.scan);
}

async function markOfTheWeb(file,url,referrer,{platform=process.platform,read=fs.promises.readFile,write=fs.promises.writeFile}={}){
 if(platform!=='win32'||!file)return false;
 try{const existing=String(await read(file+':Zone.Identifier','utf8'));if(/ZoneId=\s*[34]/i.test(existing))return true}catch{}
 try{await write(file+':Zone.Identifier',zoneIdentifier(url,referrer));return true}catch{return false}
}

async function markDownload(file,{url='',referrer='',private:privateWindow=false,platform=process.platform,read=fs.promises.readFile,write=fs.promises.writeFile}={}){
 return markOfTheWeb(file,privateWindow?'':url,privateWindow?'':referrer,{platform,read,write});
}
// 'on' | 'off' | 'unknown' (not Windows, not answered yet, or no answer).
function createRealtimeProbe({platform=process.platform,run=execFile,env=process.env,timeoutMs=20000,now=Date.now,ttlMs=10*60*1000}={}){
 let state='unknown',askedAt=now();
 const ask=()=>platform!=='win32'?Promise.resolve():new Promise(resolve=>{
  try{
   const ps=path.win32.join(env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
   run(ps,['-NoProfile','-NonInteractive','-Command','(Get-MpComputerStatus).RealTimeProtectionEnabled'],{windowsHide:true,timeout:timeoutMs},(error,stdout)=>{
    const text=String(stdout||'');if(!error&&/\bTrue\b/i.test(text))state='on';else if(!error&&/\bFalse\b/i.test(text))state='off';resolve();
   });
  }catch{resolve()}
 });
 const ready=ask();
 // An old answer is asked again in the background: protection switched off after start-up is noticed.
 return {state:()=>{if(now()-askedAt>=ttlMs){askedAt=now();void ask()}return state},ready};
}
// MpCmdRun.exe: the newest platform folder under ProgramData first (updated by Defender itself), then Program Files.
function findMpCmdRun({env=process.env,exists=fs.existsSync,list=dir=>fs.readdirSync(dir)}={}){
 const data=env.ProgramData||'C:\\ProgramData',files=env.ProgramFiles||'C:\\Program Files';
 const platformDir=path.win32.join(data,'Microsoft','Windows Defender','Platform');
 try{
  const versions=list(platformDir).filter(v=>/^\d+(\.\d+)+(-\d+)?$/.test(v))
   .sort((a,b)=>{const x=a.split(/[.-]/).map(Number),y=b.split(/[.-]/).map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]||0)-(y[i]||0);if(d)return d}return 0}).reverse();
  for(const v of versions){const exe=path.win32.join(platformDir,v,'MpCmdRun.exe');if(exists(exe))return exe}
 }catch{}
 const legacy=path.win32.join(files,'Windows Defender','MpCmdRun.exe');
 return exists(legacy)?legacy:'';
}
// The threat name Defender prints ("Threat                  : Trojan:Win32/Wacatac.B!ml"), if any.
function threatName(output){
 const m=String(output||'').match(/^\s*Threat\s*:\s*(.+?)\s*$/m);
 return m?m[1].replace(/[^\w:./!@#+-]/g,'').slice(0,120):'';
}
function interpret(code,output,fileStillThere){
 const text=String(output||'');
 const threat=threatName(text);
 // Exit 2 alone is also used for operational failures; only explicit threat evidence identifies malware.
 if(threat||/found\s+[1-9]\d*\s+threats?/i.test(text))return {state:'threat',threat,removed:!fileStillThere};
 // Real-time Defender may remove a file before the explicit scan starts; never mark a missing file clean.
 if(!fileStillThere)return {state:'missing'};
 return code===0?{state:'clean'}:{state:'unavailable'};
}
function createDefenderScanner({platform=process.platform,run=execFile,locate=findMpCmdRun,exists=fs.existsSync,timeoutMs=120000}={}){
 let chain=Promise.resolve(),exe=null;
 const one=file=>new Promise(resolve=>{
  if(platform!=='win32'||!file)return resolve({state:'unavailable'});
  if(exe===null){try{exe=locate()||''}catch{exe=''}}
  if(!exe)return resolve({state:'unavailable'});
  run(exe,['-Scan','-ScanType','3','-File',file],{windowsHide:true,timeout:timeoutMs,maxBuffer:1048576},(error,stdout,stderr)=>{
   const code=error?(typeof error.code==='number'?error.code:-1):0;
   let there=true;try{there=exists(file)}catch{}
   resolve(interpret(code,String(stdout||'')+'\n'+String(stderr||''),there));
  });
 });
 return {scan(file){const next=chain.then(()=>one(file));chain=next.catch(()=>{});return next}};
}
module.exports={downloadScanBlocked,executableKind,markOfTheWeb,markDownload,createRealtimeProbe,findMpCmdRun,interpret,createDefenderScanner};
