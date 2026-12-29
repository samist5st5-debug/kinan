'use strict';
// A-5.2: the offline list generator, run only on local fixture inputs.
// No network: every request is answered from the fixture map in memory. The generator
// builds the Ghostery CDN address itself, so that host is answered locally too.
// The shipped assets/adblock folder is hashed before and after and must not change.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');
const {updateBundle}=require('./update-bundled-adblock.js');
const {FALLBACK,MAX_RULES,hostBlocked,parseHosts}=require('../electron/adblock/ad-blocker.js');

const sha=text=>createHash('sha256').update(text).digest('hex');
const host='https://fixture.example/';
const shipped=path.join(__dirname,'../assets/adblock');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-adblock-gen-'));
const domains=(count,prefix)=>Array.from({length:count},(_,i)=>prefix+i+'.example.com');
const filter='[Adblock Plus 2.0]\n||one.example^\n||two.example^\n';
const license='License text. '.repeat(40);
const sources={
 '/adblocker/resources/test/metadata.json':JSON.stringify({revisions:['r0','r1']}),
 '/adblocker/resources/test/r1/list.txt':filter,
 '/second':filter,
 '/source-a':'# comment\n0.0.0.0 '+domains(3000,'a').join('\n0.0.0.0 ')+'\n',
 '/source-b':domains(3000,'b').join('\n')+'\n'+domains(50,'a').join('\n')+'\n',
 '/license':license
};
const options=folder=>({folder,
 lists:[['first.txt','ghostery:test','ads',2],['second.txt',host+'second','ads',2]],
 sourceUrls:[host+'source-a',host+'source-b'],licenses:[['LICENSE-Fixture.txt',host+'license']]});
const fetchFrom=(map,hook)=>async url=>{
 const key=new URL(url).pathname;
 assert((url.startsWith(host)||url.startsWith('https://cdn.ghostery.com/'))&&Object.hasOwn(map,key),'non-fixture URL requested: '+url);
 if(hook)await hook(key);
 return new Response(map[key]);
};
const snapshot=folder=>{
 const out={};
 for(const name of fs.readdirSync(folder).sort())out[name]=sha(fs.readFileSync(path.join(folder,name)));
 return out;
};
const strays=()=>fs.readdirSync(dir).filter(name=>name.startsWith('.kinan-adblock-'));

(async()=>{
 const shippedBefore=snapshot(shipped);

 // Same inputs, two independent output folders: byte-identical files and fingerprints.
 const one=path.join(dir,'one'),two=path.join(dir,'two');
 const countOne=await updateBundle({...options(one),fetcher:fetchFrom(sources)});
 const countTwo=await updateBundle({...options(two),fetcher:fetchFrom(sources)});
 assert.equal(countOne,countTwo);
 assert.equal(countOne,6000+FALLBACK.length,'overlapping hosts are counted once');
 const good=snapshot(one);
 assert.deepEqual(snapshot(two),good,'identical inputs give identical files');
 assert.deepEqual(Object.keys(good),['LICENSE-Fixture.txt','first.txt','hosts-provenance.json','hosts.txt','second.txt']);
 const hosts=fs.readFileSync(path.join(one,'hosts.txt'),'utf8');
 const provenance=JSON.parse(fs.readFileSync(path.join(one,'hosts-provenance.json'),'utf8'));
 assert.equal(provenance.output.sha256,sha(hosts),'provenance fingerprint is the hosts.txt hash');
 const body=hosts.split('\n').slice(1,-1);
 assert.deepEqual(body,[...body].sort(),'hosts list is sorted');
 assert.equal(new Set(body).size,body.length,'hosts list has no duplicates');

 // Parent appears after children. No textual suffix matches.
 const nested=path.join(dir,'nested');
 const extra=['x.a0.example.com','y.x.a0.example.com','nota0.example.com','a0.example.com.other'];
 const fixture={...sources,'/source-a':extra.join('\n')+'\n'+sources['/source-a']};
 await updateBundle({...options(nested),fetcher:fetchFrom(fixture)});
 const compact=parseHosts(fs.readFileSync(path.join(nested,'hosts.txt'),'utf8'));
 const full=new Set([...body,...extra]);
 const record=JSON.parse(fs.readFileSync(path.join(nested,'hosts-provenance.json')));
 assert.deepEqual(record.reduction,{unionCount:full.size,coveredByAncestor:2});
 assert.deepEqual(compact,new Set([...body,...extra.slice(2)]));
 for(const name of [...full,'example.com','other.example.com','deep.y.x.a0.example.com','X.A0.EXAMPLE.COM.'])
  assert.equal(hostBlocked(compact,name),hostBlocked(full,name),name);

 // Re-running into a folder that already holds that output leaves it byte-identical.
 await updateBundle({...options(one),fetcher:fetchFrom(sources)});
 assert.deepEqual(snapshot(one),good);

 // Same domain set in another line order and line ending: same list and output hash.
 const reordered={...sources,'/source-b':[...domains(50,'a'),...domains(3000,'b')].reverse().join('\r\n')+'\r\n'};
 const three=path.join(dir,'three');
 await updateBundle({...options(three),fetcher:fetchFrom(reordered)});
 assert.equal(fs.readFileSync(path.join(three,'hosts.txt'),'utf8'),hosts);
 const reProv=JSON.parse(fs.readFileSync(path.join(three,'hosts-provenance.json'),'utf8'));
 assert.deepEqual(reProv.output,provenance.output);
 assert.notEqual(reProv.inputs[1].sha256,provenance.inputs[1].sha256,'input fingerprint still tracks the exact source bytes');

 // Failures after a good run: each leaves the last good folder byte-identical.
 const half=Math.ceil(MAX_RULES/2);
 const failures=[
  ['irreducible union exceeds cap',fetchFrom({...sources,'/source-a':domains(half,'a').join('\n'),'/source-b':domains(half,'b').join('\n')}),/exceed runtime rule limit/],
  ['fetch throws on the second hosts source',fetchFrom(sources,key=>{if(key==='/source-b')throw Error('fixture network drop')}),/fixture network drop/],
  ['fetch throws on the license after both host lists',fetchFrom(sources,key=>{if(key==='/license')throw Error('fixture license drop')}),/fixture license drop/],
  ['body stream fails mid-read',async url=>{
   if(new URL(url).pathname!=='/source-a')return fetchFrom(sources)(url);
   const stream=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('0.0.0.0 x.example.com\n'));c.error(Error('fixture stream cut'))}});
   return new Response(stream);
  },/fixture stream cut/],
  ['HTTP error status',async url=>new URL(url).pathname==='/second'?new Response('gone',{status:503}):fetchFrom(sources)(url),/Download failed: 503/],
  ['malformed revision metadata',fetchFrom({...sources,'/adblocker/resources/test/metadata.json':'{not json'}),/JSON/],
  ['truncated hosts source',fetchFrom({...sources,'/source-a':domains(20,'a').join('\n')}),/Incomplete hosts source/],
  ['bad license text',fetchFrom({...sources,'/license':'short'}),/Invalid license text/]
 ];
 for(const [label,fetcher,pattern] of failures){
  await assert.rejects(updateBundle({...options(one),fetcher}),pattern,label);
  assert.deepEqual(snapshot(one),good,label+': last good output kept');
  assert.deepEqual(strays(),[],label+': no staging folder left');
 }

 // A throw while files are being written into the stage, after changed files were staged.
 // second.txt differs from the good run, so a writer that skipped staging would show it.
 const badName={...options(one),lists:[...options(one).lists,['bad name.txt',host+'second','ads',2]]};
 const changed={...sources,'/second':filter+'||three.example^\n'};
 await assert.rejects(updateBundle({...badName,fetcher:fetchFrom(changed)}),/Invalid bundle filename/);
 assert.deepEqual(snapshot(one),good,'write-phase throw: last good output kept');
 assert.deepEqual(strays(),[],'write-phase throw: no staging folder left');

 // A good run after the failures still reproduces the same output.
 await updateBundle({...options(one),fetcher:fetchFrom(sources)});
 assert.deepEqual(snapshot(one),good);

 assert.deepEqual(snapshot(shipped),shippedBefore,'bundled assets/adblock untouched');
 console.log('PASS adblock bundle generator: deterministic output and fingerprint, '+failures.length+'+1 failures keep the last good bundle, shipped list untouched');
})().catch(error=>{console.error(error);process.exitCode=1})
 .finally(()=>{const real=fs.realpathSync(dir),base=fs.realpathSync(os.tmpdir());if(path.dirname(real).toLowerCase()===base.toLowerCase()&&path.basename(real).startsWith('kinan-adblock-gen-'))fs.rmSync(real,{recursive:true,force:true});});
