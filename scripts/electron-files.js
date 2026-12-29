'use strict';
/* The main-process sources under electron/, as paths relative to electron/ ('main.js', 'vpn/vpn-ipc.js', ...).
   Split plan phase 4 moved feature files into folders (electron/vpn, adblock, floating, capture, pdf, subtitles,
   translation, vault); checks that scanned electron/ with readdirSync scan this list instead, so a moved file is still
   checked. electron/vendor (third-party code) is left out, as it was. */
const fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..','electron');
// The phase 4 folders and startup, so a check sees exactly the files it saw before the move (the older folders
// fast-download, price-compare, summary-engine and windows were never in these scans).
const FOLDERS=Object.freeze(['vpn','adblock','floating','capture','pdf','subtitles','translation','vault','startup']);
function electronFiles(filter=name=>name.endsWith('.js')){
  const out=[];
  (function walk(rel){for(const e of fs.readdirSync(path.join(dir,rel),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
    const r=rel?rel+'/'+e.name:e.name;
    if(e.isDirectory()){if(!rel&&FOLDERS.includes(e.name))walk(r)}else if(filter(e.name))out.push(r);
  }})('');
  return out;
}
module.exports={electronFiles,electronDir:dir,FOLDERS};
