'use strict';
// node scripts/language-packs-qa.js: language packs without the network. The catalog keeps the newest complete
// release version of each pair, a page needs only <lang> -> English, a file whose SHA-256 differs from Mozilla's is
// refused and leaves nothing installed, a good pack is stored gzipped and read back, and remove deletes it.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {createLanguagePacks,pickPairs,desktopTarget,isPackUrl,RECORDS,ATTACHMENTS}=require('../electron/translation/language-packs.js');
assert.equal(isPackUrl(RECORDS),true);
assert.equal(isPackUrl(ATTACHMENTS),true);
assert.equal(isPackUrl('https://example.test/'),false,'downloads must stay on the catalog and attachment origins');
assert.equal(isPackUrl(RECORDS.replace('https:','http:')),false);
const files={model:Buffer.from('model-bytes'),lex:Buffer.from('lex-bytes'),vocab:Buffer.from('vocab-bytes')};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const rec=(from,to,part,version,{filter='',bad=false}={})=>({fromLang:from,toLang:to,fileType:part,version,name:part+'.'+from+to+'.bin',filter_expression:filter,
 attachment:{location:'x/'+from+to+part+version,hash:bad?'0'.repeat(64):sha(files[part]),size:files[part].length}});
const parts=['model','lex','vocab'];
const records=[...parts.map(p=>rec('fr','en',p,'2.0')),...parts.map(p=>rec('fr','en',p,'1.0')),...parts.map(p=>rec('fr','en',p,'3.0a1',{filter:"env.channel=='nightly'"})),
 ...parts.map(p=>rec('en','fr',p,'2.0')),...parts.map(p=>rec('de','en',p,'2.0',{bad:p==='lex'})),rec('it','en','model','2.0')];
const picked=pickPairs(records);
assert.equal(picked['fr-en'].version,'2.0');assert.ok(!picked['it-en'],'incomplete pair kept');
// Mozilla's targeting (filter_expression, the exact strings on Remote Settings): desktop never takes Android-only
// records; records left out only for Android release stay eligible as release.
const ANDROID_ONLY="env.appinfo.OS == 'Android' ",NOT_ANDROID_RELEASE="env.appinfo.OS != 'Android' || env.channel != 'release'";
assert.equal(desktopTarget(''),'release');assert.equal(desktopTarget(null),'release');assert.equal(desktopTarget(undefined),'release');
assert.equal(desktopTarget(NOT_ANDROID_RELEASE),'release');assert.equal(desktopTarget(ANDROID_ONLY),'');
assert.equal(desktopTarget("env.channel == 'default' || env.channel == 'nightly'"),'nightly');
assert.equal(desktopTarget("env.channel == 'default' || env.channel == 'nightly' || env.channel == 'beta'"),'nightly');
assert.equal(desktopTarget("env.channel=='nightly'"),'nightly');
assert.equal(desktopTarget("env.appinfo.OS == 'Android' && env.channel == 'nightly'"),'');
assert.equal(desktopTarget("'Android' in env.appinfo.OS"),'','an expression it cannot read that names Android is left out');
assert.equal(desktopTarget("env.version|versionCompare('120') >= 0"),'nightly','other unreadable expressions are only a fallback');
const mixed=pickPairs([...parts.map(p=>rec('ja','en',p,'2.0',{filter:NOT_ANDROID_RELEASE})),...parts.map(p=>rec('ja','en',p,'2.1',{filter:ANDROID_ONLY})),
 ...parts.map(p=>rec('ko','en',p,'2.1',{filter:ANDROID_ONLY})),...parts.map(p=>rec('ko','en',p,'2.0a1',{filter:"env.channel == 'default' || env.channel == 'nightly'"}))]);
assert.equal(mixed['ja-en'].version,'2.0','the desktop release model, not the newer Android one');assert.equal(mixed['ja-en'].release,true);
assert.equal(mixed['ko-en'].version,'2.0a1','Android-only never wins, even over a nightly model');assert.equal(mixed['ko-en'].release,false);
assert.ok(!pickPairs(parts.map(p=>rec('xx','en',p,'9.0',{filter:ANDROID_ONLY})))['xx-en'],'a pair with only Android records is not offered');
// The same on live records (scripts/fixtures/translations-models-android.json, trimmed from Remote Settings).
const live=require('./fixtures/translations-models-android.json').data;
assert.ok(live.some(r=>r.filter_expression===ANDROID_ONLY)&&live.some(r=>r.filter_expression===NOT_ANDROID_RELEASE),'fixture holds both kinds');
const livePicked=pickPairs(live);
for(const key of ['ja-en','ko-en']){const set=livePicked[key];assert.ok(set,key+' offered');
 const used=new Set(Object.values(set.files).map(f=>f.location));
 const androidOnly=live.filter(r=>r.fromLang+'-'+r.toLang===key&&r.filter_expression===ANDROID_ONLY);assert.ok(androidOnly.length,key+' has Android records in the fixture');
 assert.ok(androidOnly.every(r=>!used.has(r.attachment.location)),key+' uses no Android-only file');
 assert.equal(set.version,'2.0');assert.equal(set.release,true);
 for(const f of Object.values(set.files))assert.equal(live.find(r=>r.attachment.location===f.location).filter_expression,NOT_ANDROID_RELEASE)}
assert.equal(livePicked['en-sk'].version,'2.1','an unfiltered release still beats the older not-Android-release one');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-packs-'));const asked=[];
 const get=async url=>{asked.push(url);if(url===RECORDS)return Buffer.from(JSON.stringify({data:records}));
  const r=records.find(x=>url===ATTACHMENTS+x.attachment.location);if(!r)throw Error('404');return files[r.fileType]};
 const packs=createLanguagePacks({dir,get});
 assert.deepEqual((await packs.offer('fr')).keys,['fr-en']);
 assert.deepEqual((await packs.offer('fr',{both:true})).keys,['fr-en','en-fr']);
 assert.equal(await packs.offer('ar'),null);assert.equal(await packs.offer('xx'),null);
 await assert.rejects(packs.install('de'),/hash/);assert.deepEqual(Object.keys(packs.installed()),[]);
 assert.ok(!fs.readdirSync(dir).some(n=>n.startsWith('de-en')&&!n.endsWith('.part')),'bad pack installed');
 const got=await packs.install('fr');assert.deepEqual(Object.keys(got),['fr-en']);
 const pack=got['fr-en'];assert.equal(zlib.gunzipSync(fs.readFileSync(path.join(pack.base,pack.files.model.file))).toString(),'model-bytes');
 assert.ok(asked.every(u=>u.startsWith('https://firefox.settings.services.mozilla.com/')||u.startsWith('https://firefox-settings-attachments.cdn.mozilla.net/')),'other host contacted');
 packs.remove('fr');assert.deepEqual(Object.keys(packs.installed()),[]);
 // Progress in bytes, and cancel: the job rejects as cancelled and nothing (not even a .part folder) is left.
 const seen=[];await packs.install('fr',x=>{if('total' in x)seen.push(x)});
 const total=parts.reduce((n,p)=>n+files[p].length,0);
 assert.equal(seen.at(-1).received,total);assert.equal(seen.at(-1).total,total);packs.remove('fr');
 const slowDir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-packs-'));
 const slow=createLanguagePacks({dir:slowDir,get:(url,opts={})=>url===RECORDS?get(url):new Promise((resolve,reject)=>{
  const t=setTimeout(()=>get(url).then(resolve,reject),5000);
  opts.signal?.addEventListener('abort',()=>{clearTimeout(t);reject(Object.assign(Error('cancelled'),{cancelled:true}))})})});
 const job=slow.install('fr');await new Promise(r=>setTimeout(r,50));assert.equal(slow.downloading('fr'),true);
 assert.equal(slow.cancel('fr'),true);await assert.rejects(job,e=>e.cancelled===true);
 assert.equal(slow.downloading('fr'),false);assert.deepEqual(fs.readdirSync(slowDir),[]);assert.equal(slow.cancel('fr'),false);
 // Settings › Translation models (translation-models.js) over the same fake Mozilla: the catalog is desktop-only
 // (Android-only records never offered), Arabic/English are never in it, a language added from Settings gets both
 // directions with byte progress, the built-in pair is listed as such and cannot be removed.
 const {createTranslationModels}=require('../electron/translation/translation-models.js');
 const builtInRoot=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-builtin-'));
 fs.writeFileSync(path.join(builtInRoot,'manifest.json'),JSON.stringify({engine:{version:'0.4.16'},pairs:{'ar-en':{files:{model:{file:'m.gz'},lex:{file:'l.gz'},vocab:{file:'v.gz'}}},'en-ar':{files:{model:{file:'m.gz'},lex:{file:'l.gz'},vocab:{file:'v.gz'}}}}}));
 for(const key of ['ar-en','en-ar']){fs.mkdirSync(path.join(builtInRoot,'models',key),{recursive:true});for(const f of ['m.gz','l.gz','v.gz'])fs.writeFileSync(path.join(builtInRoot,'models',key,f),Buffer.alloc(10))}
 const androidRecords=[...records,...parts.map(p=>rec('ko','en',p,'2.1',{filter:ANDROID_ONLY})),...parts.map(p=>rec('en','ar',p,'2.0')),...parts.map(p=>rec('en','sq',p,'2.0'))];
 const modelsDir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-packs-'));
 const mget=async url=>{if(url===RECORDS)return Buffer.from(JSON.stringify({data:androidRecords}));
  const r=androidRecords.find(x=>url===ATTACHMENTS+x.attachment.location);if(!r)throw Error('404');return files[r.fileType]};
 const models=createTranslationModels({languagePacks:createLanguagePacks({dir:modelsDir,get:mget}),builtInRoot});
 const cat=await models.catalog();assert.equal(cat.ok,true);
 assert.deepEqual(cat.languages.map(x=>x.lang),['de','fr'],'desktop catalog: no Android-only ko, no built-in ar/en, no from-English-only sq, no incomplete it');
 const fr=cat.languages.find(x=>x.lang==='fr');assert.deepEqual(fr.directions,['fr-en','en-fr'],'to English first');assert.equal(fr.size,2*total,'both directions in the download size');assert.equal(fr.installed,false);
 let list=models.list();assert.equal(list.builtIn.builtIn,true);assert.deepEqual(list.builtIn.directions,['ar-en','en-ar']);assert.equal(list.builtIn.bytes,60);
 assert.deepEqual(list.packs,[]);assert.equal(list.total,60);assert.equal(list.folder,modelsDir);
 const progress=[];const added=await models.install('fr',x=>progress.push(x));assert.equal(added.ok,true);
 assert.deepEqual(progress.at(-1),{lang:'fr',received:2*total,total:2*total},'progress to the end of both directions');
 list=models.list();assert.deepEqual(list.packs.map(x=>[x.lang,x.directions,x.version]),[['fr',['fr-en','en-fr'],'2.0']]);
 assert.ok(list.packs[0].bytes>0&&list.total===60+list.packs[0].bytes,'size on disk and total');
 assert.equal((await models.catalog()).languages.find(x=>x.lang==='fr').installed,true);
 assert.deepEqual(await models.install('ar'),{ok:false,error:'language'},'Arabic is built in, never downloaded');
 assert.equal(models.remove('ar'),false);assert.equal(models.remove('en'),false);assert.ok(fs.existsSync(path.join(builtInRoot,'models','ar-en','m.gz')),'built-in untouched');
 assert.equal(models.remove('fr'),true);assert.deepEqual(models.list().packs,[]);assert.deepEqual(fs.readdirSync(modelsDir),[]);
 assert.equal((await createTranslationModels({languagePacks:createLanguagePacks({dir:modelsDir,get:async()=>{throw Error('offline')}}),builtInRoot}).catalog()).ok,false,'offline: catalog says so');
 assert.equal(createTranslationModels({languagePacks:createLanguagePacks({dir:modelsDir,get:mget}),builtInRoot:path.join(builtInRoot,'missing')}).list().builtIn.present,false,'no manifest: still listed as built in');
 // Settings values (translation-settings.js): target, always/never lists, the Google switch closes every Google address.
 const TS=require('../electron/translation/translation-settings.js');
 assert.deepEqual(TS.normalizeTranslation(null),{target:'',always:[],never:[],google:true,selection:true});
 assert.deepEqual(TS.normalizeTranslation({target:'FR',always:['de','de'],never:['de','it'],google:0,selection:false}),{target:'fr',always:['de'],never:['it'],google:true,selection:false},'a language on both lists stays on always; only false turns Google off');
 assert.equal(TS.targetOf({},'en'),'en');assert.equal(TS.targetOf({},'ar'),'ar');assert.equal(TS.targetOf({target:'fr'},'ar'),'fr');
 const google={google:true},G=TS.googleTranslate(()=>google);
 assert.ok(G.pageUrl('https://a.example/','fr').includes('tl=fr'));assert.ok(G.textUrl('hello','ar'));
 google.google=false;assert.equal(G.pageUrl('https://a.example/','ar'),'');assert.equal(G.textUrl('hello','ar'),'');assert.equal(G.allowed(),false);
 assert.equal(TS.googleTranslate(()=>{throw Error('x')}).pageUrl('https://a.example/','ar'),'','unreadable settings: no Google');
 console.log('PASS language packs: newest release version per pair, only <lang> -> English for a page, wrong SHA-256 refused with nothing installed, stored gzipped and read back, Mozilla hosts only, remove, byte progress, cancel leaves nothing; Settings models: desktop-only catalog without Android or built-in languages, both directions with progress, built-in listed and protected, sizes and total, offline; settings values and the Google switch.');
})().catch(e=>{console.error('FAIL language packs:',e);process.exit(1)});
