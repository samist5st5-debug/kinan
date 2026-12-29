'use strict';
// Scanning for the PDF editor (owner 2026-12-08, item 9): on Windows, the scanners Windows Image Acquisition (WIA)
// knows, listed and driven through PowerShell and the WIA COM objects (no npm package, nothing installed). Each scan
// writes its pages into a temporary folder of its own; they are read back as bytes and the folder is removed.
//   list()            -> {ok, devices:[{id, name}]} | {ok:false, error:'unsupported'|'no-wia'|'failed'}
//   scan(options)     -> {ok, images:[{name, mime, bytes}]} | {ok:false, error:'no-device'|'no-paper'|'busy'|'failed'|...}
// Other systems answer {ok:false, error:'unsupported'}. The commands are built by buildListScript/buildScanScript
// (pure, unit-tested in scripts/pdf-scanner-qa.js) and passed to powershell.exe as -EncodedCommand (UTF-16LE base64),
// so no value is ever parsed by a shell. setBackend() swaps the whole backend (the runtime tests use a fake one).
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process');
const {MAX_PICTURE_EDGE,MAX_PICTURE_PIXELS,pictureFits}=require('./pdf-image-policy.js');
const {imageDimensions}=require('../../ui/image-dimensions.js');
const {DEFAULTS}=require('../../ui/pdf-editor/pdf-picture-gate.js');

const WIA_SCANNER=1;                         // WiaDeviceType.ScannerDeviceType
const FORMAT={png:'{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}',jpeg:'{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'};
const PROP={intent:6146,xres:6147,yres:6148,handlingSelect:3088,handlingStatus:3087,pages:3096};
const INTENT={color:1,gray:2,bw:4};
const DPI=[100,150,200,300,600];

// A PowerShell single-quoted string: the only special character is ' itself, written twice.
const psString=v=>"'"+String(v).replace(/'/g,"''")+"'";
function cleanOptions(o={}){
 const dpi=DPI.includes(Number(o.dpi))?Number(o.dpi):200;
 const color=Object.hasOwn(INTENT,o.color)?o.color:'color';
 const source=o.source==='feeder'?'feeder':'flatbed';
 const id=typeof o.deviceId==='string'?o.deviceId.slice(0,512):'';
 if(!id||/[\u0000-\u001f]/.test(id))throw Error('bad-device');
 const dir=typeof o.dir==='string'?o.dir:'';
 if(!dir||!path.isAbsolute(dir)||/[\u0000-\u001f]/.test(dir))throw Error('bad-dir');
 return {deviceId:id,dpi,color,source,dir,format:color==='bw'?'png':'jpeg',max:Math.max(1,Math.min(100,Number(o.max)||50))};
}
function buildListScript(){
 return ["$ErrorActionPreference='Stop'",
  "try{$m=New-Object -ComObject WIA.DeviceManager}catch{Write-Output '{\"error\":\"no-wia\"}';exit 0}",
  '$out=@()',
  'foreach($d in $m.DeviceInfos){if($d.Type -eq '+WIA_SCANNER+'){$n=\'\';try{$n=[string]$d.Properties.Item(\'Name\').Value}catch{};$out+=[pscustomobject]@{id=[string]$d.DeviceID;name=$n}}}',
  "Write-Output (ConvertTo-Json -Compress -InputObject @{devices=@($out)})"].join('\n');
}
// WIA can return its native format even when Transfer requests JPEG/PNG.
// Normalize before IPC; a full-size 600 DPI uncompressed BMP can exceed 100 MB.
function buildFormatScript(format){
 const target=FORMAT[format];
 if(!target)throw Error('bad-format');
 return [
  'if($img.Width -lt 1 -or $img.Height -lt 1 -or $img.Width -gt '+MAX_PICTURE_EDGE+' -or $img.Height -gt '+MAX_PICTURE_EDGE+' -or ([long]$img.Width*[long]$img.Height) -gt '+MAX_PICTURE_PIXELS+'){throw "too-big"}',
  'if($img.FormatID -ne '+psString(target)+'){',
  " $ip=New-Object -ComObject WIA.ImageProcess",
  " $ip.Filters.Add($ip.FilterInfos.Item('Convert').FilterID)",
  " $ip.Filters.Item(1).Properties.Item('FormatID').Value="+psString(target),
  ...(format==='jpeg'?[" $ip.Filters.Item(1).Properties.Item('Quality').Value=95"]:[]),
  " $img=$ip.Apply($img)",
  '}',
  'if($img.FormatID -ne '+psString(target)+'){throw "failed"}'
 ].join('\n');
}
function buildScanScript(options){
 const o=cleanOptions(options);
 const set=(target,id,value)=>"try{"+target+".Properties.Item('"+id+"').Value="+value+"}catch{}";
 return ["$ErrorActionPreference='Stop'",
  'try{$m=New-Object -ComObject WIA.DeviceManager}catch{Write-Output \'{"error":"no-wia"}\';exit 0}',
  '$info=$null;foreach($d in $m.DeviceInfos){if($d.DeviceID -eq '+psString(o.deviceId)+'){$info=$d}}',
  "if(-not $info){Write-Output '{\"error\":\"no-device\"}';exit 0}",
  "try{$dev=$info.Connect()}catch{Write-Output '{\"error\":\"busy\"}';exit 0}",
  o.source==='feeder'?set('$dev',PROP.handlingSelect,1)+';'+set('$dev',PROP.pages,1):set('$dev',PROP.handlingSelect,2),
  '$item=$dev.Items.Item(1)',
  set('$item',PROP.intent,INTENT[o.color]),set('$item',PROP.xres,o.dpi),set('$item',PROP.yres,o.dpi),
  '$dir='+psString(o.dir),'$files=@();$n=0;$scanError=$null',
  'while($n -lt '+o.max+'){',
  ' if('+(o.source==='feeder'?'$true':'$false')+'){$st=0;try{$st=[int]$dev.Properties.Item(\''+PROP.handlingStatus+'\').Value}catch{};if(($st -band 1) -eq 0){break}}',
  " try{$img=$item.Transfer("+psString(FORMAT[o.format])+")}catch{$e=$_.Exception.HResult;if($n -eq 0){Write-Output ('{\"error\":\"failed\",\"code\":'+[int64]$e+'}');exit 0};if($e -ne -2145320957){$scanError='failed'};break}",
  ' try{',
  buildFormatScript(o.format),
  ' $n++;$f=Join-Path $dir (\'scan-\'+$n+\'.'+(o.format==='png'?'png':'jpg')+'\');$img.SaveFile($f)',
  " if((Get-Item -LiteralPath $f).Length -gt "+DEFAULTS.maxBytes+"){throw 'too-big'}",
  ' $files+=$f',
  " }catch{if($_.Exception.Message -eq 'too-big'){$scanError='too-big'}else{$scanError='failed'};break}",
  ' if('+(o.source==='feeder'?'$false':'$true')+'){break}',
  '}',
  "Write-Output (ConvertTo-Json -Compress -InputObject @{files=@($files);error=$scanError})"].join('\n');
}
// powershell.exe -EncodedCommand takes the script as UTF-16LE in base64.
function encodeCommand(script){return Buffer.from(String(script),'utf16le').toString('base64')}
function powershellArgs(script){return ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',encodeCommand(script)]}

function runPowershell(script,timeout){
 return new Promise(resolve=>{
  execFile('powershell.exe',powershellArgs(script),{windowsHide:true,timeout,maxBuffer:4*1024*1024},(error,stdout)=>{
   const text=String(stdout||'').trim().split(/\r?\n/).filter(Boolean).pop()||'';
   try{resolve(JSON.parse(text))}catch{resolve({error:error?.killed?'timeout':'failed'})}
  });
 });
}
const windowsBackend={
 async list(){
  if(process.platform!=='win32')return {ok:false,error:'unsupported'};
  const r=await runPowershell(buildListScript(),20000);
  if(r?.error)return {ok:false,error:r.error==='no-wia'?'no-wia':'failed'};
  return {ok:true,devices:(Array.isArray(r?.devices)?r.devices:[]).filter(d=>d&&typeof d.id==='string').map(d=>({id:d.id,name:String(d.name||'').slice(0,200)||d.id}))};
 },
 async scan(options){
  if(process.platform!=='win32')return {ok:false,error:'unsupported'};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-scan-'));
  try{
   let script;try{script=buildScanScript({...options,dir})}catch(error){return {ok:false,error:String(error.message||'failed')}}
   const r=await runPowershell(script,300000);
   let error=r?.error?(['no-wia','no-device','busy','timeout','too-big'].includes(r.error)?r.error:(Number(r.code)===-2145320957?'no-paper':'failed')):null;
   const images=[];
   for(const f of Array.isArray(r?.files)?r.files:[]){
    const full=path.resolve(String(f));if(path.dirname(full)!==path.resolve(dir)){error='failed';continue}
    try{
     if(fs.statSync(full).size>DEFAULTS.maxBytes){error='too-big';continue}
     const bytes=fs.readFileSync(full),dim=imageDimensions(bytes),kind=/\.png$/i.test(full)?'png':'jpeg';
     if(dim?.kind!==kind){error='failed';continue}
     if(!pictureFits(dim)){error='too-big';continue}
     images.push({name:path.basename(full),mime:'image/'+kind,bytes:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength)});
    }catch{error='failed'}
   }
   return images.length?{ok:true,images,...(error?{error}:{})}:{ok:false,error:error||'no-paper'};
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
 }
};
let backend=windowsBackend;
function setBackend(b){backend=b&&typeof b.list==='function'&&typeof b.scan==='function'?b:windowsBackend}
// One scan at a time for the whole app (a scanner serves one job).
let running=false;
async function list(){try{return await backend.list()}catch{return {ok:false,error:'failed'}}}
async function scan(options={}){
 if(running)return {ok:false,error:'busy'};
 running=true;
 try{return await backend.scan({deviceId:String(options.deviceId||''),dpi:Number(options.dpi)||200,color:String(options.color||'color'),source:options.source==='feeder'?'feeder':'flatbed'})}
 catch{return {ok:false,error:'failed'}}
 finally{running=false}
}
module.exports={list,scan,setBackend,buildListScript,buildScanScript,buildFormatScript,encodeCommand,powershellArgs,psString,cleanOptions,PROP,FORMAT,INTENT};
