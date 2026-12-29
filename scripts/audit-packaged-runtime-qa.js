'use strict';
// Real ASAR with tracked catalog files; generated third-party inputs are stand-ins.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRequire}=require('node:module');
const {runtimeCatalog}=require('./sbom-runtime'),{stageSummaryWorker}=require('./build-summary');
const {verifyPackagedRuntime}=require('./verify-packaged-runtime');
const {verifyPackagedDependencies}=require('./verify-packaged-dependencies');
const asar=createRequire(require.resolve('app-builder-lib'))('@electron/asar');
const pkg=require('../package.json'),root=path.join(__dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-packed-runtime-'));
const project=path.join(temp,'source'),out=path.join(temp,'app'),tree=path.join(temp,'archive inputs');
const put=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes)};
(async()=>{
 const rows=runtimeCatalog(root,pkg).flatMap(c=>c.files).filter(f=>f.input);
 const prefix='resources/app.asar/';
 // The real electron-builder file matcher excludes Git metadata even inside assets.
 const attributes='assets/adblock/.gitattributes';
 assert(fs.statSync(path.join(root,attributes)).isFile(),'tracked source metadata exists');
 assert(!rows.some(row=>row.input===attributes),'builder-excluded Git metadata is not a runtime resource');
 assert(rows.some(row=>row.input==='assets/adblock/hosts.txt'),'ordinary adblock data is still verified');
 put(path.join(project,attributes),fs.readFileSync(path.join(root,attributes)));
 for(const {input,target,generated} of rows){
  const source=path.join(project,input);
  if(!generated){
   const bytes=fs.readFileSync(path.join(root,input));put(source,bytes);
   put(target.startsWith(prefix)?path.join(tree,target.slice(prefix.length)):path.join(out,target),bytes);
  }else if(!target.includes('summary-engine')){
   const bytes=Buffer.from('fixture for '+target);put(source,bytes);put(path.join(out,target),bytes);
  }
 }
 const summary='resources/summary-engine/summarizer-worker.js';
 const worker=stageSummaryWorker(project);
 put(path.join(out,summary),fs.readFileSync(worker));
 const archive=path.join(out,'resources','app.asar');
 await asar.createPackageWithOptions(tree,archive,{unpack:'**/jsQR.js'});
 assert.equal(asar.statFile(archive,path.normalize('vendor/qr/jsQR.js')).unpacked,true);
 assert.throws(()=>asar.statFile(archive,path.normalize(attributes),false),/not found in this archive/);
 assert.equal(await verifyPackagedRuntime(project,out,pkg),rows.length);
 const replaced=path.join(out,'resources','vpn','wg.exe'),original=fs.readFileSync(replaced);
 const corrupt=Buffer.from(original);corrupt[0]^=1;
 put(replaced,corrupt);
 await assert.rejects(verifyPackagedRuntime(project,out,pkg),/checksum mismatch: resources\/vpn\/wg\.exe/);
 fs.unlinkSync(replaced);
 await assert.rejects(verifyPackagedRuntime(project,out,pkg),/invalid runtime input: resources\/vpn\/wg\.exe/);
 put(replaced,original);
 const archivedSource=path.join(project,'vendor','qr','jsQR.js'),sourceBytes=fs.readFileSync(archivedSource);
 const changed=Buffer.from(sourceBytes);changed[0]^=1;put(archivedSource,changed);
 await assert.rejects(verifyPackagedRuntime(project,out,pkg),/checksum mismatch: resources\/app\.asar\/vendor\/qr\/jsQR\.js/);
 put(archivedSource,sourceBytes);
 put(worker,'stale worker');put(path.join(out,summary),'stale worker');
 await assert.rejects(verifyPackagedRuntime(project,out,pkg),/summary worker does not match/);
 const depTree=path.join(temp,'dep-inputs'),depArchive=path.join(temp,'dep-complete.asar');
 const addDep=(dir,body)=>put(path.join(depTree,dir,'package.json'),JSON.stringify(body));
 const fixturePkg={dependencies:{direct:'1',skipped:'1'},optionalDependencies:{skipped:'1'}};
 addDep('node_modules/direct',{name:'direct',dependencies:{nested:'1',hoisted:'1'}});
 addDep('node_modules/direct/node_modules/nested',{name:'nested',dependencies:{direct:'1'}});
 addDep('node_modules/hoisted',{name:'hoisted'});
 await asar.createPackage(depTree,depArchive);
 assert.equal(verifyPackagedDependencies(asar,depArchive,fixturePkg),3);
 fs.unlinkSync(path.join(depTree,'node_modules/hoisted/package.json'));
 const brokenArchive=path.join(temp,'dep-incomplete.asar');
 await asar.createPackage(depTree,brokenArchive);
 assert.throws(()=>verifyPackagedDependencies(asar,brokenArchive,fixturePkg),{message:'Missing packaged dependency hoisted required by node_modules/direct'});
 assert.equal(pkg.build.afterPack,'scripts/verify-packaged-runtime.js');
 assert.equal(pkg.build.afterSign,'scripts/vmp-sign.js');
 console.log('PASS packed Windows runtime gate: '+rows.length+' files; missing, changed and stale inputs rejected');
})().catch(error=>{console.error(error);process.exitCode=1})
 .finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
