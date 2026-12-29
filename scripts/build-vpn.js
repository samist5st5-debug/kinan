'use strict';
// Build-time only: official signed MSI, administrative extraction, no client install.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),output=path.join(root,'build/vpn'),cache=path.join(root,'build/vpn-cache');
const windows=process.env.SystemRoot||'C:\\Windows',version='1.1.1';
const hashBytes=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const hash=file=>hashBytes(fs.readFileSync(file));
// Exact corresponding source used by the official Windows v1.1.1 build;
// pin its commit and ZIP checksum instead of trusting a repacked release tag.
// https://raw.githubusercontent.com/WireGuard/wireguard-windows/v1.1.1/build.bat
// https://git.zx2c4.com/wireguard-tools/tree/src/version.h?id=06a99cce2c9998f53eb30d2f258a9e5ff286445b
const TOOLS=Object.freeze({
 commit:'06a99cce2c9998f53eb30d2f258a9e5ff286445b',version:'1.0.20260223',
 sha256:'b7a73e027cee3127f3cccba8ad3a08ea61ccd42d3ea5c28c548a8e0ec9e10cf6'
});
const MAX_TOOLS_ARCHIVE=20*1024*1024;
function checkedArchive(file,sha256,maxBytes){
 try{
  const fd=fs.openSync(file,'r');
  try{
   const stat=fs.fstatSync(fd);
   if(!stat.isFile()||stat.size>maxBytes)return null;
   const bytes=Buffer.alloc(stat.size);
   let filled=0;
   while(filled<bytes.length){
    const count=fs.readSync(fd,bytes,filled,bytes.length-filled,null);
    if(!count)return null;
    filled+=count;
   }
   const extra=Buffer.alloc(1);
   if(fs.readSync(fd,extra,0,1,null)!==0)return null;
   return hashBytes(bytes)===sha256?bytes:null;
  }finally{fs.closeSync(fd)}
 }catch(error){if(error.code==='ENOENT')return null;throw error}
}
async function ensurePinnedArchive(file,{archiveUrl,sha256,maxBytes=MAX_TOOLS_ARCHIVE,get=download}){
 if(!/^[0-9a-f]{64}$/.test(sha256))throw Error('Missing pinned dependency SHA-256');
 const previous=checkedArchive(file,sha256,maxBytes);
 if(previous)return previous;
 const temporary=fs.mkdtempSync(path.join(path.dirname(file),'source-'));
 const staged=path.join(temporary,path.basename(file));
 try{
  await get(archiveUrl,staged,maxBytes);
  const bytes=checkedArchive(staged,sha256,maxBytes);
  if(!bytes)throw Error('WireGuard tools source checksum mismatch');
  fs.renameSync(staged,file);
  return bytes;
 }finally{fs.rmSync(temporary,{recursive:true,force:true})}
}
function withVerifiedMsiExtraction({cacheDir,msi,msiVersion,verify,extract},readOutput){
 if(!/^\d+\.\d+\.\d+$/.test(msiVersion))throw Error('Invalid WireGuard MSI version');
 const msiSha256=hash(msi);
 // Keep the downloaded MSI cache, never reuse extracted files. Each private
 // directory is scoped to this version and these exact verified MSI bytes.
 const temp=fs.mkdtempSync(path.join(cacheDir,'msi-'+msiVersion+'-'+msiSha256.slice(0,12)+'-'));
 try{
  const staged=path.join(temp,path.basename(msi)),unpack=path.join(temp,'files');
  fs.copyFileSync(msi,staged,fs.constants.COPYFILE_EXCL);
  if(hash(staged)!==msiSha256)throw Error('WireGuard MSI changed during staging');
  verify(staged);
  extract(staged,unpack);
  return readOutput(unpack,msiSha256);
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
async function download(url,file,max=20*1024*1024,min=10000,redirect='error'){
 const response=await fetch(url,{redirect,signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error('Official dependency download HTTP '+response.status+': '+url);
 const length=Number(response.headers.get('content-length'));if(length>max)throw Error('Dependency exceeds bound');
 const chunks=[];let bytes=0;for await(const chunk of response.body){bytes+=chunk.length;if(bytes>max)throw Error('Dependency exceeds bound');chunks.push(chunk)}
 if(bytes<min)throw Error('Invalid upstream dependency: '+url+' returned only '+bytes+' bytes (expected at least '+min+'). A proxy, filter or blocked site may be answering instead. Download it manually into '+file);fs.writeFileSync(file+'.tmp',Buffer.concat(chunks));fs.renameSync(file+'.tmp',file);
}
function signature(file){
 // Inline, fixed verification command: no execution-policy changes. Restrict
 // PSModulePath to Windows PowerShell modules (pwsh can inherit incompatible modules).
 const ps=path.join(windows,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const modules=path.join(windows,'System32/WindowsPowerShell/v1.0/Modules');
 const command="$ErrorActionPreference='Stop'; Import-Module Microsoft.PowerShell.Security; $s=Get-AuthenticodeSignature -LiteralPath $env:KINAN_VPN_VERIFY_FILE; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '(?:^|,\\s*)CN=WireGuard LLC(?:,|$)'){throw 'Untrusted official WireGuard signature'}";
 execFileSync(ps,['-NoProfile','-NonInteractive','-Command',command],{stdio:'inherit',shell:false,env:{...process.env,PSModulePath:modules,KINAN_VPN_VERIFY_FILE:file}});
}
function find(dir,name){const result=[];for(const d of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())result.push(...find(p,name));else if(d.name===name)result.push(p)}return result}
// Reproducible locally patched Wireproxy, with no plaintext configuration files.
const {WIREPROXY,bundleMemoryWireproxy}=require('./build-wireproxy-memory');
async function bundleBrowserTunnel(output){
 await bundleMemoryWireproxy(output,cache,{ensurePinnedArchive,download});
}
const VPN_OUTPUTS=Object.freeze(['wireguard.exe','wg.exe','KINAN VPN Broker.exe','wireproxy.exe',
 'wireproxy-LICENSE.txt','wireproxy-provenance.json','LICENSE.txt','provenance.json','wireguard-tools-'+TOOLS.commit+'.zip']);

function readLockOwner(lock){
 try{
  // Capped read from the opened fd itself: no stat/read race, no unbounded owner file.
  const fd=fs.openSync(path.join(lock,'owner.json'),'r');
  let text;
  try{
   if(!fs.fstatSync(fd).isFile())return null;
   const bytes=Buffer.alloc(4097);let filled=0;
   while(filled<bytes.length){const count=fs.readSync(fd,bytes,filled,bytes.length-filled,null);if(!count)break;filled+=count}
   if(filled>4096)return null;
   text=bytes.subarray(0,filled).toString('utf8');
  }finally{fs.closeSync(fd)}
  const owner=JSON.parse(text);
  if(!owner||!Number.isSafeInteger(owner.pid)||owner.pid<=0||typeof owner.token!=='string'||!owner.token||!Number.isFinite(Date.parse(owner.startedAt)))return null;
  return owner;
 }catch{return null}
}
// Only the Windows packager publishes. A single CREATE_NEW handle occupies the
// legacy directory name too. Allow reading, deny writing/renaming/removing.
// DeleteOnClose releases that object, never a later lookup of a pathname.
// The child waits for EOF on stdin, including when the parent dies.
const holdPublication=`
$ErrorActionPreference='Stop'
$handle=[IO.FileStream]::new($env:KINAN_PUBLICATION_PATH,[IO.FileMode]::CreateNew,
 [IO.FileAccess]::ReadWrite,[IO.FileShare]::Read,4096,[IO.FileOptions]::DeleteOnClose)
try {
 $bytes=[Text.Encoding]::ASCII.GetBytes($env:KINAN_PUBLICATION_ID)
 $handle.Write($bytes,0,$bytes.Length)
 $handle.Flush()
 [Console]::WriteLine('ready')
 [void][Console]::ReadLine()
} finally { $handle.Dispose() }
`;
function statEntry(file){
 try{return fs.lstatSync(file,{bigint:true})}catch(error){if(error.code!=='ENOENT')throw error;return null}
}
function objectId(s){
 if(!s||!s.ino||s.isSymbolicLink())throw Error('Unsupported VPN output object');
 return [s.dev,s.ino,s.birthtimeNs].join('/');
}
async function acquirePublication(lock){
 if(process.platform!=='win32')throw Error('Windows is required for exclusive VPN publication');
 const prior=statEntry(lock);
 if(prior){
  // Legacy locks are diagnostic only. Never reclaim one, even if the PID looks stale.
  const owner=prior.isDirectory()&&statEntry(path.join(lock,'owner.json'))?.isFile()?readLockOwner(lock):null;
  let stale=false;
  if(owner)try{process.kill(owner.pid,0)}catch(e){stale=e.code==='ESRCH'}
  throw Error((stale?'Stale VPN publishing lock':'VPN output is being published or ownership is unknown')+
    ' at '+lock+'; left untouched for manual review');
 }
 const record=JSON.stringify({pid:process.pid,token:crypto.randomUUID(),startedAt:new Date().toISOString()});
 const child=require('node:child_process').spawn(path.join(windows,'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoLogo','-NoProfile','-NonInteractive','-Command',holdPublication],{
   windowsHide:true,shell:false,stdio:['pipe','pipe','ignore'],
   env:{...process.env,KINAN_PUBLICATION_PATH:path.resolve(lock),KINAN_PUBLICATION_ID:record}
  });
 let exited=false,broken=false,fd;
 child.stdin.on('error',()=>{broken=true});
 const closed=new Promise(resolve=>child.once('close',code=>{exited=true;resolve(code)}));
 const release=async()=>{
  try{if(fd!==undefined)fs.closeSync(fd)}finally{child.stdin.end()}
  if(await closed!==0)throw Error('VPN lock holder stopped unexpectedly at '+lock+'; verify outputs manually');
 };
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('lock timeout')),15000);
   timer.unref();
   child.once('error',reject);
   child.stdout.setEncoding('ascii');
   let message='';
   child.stdout.on('data',chunk=>{
    message+=chunk;
    if(message.length>128){clearTimeout(timer);reject(Error('unexpected lock response'));return}
    if(message.includes('\n')){clearTimeout(timer);if(message.trim()==='ready')resolve();else reject(Error('bad lock handshake'))}
   });
   closed.then(()=>{clearTimeout(timer);reject(Error('lock unavailable'))});
  });
  // Pin the same object in this process until the final operation completes.
  fd=fs.openSync(lock,'r');
  const id=objectId(fs.fstatSync(fd,{bigint:true})),bytes=Buffer.alloc(record.length+1);
  const verify=()=>{
   const current=statEntry(lock);
   if(exited||broken||child.exitCode!==null||!current?.isFile()||objectId(current)!==id||
      fs.readSync(fd,bytes,0,bytes.length,0)!==record.length||bytes.toString('ascii',0,record.length)!==record)
    throw Error('VPN publication ownership lost at '+lock+'; inspect staging manually');
  };
  verify();
  return {verify,release};
 }catch(cause){
  try{if(fd!==undefined)fs.closeSync(fd)}finally{child.stdin.end()}
  throw Error('Cannot establish exclusive VPN publication at '+lock+'; left untouched for manual review',{cause});
 }
}
// Compare directory identity plus its immediate inputs. Retain the entire old
// tree, including unfamiliar contents. No recursive deletion during publication.
function snapshot(dir){
 const s=statEntry(dir);if(!s)return null;
 if(!s.isDirectory())throw Error('VPN output destination is not a directory: '+dir);
 return JSON.stringify([objectId(s),fs.readdirSync(dir).sort().map(name=>{
  const file=path.join(dir,name),item=statEntry(file);
  return [name,objectId(item),String(item.size),String(item.mtimeNs),String(item.ctimeNs)];
 })]);
}
async function stageVpnOutput(destination,produce,{rename=fs.renameSync,warn=console.warn}={}){
 const parent=path.dirname(destination),lock=destination+'.publishing';
 fs.mkdirSync(parent,{recursive:true});
 // Acquisition is asynchronous. A later publisher must not silently adopt
 // an output installed while its own lock holder was starting up.
 const prior=snapshot(destination);
 const lease=await acquirePublication(lock);
 let temporary,previous,archived=false;
 try{
  if(snapshot(destination)!==prior)throw Error('VPN output changed while acquiring lock at '+destination);
  for(const entry of fs.readdirSync(parent)){
   if(!entry.startsWith('.vpn-build-'))continue;
   const candidate=path.join(parent,entry),orphan=path.join(candidate,'previous');
   if(statEntry(candidate)?.isDirectory()&&statEntry(orphan)?.isDirectory())
    warn('Possible previous VPN output left untouched at '+orphan+'; verify ownership manually');
  }
  temporary=fs.mkdtempSync(path.join(parent,'.vpn-build-'));
  const next=path.join(temporary,'next'),tempId=objectId(statEntry(temporary));
  previous=path.join(temporary,'previous');
  fs.mkdirSync(next);
  const nextId=objectId(statEntry(next));
  const check=(dir,expected)=>{
   if(objectId(statEntry(temporary))!==tempId||snapshot(dir)!==expected)
    throw Error('VPN output changed at '+dir+'; inspect '+temporary);
   lease.verify();
  };
  await produce(next);
  lease.verify();
  if(objectId(statEntry(next))!==nextId)throw Error('VPN staging changed at '+next);
  const names=fs.readdirSync(next);
  if(names.length!==VPN_OUTPUTS.length||!VPN_OUTPUTS.every(name=>names.includes(name)))throw Error('Unexpected VPN build output set');
  for(const name of names){
   const stat=fs.lstatSync(path.join(next,name));
   if(!stat.isFile()||!stat.size)throw Error('Invalid VPN build output: '+name);
  }
  const ready=snapshot(next);
  check(previous,null);
  check(destination,prior);
  if(prior){
   rename(destination,previous);archived=true;
   check(previous,prior);
  }
  try{
   check(next,ready);
   check(destination,null);
   // Windows directory rename refuses an existing destination. Never replace
   // a competitor that appeared in the gap, including during rollback.
   rename(next,destination);
  }catch(error){
   if(archived)try{
    check(previous,prior);check(destination,null);
    rename(previous,destination);archived=false;check(destination,prior);
   }catch(rollback){throw Error('VPN output rollback refused or failed; inspect '+previous+' and '+destination,{cause:rollback})}
   throw error;
  }
  check(destination,ready);
  if(archived)check(previous,prior);
 }finally{
  try{
   if(archived)warn('Previous VPN output retained at '+previous);
   else if(temporary&&statEntry(temporary))warn('VPN staging retained at '+temporary);
  }finally{await lease.release()}
 }
}
async function buildInto(output){
 const source='https://download.wireguard.com/windows-client/wireguard-amd64-'+version+'.msi',msi=path.join(cache,'wireguard-amd64-'+version+'.msi');
 if(!fs.existsSync(msi))await download(source,msi);
 const manifest=withVerifiedMsiExtraction({cacheDir:cache,msi,msiVersion:version,verify:signature,extract:(msi,unpack)=>{
  // msiexec parses TARGETDIR itself; preserve verbatim quoting for paths with spaces or parentheses.
  try{execFileSync(path.join(windows,'System32/msiexec.exe'),['/a','"'+msi+'"','/qn','TARGETDIR="'+unpack+'"'],{stdio:'inherit',shell:false,windowsVerbatimArguments:true})}catch(e){if(e.status!==3010)throw e}
 }},(unpack,msiSha256)=>{
  const record={provider:'WireGuard LLC',version,source,msiSha256};
  for(const name of ['wireguard.exe','wg.exe']){
   const files=find(unpack,name);
   if(files.length!==1)throw Error('Expected exactly one '+name);
   signature(files[0]);
   fs.copyFileSync(files[0],path.join(output,name));
   record[name]=hash(files[0]);
  }
  return record;
 });
 const tools=execFileSync(path.join(output,'wg.exe'),['--version'],{encoding:'utf8',shell:false}).match(/v(\d+\.\d+\.\d+)/)?.[1];
 if(tools!==TOOLS.version)throw Error('Unexpected WireGuard tools version: '+tools);
 const name='wireguard-tools-'+TOOLS.commit+'.zip',toolsSource='https://git.zx2c4.com/wireguard-tools/snapshot/'+name;
 const archive=path.join(cache,name);
 const zip=await ensurePinnedArchive(archive,{archiveUrl:toolsSource,sha256:TOOLS.sha256});
 const tmp=fs.mkdtempSync(path.join(cache,'source-check-'));
 try{
  const checked=path.join(tmp,name);
  fs.writeFileSync(checked,zip,{flag:'wx'});
  const list=execFileSync(path.join(windows,'System32/tar.exe'),['-tf',checked],{encoding:'utf8',shell:false});
  if(!/\/COPYING(?:\r?\n|$)/.test(list))throw Error('Missing corresponding source license');
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
 fs.writeFileSync(path.join(output,name),zip);
 fs.copyFileSync(path.join(root,'windows/vpn-LICENSE.txt'),path.join(output,'LICENSE.txt'));
 Object.assign(manifest,{wireguardToolsVersion:tools,wireguardToolsCommit:TOOLS.commit,wireguardToolsSource:toolsSource,wireguardToolsSourceSha256:TOOLS.sha256});
 fs.writeFileSync(path.join(output,'provenance.json'),JSON.stringify(manifest,null,2));
 const compiler=path.join(windows,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),broker=path.join(output,'KINAN VPN Broker.exe');
 execFileSync(compiler,['/nologo','/target:exe','/platform:x64','/optimize+','/reference:System.Web.Extensions.dll','/reference:System.Security.dll','/reference:System.ServiceProcess.dll','/out:'+broker,path.join(root,'windows/vpn-broker.cs')],{stdio:'inherit',shell:false});
 execFileSync(broker,['--self-test'],{stdio:'inherit',shell:false});
 execFileSync(broker,['--verify-runtime'],{stdio:'inherit',shell:false});
 await bundleBrowserTunnel(output);
}
async function build(){
 if(process.platform!=='win32')throw Error('Windows is required to build the embedded VPN component.');
 fs.mkdirSync(cache,{recursive:true});
 await stageVpnOutput(output,buildInto);
 console.log('Embedded VPN ready: official signatures verified, GPL corresponding source included, native broker self-test passed. No separate WireGuard client installed.');
}
if(require.main===module)build().catch(error=>{console.error(error.message);process.exitCode=1});
module.exports={WIREGUARD_VERSION:version,WIREPROXY,TOOLS,ensurePinnedArchive,withVerifiedMsiExtraction,stageVpnOutput,VPN_OUTPUTS};
