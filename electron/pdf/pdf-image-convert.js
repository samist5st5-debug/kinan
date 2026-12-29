'use strict';
// Pictures Chromium cannot draw, for the PDF editor (owner 2026-12-08 20:24): TIFF (every frame of a multi-page TIFF,
// common from scanners) and HEIC/HEIF. On Windows they are decoded by the Windows Imaging Component (WIC) through
// PowerShell and WPF's System.Windows.Media.Imaging (BitmapDecoder -> one PngBitmapEncoder per frame); no npm
// package. HEIC needs Microsoft's HEIF Image Extensions; without it the decode fails and the editor says so, naming
// the format. Everything Chromium decodes (WebP, GIF, BMP, ICO, AVIF, SVG) is converted in the editor page instead.
//   kindOf(bytes, name)      -> 'png'|'jpeg'|'webp'|'gif'|'bmp'|'ico'|'avif'|'svg'|'tiff'|'heic'|''
//   needsMain(kind)          -> true for tiff/heic
//   buildWicScript({input, dir, max, maxEdge, maxPixels}) -> the PowerShell script (pure; scripts/pdf-image-convert-qa.js)
//   failureKey(kind, error)  -> the i18n key of the in-app message
//   convert(bytes, name, limits) -> {ok, images:[{name, mime:'image/png', bytes}]} | {ok:false, error, format, messageKey}
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process');
const {MAX_PICTURE_EDGE,MAX_PICTURE_PIXELS}=require('./pdf-image-policy.js');
const {imageDimensions,pictureFits}=require('../../ui/image-dimensions.js');

const EXTENSIONS=['png','jpg','jpeg','jpe','jfif','webp','gif','bmp','dib','ico','avif','svg','tif','tiff','heic','heif'];
const LABEL={tiff:'TIFF',heic:'HEIC',webp:'WebP',gif:'GIF',bmp:'BMP',ico:'ICO',avif:'AVIF',svg:'SVG',png:'PNG',jpeg:'JPEG'};
const MAX_FRAME_BYTES=40*1024*1024;
function kindOf(input,name=''){
 const b=Buffer.isBuffer(input)?input:Buffer.from(input instanceof Uint8Array?input:[]);
 const ascii=(a,n)=>b.length>=a+n?b.toString('latin1',a,a+n):'';
 if(b.length>8&&b[0]===0x89&&ascii(1,3)==='PNG')return 'png';
 if(b.length>3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'jpeg';
 if(ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP')return 'webp';
 if(/^GIF8[79]a$/.test(ascii(0,6)))return 'gif';
 if(ascii(0,2)==='BM')return 'bmp';
 if(ascii(0,4)==='II*\u0000'||ascii(0,4)==='MM\u0000*')return 'tiff';
 if(ascii(4,4)==='ftyp'){const brand=ascii(8,4);
  if(/^(avif|avis)$/.test(brand))return 'avif';
  if(/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand))return 'heic'}
 if(b.length>4&&b[0]===0&&b[1]===0&&b[2]===1&&b[3]===0)return 'ico';
 const head=b.toString('utf8',0,Math.min(b.length,1024)).replace(/^\ufeff/,'').trimStart();
 if(/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head))return 'svg';
 const ext=String(name).toLowerCase().split('.').pop();
 if(ext==='svg'&&/<svg[\s>]/i.test(head))return 'svg';
 return '';
}
const needsMain=kind=>kind==='tiff'||kind==='heic';
const psString=v=>"'"+String(v).replace(/'/g,"''")+"'";
function buildWicScript({input,dir,max=200,maxEdge=MAX_PICTURE_EDGE,maxPixels=MAX_PICTURE_PIXELS}={}){
 for(const [k,v] of Object.entries({input,dir}))if(typeof v!=='string'||!path.isAbsolute(v)||/[\u0000-\u001f]/.test(v))throw Error('bad-'+k);
 const cap=(v,limit)=>Number.isSafeInteger(v)&&v>0?Math.min(v,limit):limit;
 const n=cap(max,500),edge=cap(maxEdge,MAX_PICTURE_EDGE),pixels=cap(maxPixels,MAX_PICTURE_PIXELS);
 const I='System.Windows.Media.Imaging.';
 return ["$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName PresentationCore',
  '$in='+psString(input),'$dir='+psString(dir),
  '$s=$null',
  'try{',
  ' $s=[IO.File]::OpenRead($in)',
  ' $d=['+I+'BitmapDecoder]::Create($s,['+I+'BitmapCreateOptions]::DelayCreation -bor ['+I+'BitmapCreateOptions]::PreservePixelFormat,['+I+'BitmapCacheOption]::OnDemand)',
  ' $frames=@();$k=0',
  ' foreach($f in $d.Frames){if($k -ge '+n+'){break};$k++',
  '  $w=[long]$f.PixelWidth;$h=[long]$f.PixelHeight',
  "  if($w -lt 1 -or $h -lt 1 -or $w -gt "+edge+" -or $h -gt "+edge+" -or ($w*$h) -gt "+pixels+"){Write-Output '{\"error\":\"too-big\"}';exit 0}",
  '  $frames+=$f}',
  " if($k -eq 0){Write-Output '{\"error\":\"decode\"}';exit 0}",
  ' $files=@();$k=0',
  ' foreach($f in $frames){$k++;$e=New-Object '+I+'PngBitmapEncoder;$e.Frames.Add(['+I+'BitmapFrame]::Create($f))',
  "  $p=Join-Path $dir ('frame-'+$k+'.png');$o=[IO.File]::Create($p);try{$e.Save($o)}finally{$o.Close()};$files+=$p}",
  ' Write-Output (ConvertTo-Json -Compress -InputObject @{files=@($files)})',
  "}catch{Write-Output '{\"error\":\"decode\"}'}finally{if($s){$s.Close()}}"].join('\n');
}
// -Sta: WPF imaging is meant for a single-threaded apartment.
function powershellArgs(script){return ['-NoProfile','-NonInteractive','-Sta','-ExecutionPolicy','Bypass','-EncodedCommand',Buffer.from(String(script),'utf16le').toString('base64')]}
// The in-app message: HEIC failing usually means the HEIF extension is missing; other systems cannot convert at all.
function failureKey(kind,error){
 if(error==='too-big')return 'pdfImageTooBig';
 if(error==='unsupported')return 'pdfImageNeedsWindows';
 if(kind==='heic')return 'pdfImageNeedsHeif';
 return 'pdfImageFormatFailed';
}
function run(script,timeout=120000){
 return new Promise(resolve=>{
  execFile('powershell.exe',powershellArgs(script),{windowsHide:true,timeout,maxBuffer:4*1024*1024},(error,stdout)=>{
   const line=String(stdout||'').trim().split(/\r?\n/).filter(Boolean).pop()||'';
   try{resolve(JSON.parse(line))}catch{resolve({error:error?.killed?'timeout':'decode'})}
  });
 });
}
const windowsBackend={
 async convert(bytes,kind,limits={}){
  if(process.platform!=='win32')return {ok:false,error:'unsupported'};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-image-'));
  try{
   const input=path.join(dir,'input.'+(kind==='heic'?'heic':'tif'));fs.writeFileSync(input,bytes);
   const r=await run(buildWicScript({input,dir,maxEdge:limits.edge,maxPixels:limits.maxPixels}));
   if(r?.error)return {ok:false,error:['timeout','too-big'].includes(r.error)?r.error:'decode'};
   const images=[];
   for(const f of Array.isArray(r?.files)?r.files:[]){const full=path.resolve(String(f));if(path.dirname(full)!==path.resolve(dir))continue;
    const b=fs.readFileSync(full);images.push({name:path.basename(full),mime:'image/png',bytes:new Uint8Array(b.buffer,b.byteOffset,b.byteLength)})}
   return images.length?{ok:true,images}:{ok:false,error:'decode'};
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
 }
};
let backend=windowsBackend;
function setBackend(b){backend=b&&typeof b.convert==='function'?b:windowsBackend}
const MAX=200*1024*1024;
async function convert(bytes,name='',options={}){
 const b=Buffer.from(bytes instanceof Uint8Array?bytes:[]);
 const kind=kindOf(b,name),label=LABEL[kind]||'';
 if(!needsMain(kind))return {ok:false,error:'not-needed',format:label};
 if(b.length>MAX)return {ok:false,error:'too-big',format:label,messageKey:'pdfImageTooBig'};
 const bound=(v,max)=>Number.isSafeInteger(v)&&v>0?Math.min(v,max):max;
 const limits={edge:bound(options?.edge,MAX_PICTURE_EDGE),maxPixels:bound(options?.maxPixels,MAX_PICTURE_PIXELS),maxFrameBytes:bound(options?.maxFrameBytes,MAX_FRAME_BYTES)};
 let r;try{r=await backend.convert(b,kind,limits)}catch{r={ok:false,error:'decode'}}
 if(r?.ok){
  const images=[],count=r.images.length;
  for(let i=0;i<count;i++){
   const x=r.images[i],frame=Buffer.from(x?.bytes instanceof Uint8Array?x.bytes:[]);
   if(frame.length>limits.maxFrameBytes)return {ok:false,error:'too-big',format:label,messageKey:'pdfImageTooBig'};
   const size=imageDimensions(frame);
   if(size?.kind!=='png'||!pictureFits(size,limits))return {ok:false,error:size?.kind==='png'?'too-big':'decode',format:label,messageKey:size?.kind==='png'?'pdfImageTooBig':'pdfImageFormatFailed'};
   images.push({name:(String(name).replace(/\.[^.]+$/,'')||'image')+(count>1?'-'+(i+1):'')+'.png',mime:'image/png',bytes:x.bytes});
  }
  if(images.length)return {ok:true,format:label,images};
 }
 return {ok:false,error:r?.error||'decode',format:label,messageKey:failureKey(kind,r?.error)};
}
module.exports={EXTENSIONS,LABEL,kindOf,needsMain,buildWicScript,powershellArgs,psString,failureKey,convert,setBackend,MAX_FRAME_BYTES};
