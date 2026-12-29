'use strict';
// Packaging check for on-device translation (npm run check:translate:package). Needs build/translation
// (node scripts/build-translation.js). It packs the app the way a release does, with electron-builder --dir for this
// platform (win-unpacked on Windows, linux-unpacked elsewhere) into a temporary folder whose name has a space, the
// way "C:\Program Files\KINAN Browser" does, and then checks the packed app itself:
//   - resources/translation holds the manifest, the three engine files and both model pairs, outside app.asar,
//     byte-identical to build/translation (every model file matches its SHA-256 in the manifest);
//   - the engine worker carries the build's file-URL patch;
//   - componentRoot() resolves resources/translation when the app is packaged;
//   - the packed component translates English -> Arabic and Arabic -> English from that folder.
// --static skips the electron-builder run and checks only the configuration.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const {createLocalTranslator,componentRoot,PATCH_MARK}=require('../electron/translation/local-translate.js');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const component=path.join(root,'build','translation');

// Configuration: the component is an extraResource (never inside app.asar) and every build path makes it first.
const extra=pkg.build.extraResources.find(r=>r.from==='build/translation');
assert.ok(extra&&extra.to==='translation'&&(extra.filter||[]).includes('**/*'),'build/translation -> resources/translation (all files)');
assert.ok(!pkg.build.files.some(f=>/^build\b/.test(f)),'models stay out of app.asar');
assert.match(pkg.scripts.predist,/build-translation\.js/,'npm run dist builds the component');
assert.match(pkg.scripts['dist:dir'],/build-translation\.js/,'npm run dist:dir builds the component');
assert.equal(componentRoot({app:{isPackaged:true}}),path.join(process.resourcesPath||'','translation'));
assert.equal(componentRoot({app:{isPackaged:false},appRoot:root}),component);
if(!fs.existsSync(path.join(component,'manifest.json')))throw Error('build/translation is missing: run node scripts/build-translation.js');
const manifest=JSON.parse(fs.readFileSync(path.join(component,'manifest.json'),'utf8'));
assert.equal(manifest.engine.patch,PATCH_MARK,'manifest records the worker patch');
assert.ok(fs.readFileSync(path.join(component,'engine','translator-worker.js'),'utf8').includes(PATCH_MARK),'build/translation worker is patched');
if(process.argv.includes('--static')){console.log('translation-package-qa: configuration ok (packing skipped)');process.exit(0)}

const out=fs.mkdtempSync(path.join(os.tmpdir(),'KINAN Browser pack-'));
const platform=process.platform==='win32'?'--win':process.platform==='darwin'?'--mac':'--linux';
(async()=>{
 try{
  execFileSync(process.execPath,[require.resolve('electron-builder/cli.js'),platform,'dir','--publish','never','-c.directories.output='+out],
   {cwd:root,stdio:['ignore','pipe','pipe'],timeout:600000,env:{...process.env,CSC_IDENTITY_AUTO_DISCOVERY:'false'}});
  const unpacked=fs.readdirSync(out).map(name=>path.join(out,name)).find(dir=>/-unpacked$|^mac/.test(path.basename(dir))&&fs.statSync(dir).isDirectory());
  assert.ok(unpacked,'electron-builder produced no unpacked app in '+out);
  const resources=process.platform==='darwin'?path.join(unpacked,fs.readdirSync(unpacked).find(n=>n.endsWith('.app')),'Contents','Resources'):path.join(unpacked,'resources');
  const packed=path.join(resources,'translation');
  assert.ok(fs.existsSync(path.join(resources,'app.asar')),'app.asar exists');
  for(const file of ['manifest.json','LICENSE-MPL-2.0.txt','NOTICE.txt',...Object.keys(manifest.engine.files).map(f=>path.join('engine',f))])
   assert.ok(fs.existsSync(path.join(packed,file)),'packed app is missing translation/'+file);
  for(const [name,hash] of Object.entries(manifest.engine.files))assert.equal(sha(path.join(packed,'engine',name)),hash,'engine/'+name+' differs from the manifest');
  for(const [pair,entry] of Object.entries(manifest.pairs))for(const part of Object.values(entry.files)){
   const file=path.join(packed,'models',pair,part.file);
   assert.ok(fs.existsSync(file),'packed app is missing models/'+pair+'/'+part.file);
   assert.equal(sha(file),part.sha256,'models/'+pair+'/'+part.file+' differs from the manifest');
  }
  assert.ok(fs.readFileSync(path.join(packed,'engine','translator-worker.js'),'utf8').includes(PATCH_MARK),'packed worker is patched');
  const asar=fs.readFileSync(path.join(resources,'app.asar'));
  assert.ok(!asar.includes(Buffer.from('model.enar.intgemm')),'models are not inside app.asar');
  // The packed component, in a folder whose name has a space, translates both ways.
  const translator=createLocalTranslator({root:packed,idleMs:60000});
  const [ar]=await translator.translate(['The library opens every morning at nine.'],'en','ar');
  assert.match(ar,/\p{Script=Arabic}/u,'packed English -> Arabic gave: '+ar);
  const [en]=await translator.translate(['تفتح المكتبة كل صباح في الساعة التاسعة.'],'ar','en');
  assert.match(en,/library/i,'packed Arabic -> English gave: '+en);
  translator.stop();
  console.log('translation-package-qa: ok ('+path.relative(out,packed)+' in a folder with a space: '+Object.keys(manifest.pairs).join(', ')+' translated)');
  fs.rmSync(out,{recursive:true,force:true});
 }catch(error){
  console.error('translation-package-qa FAILED: '+(error.stderr?String(error.stderr).slice(-2000):'')+(error.stack||error));
  process.exitCode=1;
 }
})();
