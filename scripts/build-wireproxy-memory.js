'use strict';
// Reproducible Windows Wireproxy fork. Source and toolchain verified before extraction.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const WIREPROXY=Object.freeze({
 version:'1.1.3-kinan-stdin1',upstreamVersion:'1.1.3',
 upstreamCommit:'31a9a34498267d7fb8aeff05aba79d929b15eb39',
 source:'https://github.com/whyvl/wireproxy/archive/refs/tags/v1.1.3.tar.gz',
 sourceSha256:'b62e925d9efe402a14c6501dfa56137c49ece6a5be264095295d2565d747b1c7',
 patchSha256:'47fed54a29e4777650e89c70949a902190255fff8857e1939e81b468f69d5849',
 goSumSha256:'292529cd06fad84436ccdde6f446abbd74ca6a1587d14bbabbccf9bfa45cfbbc',
 goVersion:'go1.26.5',goArchive:'https://go.dev/dl/go1.26.5.windows-amd64.zip',
 goArchiveSha256:'97e6b2a833b6d89f9ff17d25419ac0a7e3b482a044e9ab18cdef834bd834fd38',
 exeSha256:'a5e337f572cfc77090bdac2404d7e342d70ec57e2867e02cf0386633c1fda322',
 target:'windows/amd64',goAMD64:'v1',configProtocol:'stdin-length-be-v1'
});
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const expect=(file,sha)=>{if(digest(file)!==sha)throw Error('Wireproxy verified input mismatch: '+path.basename(file))};
const patch=path.join(__dirname,'wireproxy-stdin-1.patch');
const normalize=file=>fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'));
async function bundleMemoryWireproxy(output,cache,{ensurePinnedArchive,download}){
 expect(patch,WIREPROXY.patchSha256);
 const get=(url,file,max)=>download(url,file,max,10000,'follow');
 const tar=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
 const run=(exe,args,opts={})=>execFileSync(exe,args,{shell:false,windowsHide:true,stdio:'inherit',...opts});
 const srcArchive=path.join(cache,'wireproxy-1.1.3-source.tar.gz');
 await ensurePinnedArchive(srcArchive,{archiveUrl:WIREPROXY.source,sha256:WIREPROXY.sourceSha256,maxBytes:1024*1024,get});
 const temp=fs.mkdtempSync(path.join(cache,'wireproxy-memory-'));
 try{
  const stagedSource=path.join(temp,'source.tar.gz');fs.copyFileSync(srcArchive,stagedSource,fs.constants.COPYFILE_EXCL);
  expect(stagedSource,WIREPROXY.sourceSha256);
  run(tar,['-xf',stagedSource,'-C',temp]);
  const src=path.join(temp,'wireproxy-1.1.3');
  expect(path.join(src,'go.sum'),WIREPROXY.goSumSha256);
  run('git',['-c','core.autocrlf=false','apply','--check',patch],{cwd:src});
  run('git',['-c','core.autocrlf=false','apply',patch],{cwd:src});
  for(const relative of ['config.go','cmd/wireproxy/main.go'])normalize(path.join(src,relative));
  const goZip=path.join(cache,'go1.26.5.windows-amd64.zip');
  await ensurePinnedArchive(goZip,{archiveUrl:WIREPROXY.goArchive,sha256:WIREPROXY.goArchiveSha256,maxBytes:80*1024*1024,get});
  const stagedGo=path.join(temp,'go.zip');fs.copyFileSync(goZip,stagedGo,fs.constants.COPYFILE_EXCL);
  expect(stagedGo,WIREPROXY.goArchiveSha256);
  // Windows tar.exe cannot decode two Unicode regression-test filenames in
  // this ZIP; .NET preserves every verified archive entry.
  const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const extractGo=`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$base=[IO.Path]::GetFullPath($env:KINAN_GO_DEST).TrimEnd([IO.Path]::DirectorySeparatorChar)+[IO.Path]::DirectorySeparatorChar
$zip=[IO.Compression.ZipFile]::OpenRead($env:KINAN_GO_ZIP)
$files=0
try {
 foreach($entry in $zip.Entries){
  if(!$entry.Name){continue}
  $target=[IO.Path]::GetFullPath([IO.Path]::Combine($base,$entry.FullName))
  if(!$target.StartsWith($base,[StringComparison]::OrdinalIgnoreCase)){throw 'Unsafe ZIP entry'}
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
  [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target,$false)
  $files++
 }
 if($files -ne 15026){throw 'Unexpected Go archive manifest'}
} finally {$zip.Dispose()}
`;
  run(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',extractGo],{env:{...process.env,KINAN_GO_DEST:temp,KINAN_GO_ZIP:stagedGo}});
  const go=path.join(temp,'go','bin','go.exe');
  const env={...process.env,GOENV:'off',GOWORK:'off',GOTOOLCHAIN:'local',
   GOPATH:path.join(temp,'gopath'),GOMODCACHE:path.join(temp,'gomodcache'),GOCACHE:path.join(temp,'gocache'),
   GOPROXY:'https://proxy.golang.org',GOSUMDB:'sum.golang.org',GOPRIVATE:'',GONOSUMDB:'',GOINSECURE:'',GOVCS:'*:off',
   CGO_ENABLED:'0',GOOS:'windows',GOARCH:'amd64',GOAMD64:'v1',GOFLAGS:''};
  delete env.GOROOT;delete env.GOEXPERIMENT;delete env.GIT_CONFIG_COUNT;
  const goVersion=execFileSync(go,['version'],{env,encoding:'utf8',shell:false,windowsHide:true}).trim();
  if(goVersion!=='go version '+WIREPROXY.goVersion+' windows/amd64')throw Error('Unexpected Wireproxy Go version');
  run(go,['mod','download'],{cwd:src,env});expect(path.join(src,'go.sum'),WIREPROXY.goSumSha256);
  run(go,['mod','verify'],{cwd:src,env});
  const exe=path.join(temp,'wireproxy.exe');
  run(go,['build','-mod=readonly','-buildvcs=false','-trimpath','-ldflags','-s -w -X main.version='+WIREPROXY.version+' -X main.arch=amd64','-o',exe,'./cmd/wireproxy/'],{cwd:src,env:{...env,GOPROXY:'off'}});
  expect(exe,WIREPROXY.exeSha256);
  run(process.execPath,[path.join(__dirname,'wireproxy-parser-only-qa.js'),exe]);
  const verifiedVersion=execFileSync(exe,['--version'],{encoding:'utf8',shell:false,windowsHide:true}).trim();
  if(verifiedVersion!=='wireproxy, version '+WIREPROXY.version)throw Error('Unexpected memory Wireproxy version');
  const license=path.join(src,'LICENSE');
  if(!/permission to use, copy, modify, and(?:\/or)? distribute this software for any purpose/i.test(fs.readFileSync(license,'utf8').replace(/\s+/g,' ')))throw Error('Unexpected Wireproxy licence');
  fs.copyFileSync(exe,path.join(output,'wireproxy.exe'));fs.copyFileSync(license,path.join(output,'wireproxy-LICENSE.txt'));
  fs.writeFileSync(path.join(output,'wireproxy-provenance.json'),JSON.stringify({...WIREPROXY,verifiedVersion},null,2));
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
 console.log('In-browser VPN: reproducibly built, pinned stdin-only Wireproxy '+WIREPROXY.version);
}
function verifyMemoryWireproxy(file){
 expect(file,WIREPROXY.exeSha256);
 const provenanceFile=path.join(path.dirname(file),'wireproxy-provenance.json');
 if(fs.statSync(provenanceFile).size>8192)throw Error('Oversized Wireproxy provenance');
 const provenance=JSON.parse(fs.readFileSync(provenanceFile,'utf8'));
 for(const [name,value] of Object.entries(WIREPROXY))if(provenance[name]!==value)throw Error('Wireproxy provenance mismatch: '+name);
 if(provenance.verifiedVersion!=='wireproxy, version '+WIREPROXY.version)throw Error('Wireproxy version evidence mismatch');
}
module.exports={WIREPROXY,bundleMemoryWireproxy,verifyMemoryWireproxy};
