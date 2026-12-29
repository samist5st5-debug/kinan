'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
if(process.platform!=='win32')throw Error('Windows is required to compile the native installer UI.');
const root=path.join(__dirname,'..'),output=path.join(root,'build','installer');fs.mkdirSync(output,{recursive:true});
// Custom page routing must retain the pinned builder's complete install-mode
// initialization (previous paths, /D, /currentuser, /allusers and UAC).
const assisted=fs.readFileSync(require.resolve('app-builder-lib/templates/nsis/assistedInstaller.nsh'),'utf8');
const init=assisted.match(/^!macro initMultiUser\r?\n[\s\S]*?^!macroend/m);
if(!init)throw Error('Pinned electron-builder install-mode initializer was not found.');
fs.writeFileSync(path.join(output,'initMultiUser.nsh'),'; Generated from pinned electron-builder assistedInstaller.nsh; do not edit.\n'+init[0]+'\n');
// nsis.script bypasses the builder's separate signed-uninstaller pass. Keep
// its extraction/registry/update code, generating the remover with NSIS itself.
const applicationFiles=fs.readFileSync(require.resolve('app-builder-lib/templates/nsis/include/installer.nsh'),'utf8');
const embeddedRemover='File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"';
if(!applicationFiles.includes(embeddedRemover))throw Error('Pinned builder uninstaller insertion was not found.');
fs.writeFileSync(path.join(output,'applicationFiles.nsh'),applicationFiles.replace(embeddedRemover,'WriteUninstaller "$INSTDIR\\${UNINSTALL_FILENAME}"'));
const vswhere=path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft Visual Studio','Installer','vswhere.exe');
let vc='';try{const vs=execFileSync(vswhere,['-latest','-products','*','-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64','-property','installationPath'],{encoding:'utf8'}).trim();vc=path.join(vs,'VC','Auxiliary','Build','vcvars32.bat')}catch{}
if(!fs.existsSync(vc))throw Error('Install the Visual Studio C++ Build Tools (Desktop development with C++) to compile the NSIS native UI.');
// Use a generated cmd file: paths are quoted, no shell interpolation of user data.
const build=path.join(output,'compile.cmd');
const src=path.join(root,'windows','installer');
fs.writeFileSync(build,'@echo off\r\ncall "'+vc+'"\r\nif errorlevel 1 exit /b 1\r\ncl.exe /nologo /LD /MT /O2 /EHsc /utf-8 /W4 "'+path.join(src,'setup-ui.cpp')+'" /link /DEF:"'+path.join(src,'setup-ui.def')+'" /OUT:"'+path.join(output,'kinan-setup-ui.dll')+'" /MACHINE:X86 gdiplus.lib comctl32.lib uxtheme.lib user32.lib gdi32.lib shell32.lib ole32.lib advapi32.lib\r\n');
execFileSync('cmd.exe',['/d','/c','.\\compile.cmd'],{cwd:output,stdio:'inherit',shell:false});
console.log('Native nsDialogs drawing library compiled (x86 for the NSIS host).');
// Check the same native renderer and bundled font files without launching setup.
const qaDir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'kinan-progress-qa-'));
try{
 const qa=path.join(qaDir,'progress-qa.cmd');
 fs.writeFileSync(qa,'@echo off\r\ncall "'+vc+'"\r\nif errorlevel 1 exit /b 1\r\ncl.exe /nologo /MT /O2 /EHsc /utf-8 /W4 "'+path.join(src,'qa-progress-numbers.cpp')+'" /Fe:progress-qa.exe /link /MACHINE:X86 gdiplus.lib comctl32.lib uxtheme.lib user32.lib gdi32.lib shell32.lib ole32.lib advapi32.lib\r\nif errorlevel 1 exit /b 1\r\nprogress-qa.exe "'+path.join(src,'fonts')+'"\r\nexit /b %errorlevel%\r\n');
 execFileSync('cmd.exe',['/d','/c','.\\progress-qa.cmd'],{cwd:qaDir,stdio:'inherit',shell:false});
}finally{
 // The fresh temporary compiler directory is flat. Never recursively remove a path.
 for(const entry of fs.readdirSync(qaDir,{withFileTypes:true})){
  if(entry.isFile())fs.unlinkSync(path.join(qaDir,entry.name));
 }
 fs.rmdirSync(qaDir);
}
