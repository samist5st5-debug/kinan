'use strict';
// Offline checks: the fake paths/bytes are not executables, installers or downloaded archives.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {ensurePinnedArchive,withVerifiedMsiExtraction,stageVpnOutput,VPN_OUTPUTS}=require('./build-vpn.js');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

(async()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vpn-build-'));
 try{
  const file=path.join(base,'source.zip'),source=Buffer.from('approved source archive fixture'),old=Buffer.from('different archived source fixture');
  let fetched=0;
  const info={archiveUrl:'https://example.invalid/source.zip',sha256:sha(source),maxBytes:128,get:async(url,staged,max)=>{
   fetched++;assert.equal(url,'https://example.invalid/source.zip');assert.equal(max,128);
   assert.notEqual(staged,file);fs.writeFileSync(staged,source);
  }};
  fs.writeFileSync(file,source);
  assert.deepEqual(await ensurePinnedArchive(file,info),source);
  assert.equal(fetched,0,'a verified archive is reused offline');
  fs.writeFileSync(file,old);
  await assert.rejects(ensurePinnedArchive(file,{...info,get:async(_url,staged)=>fs.writeFileSync(staged,old)}),/checksum mismatch/);
  assert.deepEqual(fs.readFileSync(file),old,'failed bytes are never promoted');
  await assert.rejects(ensurePinnedArchive(file,{...info,maxBytes:1,get:async(_url,staged)=>fs.writeFileSync(staged,source)}),/checksum mismatch/);
  assert.deepEqual(await ensurePinnedArchive(file,info),source);
  assert.deepEqual(fs.readFileSync(file),source);
  assert.equal(fetched,1);

  const legacy=path.join(base,'extracted');
  fs.mkdirSync(legacy);fs.writeFileSync(path.join(legacy,'payload.txt'),'legacy');
  const msi=path.join(base,'fixture.msi'),paths=[],events=[];
  const run=(bytes,version)=>{
   fs.writeFileSync(msi,bytes);
   return withVerifiedMsiExtraction({cacheDir:base,msi,msiVersion:version,verify:staged=>{
    assert.notEqual(staged,msi);assert.equal(fs.readFileSync(staged,'utf8'),bytes);events.push('verified');
   },extract:(staged,output)=>{
    assert.notEqual(output,legacy);paths.push(path.dirname(output));events.push('extracted');
    fs.mkdirSync(output);fs.writeFileSync(path.join(output,'payload.txt'),fs.readFileSync(staged));
   }},(output,digest)=>({bytes:fs.readFileSync(path.join(output,'payload.txt'),'utf8'),digest}));
  };
  assert.deepEqual(run('first MSI fixture','1.1.1'),{bytes:'first MSI fixture',digest:sha('first MSI fixture')});
  assert.deepEqual(run('second MSI fixture','1.1.2'),{bytes:'second MSI fixture',digest:sha('second MSI fixture')});
  assert.match(path.basename(paths[0]),/^msi-1\.1\.1-/);
  assert.match(path.basename(paths[1]),/^msi-1\.1\.2-/);
  assert.equal(paths.every(location=>!fs.existsSync(location)),true,'private staging directories are cleaned');
  assert.deepEqual(events,['verified','extracted','verified','extracted']);
  assert.equal(fs.readFileSync(path.join(legacy,'payload.txt'),'utf8'),'legacy','legacy cache is neither trusted nor changed');
  assert.throws(()=>withVerifiedMsiExtraction({cacheDir:base,msi,msiVersion:'1.1.2',verify:()=>{throw Error('signature check rejected')},
   extract:()=>assert.fail('unverified MSI must not be extracted')},()=>assert.fail('no output')),/signature check rejected/);
  assert(!fs.readdirSync(base).some(name=>name.startsWith('msi-')||name.startsWith('source-')));
  const pkg=require('../package.json');
  const configured=pkg.build.extraResources.find(x=>x.from==='build/vpn').filter;
  assert.deepEqual([...VPN_OUTPUTS].sort(),[...configured].sort(),'producer matches the packager allowlist');
  const output=path.join(base,'output');
  const fill=tag=>async dir=>{for(const name of VPN_OUTPUTS)fs.writeFileSync(path.join(dir,name),tag)};
  if(process.platform==='win32'){
  await stageVpnOutput(output,fill('last known good'));
  const current=()=>VPN_OUTPUTS.map(n=>fs.readFileSync(path.join(output,n),'utf8'));
  await assert.rejects(stageVpnOutput(output,async dir=>{
   await fill('half-written')(dir);throw Error('late mock validation error');
  }),/late mock validation error/);
  await assert.rejects(stageVpnOutput(output,async dir=>fs.writeFileSync(path.join(dir,VPN_OUTPUTS[0]),'short set')),/Unexpected VPN build output set/);
  await assert.rejects(stageVpnOutput(output,fill('new'),{rename:(from,to)=>{
   if(path.basename(from)==='next')throw Error('mock rename blocked');
   fs.renameSync(from,to);
  }}),/mock rename blocked/);
  assert(current().every(text=>text==='last known good'),'failed staging or promotion preserves every prior file');
  assert(!fs.readdirSync(base).some(name=>name.endsWith('.publishing')));
  const retired=fs.readdirSync(base).filter(name=>name.startsWith('.vpn-build-'));
  assert(!retired.some(name=>fs.existsSync(path.join(base,name,'previous'))),'rollback put prior set back');
  fs.writeFileSync(path.join(output,'keep-not-a-package-input.txt'),'keep');
  await stageVpnOutput(output,fill('new verified set'),{warn:()=>{}});
  assert(current().every(text=>text==='new verified set'));
  const saved=fs.readdirSync(base).find(name=>name.startsWith('.vpn-build-')&&!retired.includes(name));
  assert.equal(fs.readFileSync(path.join(base,saved,'previous','keep-not-a-package-input.txt'),'utf8'),'keep');
  assert.deepEqual(fs.readdirSync(output).sort(),[...VPN_OUTPUTS].sort());
  }else{
   await assert.rejects(stageVpnOutput(output,fill('not published')),/Windows is required/);
   assert(!fs.existsSync(output));
   const cli=spawnSync(process.execPath,[path.join(__dirname,'build-vpn.js')],{cwd:base,encoding:'utf8'});
   assert.equal(cli.status,1);assert.match(cli.stderr,/Windows is required/);
  }
  console.log('PASS VPN build inputs: verified archive reuse and promotion, isolated signed-MSI staging, cleanup and platform guard');
 }finally{fs.rmSync(base,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
