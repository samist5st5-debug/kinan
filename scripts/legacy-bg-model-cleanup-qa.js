'use strict';
// The AI background removal in the KINAN Editor was removed (owner 2026-12-14). This check keeps it removed and checks
// the start-up clean-up of the model an earlier version downloaded (electron/legacy-bg-model-cleanup.js):
// - no engine, model manager, channel, preload bridge, build step, check or packaged runtime is left;
// - a normal start removes <userData>/editor-models/birefnet-lite and its «.part» leftover in the background, removes
//   editor-models when it is then empty, keeps anything else in it, and never throws (no folder, a failing disk).
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
for(const f of ['electron/bg-removal-engine.js','electron/bg-removal-ipc.js','electron/bg-removal-model.js','electron/bg-removal',
 'windows/bg-removal-LICENSE.txt','scripts/build-bg-removal.js','scripts/bg-removal-runtime.js','scripts/bg-removal-model-qa.js'])
 assert(!fs.existsSync(path.join(root,f)),f+' must stay removed');
const policy=read('electron/channel-policy.js'),preload=read('electron/preload.js'),contract=read('scripts/contracts/private-channels.json'),main=read('electron/main.js');
for(const ch of ['bg-removal-status','bg-removal-download','bg-removal-cancel','bg-removal-delete','bg-removal-run']){
 assert(!policy.includes("'"+ch+"'"),ch+': still in channel-policy.js');
 assert(!preload.includes("'"+ch+"'"),ch+': still in preload.js');
 assert(!contract.includes('"'+ch+'"'),ch+': still in private-channels.json');
}
assert(!/onBgRemovalProgress|bg-removal-progress/.test(preload),'preload must not listen for model progress');
assert(!/bg-removal-(engine|model|ipc)/.test(main),'main.js must not wire the removed engine');
assert(/legacy-bg-model-cleanup\.js'\)\.retire\(\{userData:app\.getPath\('userData'\)\}\)\.catch\(\(\)=>\{\}\)/.test(main),'a normal start removes the old model in the background');
assert(!JSON.stringify(JSON.parse(read('package.json'))).includes('bg-removal'),'package.json must not build, check or ship the removed runtime');
const editor=read('ui/editor.js'),html=read('ui/index.html');
assert(!/bgRemoval|bgmask|captureEditorBgMethod/.test(editor)&&!/captureEditorBgMethod|captureEditorBgSmartHint/.test(html),'the picture editor must not offer the AI method');

const {retire}=require('../electron/legacy-bg-model-cleanup.js');
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-bgmodel-'));
 const make=(...parts)=>{const f=path.join(tmp,...parts);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'x')};
 try{
  // 1. model and .part only: both go, and the empty editor-models goes with them.
  const u1=path.join(tmp,'u1');make('u1','editor-models','birefnet-lite','model.onnx');make('u1','editor-models','birefnet-lite','model.json');make('u1','editor-models','birefnet-lite.part','model.onnx');
  make('u1','kinan-store.json');
  let r=await retire({userData:u1});
  assert.equal(r.folder,'removed');assert(!fs.existsSync(path.join(u1,'editor-models')),'editor-models must go when empty');
  assert(fs.existsSync(path.join(u1,'kinan-store.json')),'nothing outside editor-models is touched');
  // 2. something else in editor-models: kept, with the folder.
  const u2=path.join(tmp,'u2');make('u2','editor-models','birefnet-lite','model.onnx');make('u2','editor-models','other','keep.bin');
  r=await retire({userData:u2});
  assert.equal(r.folder,'kept');assert(!fs.existsSync(path.join(u2,'editor-models','birefnet-lite')),'the model must go');
  assert(fs.existsSync(path.join(u2,'editor-models','other','keep.bin')),'other files in editor-models are kept');
  // 3. nothing there, no userData, and a disk that fails: never throws.
  r=await retire({userData:path.join(tmp,'u3')});assert.equal(r.ok,true);
  r=await retire({});assert.equal(r.skipped,true);
  const broken={promises:{rm:()=>Promise.reject(Error('EBUSY')),readdir:()=>Promise.reject(Error('EACCES')),rmdir:()=>Promise.reject(Error('x'))}};
  r=await retire({userData:path.join(tmp,'u4'),fsModule:broken});assert.equal(r.ok,true);
  const throwing={get promises(){throw Error('boom')}};
  r=await retire({userData:path.join(tmp,'u5'),fsModule:throwing});assert.equal(r.ok,false);
  console.log('PASS legacy-bg-model-cleanup: the AI background removal stays removed; its old model is cleaned up silently (5 cases)');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(error=>{console.error('FAIL legacy-bg-model-cleanup: '+error.message);process.exit(1)});
