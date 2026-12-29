'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const pkg=JSON.parse(read('package.json'));
const lock=JSON.parse(read('package-lock.json'));
assert.match(pkg.version,/^\d+\.\d+\.\d+$/,'Each release carries a plain version number (scripts/bump-version.js raises it)');
assert.equal(lock.version,pkg.version,'The lockfile carries the same version');
assert.equal(require('./bump-version.js').next('0.9.2'),'0.9.3');assert.equal(require('./bump-version.js').next('0.9.9','minor'),'0.10.0');
assert.equal(pkg.devDependencies.electron,'github:castlabs/electron-releases#v45.5.0+wvcus','Electron must be pinned to the tested castlabs build (Widevine) 45.5.0');
assert.equal(pkg.devDependencies['electron-builder'],'26.17.0','Builder must be pinned');
assert.equal(lock.lockfileVersion,3,'Committed npm v3 lockfile is required');
assert.equal(lock.packages[''].version,pkg.version,'Lockfile and release version must match');
assert.deepEqual(lock.packages[''].devDependencies,pkg.devDependencies,
 'Lockfile must contain identical top-level dependency specs');
assert.equal(lock.packages['node_modules/electron'].version,'45.5.0+wvcus');
assert.equal(lock.packages['node_modules/electron-builder'].version,pkg.devDependencies['electron-builder']);
const build=read('BUILD_EXE.cmd'),preview=read('PREVIEW.cmd');
for(const [name,body] of [['BUILD_EXE.cmd',build],['PREVIEW.cmd',preview]]){
 assert(body.includes('npm.cmd ci'),name+' must install exactly committed dependencies');
 assert(!body.includes('npm.cmd install'),name+' must not silently upgrade dependencies');
}
// A folder downloaded from GitHub as a ZIP: no SSH key for the git+ssh Electron in the lock, maybe no Git, Python, EVS login or C++ tools.
for(const [phrase,why] of [['url.https://github.com/.insteadOf','the lock\'s git+ssh Electron must install over HTTPS without an SSH key'],
 ['Git.Git','a missing Git must be offered, since npm needs it for the GitHub Electron'],
 ['vswhere.exe','the C++ build tools for the installer UI must be checked before the long build'],
 ['castlabs_evs.account -n refresh','the EVS login must be checked before the long build, not fail at signing'],
 ['castlabs_evs.account reauth','an expired EVS login must be renewed in this window'],
 ['Unblock-File','files from a downloaded ZIP must lose the internet mark before building'],
 ['EVS_PYTHON','the signing hook must use the Python the build checked']]){
 assert(build.includes(phrase),'BUILD_EXE.cmd: '+why);
}
assert(!/^\s*echo[^\r\n]*[^\^][()]/im.test(build.split(/\r?\n/).filter(l=>/^\s{2,}echo/.test(l)).join('\n')),'BUILD_EXE.cmd: an echo inside a block must escape ( and ) with ^');
assert(build.includes('verify-windows-build.js'),'Local EXEs must be checked, not only source ZIP');
assert(!/ExecutionPolicy\s+(?:Bypass|Unrestricted)/i.test(build),'Build must never weaken script execution policies');
const scanner=read('scripts/verify-windows-build.js');
for(const phrase of ['KINAN-Browser-Setup','KINAN-Browser-Portable','MpCmdRun.exe',
 '-ScanType','-File','sha256','SHA256SUMS.txt','DEFENDER_EXE_RESULT=SCAN_COMPLETED']){
 assert(scanner.includes(phrase),'Missing Defender EXE verification step: '+phrase);
}
assert(!/powershell|Start-MpScan|Get-MpThreatDetection|Set-MpPreference|Add-MpPreference|ExclusionPath|DisableRealtimeMonitoring/i.test(scanner),
 'Build verification must use Defender MpCmdRun directly without PowerShell or exclusions');
const app=read('electron/main.js')+require('./ipc-modules-source.js');
assert(/await loadProfileStoreAsync\(storePath,\{safeStorage,sanitize:!SAFE_MODE,\s*confirmOlderRecovery:SAFE_MODE\?null:async\(\)=>\{/.test(app),
 'Native profile startup must read the recoverable protected store through the system storage adapter and disable older-recovery consent in safe mode');
assert(app.includes('saveProfileStoreAsync(storePath,store,undefined,()=>sequence===saveSequence,{safeStorage})')&&
 app.includes('saveProfileStoreAsync(storePath,store,undefined,stillCurrent,{safeStorage})'),
 'Both background and durable profile writes must use the recoverable protected writer with a publish guard');
assert(!/\b(?:load|save)ProfileStore\(storePath\b/.test(app),'Application must not bypass native profile protection with the legacy writer');
assert(app.includes('await clipboard.writeText('),'Electron 44 clipboard writes must be awaited');
assert(!app.includes("fs.writeFileSync(tmp, JSON.stringify(store"),
 'Legacy unprotected native persistence must be removed');
assert(read('scripts/build-vpn.js').includes('windowsVerbatimArguments:true')&&read('scripts/build-vpn.js').includes("'TARGETDIR=\"'+unpack+'\"'"),'msiexec must receive quoted verbatim arguments so a project folder with spaces or (1) builds');
console.log('PASS pinned castlabs Electron 45 and builder, committed npm lock, safe Windows build and Defender EXE guard.');
