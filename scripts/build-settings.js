'use strict';
/* Settings source parts -> ui/kinan-experience.js (split plan phase 2, option B).
   ui/kinan-experience.js is GENERATED: it is the plain byte-for-byte concatenation of the parts in ui/settings/, in the
   order of PARTS below. Edit the part, then run `node scripts/build-settings.js` (or `npm run build:settings`).
   The whole file stays one closure (window.KINAN_EXPERIENCE=function(h){...}), so every part keeps seeing the same
   locals; a part is a run of whole statements of that closure, in their original order. _begin.txt and _end.txt hold the
   closure's first and last lines (they are not JavaScript on their own); every *.js part parses as a script by itself.
   `node scripts/build-settings.js --check` (run by npm run check) fails when the generated file is not exactly the parts,
   or when a part is missing from PARTS or a listed part is missing. Notes: ui/settings/README.md. */
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const root=path.join(__dirname,'..'),dir=path.join(root,'ui','settings'),target=path.join(root,'ui','kinan-experience.js');
const PARTS=[
  '_begin.txt',
  '01-core.js','02-addons.js','03-core-select.js','04-studio-looks.js','05-colours.js','06-wallpaper.js','07-fonts.js',
  '08-home-cards.js','09-sidebar.js','10-core-bodies.js','11-dns-diagnostics.js','12-core-settings.js','13-translation.js',
  '14-vault.js','15-cookies-accounts.js','16-dns.js','17-core-system.js','18-vpn.js','19-adblock.js','20-addons-video.js',
  '21-vault-form.js','22-core-open-settings.js','23-studio.js','24-main-menu.js','25-wallpaper-folder.js','26-colours-theme.js',
  '27-core-sync.js','28-core-misc.js','29-core-actions.js','30-colours-gradient.js','31-core-handlers.js',
  '_end.txt'
];
function fail(message){console.error('FAIL settings parts: '+message);process.exit(1)}
const duplicate=PARTS.filter((f,i)=>PARTS.indexOf(f)!==i);
if(duplicate.length)fail('PARTS repeats entries: '+[...new Set(duplicate)].join(', '));
const entries=fs.readdirSync(dir,{withFileTypes:true});
const unsupported=entries.filter(file=>file.isDirectory()||file.isSymbolicLink());
if(unsupported.length)fail('ui/settings must contain flat, real source files: '+unsupported.map(file=>file.name).sort().join(', '));
const onDisk=entries.filter(file=>file.isFile()&&/\.(js|txt)$/.test(file.name)).map(file=>file.name).sort();
const unlisted=onDisk.filter(f=>!PARTS.includes(f)),missing=PARTS.filter(f=>!onDisk.includes(f));
if(unlisted.length)fail('ui/settings has parts that are not in PARTS (scripts/build-settings.js): '+unlisted.join(', '));
if(missing.length)fail('PARTS lists files that are not in ui/settings: '+missing.join(', '));
const built=Buffer.concat(PARTS.map(f=>fs.readFileSync(path.join(dir,f))));
if(process.argv.includes('--check')){
  const current=fs.existsSync(target)?fs.readFileSync(target):Buffer.alloc(0);
  if(!current.equals(built)){
    let at=0;while(at<current.length&&at<built.length&&current[at]===built[at])at++;
    const line=current.subarray(0,at).toString('utf8').split('\n').length;
    fail('ui/kinan-experience.js is out of date with ui/settings/*.js (first difference on line '+line+'). '+
      'Edit the part, then run: node scripts/build-settings.js');
  }
  console.log('PASS settings parts: ui/kinan-experience.js is exactly the '+PARTS.length+' parts in ui/settings ('+built.length+' bytes).');
}else{
  const temp=target+'.'+randomUUID()+'.tmp';
  try{
    const mode=fs.existsSync(target)?fs.statSync(target).mode&0o777:0o644;
    fs.writeFileSync(temp,built,{flag:'wx',mode,flush:true});
    fs.chmodSync(temp,mode);
    fs.renameSync(temp,target);
  }finally{fs.rmSync(temp,{force:true})}
  console.log('Wrote ui/kinan-experience.js from '+PARTS.length+' parts ('+built.length+' bytes).');
}
