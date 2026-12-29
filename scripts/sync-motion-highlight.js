'use strict';
// Keep the sandboxed page preload's generated helper identical to the shell.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),source=path.join(root,'ui/kinan-motion.js'),target=path.join(root,'electron/page-preload.js');
const block=/  \/\/ BEGIN SHARED HIGHLIGHT GEOMETRY[\s\S]*?  \/\/ END SHARED HIGHLIGHT GEOMETRY/;
const normalize=s=>s.replace(/\r\n/g,'\n');
const get=s=>{const match=normalize(s).match(block);assert(match,'missing shared highlight block');return match[0]};
function check(){assert.equal(get(fs.readFileSync(target,'utf8')),get(fs.readFileSync(source,'utf8')),'shared highlight geometry differs: run node scripts/sync-motion-highlight.js')}
if(require.main===module){
 if(process.argv.includes('--check'))check();
 else{const raw=fs.readFileSync(target,'utf8'),next=normalize(raw).replace(block,()=>get(fs.readFileSync(source,'utf8')));fs.writeFileSync(target,raw.includes('\r\n')?next.replace(/\n/g,'\r\n'):next);check()}
}
module.exports={check,block};
