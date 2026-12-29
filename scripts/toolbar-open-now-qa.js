'use strict';
// Owner item O1 (2026-12-06): a toolbar button's popover opens at once. Each opener shows its panel and asks for the
// shell to be raised (overlay) in the click's own turn, before its first await: what it still needs from the main
// process (saved site permissions, the translate target, a price list) is filled into the open panel afterwards.
// Before this, the connection (site info) and translate popovers waited for an IPC answer before they appeared.
// Run: node scripts/toolbar-open-now-qa.js
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const SPLIT=new Set(['app.js','app-toolbar.js','app-panels.js','app-managers.js','app-events.js']); // split plan phase 3: these read with their ui/features parts
const read=f=>(SPLIT.has(f)?require('./ui-source.js').partSource(f):fs.readFileSync(path.join(__dirname,'..','ui',f),'utf8')).replace(/\r\n/g,'\n');
function fnSource(source,name){
  const start=source.search(new RegExp('(?:^|\\n)\\s*(?:async )?function '+name+'\\('));
  assert(start>=0,'function '+name+' not found');
  const open=source.indexOf('{',source.indexOf(')',start));let depth=0,i=open,quote=null;
  for(;i<source.length;i++){const c=source[i];
    if(quote){if(c==='\\'){i++;continue}if(c===quote)quote=null;continue}
    if(c==='/'&&source[i+1]==='/'){i=source.indexOf('\n',i);continue}
    if(c==='\''||c==='"'||c==='`'){quote=c;continue}
    if(c==='{')depth++;if(c==='}'&&--depth===0)break}
  return source.slice(start,i+1);
}
const OPENERS=[['app-panels.js','openSiteInfo'],['app-panels.js','openBlockReport'],['app-panels.js','openReaderSettings'],['app-panels.js','openNotePanel'],
 ['app-panels.js','openDownloadsPopover'],['app-events.js','openVideoSkipPopover'],['app-events.js','openScreenshotPopover'],
 ['app-price-watch.js','openPriceWatchPopover'],['app-translate-popover.js','openTranslatePopover'],['app-managers.js','openAddonsLauncher']];
const late=[];
for(const [file,name] of OPENERS){
  const body=fnSource(read(file),name),firstAwait=body.search(/\bawait\b/),cut=firstAwait<0?body:body.slice(0,firstAwait);
  if(!/\.hidden=false/.test(cut)||!/\boverlay\(/.test(cut))late.push(file+' '+name);
}
assert.deepEqual(late,[],'these popovers wait for an answer before they show: '+late.join(', '));
console.log('PASS toolbar popovers open at once: '+OPENERS.length+' openers show their panel and raise the shell before any await.');
