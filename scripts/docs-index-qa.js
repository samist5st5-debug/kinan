'use strict';
// Docs reflect main (owner 2026-12-07): docs/CURRENT-STATUS.md says nothing on main is waiting to be merged, opens with
// main's state today, and the standalone docs that are still accurate are linked from their index in docs/project/
// (service contract, settings persistence, web preview); the obsolete one (repository maintenance) is gone. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const status=read('docs/CURRENT-STATUS.md');
const heads=status.split('\n').filter(l=>l.startsWith('## '));
for(const h of heads)assert(!/غير مدموج|غير مدمج|غير مُودَعة|غير ملتزم|لم يُدفع/.test(h),'CURRENT-STATUS heading still says not merged: '+h);
assert(/^## `main` اليوم \(\d{4}-\d\d-\d\d\)/.test(heads[0]||''),'CURRENT-STATUS opens with main\'s state today');
for(const [doc,index] of [['docs/SERVICE-LIFECYCLE.ar.md','docs/project/main-process.md'],['docs/SETTINGS-PERSISTENCE.ar.md','docs/project/ui.md'],['docs/WEB_PREVIEW_AR.md','docs/project/commands.md']]){
 assert(fs.existsSync(path.join(root,doc)),doc+' exists');
 assert(read(index).includes('`'+doc+'`'),doc+' is linked from '+index);
}
assert(!fs.existsSync(path.join(root,'docs/REPOSITORY-MAINTENANCE.ar.md')),'the obsolete repository-maintenance doc is gone (docs/project/repository.md covers CI artifacts)');
assert(!/fix\/integrate-bugs/.test(read('docs/SETTINGS-PERSISTENCE.ar.md').split('\n')[0]),'the settings doc title names no old branch');
assert(!/kinanbrowser\/windows/.test(read('docs/WEB_PREVIEW_AR.md')),'the web preview doc names the current repository');
console.log('PASS docs index: CURRENT-STATUS reflects main, the accurate standalone docs are linked from docs/project/, the obsolete one is gone.');
