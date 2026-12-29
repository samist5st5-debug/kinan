'use strict';
// Node check for on-device translation: direction detection (pages and selections), the engine's worker protocol
// with a fake worker, the selection translator, and the build wiring (pins, packaging, licence). The real engine runs in
// scripts/translation-runtime.js (npm run check:translate).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto'),os=require('node:os');
const {EventEmitter}=require('node:events');
const {detectDirection,detectTextDirection,createLocalTranslator,BATCH,FIRST_BATCH}=require('../electron/translation/local-translate.js');
const {createPageTranslation,isolateRuns}=require('../electron/translation/page-translation.js');
const BUILD=require('./build-translation.js');
const root=path.join(__dirname,'..'),pkg=require('../package.json');

// Direction
assert.deepEqual(detectDirection({lang:'ar',sample:'تفتح المكتبة كل صباح في الساعة التاسعة وتغلق في المساء'}),{from:'ar',to:'en'});
assert.deepEqual(detectDirection({lang:'',sample:'The library opens every morning at nine and closes in the evening for the day.'}),{from:'en',to:'ar'});
assert.deepEqual(detectDirection({lang:'en-US',sample:'Sign in to continue to your account settings page now'}),{from:'en',to:'ar'});
assert.equal(detectDirection({lang:'fr',sample:'La bibliothèque ouvre chaque matin à neuf heures et ferme le soir.'}),null);
assert.equal(detectDirection({lang:'',sample:'La bibliothèque ouvre chaque matin à neuf heures et ferme le soir, sauf le dimanche.'}),null);
assert.equal(detectDirection({lang:'en',sample:'Hi'}),null,'too little text is not guessed');
assert.deepEqual(detectDirection({lang:'en',sample:'مرحبا بكم في الموقع الرسمي للمكتبة العامة في المدينة'}),{from:'ar',to:'en'},'Arabic text wins over a wrong lang attribute');

// Bidi isolates: a run in the other script is wrapped in FSI/PDI, trailing punctuation stays outside, plain text untouched
assert.equal(isolateRuns('kingdom العربية السعودية','ar'),'\u2068kingdom\u2069 العربية السعودية');
assert.equal(isolateRuns('هو بلد في West Asia.','ar'),'هو بلد في \u2068West Asia\u2069.');
assert.equal(isolateRuns('830,000 sq ميل','ar'),'830,000 \u2068sq\u2069 ميل','numbers stay outside');
assert.equal(isolateRuns('Hello world','ar'),'Hello world','no Arabic in the output: nothing to isolate');
assert.equal(isolateRuns('The city of جدة is big','en'),'The city of \u2068جدة\u2069 is big');
assert.equal(isolateRuns('السعودية','en'),'السعودية');

// Selection direction: short selections are not guessed by the page test
assert.deepEqual(detectTextDirection('مرحبا'),{from:'ar',to:'en'});
assert.deepEqual(detectTextDirection('Hello world'),{from:'en',to:'ar'});
assert.equal(detectTextDirection('La bibliothèque ouvre chaque matin à neuf heures et ferme le soir.'),null,'a long French selection is not English');
assert.equal(detectTextDirection('Привет мир'),null,'Cyrillic is not supported');
assert.equal(detectTextDirection('12 345 ...'),null,'no letters, nothing to translate');

// Selection translator: lines kept; another language is 'unsupported' (the menu then opens Google); failures reported
{
 const seen=[];
 const fake={available:(f,t)=>f+'-'+t!=='xx-yy',translate:async(texts,from,to)=>{seen.push([texts,from,to]);return texts.map(t=>'['+to+']'+t)}};
 const none=()=>{throw Error('no Google for a selection here')};
 const control=createPageTranslation({translator:fake,fallbackUrl:none,openTab:none,safeWebURL:()=>true});
 (async()=>{
  assert.deepEqual(await control.translateText('Good morning\n\nSee you'),{status:'translated',from:'en',to:'ar',text:'[ar]Good morning\n\n[ar]See you'});
  assert.deepEqual(seen[0],[['Good morning','See you'],'en','ar'],'empty lines are not sent to the engine');
  assert.deepEqual(await control.translateText('صباح الخير'),{status:'translated',from:'ar',to:'en',text:'[en]صباح الخير'});
  assert.deepEqual(await control.translateText('Привет мир'),{status:'unsupported'});
  const broken=createPageTranslation({translator:{available:()=>true,translate:async()=>{throw Error('engine')}},fallbackUrl:none,openTab:none,safeWebURL:()=>true});
  assert.deepEqual(await broken.translateText('Hello'),{status:'failed'});
  const missing=createPageTranslation({translator:{available:()=>false},fallbackUrl:none,openTab:none,safeWebURL:()=>true});
  assert.deepEqual(await missing.translateText('Hello'),{status:'failed'},'Arabic/English without the component: failed, never Google');
  const isolated=(lang,sample)=>({isDestroyed:()=>false,getURL:()=>'https://example.org/',executeJavaScriptInIsolatedWorld:async(_w,[{code}])=>code.includes('innerText')?{lang,sample}:true,on(){},once(){}});
  const opened=[],page=createPageTranslation({translator:{available:()=>false},fallbackUrl:(url,lang)=>'G:'+lang+':'+url,openTab:(p,url)=>opened.push([p,url]),safeWebURL:url=>/^https?:/.test(url)});
  assert.equal(await page.toggle('P',{view:{webContents:isolated('fr','La bibliothèque ouvre chaque matin à neuf heures et ferme le soir.')},url:'https://example.org/fr'},'en'),'fallback');
  assert.deepEqual(opened,[['P','G:en:https://example.org/fr']],'another language opens Google with the page address and the interface language');
  assert.equal(await page.toggle('P',{view:{webContents:isolated('en','The library opens every morning at nine and closes in the evening for the day.')},url:'https://example.org/en'},'ar'),'failed','English without the component: failed, never Google');
  assert.equal(opened.length,1);
  assert.equal(await page.toggle('P',{view:{webContents:{isDestroyed:()=>false,getURL:()=>'kinan://home'}}},'ar'),false,'not a web page');
  // With an offer handler (main.js), a local failure is never silent: the user is asked about Google Translate, and
  // nothing is opened or sent until they choose it.
  const offers=[],offering=createPageTranslation({translator:{available:()=>false},fallbackUrl:(url,lang)=>'G:'+lang+':'+url,openTab:(p,url)=>opened.push([p,url]),safeWebURL:url=>/^https?:/.test(url),offerFallback:(p,info)=>offers.push([p,info])});
  assert.equal(await offering.toggle('P',{view:{webContents:isolated('en','The library opens every morning at nine and closes in the evening for the day.')},url:'https://example.org/en'},'ar'),'offered');
  assert.deepEqual(offers,[['P',{address:'https://example.org/en',lang:'ar'}]]);assert.equal(opened.length,1,'the offer opens nothing by itself');
  const crashing=createPageTranslation({translator:{available:()=>true,translate:async()=>{throw Error('engine')}},fallbackUrl:(url,lang)=>'G:'+lang+':'+url,openTab:()=>{},safeWebURL:url=>/^https?:/.test(url),offerFallback:(p,info)=>offers.push([p,info])});
  const collecting=(lang,sample)=>({...isolated(lang,sample),executeJavaScriptInIsolatedWorld:async(_w,[{code}])=>code.includes('innerText')?{lang,sample}:code.includes('.take(')?{items:[{i:0,t:sample}],left:0}:true});
  assert.equal(await crashing.toggle('P',{view:{webContents:collecting('ar','تفتح المكتبة كل صباح في الساعة التاسعة وتغلق في المساء من كل يوم.')},url:'https://example.org/ar'},'ar'),'offered','an engine error offers Google too');
 })().catch(error=>{console.error(error);process.exit(1)});
}

// Engine protocol with a fake worker and a fake component
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tr-qa-'));
fs.mkdirSync(path.join(dir,'engine'));fs.writeFileSync(path.join(dir,'engine','translator-worker.js'),'');
{// An engine worker without the build's path patch is never used: it cannot find its .wasm under "KINAN Browser".
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({pairs:{'en-ar':{from:'en',to:'ar',files:{}}}}));
 assert.equal(createLocalTranslator({root:dir}).available('en','ar'),false,'unpatched worker is not available');
 fs.writeFileSync(path.join(dir,'engine','translator-worker.js'),'// '+require('../electron/translation/local-translate.js').PATCH_MARK);}
fs.mkdirSync(path.join(dir,'models','en-ar'),{recursive:true});
const files={};
for(const part of ['model','lex','vocab']){const name=part+'.gz',data=zlib.gzipSync(Buffer.from(part));fs.writeFileSync(path.join(dir,'models','en-ar',name),data);files[part]={file:name,sha256:crypto.createHash('sha256').update(data).digest('hex')}}
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({pairs:{'en-ar':{from:'en',to:'ar',files}}}));
const calls=[];let made=0;
class FakeWorker extends EventEmitter{
 constructor(file){super();made++;assert.equal(file,path.join(dir,'engine','translator-worker.js'))}
 postMessage({id,name,args}){calls.push(name);let result=true;
  if(name==='loadTranslationModel')assert.equal(Buffer.from(args[1].model).toString(),'model');
  if(name==='translate')result=args[0].texts.map(t=>({target:{text:'ع:'+t.text}}));
  setImmediate(()=>this.emit('message',{id,result}))}
 terminate(){this.emit('exit')}
}
(async()=>{
 class ExitWorker extends FakeWorker{postMessage(){setImmediate(()=>this.emit('exit',1))}}
 const interrupted=createLocalTranslator({root:dir,WorkerClass:ExitWorker});
 await assert.rejects(interrupted.translate(['x'],'en','ar'),/worker exited/);
 assert.equal(interrupted.running(),false);
 assert.equal(interrupted.pressureTimerActive(),false);
 made=0;
 const tr=createLocalTranslator({root:dir,WorkerClass:FakeWorker,idleMs:50});
 assert.equal(tr.available('en','ar'),true);assert.equal(tr.available('ar','en'),false);
 const texts=Array.from({length:FIRST_BATCH*7+BATCH+5},(_,i)=>'t'+i),batches=[];
 const out=await tr.translate(texts,'en','ar',(start,res)=>batches.push([start,res.length]));
 assert.equal(out.length,texts.length);assert.equal(out[texts.length-1],'ع:t'+(texts.length-1));
 const expected=[];for(let i=0,size=FIRST_BATCH;i<texts.length;i+=size,size=Math.min(BATCH,size*2))expected.push([i,Math.min(size,texts.length-i)]);
 assert.deepEqual(batches,expected,'progress arrives batch by batch, small first, doubling up to BATCH');
 assert.equal(expected[0][1],FIRST_BATCH);assert.ok(expected.some(b=>b[1]===BATCH));
 assert.deepEqual(calls.slice(0,2),['initialize','loadTranslationModel']);
 await tr.translate(['x'],'en','ar');
 assert.equal(calls.filter(c=>c==='loadTranslationModel').length,1,'model loads once');
 await new Promise(r=>setTimeout(r,120));
 await tr.translate(['y'],'en','ar');
 assert.equal(made,2,'idle worker stops and starts again on demand');
 await assert.rejects(tr.translate(['z'],'ar','en'),/no model/);
 // A phrase seen before (menus, repeated buttons) goes to the engine once; the answers keep their places.
 {const sent=[];const post=FakeWorker.prototype.postMessage;FakeWorker.prototype.postMessage=function(m){if(m.name==='translate')sent.push(...m.args[0].texts.map(t=>t.text));return post.call(this,m)};
  assert.deepEqual(await tr.translate(['Add','Buy','Add','Add'],'en','ar'),['ع:Add','ع:Buy','ع:Add','ع:Add']);
  assert.deepEqual(await tr.translate(['Buy','New',{text:'Add',html:true}],'en','ar'),['ع:Buy','ع:New','ع:Add']);
  assert.deepEqual(sent,['Add','Buy','New','Add'],'repeats come from memory; the same words as HTML are another text');
  FakeWorker.prototype.postMessage=post}
 // Two jobs at once run on two engine workers (twice the lines a second); one job alone never starts the second.
 {const before=made,two=createLocalTranslator({root:dir,WorkerClass:FakeWorker,idleMs:50,lanes:2,freeMemory:()=>6e9});
  await two.translate(['a1'],'en','ar');await two.translate(['a2'],'en','ar');assert.equal(made,before+1);assert.equal(two.lanes,2);
  await Promise.all([two.translate(['b1'],'en','ar'),two.translate(['b2'],'en','ar')]);assert.equal(made,before+2,'the second job has its own worker');
  two.stop();
  const one=createLocalTranslator({root:dir,WorkerClass:FakeWorker,idleMs:50,lanes:1});const at=made;
  await Promise.all([one.translate(['c1'],'en','ar'),one.translate(['c2'],'en','ar')]);assert.equal(made,at+1,'a small machine keeps one');one.stop();
  const low=createLocalTranslator({root:dir,WorkerClass:FakeWorker,lanes:2,freeMemory:()=>2e9}),start=made;
  await Promise.all([low.translate(['d1'],'en','ar'),low.translate(['d2'],'en','ar')]);
  assert.equal(low.lanes,1);assert.equal(made,start+1,'low free memory limits a two-worker pool');low.stop()}
 fs.writeFileSync(path.join(dir,'models','en-ar','lex.gz'),zlib.gzipSync(Buffer.from('changed')));
 tr.stop();await assert.rejects(tr.translate(['w'],'en','ar'),/damaged/,'a changed model file is refused');
 fs.rmSync(dir,{recursive:true,force:true});

 // Build-time patch of the engine worker: both lines replaced with Node's URL<->path conversions; a missing line fails.
 {const sample='async fetch(url){const buffer = await readFile(url.pathname);}\nget location(){return new URL(`file://${__filename}`);}';
  const patched=BUILD.patchWorker(sample).toString();
  assert.match(patched,/fileURLToPath\(url\)/);assert.match(patched,/pathToFileURL\(__filename\)/);
  assert.doesNotMatch(patched,/url\.pathname|file:\/\/\$\{__filename\}/);
  assert.throws(()=>BUILD.patchWorker('get location(){return new URL(`file://${__filename}`);}'),/patch did not apply/,'a worker that no longer matches fails the build');
  assert.throws(()=>BUILD.patchWorker(sample+sample),/patch did not apply/,'two matches fail the build');}
 // Translation staging is replacement of this generated output only; no real download/build is run.
 {const project=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-translation-stage-')),root=path.join(project,'build');
  const output=path.join(root,'translation'),marker='previous.json',file=path.join(output,marker);
  fs.mkdirSync(output,{recursive:true});fs.writeFileSync(file,'known existing output');
  const keep=path.join(root,'unrelated');fs.writeFileSync(keep,'leave this alone');
  const complete=async candidate=>{
   assert.equal(fs.readFileSync(file,'utf8'),'known existing output');
   fs.writeFileSync(path.join(candidate,'manifest.json'),'fixture candidate');
  };
  try{
   await assert.rejects(BUILD.stageTranslation(project,async candidate=>{
    await complete(candidate);throw Error('fixture verification failed');
   }),/fixture verification failed/);
   assert.equal(fs.readFileSync(file,'utf8'),'known existing output');
   const io={...fs,renameSync(from,to){
    if(path.basename(from)==='candidate')throw Error('fixture promote failed');
    fs.renameSync(from,to);
   }};
   await assert.rejects(BUILD.stageTranslation(project,complete,io),/fixture promote failed/);
   assert.deepEqual(fs.readdirSync(root).sort(),['translation','unrelated'],'no discarded candidates or backups remain');
   assert.equal(fs.readFileSync(file,'utf8'),'known existing output');
   assert.equal(await BUILD.stageTranslation(project,complete),output);
   assert.equal(fs.readFileSync(path.join(output,'manifest.json'),'utf8'),'fixture candidate');
   assert.equal(fs.existsSync(file),false,'superseded generated files are not shipped');
   assert.equal(fs.readFileSync(keep,'utf8'),'leave this alone');
  }finally{fs.rmSync(project,{recursive:true,force:true})}}
 // Build wiring
 assert.match(pkg.scripts.predist,/build-vpn\.js && node scripts\/build-translation\.js/);
 assert.match(pkg.scripts['dist:dir'],/build-translation\.js/);
 assert.ok(pkg.build.extraResources.some(r=>r.from==='build/translation'&&r.to==='translation'),'translation component is packaged');
 assert.ok(!pkg.build.files.some(f=>f.startsWith('build/')),'models stay out of app.asar');
 assert.match(BUILD.ENGINE.integrity,/^sha512-/);
 for(const m of Object.values(BUILD.MODELS)){for(const v of [...Object.values(m.sha256),m.modelSha256])assert.match(v,/^[0-9a-f]{64}$/)}
 assert.match(fs.readFileSync(path.join(root,'windows','translation-LICENSE.txt'),'utf8'),/^Mozilla Public License Version 2\.0/);
 const page=fs.readFileSync(path.join(root,'electron','translation','page-translation.js'),'utf8');
 assert.match(page,/WORLD=1997/);assert.match(page,/e!==document\.body&&e!==document\.documentElement/,'never <html>/<body>');assert.match(page,/S\.attrs\.set\(b,\{dir:b\.getAttribute\('dir'\),lang:b\.getAttribute\('lang'\)\}\)/,'original dir/lang kept for restore');assert.doesNotMatch(page,/innerHTML\s*=/,'translation only rewrites text node values');
 // A paragraph with an inline picture/icon or inline code is one sentence: the picture/code travels only as an
 // empty placeholder span (its own text is never sent), an empty slot matches even when the engine was never sent
 // that part, and direction still skips a block holding code (unitBlockOf is the only place that allows such a block).
 assert.match(page,/const VOID=new Set\(\['IMG','SVG','PICTURE','SOURCE'\]\)/);
 assert.match(page,/S\.unitBlockOf=el=>/);
 assert.match(page,/if\(VOID\.has\(c\.tagName\.toUpperCase\(\)\)\|\|c\.matches\(KEEP\)\)\{s\+='<span data-k="/);
 assert.match(page,/if\(!slot\.length\)return \[\];/);
 assert.match(page,/\.filter\(x=>x\)/,'a piece that is only space after trimming is not one of the paragraph\'s text nodes');
 console.log('translation-qa: ok');
})().catch(error=>{console.error(error);process.exit(1)});
