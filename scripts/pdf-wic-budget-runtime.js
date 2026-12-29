'use strict';
// Use only the existing small scanned TIFF; a lowered fixture budget tests refusal without a large input.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {buildWicScript,powershellArgs,convert}=require('../electron/pdf/pdf-image-convert.js');
const {tiff}=require('./pdf-image-fixtures.js');
assert.equal(process.platform,'win32');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-wic-budget-'));
try{
 const input=path.join(root,'sample.tif'), dir=path.join(root,'out');
 fs.mkdirSync(dir);
 const original=Buffer.from(tiff,'base64');fs.writeFileSync(input,original);
 const run=budget=>{
  const script=buildWicScript({input,dir,...budget});
  return JSON.parse(execFileSync('powershell.exe',powershellArgs(script),{encoding:'utf8',windowsHide:true,timeout:25000}).trim());
 };
 assert.deepEqual(run({maxPixels:1}),{error:'too-big'});
 assert.deepEqual(fs.readdirSync(dir),[],'reject before writing any output frame');
 const result=run({});
 assert.equal(result.files?.length,2,JSON.stringify(result));
 (async()=>{
  const appResult=await convert(original,'sample.tif');
  assert.equal(appResult.ok,true);
  assert.equal(appResult.images.length,2);
  appResult.images.forEach((f,i)=>{
   const b=Buffer.from(f.bytes),c=fs.readFileSync(result.files[i]);
   assert.deepEqual(b,c);
   console.log('frame '+(i+1)+': '+b.readUInt32BE(16)+'x'+b.readUInt32BE(20));
  });
  console.log('PASS WIC budget: real two-frame TIFF and byte-identical route output, tiny budget rejected before encoding');
 })().catch(e=>{console.error(e);process.exitCode=1}).finally(clean);
}catch(e){clean();throw e}
function clean(){
 assert.equal(path.dirname(fs.realpathSync(root)).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());
 assert.match(path.basename(root),/^kinan-wic-budget-[a-z0-9]+$/i);
 fs.rmSync(root,{recursive:true,force:true});
}