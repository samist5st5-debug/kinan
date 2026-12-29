'use strict';
// Screenshot phase 4: pin a saved capture above other windows, the last 20 captures, and reading the text in one
// through Windows' own OCR. Every channel takes a bare file name that editFile() has checked, never a path, and a
// private window is refused here as well as by channel-policy.js.
const path=require('node:path');
const fs=require('node:fs');
const {execFile}=require('node:child_process');
const {pathToFileURL}=require('node:url');

const {shellLook,underBars,lookCss,lookBody,icon}=require('../shell-look.js');
const {imageDimensions,pictureFits,DEFAULT_LIMITS}=require('./image-dimensions.js');
const HISTORY_MAX=20;
const PIN_MAX=5;
const MAX_PICTURE_BYTES=60*1024*1024;
const PICTURE=/\.(png|jpe?g|webp)$/i;
async function filePictureError(filePath,{maxBytes=MAX_PICTURE_BYTES,limits=DEFAULT_LIMITS}={}){
 let handle;
 try{
  handle=await fs.promises.open(filePath,'r');
  const stat=await handle.stat();
  if(!stat.isFile())return 'invalid';
  if(stat.size>maxBytes)return 'too-large';
  const head=Buffer.alloc(Math.min(65536,stat.size));
  const {bytesRead}=await handle.read(head,0,head.length,0);
  const size=imageDimensions(head.subarray(0,bytesRead));
  if(size&&!pictureFits(size,limits))return 'too-large';
  return '';
 }catch{return 'invalid'}
 finally{if(handle)await handle.close().catch(()=>{})}
}
async function readBoundedPicture(filePath,maxBytes,limits){
 let handle;
 try{
  handle=await fs.promises.open(filePath,'r');
  const before=await handle.stat();
  if(!before.isFile()||!Number.isSafeInteger(before.size)||before.size<0||before.size>maxBytes)return {error:'too-large'};
  const bytes=Buffer.alloc(before.size);
  for(let offset=0;offset<bytes.length;){const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);if(!bytesRead)return null;offset+=bytesRead}
  const after=await handle.stat();if(after.size!==before.size||after.mtimeMs!==before.mtimeMs)return null;
  const size=imageDimensions(bytes.subarray(0,Math.min(65536,bytes.length)));
  if(size&&!pictureFits(size,limits))return {error:'too-large'};
  return {bytes};
 }catch{return null}
 finally{if(handle)await handle.close().catch(()=>{})}
}
function addHistory(list,name,at){
 if(!PICTURE.test(name))return Array.isArray(list)?list:[];
 return[{name,at},...(Array.isArray(list)?list:[]).filter(item=>item&&item.name!==name)].slice(0,HISTORY_MAX);
}

// Node cannot reach WinRT without a native package, so Windows PowerShell 5.1 does it. The script is fixed text with
// single quotes only; the picture's path travels in an environment variable, so a file name is never parsed as code.
// Both engines read the picture when Windows has them: the one in the person's language alone reads Arabic well and
// English badly (or the reverse). Small letters are read much better enlarged, so the picture is scaled up first.
const OCR_HEAD=`$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$profileEngine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
`;
const OCR_PROBE=OCR_HEAD+`if($profileEngine -or [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages.Count){'yes'}else{'no'}`;
const OCR_READ=OCR_HEAD+`[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Wait-Op($op,$type){$task=$asTask.MakeGenericMethod($type).Invoke($null,@($op));$task.Wait();$task.Result}
$engines=@{}
foreach($language in [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages){
 $kind=if($language.LanguageTag -like 'ar*'){'ar'}elseif($language.LanguageTag -like 'en*'){'en'}else{$null}
 if($kind -and -not $engines[$kind]){$engines[$kind]=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)}
}
if(-not $engines.Count){if(-not $profileEngine){exit 3};$engines['other']=$profileEngine}
$file=Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:KINAN_OCR_IMAGE)) ([Windows.Storage.StorageFile])
$stream=Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder=Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$limit=[double][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
$long=[double][Math]::Max($decoder.PixelWidth,$decoder.PixelHeight)
$pixels=[double]$decoder.PixelWidth*$decoder.PixelHeight
$factor=[Math]::Min([double]3,[Math]::Min($limit/$long,[Math]::Max([double]1,[Math]::Sqrt(24000000/$pixels))))
$transform=New-Object Windows.Graphics.Imaging.BitmapTransform
$transform.ScaledWidth=[uint32][Math]::Floor($decoder.PixelWidth*$factor)
$transform.ScaledHeight=[uint32][Math]::Floor($decoder.PixelHeight*$factor)
$transform.InterpolationMode=[Windows.Graphics.Imaging.BitmapInterpolationMode]::Cubic
$bitmap=Wait-Op ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,$transform,[Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation,[Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
$out=@{}
foreach($kind in @($engines.Keys)){
 $result=Wait-Op ($engines[$kind].RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
 $out[$kind]=@($result.Lines|ForEach-Object{,@($_.Words|ForEach-Object{$r=$_.BoundingRect;,@($_.Text,[int]$r.X,[int]$r.Y,[int]$r.Width,[int]$r.Height)})})
}
$out['size']=@([int]$transform.ScaledWidth,[int]$transform.ScaledHeight)
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Depth 6 -Compress)))`;

// Putting the two readings together. A word is [text,x,y,width,height]. The Arabic engine is believed for words that
// hold Arabic letters, the English one for everything else (it turns Arabic into Latin nonsense, so where Arabic was
// read its words are dropped). The order comes from where each word sits, never from the engine: Windows returns an
// Arabic line's words from left to right, which read backwards.
const ARABIC=/[\u0621-\u064A\u066E-\u06D3]/g;
const arabicShare=text=>(text.match(ARABIC)||[]).length/Math.max(1,text.replace(/[^\p{L}]/gu,'').length);
const box=word=>({text:word[0],x:word[1],y:word[2],w:word[3],h:word[4]});
const covered=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))/Math.max(1,a.w*a.h);
function mergedLines(readings){
 const words=lines=>(lines||[]).flat().map(box);
 const arabic=words(readings?.ar),latin=words(readings?.en);
 let chosen;
 if(!latin.length||!arabic.length)chosen=latin.length?latin:arabic.length?arabic:words(readings?.other);
 else{
  // A real Arabic word is mostly Arabic letters, and the English engine sees no clear Latin word in its place.
  const kept=arabic.filter(word=>arabicShare(word.text)>0.6);
  const rest=latin.filter(word=>!kept.some(other=>covered(word,other)>0.4||covered(other,word)>0.6));
  chosen=[...kept,...rest];
  // Digits and Latin words only the Arabic engine saw.
  chosen.push(...arabic.filter(word=>!kept.includes(word)&&!chosen.some(other=>covered(word,other)>0.2)));
 }
 const lines=[];
 for(const word of [...chosen].sort((a,b)=>a.y+a.h/2-(b.y+b.h/2))){
  const middle=word.y+word.h/2,line=lines.find(l=>Math.abs(middle-l.middle)<Math.max(l.height,word.h)*0.55);
  if(line){line.words.push(word);line.middle+=(middle-line.middle)/line.words.length;line.height=Math.max(line.height,word.h)}
  else lines.push({words:[word],middle,height:word.h});
 }
 return lines;
}
const mergeOcr=readings=>mergedLines(readings).map(orderLine).join('\n').trim();
// The same reading as lines with the box each covers, for «Extract text» on a scanned page of the PDF editor
// (electron/pdf/pdf-ocr.js): {width, height, lines:[{text, x, y, w, h}]} in the pixels of the picture as it was read
// (size: the reading enlarges small pictures first), lines from the top.
function ocrLines(readings){
 const [width,height]=Array.isArray(readings?.size)?readings.size.map(Number):[0,0];
 const lines=mergedLines(readings).map(line=>{
  const x=Math.min(...line.words.map(w=>w.x)),y=Math.min(...line.words.map(w=>w.y));
  return {text:orderLine(line),x,y,w:Math.max(...line.words.map(w=>w.x+w.w))-x,h:Math.max(...line.words.map(w=>w.y+w.h))-y};
 }).filter(line=>line.text.trim()).sort((a,b)=>a.y-b.y);
 return {width:width>0?width:0,height:height>0?height:0,lines};
}
// An Arabic line is read from the right, but a run of Latin words (or numbers) inside it still runs left to right, and
// the other way round in an English line.
function orderLine({words}){
 const rtlWord=word=>arabicShare(word.text)>0;
 const rtl=words.filter(rtlWord).length*2>=words.filter(word=>/\p{L}/u.test(word.text)).length&&words.some(rtlWord);
 const sorted=[...words].sort((a,b)=>rtl?b.x-a.x:a.x-b.x),out=[];
 for(let i=0;i<sorted.length;){
  const own=rtlWord(sorted[i])===rtl;
  let j=i+1;while(j<sorted.length&&(rtlWord(sorted[j])===rtl)===own)j++;
  const run=sorted.slice(i,j);out.push(...(own?run:run.reverse()));i=j;
 }
 return out.map(word=>word.text).join(' ');
}
function powershell(script,env){
 const exe=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 return new Promise((resolve,reject)=>{
  execFile(exe,['-NoProfile','-NonInteractive','-Command',script],
   {windowsHide:true,timeout:60000,maxBuffer:4*1024*1024,env:{...process.env,...env}},
   (error,stdout)=>error?reject(error):resolve(String(stdout).trim()));
 });
}
function createOcr({platform=process.platform,run=powershell}={}){
 let probe=null;
 // Only an answer is remembered: a probe that timed out once is asked again next time.
 function available(){
  if(platform!=='win32')return Promise.resolve(false);
  probe||=run(OCR_PROBE,{}).then(out=>out==='yes').catch(()=>{probe=null;return false});
  return probe;
 }
 async function read(filePath){
  if(!await available())return{ok:false,error:'unavailable'};
  try{
   const text=mergeOcr(JSON.parse(Buffer.from(await run(OCR_READ,{KINAN_OCR_IMAGE:filePath}),'base64').toString('utf8')));
   return text?{ok:true,text}:{ok:false,error:'empty'};
  }catch{return{ok:false,error:'failed'}}
 }
 async function readLines(filePath){
  if(!await available())return{ok:false,error:'unavailable'};
  try{
   const result=ocrLines(JSON.parse(Buffer.from(await run(OCR_READ,{KINAN_OCR_IMAGE:filePath}),'base64').toString('utf8')));
   return result.lines.length&&result.width&&result.height?{ok:true,...result}:{ok:false,error:'empty'};
  }catch{return{ok:false,error:'failed'}}
 }
 return{available,read,readLines};
}

function registerCaptureExtras({handle,getStore,editFile,clipboard,nativeImage,BrowserWindow,ocr=createOcr(),closeLabel=()=>'Close',pictureLimits=null}){
 const refused={ok:false,error:'private'};
 const limits={...DEFAULT_LIMITS,...(pictureLimits||{})};
 const maxBytes=Number.isSafeInteger(pictureLimits?.maxBytes)&&pictureLimits.maxBytes>0?pictureLimits.maxBytes:MAX_PICTURE_BYTES;
 async function existing(name){
  const filePath=editFile(name);if(!filePath)return null;
  try{await fs.promises.access(filePath);return filePath}catch{return null}
 }
 handle('capture-history',async p=>{
  if(p?.private)return refused;
  const items=[];
  for(const entry of(getStore?.()?.captureHistory||[]).slice(0,HISTORY_MAX)){
   const filePath=await existing(entry?.name);if(!filePath)continue;
   let thumb='';
   // Bounded header check before the shell thumbnailer touches the picture.
   const problem=await filePictureError(filePath,{maxBytes,limits});
   // The shell's own thumbnailer is asynchronous, so twenty large pictures never stall the main process.
   if(!problem)try{thumb=(await nativeImage.createThumbnailFromPath(filePath,{width:160,height:110})).toDataURL()}catch{}
   items.push({name:entry.name,at:Number(entry.at)||0,thumb});
  }
  return{ok:true,items};
 });
 // A pinned capture is a plain window showing the file itself: no preload, no navigation, no new windows.
 const pins=new Set();
 handle('capture-pin',async(p,name)=>{
  if(p?.private)return refused;
  const filePath=await existing(name);if(!filePath||!BrowserWindow)return{ok:false,error:'invalid'};
  if(pins.size>=PIN_MAX)return{ok:false,error:'too-many'};
  const checked=await readBoundedPicture(filePath,maxBytes,limits);
  if(checked?.error)return{ok:false,error:checked.error};
  if(!checked)return{ok:false,error:'invalid'};
  const image=nativeImage.createFromBuffer(checked.bytes);
  const size=image.isEmpty()?null:image.getSize();
  if(!size?.width||!size?.height)return{ok:false,error:'failed'};
  const scale=Math.min(1,480/size.width,360/size.height);
  const look=await shellLook(p.ui?.webContents);
  // It opens in the lower corner of KINAN's own window, clear of the bars; the person drags it anywhere after that.
  const pin=new BrowserWindow({...underBars(p.win,look,Math.max(160,Math.round(size.width*scale)),Math.max(120,Math.round(size.height*scale)),'corner'),
   useContentSize:true,frame:false,alwaysOnTop:true,minimizable:false,maximizable:false,fullscreenable:false,title:path.basename(filePath),
   webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'kinan-capture-pin'}});
  pins.add(pin);
  pin.removeMenu?.();
  pin.on('page-title-updated',event=>event.preventDefault());
  const owner=p.win,closeWithOwner=()=>{if(!pin.isDestroyed())pin.destroy()};
  owner?.once('closed',closeWithOwner);
  pin.on('closed',()=>{pins.delete(pin);try{owner?.removeListener('closed',closeWithOwner)}catch{}});
  pin.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  pin.webContents.on('will-navigate',event=>event.preventDefault());
  pin.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&input.key==='Escape'){event.preventDefault();pin.close()}});
  try{
   await pin.loadURL(pathToFileURL(filePath).href);
   // No Windows title bar: the picture drags the window and carries the same × as every KINAN window.
   // The button is the shell's icon button on the theme's surface, so it stays readable over any picture.
   await pin.webContents.insertCSS(lookCss(look)+'body{-webkit-app-region:drag}img{cursor:default!important}#kinanPinClose{-webkit-app-region:no-drag;position:fixed;top:6px;inset-inline-end:6px;background:var(--surface);border-color:var(--border);box-shadow:0 2px 8px rgb(0 0 0 / .25)}');
   const label=JSON.stringify(String(closeLabel()));
   await pin.webContents.executeJavaScript('(()=>{document.documentElement.dir='+JSON.stringify(look.dir==='ltr'?'ltr':'rtl')+';document.body.className='+JSON.stringify(lookBody(look))+';const b=document.createElement("button");b.id="kinanPinClose";b.className="ib tip-end tip-below";b.setAttribute("aria-label",'+label+');b.dataset.kTip='+label+';b.appendChild(document.importNode(new DOMParser().parseFromString('+JSON.stringify(icon('close').replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" '))+',"image/svg+xml").documentElement,true));b.onclick=()=>window.close();document.body.appendChild(b);return true})()');
  }catch{pin.destroy();return{ok:false,error:'failed'}}
  return{ok:true};
 });
 // name === null only asks whether this machine can read text, so the button is hidden where it cannot.
 handle('capture-ocr',async(p,name)=>{
  if(p?.private)return refused;
  if(name===null)return{ok:true,available:await ocr.available()};
  const filePath=await existing(name);if(!filePath)return{ok:false,error:'invalid'};
  const problem=await filePictureError(filePath,{maxBytes,limits});
  if(problem)return{ok:false,error:problem==='too-large'?'too-large':'invalid'};
  const result=await ocr.read(filePath);
  if(!result.ok)return result;
  let copied=false;try{await clipboard.writeText(result.text);copied=true}catch{}
  return{...result,copied};
 });
}
module.exports={registerCaptureExtras,addHistory,createOcr,mergeOcr,ocrLines,HISTORY_MAX,PIN_MAX,MAX_PICTURE_BYTES,OCR_PROBE,OCR_READ};
