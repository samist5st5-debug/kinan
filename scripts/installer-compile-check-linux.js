'use strict';
// Linux-only compile check for the native installer pieces (not part of npm run check, not a Windows test):
//  - windows/installer/setup-ui.cpp with mingw-w64 (i686, like the x86 NSIS host) -> build/installer/kinan-setup-ui.dll
//  - windows/installer/qa-driver.cs with mono mcs
//  - the whole NSIS script (setup + remover pages) through installer-page-runtime-qa.js --compile-only, using the
//    system makensis with the pinned builder's NSIS bundle (stubs, plug-ins, includes).
// Needs: apt install g++-mingw-w64-i686 mono-mcs libmono-system-drawing4.0-cil nsis
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
if(process.platform!=='linux')throw Error('Linux helper; on Windows use npm run build:installer-ui and installer-page-runtime-qa.js.');
const root=path.join(__dirname,'..'),src=path.join(root,'windows','installer'),out=path.join(root,'build','installer');
const run=(cmd,args,opts={})=>{const r=cp.spawnSync(cmd,args,{encoding:'utf8',...opts});if(r.error||r.status!==0){process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');throw r.error||Error(cmd+' failed')}return r};
fs.mkdirSync(out,{recursive:true});
// The two includes build-installer-ui.js generates from the pinned builder (it refuses to run off Windows).
const assisted=fs.readFileSync(require.resolve('app-builder-lib/templates/nsis/assistedInstaller.nsh'),'utf8');
fs.writeFileSync(path.join(out,'initMultiUser.nsh'),'; Generated from pinned electron-builder assistedInstaller.nsh; do not edit.\n'+assisted.match(/^!macro initMultiUser\r?\n[\s\S]*?^!macroend/m)[0]+'\n');
const files=fs.readFileSync(require.resolve('app-builder-lib/templates/nsis/include/installer.nsh'),'utf8'),embedded='File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"';
if(!files.includes(embedded))throw Error('Pinned builder uninstaller insertion was not found.');
fs.writeFileSync(path.join(out,'applicationFiles.nsh'),files.replace(embedded,'WriteUninstaller "$INSTDIR\\${UNINSTALL_FILENAME}"'));
const dll=path.join(out,'kinan-setup-ui.dll');
const cc=run('i686-w64-mingw32-g++',['-std=c++17','-municode','-shared','-O2','-Wall','-static','-o',dll,path.join(src,'setup-ui.cpp'),path.join(src,'setup-ui.def'),
 '-lgdiplus','-lcomctl32','-luxtheme','-luser32','-lgdi32','-lshell32','-lole32','-ladvapi32']);
const exported=run('i686-w64-mingw32-objdump',['-p',dll]).stdout;
for(const name of fs.readFileSync(path.join(src,'setup-ui.def'),'utf8').split(/\r?\n/).slice(2).map(s=>s.trim()).filter(Boolean))
 if(!new RegExp('\\b'+name+'\\r?$','m').test(exported))throw Error('DLL does not export '+name);
console.log('PASS setup-ui.cpp compiles with mingw-w64 i686'+(cc.stderr.trim()?' (warnings below)':'')+'; all .def exports present.');
if(cc.stderr.trim())process.stderr.write(cc.stderr);
run('mcs',['-nologo','-r:System.Drawing.dll','-out:'+path.join(os.tmpdir(),'kinan-qa-driver.exe'),path.join(src,'qa-driver.cs')]);
console.log('PASS qa-driver.cs compiles with mcs.');
// System makensis + the pinned bundle's data (the bundle's own makensis is x86-64 only).
const bundle=path.join(os.homedir(),'.cache','electron-builder','nsis-3.0.4.1');
const found=fs.existsSync(bundle)&&fs.readdirSync(bundle).map(d=>path.join(bundle,d)).find(d=>fs.existsSync(path.join(d,'Stubs')));
if(!found)throw Error('Run an electron-builder NSIS build once so its nsis-3.0.4.1 bundle is cached.');
const overlay=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-nsis-'));fs.mkdirSync(path.join(overlay,'linux'));
for(const entry of fs.readdirSync(found))if(entry!=='linux')fs.symlinkSync(path.join(found,entry),path.join(overlay,entry));
fs.symlinkSync(run('sh',['-c','command -v makensis']).stdout.trim(),path.join(overlay,'linux','makensis'));
try{run(process.execPath,[path.join(__dirname,'installer-page-runtime-qa.js'),'--compile-only'],{stdio:'inherit',env:{...process.env,ELECTRON_BUILDER_NSIS_DIR:overlay}})}
finally{fs.rmSync(overlay,{recursive:true,force:true})}
console.log('PASS NSIS setup and remover script compile (makensis -WX). Compile only: nothing here runs on Windows.');
