'use strict';
// Keeps dist/ to the finished programs and their checksums: before a build it is emptied (no older builds
// left behind), after it everything except the .exe files and SHA256SUMS.txt is removed (win-unpacked,
// blockmaps, builder logs), so dist/ holds the installer, the portable copy and the one checksum file side
// by side with no sub-folders. generate-sbom.js writes SHA256SUMS.txt after this runs; the SBOM goes to docs/.
const fs=require('node:fs'),path=require('node:path');
const dist=path.join(__dirname,'..','dist');
const mode=process.argv[2];
if(!['--before','--after'].includes(mode)){console.error('usage: node scripts/tidy-dist.js --before|--after');process.exit(2)}
if(!fs.existsSync(dist)){if(mode==='--before')fs.mkdirSync(dist);process.exit(0)}
for(const name of fs.readdirSync(dist)){
  if(mode==='--after'&&/(\.exe|^SHA256SUMS\.txt)$/i.test(name)&&fs.statSync(path.join(dist,name)).isFile())continue;
  // CI only: the Windows workflow's agent check runs dist/win-unpacked after packaging.
  if(mode==='--after'&&name==='win-unpacked'&&process.env.KINAN_KEEP_UNPACKED==='1')continue;
  fs.rmSync(path.join(dist,name),{recursive:true,force:true});
}
const left=fs.readdirSync(dist);
console.log(mode==='--before'?'dist emptied.':'dist: '+(left.length?left.join(', '):'(empty)'));
