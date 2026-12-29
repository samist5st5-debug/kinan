'use strict';
// Compare catalogued inputs with the unpacked package before signing and installer creation.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');
const {runtimeCatalog}=require('./sbom-runtime');
const {verifyPackagedDependencies}=require('./verify-packaged-dependencies');
const asar=createRequire(require.resolve('app-builder-lib'))('@electron/asar');
const prefix='resources/app.asar/';
const maxAsarEntry=32*1024*1024;
async function fileDigest(file){
 const hash=crypto.createHash('sha256');
 for await(const chunk of fs.createReadStream(file))hash.update(chunk);
 return hash.digest('hex');
}
function fileStat(file,label){
 const stat=fs.lstatSync(file,{throwIfNoEntry:false});
 if(!stat?.isFile()||!stat.size)throw Error('Missing or invalid runtime input: '+label);
 return stat;
}
async function verifyPackagedRuntime(root,appOutDir,pkg){
 const archive=path.join(appOutDir,'resources','app.asar');
 fileStat(archive,'resources/app.asar');
 const checked=new Map();
 for(const {input,target} of runtimeCatalog(root,pkg).flatMap(item=>item.files)){
  if(!input)continue; // Electron distribution has no corresponding versioned input file.
  if(checked.has(target))throw Error('Duplicate runtime target: '+target);
  const source=path.join(root,input),sourceStat=fileStat(source,input);
  let actual;
  if(target.startsWith(prefix)){
   const member=path.normalize(target.slice(prefix.length)),entry=asar.statFile(archive,member,false);
   if(!entry||entry.link||entry.files||entry.size!==sourceStat.size||(!entry.unpacked&&entry.size>maxAsarEntry)){
    throw Error('Unexpected packaged archive member: '+target);
   }
   if(entry.unpacked){
    const unpacked=path.join(archive+'.unpacked',member);
    if(fileStat(unpacked,target).size!==sourceStat.size)throw Error('Packaged runtime size mismatch: '+target);
    actual=await fileDigest(unpacked);
   }else actual=crypto.createHash('sha256').update(asar.extractFile(archive,member,false)).digest('hex');
  }else{
   const destination=path.join(appOutDir,target);
   if(fileStat(destination,target).size!==sourceStat.size)throw Error('Packaged runtime size mismatch: '+target);
   actual=await fileDigest(destination);
  }
  if(actual!==await fileDigest(source))throw Error('Packaged runtime checksum mismatch: '+target);
  checked.set(target,actual);
 }
 const worker=checked.get('resources/summary-engine/summarizer-worker.js');
 if(!worker||worker!==checked.get(prefix+'electron/summary-engine/summarizer-worker.js')){
  throw Error('Packaged summary worker does not match its versioned source');
 }
 return checked.size;
}
exports.verifyPackagedRuntime=verifyPackagedRuntime;
exports.default=async context=>{
 if(context.electronPlatformName!=='win32')return;
 const root=path.join(__dirname,'..');
 const pkg=require('../package.json');
 const count=await verifyPackagedRuntime(root,context.appOutDir,pkg);
 require('./build-wireproxy-memory').verifyMemoryWireproxy(path.join(context.appOutDir,'resources','vpn','wireproxy.exe'));
 const deps=verifyPackagedDependencies(asar,path.join(context.appOutDir,'resources','app.asar'),pkg);
 console.log('[runtime] verified '+deps+' production dependency manifests inside the ASAR');
 console.log('[runtime] verified '+count+' unpacked Windows package resources against their inputs');
};
