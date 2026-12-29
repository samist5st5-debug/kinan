'use strict';
// Run from the repository root. Only --write updates the reviewed snapshot.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {POLICY}=require('../electron/channel-policy.js');
const rows=JSON.parse(execFileSync(process.execPath,['scripts/preload-contract-qa.js','--inventory']));
const lines=new Map();
const snapshot='docs/preload-inventory.csv';
const output=['Method,Kind,Channel,UI call,Electron endpoint,Private rule,Writes'];
const retired=['quick-peek-state','reader-summary-state','page-print-native','media-panel-save-many'];
for(const row of rows){
  const {method,kind,channel,literalReferences,mainReferences}=row;
  const name=channel.slice(6);
  assert(!retired.includes(name),channel);
  // Require call syntax, including optional calls and the editor's bridge aliases.
  const call=new RegExp('\\b(?:api|kinan|bridge|bridgeApi\\(\\))\\??\\.'+method+'\\s*(?:\\?\\.)?\\s*\\(');
  let caller;
  for(const file of literalReferences){
    if(!lines.has(file))lines.set(file,fs.readFileSync('ui/'+file,'utf8').split('\n'));
    const index=lines.get(file).findIndex(line=>!line.trim().startsWith('//')&&call.test(line));
    if(index>=0){caller=file+':'+(index+1);break}
  }
  assert(caller,'Review UI caller for '+method);
  if(kind==='on'&&!mainReferences.length){
    const file=name==='page-zoom-bubble'?'browser-zoom.js':'snap-layouts-ipc.js';
    const source=fs.readFileSync('electron/'+file,'utf8');
    assert(source.includes("tell("+(file==='browser-zoom.js'?'from':'p')+",'"+channel+"'"),channel);
    mainReferences.push(file);
  }
  assert(mainReferences.length,'Review endpoint for '+channel);
  const rule=kind==='on'?{private:'push',writes:'n/a'}:
    kind==='send'?{private:'pending dialog',writes:'n/a'}:POLICY[name];
  output.push([method,kind,channel,caller,mainReferences.sort().join(' | '),rule.private,rule.writes].join(','));
}
const csv=output.join('\n')+'\n';
if(process.argv.includes('--write'))fs.writeFileSync(snapshot,csv);
assert(fs.readFileSync(snapshot,'utf8').replace(/\r\n/g,'\n')===csv,'Review preload inventory drift');
console.log('PASS preload inventory',rows.length,'routes');
