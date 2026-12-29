'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');

function findMpCmdRun(){
  if(process.platform!=='win32')throw Error('Microsoft Defender EXE verification requires Windows');
  const candidates=[];
  const platformRoot=path.join(
    process.env.ProgramData||'C:\\ProgramData',
    'Microsoft','Windows Defender','Platform'
  );
  try{
    const dirs=fs.readdirSync(platformRoot,{withFileTypes:true})
      .filter(entry=>entry.isDirectory())
      .map(entry=>entry.name)
      .sort((a,b)=>b.localeCompare(a,undefined,{numeric:true,sensitivity:'base'}));
    for(const dir of dirs)candidates.push(path.join(platformRoot,dir,'MpCmdRun.exe'));
  }catch{}
  candidates.push(path.join(
    process.env.ProgramFiles||'C:\\Program Files',
    'Windows Defender','MpCmdRun.exe'
  ));
  const found=candidates.find(file=>{
    try{return fs.statSync(file).isFile()}catch{return false}
  });
  if(!found)throw Error('Microsoft Defender MpCmdRun.exe was not found');
  return found;
}

function sha256(file){
  const hash=crypto.createHash('sha256');
  const fd=fs.openSync(file,'r');
  const buffer=Buffer.allocUnsafe(1024*1024);
  try{
    for(;;){
      const size=fs.readSync(fd,buffer,0,buffer.length,null);
      if(size===0)break;
      hash.update(buffer.subarray(0,size));
    }
  }finally{fs.closeSync(fd)}
  return hash.digest('hex');
}

function expectedExecutables(root,version){
  if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
    throw Error('Invalid package version');
  const dist=path.join(root,'dist');
  return[
    path.join(dist,'KINAN-Browser-Setup-v'+version+'-x64.exe'),
    path.join(dist,'KINAN-Browser-Portable-v'+version+'-x64.exe')
  ];
}

function scanFile(mpcmd,file){
  try{
    const output=execFileSync(mpcmd,[
      '-Scan','-ScanType','3','-File',file
    ],{
      encoding:'utf8',
      windowsHide:true,
      shell:false,
      timeout:180000,
      maxBuffer:512*1024
    });
    return String(output||'');
  }catch(error){
    const details=[error.stdout,error.stderr].filter(Boolean).join('\n').trim();
    if(details)console.error(details.slice(0,8000));
    throw Error('Microsoft Defender scan failed or reported a problem');
  }
}

function verifyWindowsBuild(root=path.resolve(__dirname,'..')){
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const files=expectedExecutables(root,pkg.version);
  for(const file of files){
    if(!fs.statSync(file,{throwIfNoEntry:false})?.isFile())
      throw Error('Missing expected Windows executable: '+file);
  }

  const mpcmd=findMpCmdRun();
  const lines=[];
  for(const file of files){
    const before=sha256(file);
    console.log('DEFENDER_SCAN_START '+path.basename(file));
    scanFile(mpcmd,file);
    if(!fs.existsSync(file))
      throw Error('EXE disappeared after Defender scan; it may have been quarantined: '+file);
    const after=sha256(file);
    if(before!==after)throw Error('EXE changed during Defender scan: '+file);
    lines.push(after+'  '+path.basename(file));
    console.log('DEFENDER_EXE_RESULT=SCAN_COMPLETED '+path.basename(file));
  }

  const report=path.join(root,'dist','SHA256SUMS.txt');
  fs.writeFileSync(report,lines.join('\r\n')+'\r\n','ascii');
  console.log('SHA256 checksums: '+report);
  console.warn('Completed Defender scans do not prove the application is safe, signed, or independently audited.');
  return true;
}

if(require.main===module){
  try{verifyWindowsBuild()}
  catch(error){
    console.error('[UNVERIFIED] '+error.message);
    console.error('Do not run or distribute these EXEs until security verification succeeds.');
    process.exitCode=1;
  }
}

module.exports={findMpCmdRun,expectedExecutables,sha256,scanFile,verifyWindowsBuild};
