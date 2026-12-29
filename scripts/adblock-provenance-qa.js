'use strict';
// Bundled hosts provenance: keep two different states apart.
//   fingerprint-mismatch  a provenance record exists, but it does not match
//                         the shipped hosts.txt (tampered or stale record).
//   source-undocumented   no usable provenance record, so the origin of the
//                         shipped list cannot be checked at all. The older
//                         V3 bundle is in this state: SOURCES.md names the
//                         StevenBlack and HaGeZi sources in general, but no
//                         input snapshot, date or hash was recorded for the
//                         shipped file, and none may be invented for it.
// Fixtures below prove both states (and a documented match) with fake data.
// No network. The refreshed bundle must have a complete manifest.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const HEX64=/^[0-9a-f]{64}$/;

function classifyBundle(folder){
 const hostsPath=path.join(folder,'hosts.txt');
 if(!fs.existsSync(hostsPath))return{state:'missing-list',reason:'hosts.txt is absent'};
 const hostBytes=fs.readFileSync(hostsPath),hosts=hostBytes.toString('utf8');
 const lines=hosts.split(/\r?\n/).filter(line=>line.trim());
 const header=lines[0]&&lines[0].startsWith('#')?lines[0].trim():'';
 const domainCount=lines.filter(line=>!line.startsWith('#')).length;
 const manifestPath=path.join(folder,'hosts-provenance.json');
 if(!fs.existsSync(manifestPath))
  return{state:'source-undocumented',header,domainCount,
   reason:'hosts-provenance.json is absent, so no input snapshot or hash is recorded for this list'};
 let manifest;
 try{manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'))}
 catch{return{state:'source-undocumented',header,domainCount,reason:'hosts-provenance.json is not valid JSON'}}
 const inputs=Array.isArray(manifest?.inputs)?manifest.inputs:[];
 const inputsDocumented=manifest?.schemaVersion===1&&inputs.length>0&&inputs.every(input=>
  input&&typeof input.url==='string'&&/^https:\/\//.test(input.url)&&
  typeof input.sha256==='string'&&HEX64.test(input.sha256)&&
  Number.isInteger(input.domainCount)&&input.domainCount>0);
 if(!inputsDocumented)
  return{state:'source-undocumented',header,domainCount,
   reason:'provenance record does not document every input URL, hash and domain count'};
 const output=manifest.output||{};
 if(typeof output.sha256!=='string'||!HEX64.test(output.sha256)||!Number.isInteger(output.domainCount))
  return{state:'source-undocumented',header,domainCount,
   reason:'provenance record has no usable output fingerprint'};
 if(output.sha256!==sha256(hostBytes)||output.domainCount!==domainCount)
  return{state:'fingerprint-mismatch',header,domainCount,
   reason:'recorded output fingerprint/count does not match the shipped hosts.txt'};
 return{state:'documented-match',header,domainCount,reason:'recorded inputs and output fingerprint match hosts.txt'};
}

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-adblock-prov-'));
const fixture=(name,hosts,manifest)=>{
 const folder=path.join(dir,name);fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'hosts.txt'),hosts);
 if(manifest!==undefined)
  fs.writeFileSync(path.join(folder,'hosts-provenance.json'),
   typeof manifest==='string'?manifest:JSON.stringify(manifest,null,2)+'\n');
 return folder;
};
try{
 const hosts='# KINAN_ADBLOCK_V4\none.example\ntwo.example\n';
 const record={schemaVersion:1,fallbackDomainCount:0,
  inputs:[{url:'https://fixture.example/source-a',sha256:sha256('fake source a'),domainCount:2}],
  output:{sha256:sha256(hosts),domainCount:2}};

 // Documented and matching: the only state that proves provenance.
 assert.equal(classifyBundle(fixture('match',hosts,record)).state,'documented-match');

 // Fingerprint mismatch: a complete record exists, the file changed after it.
 const tampered=fixture('tampered',hosts.replace('two.example','three.example'),record);
 assert.equal(classifyBundle(tampered).state,'fingerprint-mismatch',
  'changed hosts.txt with a complete record is a mismatch, not undocumented');
 const wrongCount=fixture('wrong-count',hosts,
  {...record,output:{sha256:sha256(hosts),domainCount:3}});
 assert.equal(classifyBundle(wrongCount).state,'fingerprint-mismatch',
  'recorded domain count that disagrees with hosts.txt is a mismatch');

 // Source undocumented: the older V3 shape, a list with no record at all.
 const v3=fixture('v3','# KINAN_ADBLOCK_V3\none.example\ntwo.example\n');
 const v3Result=classifyBundle(v3);
 assert.equal(v3Result.state,'source-undocumented',
  'a list without a provenance record is undocumented, not a mismatch');
 assert.equal(v3Result.header,'# KINAN_ADBLOCK_V3');

 // Source undocumented even when the output fingerprint matches: a record
 // without documented inputs proves nothing about where the list came from.
 const noInputs=fixture('no-inputs',hosts,{...record,inputs:[]});
 assert.equal(classifyBundle(noInputs).state,'source-undocumented',
  'matching output hash with no documented inputs is still undocumented');
 const badInput=fixture('bad-input',hosts,
  {...record,inputs:[{url:'https://fixture.example/source-a',domainCount:2}]});
 assert.equal(classifyBundle(badInput).state,'source-undocumented',
  'an input without its hash is undocumented');
 const broken=fixture('broken',hosts,'{not json');
 assert.equal(classifyBundle(broken).state,'source-undocumented',
  'an unreadable record is undocumented, not a mismatch');
 assert.equal(classifyBundle(fixture('null-record',hosts,'null')).state,'source-undocumented',
  'a JSON null record is undocumented instead of throwing');
 const invalidUtf8=Buffer.concat([Buffer.from('# KINAN_ADBLOCK_V4\none.example\n# '),Buffer.from([0xff]),Buffer.from('\n')]);
 const normalizedHash=sha256(invalidUtf8.toString('utf8'));
 assert.notEqual(normalizedHash,sha256(invalidUtf8));
 assert.equal(classifyBundle(fixture('raw-bytes',invalidUtf8,{...record,output:{sha256:normalizedHash,domainCount:1}})).state,'fingerprint-mismatch',
  'the output hash covers exact bytes, not text after UTF-8 replacement');

 const folder=path.join(__dirname,'../assets/adblock');
 const shipped=classifyBundle(folder);
 assert.equal(shipped.state,'documented-match',shipped.state+': '+shipped.reason);
 const manifest=JSON.parse(fs.readFileSync(path.join(folder,'hosts-provenance.json'),'utf8'));
 const {unionCount,coveredByAncestor}=manifest.reduction;
 assert(Number.isSafeInteger(coveredByAncestor)&&coveredByAncestor>=0);
 assert.equal(unionCount,manifest.output.domainCount+coveredByAncestor);
 const expected=new Set([...require('../electron/adblock/adblock-engine').LISTS.map(([name])=>name),'LICENSE-StevenBlack.txt','LICENSE-HaGeZi.txt']);
 for(const {name,url,sha256:hash} of manifest.assets){
  assert(expected.delete(name),'unexpected or duplicate asset '+name);
  assert.equal(new URL(url).protocol,'https:');
  assert.equal(sha256(fs.readFileSync(path.join(folder,name))),hash,name);
 }
 assert.equal(expected.size,0,'missing filter or license provenance');
 console.log('PASS adblock provenance:',shipped.domainCount,'domains and',manifest.assets.length,'assets verified');
 console.log('PASS adblock provenance: fingerprint-mismatch and source-undocumented are distinct states (fake fixtures, no network)');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
