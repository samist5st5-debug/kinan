'use strict';
// Real NSIS update in an isolated Windows runner, using the already installed
// candidate. This checks the update path, not migration from an older release.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
module.exports=function verifySilentUpdate({setup,target,driver,choice,output}){
 if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true')throw Error('Silent update QA requires isolated Windows CI.');
 const obsolete=path.join(target,'obsolete-installer-qa.txt');fs.writeFileSync(obsolete,'Old installation file: must be removed by the previous uninstaller.');
 const profile=path.join(process.env.APPDATA,'KINAN Browser');fs.mkdirSync(profile,{recursive:true});
 const sentinel=path.join(profile,'installer-qa-'+require('node:crypto').randomUUID()+'.json');
 const saved=JSON.stringify({kind:'isolated installer update fixture',preserve:true});fs.writeFileSync(sentinel,saved);
 try{
  const started=Date.now(),run=spawnSync(setup,['/S','/currentuser','--updated','/D='+target],{stdio:'inherit',timeout:240000});
  console.log('Silent update finished: exit '+run.status+(run.error?' ('+run.error.message+')':'')+' after '+Math.round((Date.now()-started)/1000)+'s.');
  if(fs.existsSync(obsolete))console.log('Install folder after the update: '+fs.readdirSync(target).join(', '));
  assert.equal(run.status,0,'The silent update must finish successfully.');
  assert(!fs.existsSync(obsolete),'The update must run the previous uninstaller, not merely overwrite files.');
  assert.equal(fs.readFileSync(sentinel,'utf8'),saved,'Silent updates must preserve the existing profile.');
  execFileSync(driver,['--verify-installed',target,String(choice)],{stdio:'inherit',timeout:30000});
  fs.writeFileSync(path.join(output,'silent-update.json'),JSON.stringify({sameVersion:true,oldFilesRemoved:true,profilePreserved:true,optionsPreserved:true},null,2));
  console.log('PASS actual NSIS silent update: previous remover runs, old files removed, profile and shortcut choices preserved.');
 }finally{fs.rmSync(sentinel,{force:true});}
};
