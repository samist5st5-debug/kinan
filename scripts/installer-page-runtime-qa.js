'use strict';
// Native page QA; CI may install a tiny test payload that is never launched or distributed.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..'),compileOnly=process.argv.includes('--compile-only');
const lifecycle=process.argv.includes('--lifecycle-fixture');
if(lifecycle&&(process.env.GITHUB_ACTIONS!=='true'||process.platform!=='win32'))throw Error('Lifecycle fixture is restricted to isolated Windows CI.');
if(process.platform!=='win32'&&!compileOnly)throw Error('Native page QA requires Windows.');
const work=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'kinan-page-qa-'));
if(!fs.existsSync(path.join(root,'build/installer/kinan-setup-ui.dll')))throw Error('Build the native UI before page QA.');
require('app-builder-lib');
const {NsisTarget}=require('app-builder-lib/out/targets/nsis/NsisTarget');
const {getMakeNsisPath}=require('app-builder-lib/out/toolsets/windows');
const {CancellationToken}=require('builder-util-runtime');
(async()=>{
 let serial=0;const target=Object.create(NsisTarget.prototype),pkg=require('../package.json');
 target.options=pkg.build.nsis;
 target.packager={config:pkg.build,info:{cancellationToken:new CancellationToken(),buildResourcesDir:path.join(root,'build')},
  getResource:async value=>value?path.resolve(root,value):null,getTempFile:async name=>path.join(work,(++serial)+'-'+name)};
 const header=await target.computeCommonInstallerScriptHeader();
 const compiler=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 const payload=path.join(work,'compile-only.7z');
 if(lifecycle){
  for(const hive of ['HKCU','HKLM']){const probe=cp.spawnSync('reg.exe',['query',hive+'\\Software\\6140c568-c359-59c1-9d81-129511e30b9a'],{windowsHide:true});if(probe.status===0)throw Error('Refusing a lifecycle fixture on a machine with an existing KINAN installation.');}
  const files=path.join(work,'payload');fs.mkdirSync(files);const source=path.join(work,'fixture.cs');fs.writeFileSync(source,'class Fixture { static void Main() { System.IO.File.WriteAllText(System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory,"qa-launched.txt"),"launched"); } }');
  cp.execFileSync(compiler,['/nologo','/target:winexe','/out:'+path.join(files,'KINAN Browser.exe'),source],{stdio:'inherit'});
  await require('app-builder-lib/out/targets/archive').archive('7z',payload,files,{compression:'store',withoutDir:true,installTimeDecodable:true});
 }else fs.writeFileSync(payload,'Compile-only payload; never run or distribute this installer.');
 const defines={APP_ID:'com.kinan.browser',APP_GUID:'6140c568-c359-59c1-9d81-129511e30b9a',UNINSTALL_APP_KEY:'6140c568-c359-59c1-9d81-129511e30b9a',PRODUCT_NAME:'KINAN Browser',PRODUCT_FILENAME:'KINAN Browser',APP_FILENAME:'KINAN Browser',APP_DESCRIPTION:'KINAN Browser',VERSION:pkg.version,PROJECT_DIR:root,BUILD_RESOURCES_DIR:path.join(root,'build'),APP_PACKAGE_NAME:'kinan-browser',MUI_ICON:path.join(root,'windows/installer/nsis/installerIcon.ico'),MUI_UNICON:path.join(root,'windows/installer/nsis/uninstallerIcon.ico'),APP_64:payload,APP_64_NAME:'compile-only.7z',APP_64_HASH:require('node:crypto').createHash('sha512').update(fs.readFileSync(payload)).digest('hex').toUpperCase(),APP_64_UNPACKED_SIZE:'1',COMPANY_NAME:'KINAN',APP_INSTALLER_STORE_FILE:'kinan-browser-updater\\installer.exe',COMPRESSION_METHOD:'7z',MULTIUSER_INSTALLMODE_ALLOW_ELEVATION:null,INSTALL_MODE_PER_ALL_USERS_REQUIRED:null,SHORTCUT_NAME:'KINAN Browser',UNINSTALL_DISPLAY_NAME:'KINAN Browser '+pkg.version,DO_NOT_CREATE_DESKTOP_SHORTCUT:null,DO_NOT_CREATE_START_MENU_SHORTCUT:null,UNINSTALLER_ICON:path.join(root,'windows/installer/nsis/uninstallerIcon.ico'),ESTIMATED_SIZE:'1',COMPRESS:'auto',UNINSTALLER_OUT_FILE:''};
 const script=header+'\nOutFile "'+path.join(work,'PAGE-FIXTURE-NEVER-DISTRIBUTE.exe')+'"\nUnicode true\n'+fs.readFileSync(path.join(root,pkg.build.nsis.script),'utf8');
 fs.writeFileSync(path.join(work,'preflight.nsi'),script);
 const bin=await getMakeNsisPath();
 const args=['-WX','-V2','-INPUTCHARSET','UTF8',...Object.entries(defines).map(([k,v])=>'-D'+k+(v===null?'':'='+v)),'-X!addincludedir "'+path.join(root,'node_modules/app-builder-lib/templates/nsis')+'"','-'];
 const r=cp.spawnSync(bin.path,args,{input:script,cwd:path.join(root,'node_modules/app-builder-lib/templates/nsis'),env:{...process.env,...bin.env},encoding:'utf8'});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');if(r.error||r.status!==0)throw r.error||Error('NSIS page fixture compilation failed');
 if(compileOnly){console.log('PASS NSIS compiler (fixture only; no Windows interaction).');return;}
 const driver=path.join(work,'page-driver.exe');
 cp.execFileSync(compiler,['/nologo','/target:exe','/reference:System.Drawing.dll','/out:'+driver,path.join(root,'windows/installer/qa-driver.cs')],{stdio:'inherit'});
 for(const language of ['1033','1025'])for(const page of ['ready']){
  const target=path.join(work,'cancel-'+language+'-'+page),out=path.join(root,'docs/screenshots/installer','page-fixture-'+language+'-'+page);fs.mkdirSync(out,{recursive:true});
  cp.execFileSync(driver,[path.join(work,'PAGE-FIXTURE-NEVER-DISTRIBUTE.exe'),target,out,language,'0',page],{stdio:'inherit',timeout:45000});
 }
 if(lifecycle)for(const [language,choice]of [['1033','0'],['1025','1']]){
  const target=path.join(work,'installed-'+language),out=path.join(root,'docs/screenshots/installer','lifecycle-fixture-'+language);fs.mkdirSync(out,{recursive:true});
  try{
   const setup=path.join(work,'PAGE-FIXTURE-NEVER-DISTRIBUTE.exe');
   cp.execFileSync(driver,[setup,target,out,language,choice,...(language==='1033'?['launch-marker']:[])],{stdio:'inherit',timeout:150000});
   require('./installer-update-runtime-qa.js')({setup,target,driver,choice,output:out});
   // The remover's own pages: cancel leaves everything; then a real removal through the pages (profile kept).
   cp.execFileSync(driver,['--uninstall-cancel',target,out,language],{stdio:'inherit',timeout:60000});
   cp.execFileSync(driver,['--uninstall-ui',target,out,language],{stdio:'inherit',timeout:150000});
  }
  finally{const uninstall=path.join(target,'Uninstall KINAN Browser.exe');if(fs.existsSync(uninstall))cp.execFileSync(uninstall,['/S','/currentuser'],{stdio:'inherit',timeout:60000});}
  // NSIS first launches a temporary remover and exits; await the real child.
  const removedBy=Date.now()+60000;
  while(fs.existsSync(path.join(target,'KINAN Browser.exe'))&&Date.now()<removedBy)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100);
  if(fs.existsSync(path.join(target,'KINAN Browser.exe')))throw Error('Fixture remover left its test application behind.');
 }
 fs.rmSync(work,{recursive:true,force:true});
 console.log(lifecycle?'PASS native pages, both languages, installation, remover pages (cancel and removal, profile kept) and silent removal with a tiny CI fixture.':'PASS native ready page, both languages and cancellation; no payload installed.');
})().catch(e=>{console.error(e);process.exitCode=1});
