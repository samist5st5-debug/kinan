'use strict';
// Raises KINAN's version for each change that is released (and each Windows build), so every EXE says which
// build it is and an update can tell newer from older. `node scripts/bump-version.js` raises the last number
// (0.9.2 -> 0.9.3); `minor` raises the middle one (0.9.3 -> 0.10.0). package.json and the lockfile's own two
// version fields change; nothing else in them is rewritten.
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
function next(version,part='patch'){
 if(!['patch','minor','major'].includes(part))throw Error('Unknown version part: '+part);
 const m=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);if(!m)throw new Error('Unreadable version: '+version);
 const [major,minor,patch]=m.slice(1).map(Number);
 if(![major,minor,patch].every(v=>Number.isSafeInteger(v)&&v<Number.MAX_SAFE_INTEGER))throw Error('Version number exceeds supported range');
 return part==='minor'?`${major}.${minor+1}.0`:part==='major'?`${major+1}.0.0`:`${major}.${minor}.${patch+1}`;
}
function bump(part){
 const pkgPath=path.join(root,'package.json'),lockPath=path.join(root,'package-lock.json');
 const pkgText=fs.readFileSync(pkgPath,'utf8'),current=JSON.parse(pkgText).version,version=next(current,part);
 const lockText=fs.readFileSync(lockPath,'utf8'),lock=JSON.parse(lockText);
 if(lock.version!==current||lock.packages?.['']?.version!==current)throw Error('Package and lockfile versions differ');
 const key='"version": "'+current+'"',replacement='"version": "'+version+'"';
 const updatedPkg=pkgText.replace(key,replacement);
 let seen=0;
 const updatedLock=lockText.replaceAll(key,match=>++seen<=2?replacement:match);
 if(JSON.parse(updatedPkg).version!==version||JSON.parse(updatedLock).version!==version||
    JSON.parse(updatedLock).packages?.['']?.version!==version)throw Error('Unrecognized version field formatting');
 fs.writeFileSync(pkgPath,updatedPkg);
 fs.writeFileSync(lockPath,updatedLock);
 return {from:current,to:version};
}
if(require.main===module){if(process.argv.length>3)throw Error('Usage: bump-version.js [patch|minor|major]');const r=bump(process.argv[2]);console.log(`KINAN ${r.from} -> ${r.to}`)}
module.exports={next,bump};
