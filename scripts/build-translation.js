'use strict';
// Build-time only: on-device page translation (Arabic <-> English).
// Engine: bergamot-translator WebAssembly build (MPL-2.0), from the npm registry, pinned by its sha512 integrity.
// Models: Mozilla's Firefox Translations models (MPL-2.0), the "Release" base-memory pair, pinned by SHA-256.
// Output: build/translation (packaged as resources/translation by extraResources). Files stay gzipped; the
// app gunzips a model only when the user translates. A cache in build/translation-cache avoids downloading twice.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const root=path.join(__dirname,'..'),cache=path.join(root,'build/translation-cache');

const ENGINE={name:'@mkljczk/bergamot-translator',version:'0.4.16',
 tarball:'https://registry.npmjs.org/@mkljczk/bergamot-translator/-/bergamot-translator-0.4.16.tgz',
 integrity:'sha512-yjDqFyoqpTmHMUWyIQUtFBv3Brmku7XU1HUrJHmuvKOoty4+WgUuAcXCvGIklU1dyrPG3R9C2CQoN3+AE95KqQ==',
 source:'https://codeberg.org/mkljczk/bergamot-translator',
 files:['worker/translator-worker.js','worker/bergamot-translator-worker.js','worker/bergamot-translator-worker.wasm']};

const MODEL_BASE='https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/';
const MODELS={
 'ar-en':{dir:'ar-en/retrain_base-memory_X9fDxFreTOCslPKzb1CXTg/exported/',key:'aren',
  sha256:{model:'31e032a402a8463a1e19c8e355529f73c0732926b22b1eadc8bade39ecc23a80',
   lex:'59335a02934f19f5e9bf171de9db8b73b5e95a69dce03a7d2fe6e9e43e3f849e',
   vocab:'c379c52857c2f0886ae52a255ac770e5992524782ee20bb0966deca079e9595f'},
  modelSha256:'7b7af0282dc5f4d8805b9a298c2fa828967e3f09ca10f1942ebeea0b2cfc12fa'},
 'en-ar':{dir:'en-ar/retrain_base-memory_G3CmhwG_TZext3cys-udHg/exported/',key:'enar',
  sha256:{model:'88e85e33403cda6b1a529f32dc30c0977a4234285d6f8340e0d630da21b176e5',
   lex:'b7466406d7f5e0c493bc65dc7de221aa3e6cd7f95c6fc7dd1e73759520c937ac',
   vocab:'3a4b9e81c0f73ef8ed02c254b3ae99d64f8265afa54a6b838a0870bb4f9d0369'},
  modelSha256:'ae659d7045fc2e5d6ba50583586a5d94ee4358d92c019847e37b57a0e627faa8'}};
// The engine's Node shim builds file paths from URLs by hand: readFile(url.pathname) and new URL(`file://${__filename}`).
// On Windows that gives /C:/Program%20Files/KINAN%20Browser/... (a leading slash before the drive letter, and the
// space left percent-encoded), so the WebAssembly file is never found once KINAN is installed in a folder with a
// space, which "KINAN Browser" always is. Both lines are replaced with Node's own conversions. The build fails if
// either line is not found exactly once (a new engine version must be looked at, never shipped half-patched).
const PATCH_MARK='KINAN-PATCH file-url';
const WORKER_PATCHES=[
 ['const buffer = await readFile(url.pathname);',
  "const buffer = await readFile(require(/* webpackIgnore: true */ 'node:url').fileURLToPath(url)); // "+PATCH_MARK],
 ['return new URL(`file://${__filename}`);',
  "return require(/* webpackIgnore: true */ 'node:url').pathToFileURL(__filename); // "+PATCH_MARK]];
function patchWorker(source){
 let text=String(source);
 for(const [from,to] of WORKER_PATCHES){
  const count=text.split(from).length-1;
  if(count!==1)throw Error('translator-worker.js patch did not apply ('+count+' matches for: '+from+')');
  text=text.replace(from,()=>to);
 }
 if(text.split(PATCH_MARK).length-1!==WORKER_PATCHES.length)throw Error('translator-worker.js patch did not apply');
 return Buffer.from(text,'utf8');
}
const fileName=(part,key)=>part==='model'?'model.'+key+'.intgemm.alphas.bin.gz':part==='lex'?'lex.50.50.'+key+'.s2t.bin.gz':'vocab.'+key+'.spm.gz';

const sha=(algorithm,data,encoding='hex')=>crypto.createHash(algorithm).update(data).digest(encoding);
async function download(url,max){
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(180000)});
 if(!response.ok)throw Error('Download HTTP '+response.status+' '+url);
 const chunks=[];let bytes=0;
 for await(const chunk of response.body){bytes+=chunk.length;if(bytes>max)throw Error('Download exceeds bound: '+url);chunks.push(chunk)}
 return Buffer.concat(chunks);
}
async function cached(name,url,check,max){
 const file=path.join(cache,name);
 if(fs.existsSync(file)){const data=fs.readFileSync(file);if(check(data))return data;fs.rmSync(file)}
 const data=await download(url,max);
 if(!check(data))throw Error('Checksum mismatch: '+url);
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',data);fs.renameSync(file+'.tmp',file);
 return data;
}
function untar(gz,wanted){
 const tar=zlib.gunzipSync(gz),found={};
 for(let offset=0;offset+512<=tar.length;){
  const header=tar.subarray(offset,offset+512);if(header.every(b=>b===0))break;
  const entry=header.subarray(0,100).toString('utf8').replace(/\0.*$/s,'');
  const size=parseInt(header.subarray(124,136).toString('utf8').replace(/\0.*$/s,'').trim()||'0',8);
  const relative=entry.replace(/^package\//,'');
  if(wanted.includes(relative))found[relative]=Buffer.from(tar.subarray(offset+512,offset+512+size));
  offset+=512+Math.ceil(size/512)*512;
 }
 for(const name of wanted)if(!found[name])throw Error('Engine package is missing '+name);
 return found;
}

// Downloads and verification finish in a private candidate directory before any previous output is moved.
async function stageTranslation(project,populate,io=fs){
 const build=path.join(project,'build'),output=path.join(build,'translation');
 io.mkdirSync(build,{recursive:true});
 if(!io.lstatSync(build).isDirectory())throw Error('Translation build root is not a directory');
 const checkOutput=()=>{
  const old=io.lstatSync(output,{throwIfNoEntry:false});
  if(old&&!old.isDirectory())throw Error('Translation output is not a directory');
  return !!old;
 };
 checkOutput();
 const workspace=io.mkdtempSync(path.join(build,'.translation-stage-'));
 const candidate=path.join(workspace,'candidate'),previous=path.join(workspace,'previous');
 let keepPrevious=false;
 try{
  io.mkdirSync(candidate);
  await populate(candidate);
  if(checkOutput()){io.renameSync(output,previous);keepPrevious=true}
  try{io.renameSync(candidate,output)}
  catch(error){
   if(keepPrevious){
    try{io.renameSync(previous,output);keepPrevious=false}
    catch(restore){throw new AggregateError([error,restore],'Translation promotion failed; previous output kept at '+previous)}
   }
   throw error;
  }
  keepPrevious=false;
  return output;
 }finally{
  if(!keepPrevious)io.rmSync(workspace,{recursive:true,force:true});
 }
}
async function writeComponent(output){
 fs.mkdirSync(path.join(output,'engine'),{recursive:true});
 const [algorithm,expected]=ENGINE.integrity.split('-');
 const tgz=await cached('engine-'+ENGINE.version+'.tgz',ENGINE.tarball,data=>sha(algorithm,data,'base64')===expected,20*1024*1024);
 const engine=untar(tgz,ENGINE.files);
 engine['worker/translator-worker.js']=patchWorker(engine['worker/translator-worker.js']);
 for(const [name,data] of Object.entries(engine))fs.writeFileSync(path.join(output,'engine',path.basename(name)),data);
 const manifest={engine:{name:ENGINE.name,version:ENGINE.version,patch:PATCH_MARK,files:{}},pairs:{}};
 for(const [name,data] of Object.entries(engine))manifest.engine.files[path.basename(name)]=sha('sha256',data);
 for(const [pair,model] of Object.entries(MODELS)){
  fs.mkdirSync(path.join(output,'models',pair),{recursive:true});
  const files={};
  for(const part of ['model','lex','vocab']){
   const name=fileName(part,model.key);
   const data=await cached(path.join(pair,name),MODEL_BASE+model.dir+name,d=>sha('sha256',d)===model.sha256[part],80*1024*1024);
   if(part==='model'&&sha('sha256',zlib.gunzipSync(data))!==model.modelSha256)throw Error('Unpacked model checksum mismatch: '+pair);
   fs.writeFileSync(path.join(output,'models',pair,name),data);
   files[part]={file:name,sha256:model.sha256[part]};
  }
  manifest.pairs[pair]={from:pair.slice(0,2),to:pair.slice(3),files};
 }
 fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,1)+'\n');
 fs.copyFileSync(path.join(root,'windows/translation-LICENSE.txt'),path.join(output,'LICENSE-MPL-2.0.txt'));
 fs.writeFileSync(path.join(output,'NOTICE.txt'),[
  'KINAN on-device translation',
  '',
  'Translation engine: '+ENGINE.name+' '+ENGINE.version+' (bergamot-translator, WebAssembly build).',
  'License: Mozilla Public License 2.0 (LICENSE-MPL-2.0.txt). Source: '+ENGINE.source,
  'Upstream project: https://github.com/browsermt/bergamot-translator',
  '',
  'Translation models: Firefox Translations models by Mozilla, Arabic->English and English->Arabic.',
  'License: Mozilla Public License 2.0 (LICENSE-MPL-2.0.txt).',
  'Source and training pipeline: https://github.com/mozilla/translations',
  'Model files (unmodified): '+MODEL_BASE+'{'+Object.values(MODELS).map(m=>m.dir).join(', ')+'}',
  ''].join('\r\n'));
}
async function main(){
 const output=await stageTranslation(root,writeComponent);
 let total=0;const walk=dir=>{for(const d of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())walk(p);else total+=fs.statSync(p).size}};walk(output);
 console.log('Translation component ready: '+(total/1048576).toFixed(1)+' MB in build/translation');
}
if(require.main===module)main().catch(error=>{console.error(error.message||error);process.exit(1)});
module.exports={ENGINE,MODELS,fileName,patchWorker,PATCH_MARK,WORKER_PATCHES,stageTranslation};
