'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
if(process.platform!=='win32')throw Error('Native installer QA requires Windows.');
if(process.env.GITHUB_ACTIONS!=='true')throw Error('Full install/launch/update QA requires isolated Windows CI. Use the page-only QA for local checks.');
const root=path.join(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'KINAN-installer-qa-')),pkg=require('../package.json');
const setup=path.join(root,'dist','KINAN-Browser-Setup-v'+pkg.version+'-x64.exe');
const compiler=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe'),driver=path.join(dir,'installer-driver.exe');
execFileSync(compiler,['/nologo','/target:exe','/reference:System.Drawing.dll','/out:'+driver,path.join(root,'windows/installer/qa-driver.cs')],{stdio:'inherit'});
for(const [language,choice]of [['1033','0'],['1025','1']]){
 for(const page of ['ready']){
  const cancelled=path.join(dir,'cancel-'+language+'-'+page),out=path.join(root,'docs/screenshots/installer','cancel-'+language+'-'+page);fs.mkdirSync(out,{recursive:true});
  execFileSync(driver,[setup,cancelled,out,language,choice,page],{stdio:'inherit',timeout:45000});
 }
 const target=path.join(dir,'install-'+language),out=path.join(root,'docs/screenshots/installer','native-'+language);fs.mkdirSync(out,{recursive:true});
 try{
  execFileSync(driver,[setup,target,out,language,choice,...(language==='1033'?['launch']:[])],{stdio:'inherit',timeout:240000});
  require('./installer-update-runtime-qa.js')({setup,target,driver,choice,output:out});
 }
 finally{
  const uninstall=path.join(target,'Uninstall KINAN Browser.exe');
  if(fs.existsSync(uninstall))execFileSync(uninstall,['/S','/currentuser'],{stdio:'inherit',timeout:90000});
 }
 // NSIS first launches a temporary remover and exits; await the real child.
 const removedBy=Date.now()+60000;
 while(fs.existsSync(path.join(target,'KINAN Browser.exe'))&&Date.now()<removedBy)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100);
 if(fs.existsSync(path.join(target,'KINAN Browser.exe')))throw Error('Uninstaller left the executable behind.');
}
console.log('PASS actual NSIS installation/uninstallation/update: three native pages, Arabic/English, cancellation without destination creation, opt-in defaults, shortcut combinations, no old consent value, default-app registration, launch-on/off, previous-remover execution and profile preservation. Same-version update tested; Windows 10/11 devices, actual OS DPI changes, migration from an older release, live VPN and native UAC still require separate validation.');
