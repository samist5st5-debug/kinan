'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {next}=require('./bump-version.js');
const {updateBundle}=require('./update-bundled-adblock.js');

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-audit-build-'));
const host='https://fixture.example/';
const domains=(count,prefix)=>Array.from({length:count},(_,i)=>prefix+i+'.example.com').join('\n');
const filter='[Adblock Plus 2.0]\n||one.example^\n||two.example^\n';
const advert={folder:path.join(dir,'adblock'),lists:[['first.txt','ghostery:test','ads',2],['second.txt',host+'second','ads',2]],sourceUrls:[host+'source-a',host+'source-b'],licenses:[]};
const signedCli=path.join(__dirname,'update-manifest.js');
const installer=path.join(dir,'KINAN-Browser-Setup-v1.2.3-x64.exe');
const safeRun=(file,args)=>spawnSync(process.execPath,[file,...args],{encoding:'utf8'});
const fixtureBase=[installer,'--base-url',host,'--key',path.join(dir,'must-not-be-read.pem')];

(async()=>{
 assert.equal(next('1.2.3'),'1.2.4');
 assert.throws(()=>next('1.2.3-extra'),/Unreadable version/);
 assert.throws(()=>next('1.2.3','minor-typo'),/Unknown version part/);
 fs.writeFileSync(installer,'fixture, not an executable');
 const options=(...rest)=>['--installer',...fixtureBase,...rest];
 const tooManyNotes=safeRun(signedCli,options('--notes','a'.repeat(16385)));
 assert.notEqual(tooManyNotes.status,0);assert.match(tooManyNotes.stderr,/Release notes exceed/);
 const notesFile=path.join(dir,'notes.txt');fs.writeFileSync(notesFile,'ر'.repeat(9000));
 const tooManyFileNotes=safeRun(signedCli,options('--notes-file',notesFile));
 assert.notEqual(tooManyFileNotes.status,0);assert.match(tooManyFileNotes.stderr,/Release notes exceed/);
 const badVersion=safeRun(signedCli,options('--version','1.2.4'));
 assert.notEqual(badVersion.status,0);assert.match(badVersion.stderr,/match the installer filename/);
 const badArg=safeRun(signedCli,options('--installer-note','fixture'));
 assert.notEqual(badArg.status,0);assert.match(badArg.stderr,/Unknown, repeated or valueless option/);

 const settingsRoot=path.join(dir,'settings-fixture'),settings=path.join(settingsRoot,'ui/settings');
 const script=path.join(settingsRoot,'scripts/build-settings.js');
 fs.mkdirSync(path.dirname(script),{recursive:true});fs.mkdirSync(settings,{recursive:true});
 const original=fs.readFileSync(path.join(__dirname,'build-settings.js'),'utf8');
 fs.writeFileSync(script,original.replace("'_begin.txt',","'_begin.txt','_begin.txt',"));
 assert.match(safeRun(script,['--check']).stderr,/PARTS repeats entries/);
 fs.writeFileSync(script,original);
 fs.mkdirSync(path.join(settings,'nested'));fs.writeFileSync(path.join(settings,'nested','part.js'),'// fixture\n');
 assert.match(safeRun(script,['--check']).stderr,/real source files: nested/);
 // Copies only the source part bytes a generated settings script expects.
 fs.rmSync(path.join(settings,'nested'),{recursive:true});
 const manifest=[...original.slice(original.indexOf('const PARTS=['),original.indexOf('];')).matchAll(/'([^']+)'/g)].map(m=>m[1]);
 for(const file of manifest)fs.writeFileSync(path.join(settings,file),file+'\n');
 const regen=safeRun(script,[]);assert.equal(regen.status,0,regen.stderr);
 assert.equal(safeRun(script,['--check']).status,0);
 assert.deepEqual(fs.readdirSync(path.join(settingsRoot,'ui')).sort(),['kinan-experience.js','settings']);

 fs.mkdirSync(advert.folder);
 for(const file of ['first.txt','assets.json'])fs.writeFileSync(path.join(advert.folder,file),'original');
 const sources={
  '/adblocker/resources/test/metadata.json':JSON.stringify({revisions:['r1']}),
  '/adblocker/resources/test/r1/list.txt':filter, '/second':filter,
  '/source-a':'\uFEFF'+domains(3000,'a')+'\n||path-only.example/ad^\n||conditional.example^$script\n',
  '/source-b':domains(3000,'b')
 };
 const fetchFrom=map=>async url=>{const key=new URL(url).pathname;assert(Object.hasOwn(map,key),'fixture URL: '+url);return new Response(map[key]);};
 await assert.rejects(updateBundle({...advert,fetcher:fetchFrom({...sources,'/adblocker/resources/test/metadata.json':'{"revisions":[]}'})}),/Bad revision/);
 await assert.rejects(updateBundle({...advert,fetcher:fetchFrom({...sources,'/second':'[Adblock Plus 2.0]\n'})}),/incomplete filter list/);
 await assert.rejects(updateBundle({...advert,fetcher:fetchFrom({...sources,'/source-a':domains(5600,'a'),'/source-b':domains(2,'b')})}),/Incomplete hosts source/);
 assert.equal(fs.readFileSync(path.join(advert.folder,'first.txt'),'utf8'),'original');
 assert.equal(fs.existsSync(path.join(advert.folder,'second.txt')),false);
 assert((await updateBundle({...advert,fetcher:fetchFrom(sources)}))>=6000);
 assert.equal(fs.readFileSync(path.join(advert.folder,'first.txt'),'utf8'),filter);
 assert.equal(fs.readFileSync(path.join(advert.folder,'assets.json'),'utf8'),'original');
 const hosts=fs.readFileSync(path.join(advert.folder,'hosts.txt'),'utf8');
 assert(!hosts.includes('path-only.example')&&!hosts.includes('conditional.example'));
 const readProvenance=()=>fs.readFileSync(path.join(advert.folder,'hosts-provenance.json'),'utf8');
 const provenance=readProvenance(),parsed=JSON.parse(provenance);
 const hash=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
 assert.equal(parsed.schemaVersion,1);
 assert.deepEqual(parsed.inputs,[
  {url:host+'source-a',sha256:hash(sources['/source-a'].slice(1)),domainCount:3000},
  {url:host+'source-b',sha256:hash(sources['/source-b']),domainCount:3000}
 ]);
 const {FALLBACK,MAX_RULES,parseHosts}=require('../electron/adblock/ad-blocker.js');
 assert.equal(parsed.fallbackDomainCount,FALLBACK.length);
 assert.equal(parseHosts(hosts).size,parsed.output.domainCount,'published count matches entries the runtime actually loads');
 await assert.rejects(updateBundle({...advert,fetcher:fetchFrom({...sources,'/source-a':domains(MAX_RULES,'a')})}),/source reached rule limit/);
 const half=Math.ceil(MAX_RULES/2);
 await assert.rejects(updateBundle({...advert,fetcher:fetchFrom({...sources,'/source-a':domains(half,'a'),'/source-b':domains(half,'b')})}),/exceed runtime rule limit/);
 assert.equal(fs.readFileSync(path.join(advert.folder,'hosts.txt'),'utf8'),hosts);
 assert.equal(readProvenance(),provenance,'no silent truncation or staged replacement at the limit');
 assert.deepEqual(parsed.output,{sha256:hash(hosts),domainCount:6000+FALLBACK.length});
 await updateBundle({...advert,fetcher:fetchFrom(sources)});
 assert.equal(readProvenance(),provenance,'identical inputs produce identical provenance');
 await assert.rejects(updateBundle({...advert,fetcher:fetchFrom({...sources,'/source-b':'too short'})}),/Incomplete hosts source/);
 assert.equal(readProvenance(),provenance);
 assert.equal(fs.readFileSync(path.join(advert.folder,'hosts.txt'),'utf8'),hosts,'failed refresh leaves the old provenance and hosts together');
 console.log('PASS build tooling: version and notes preflight, atomic settings generation, validated staged filter bundle');
})().catch(error=>{console.error(error);process.exitCode=1})
 .finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
