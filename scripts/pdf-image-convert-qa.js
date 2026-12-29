'use strict';
// The PDF editor's picture formats (owner 2026-12-08 20:24), without Electron: the kind of each fixture, the
// PowerShell/WIC script that turns TIFF frames and HEIC into PNG on Windows (quoting, frames, budget, failure output),
// its powershell.exe arguments, the in-app message for each failure, and convert() with a fake backend.
const assert=require('node:assert/strict'),path=require('node:path');
const IMG=require('../electron/pdf/pdf-image-convert.js');
const FX=require('./pdf-image-fixtures.js');
const {pictureFits,pictureHeaderFits}=require('../electron/pdf/pdf-image-policy.js');
const still=require('node:fs').readFileSync(path.join(__dirname,'fixtures','media-panel','green.avif'));
const permit38400=size=>size.width*size.height<=38400,permit38399=size=>size.width*size.height<=38399;
assert.equal(pictureHeaderFits('avif',still,permit38400),true);
assert.equal(pictureHeaderFits('avif',new Uint8Array(still),permit38399),false);
assert.equal(pictureHeaderFits('avif',still,pictureFits),true);
assert.equal(pictureHeaderFits('avif',still.subarray(0,0),()=>assert.fail('unknown layouts are deferred')),true);
assert.equal(pictureHeaderFits('png',Buffer.alloc(0)),false);
const fixedSvg=Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12px\" height=\"7\"><rect width=\"12\" height=\"7\" fill=\"#f0c828\"/></svg>");
const permit=cap=>size=>size.width*size.height<=cap;
assert.equal(pictureHeaderFits('svg',fixedSvg,permit(84)),true);
assert.equal(pictureHeaderFits('svg',fixedSvg,permit(83)),false);
assert.equal(pictureHeaderFits('svg+xml',new Uint8Array(fixedSvg),permit(83)),false);
const relativeSvg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 12 7"/>');
assert.equal(pictureHeaderFits('svg',relativeSvg,()=>assert.fail('relative SVG must be deferred')),true);
const buf=k=>Buffer.from(FX[k],'base64');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
for(const k of ['avif','webp','gif','bmp','ico','tiff','svg','heic'])assert.equal(IMG.kindOf(buf(k)),k,'kind of the '+k+' fixture');
assert.equal(IMG.kindOf(Buffer.from([0x89,0x50,0x4e,0x47,13,10,26,8,0])),'png');assert.equal(IMG.kindOf(Buffer.from([0xff,0xd8,0xff,0xe0])),'jpeg');
assert.equal(IMG.kindOf(Buffer.from('<?xml version="1.0"?>\n<!-- x -->\n<svg viewBox="0 0 1 1"></svg>')),'svg');
assert.equal(IMG.kindOf(Buffer.from('hello')),'');
assert(IMG.needsMain('tiff')&&IMG.needsMain('heic')&&!IMG.needsMain('webp')&&!IMG.needsMain('svg'));
for(const e of ['tif','tiff','heic','heif','webp','gif','bmp','ico','avif','svg','png','jpg','jpeg'])assert(IMG.EXTENSIONS.includes(e),'the pickers list .'+e);
// the WIC script
const dir=path.resolve(path.sep,'tmp',"O'Brien scans"),input=path.join(dir,'input.tif');
const s=IMG.buildWicScript({input,dir,max:7});
assert(s.includes("$in='"+input.replace(/'/g,"''")+"'")&&s.includes("$dir='"+dir.replace(/'/g,"''")+"'"),'paths single-quoted, quotes doubled');
assert(/Add-Type -AssemblyName PresentationCore/.test(s)&&/BitmapDecoder\]::Create/.test(s)&&/PngBitmapEncoder/.test(s)&&/foreach\(\$f in \$d\.Frames\)/.test(s),'WIC decoder, a PNG per frame');
assert(/DelayCreation/.test(s)&&/OnDemand/.test(s),'decode is delayed until after the frame bounds are checked');
assert(/\$k -ge 7/.test(s),'frame cap');assert(/\{\"error\":\"decode\"\}/.test(s),'a decode failure is reported as JSON');
assert(/\$w -gt 16384/.test(s)&&/\$h -gt 16384/.test(s)&&/\(\$w\*\$h\) -gt 64000000/.test(s),'default frame dimensions budget');
const low=IMG.buildWicScript({input,dir,maxEdge:100,maxPixels:83});
assert(/\$w -gt 100/.test(low)&&/\(\$w\*\$h\) -gt 83/.test(low),'a lowered test budget is embedded in the WIC script');
assert(/\{\"error\":\"too-big\"\}/.test(low),'over-budget frames stop before PNG encoding');
for(const bad of [{input:'rel.tif',dir},{input,dir:'rel'},{input:input+'\n',dir}])assert.throws(()=>IMG.buildWicScript(bad),/bad-/);
const args=IMG.powershellArgs(s);
assert.deepEqual(args.slice(0,5),['-NoProfile','-NonInteractive','-Sta','-ExecutionPolicy','Bypass']);assert.equal(args[5],'-EncodedCommand');
assert.equal(Buffer.from(args[6],'base64').toString('utf16le'),s,'UTF-16LE base64 of the script');
assert(s.includes('::OnDemand')&&!s.includes('::OnLoad'),'keep the stream open and defer pixel caching');
assert(s.indexOf('PixelWidth')<s.indexOf('PngBitmapEncoder')&&s.includes('"too-big"'),'check all selected frames before PNG encoding');
assert.equal(IMG.failureKey('heic','too-big'),'pdfImageTooBig');
// failure messages
assert.equal(IMG.failureKey('heic','decode'),'pdfImageNeedsHeif');assert.equal(IMG.failureKey('tiff','decode'),'pdfImageFormatFailed');assert.equal(IMG.failureKey('heic','unsupported'),'pdfImageNeedsWindows');
assert.equal(IMG.failureKey('tiff','too-big'),'pdfImageTooBig');assert.equal(IMG.failureKey('heic','too-big'),'pdfImageTooBig');
const I18N=require('../ui/i18n.js');
for(const key of ['pdfImageNeedsHeif','pdfImageFormatFailed','pdfImageNeedsWindows']){
 assert(I18N.t('ar',key).includes('{format}'),'Arabic names the format as English does: '+key);assert(I18N.t('en',key).includes('{format}'),'English names the format: '+key)}
(async()=>{
 let backend=async(_b,kind,options)=>{
  if(kind!=='tiff')return {ok:false,error:'decode'};
  if(options?.edge&&options.edge<12)return {ok:true,images:[{bytes:new Uint8Array(header(12,7))}]};
  if(options?.maxFrameBytes&&options.maxFrameBytes<PNG.length)return {ok:true,images:[{bytes:new Uint8Array(PNG)}]};
  if(backend.mode==='small')return {ok:true,images:[{bytes:new Uint8Array(header(12,7))}]};
  if(backend.mode==='invalid')return {ok:true,images:[{bytes:new Uint8Array([1])}]};
  return {ok:true,images:[{bytes:new Uint8Array(PNG)},{bytes:new Uint8Array(PNG)}]};
 };
 IMG.setBackend({convert:backend});
 let r=await IMG.convert(new Uint8Array(buf('tiff')),'scan.tiff');assert.equal(r.ok,true);assert.deepEqual(r.images.map(x=>x.name),['scan-1.png','scan-2.png']);assert.equal(r.format,'TIFF');
 backend.mode='small';
 r=await IMG.convert(new Uint8Array(buf('tiff')),'scan.tiff',{edge:10,maxPixels:100});
 assert.deepEqual([r.ok,r.error,r.format,r.messageKey],[false,'too-big','TIFF','pdfImageTooBig'],'page-sized budget rejects a normal synthetic frame');
 r=await IMG.convert(new Uint8Array(buf('tiff')),'scan.tiff');assert.equal(r.ok,true,'the same frame fits the default budget');
 r=await IMG.convert(new Uint8Array(buf('tiff')),'scan.tiff',{maxFrameBytes:10});
 assert.deepEqual([r.ok,r.error,r.messageKey],[false,'too-big','pdfImageTooBig'],'oversized PNG frame is refused before it crosses IPC');
 backend.mode='invalid';r=await IMG.convert(new Uint8Array(buf('tiff')),'scan.tiff');
 assert.deepEqual([r.ok,r.error,r.messageKey],[false,'decode','pdfImageFormatFailed']);
 backend.mode='';
 r=await IMG.convert(new Uint8Array(buf('heic')),'photo.heic');assert.deepEqual([r.ok,r.format,r.messageKey],[false,'HEIC','pdfImageNeedsHeif']);
 r=await IMG.convert(new Uint8Array(buf('webp')),'a.webp');assert.equal(r.error,'not-needed','Chromium formats stay in the page');
 IMG.setBackend(null);
 if(process.platform!=='win32'){r=await IMG.convert(new Uint8Array(buf('tiff')),'x.tif');assert.deepEqual([r.ok,r.messageKey],[false,'pdfImageNeedsWindows'])}
 console.log('PASS pdf image formats: kinds of 8 fixtures, WIC script (quoting, frames, budget, decode failure), -Sta -EncodedCommand, messages naming the format, convert() with a fake backend and low budget');
})().catch(e=>{console.error(e);process.exit(1)});
