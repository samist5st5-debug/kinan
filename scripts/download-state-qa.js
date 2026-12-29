'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {createTempDir}=require('./fixtures/temp-dir');
const {safeDownloadFilename,uniqueDownloadDestination,normalizeFinishedDownload,resumeAvailable}=
 require('../electron/download-state.js');
const {dir:tmp,dispose}=createTempDir('kinan-download-qa-');
try{
 assert.equal(safeDownloadFilename('C:\\remote\\report.pdf'),'report.pdf');
 assert.equal(safeDownloadFilename('..\\..\\secret?.exe'),'secret_.exe');
 assert.equal(safeDownloadFilename('Invoice_2026\u202Efdp.exe'),'Invoice_2026fdp.exe','bidi overrides cannot disguise the real extension');
 assert.equal(safeDownloadFilename('x'.repeat(300)+'.exe').slice(-4),'.exe','a long name keeps its extension');assert.equal(safeDownloadFilename('x'.repeat(300)+'.exe').length<=180,true);
 assert.equal(safeDownloadFilename('con .txt'),'download.txt');assert.equal(safeDownloadFilename('a\u061Cb.pdf'),'ab.pdf');
 assert.equal(safeDownloadFilename('CON.txt'),'download.txt');
 assert.equal(safeDownloadFilename('...'),'download');
 const file=path.join(tmp,'report.pdf');
 fs.writeFileSync(file,'existing data must not be overwritten');
 assert.equal(path.basename(uniqueDownloadDestination(tmp,'report.pdf')),'report (1).pdf');
 assert.equal(path.basename(uniqueDownloadDestination(tmp,'report.pdf',{reserved:[path.join(tmp,'report (1).pdf')]})),'report (2).pdf');
 assert.equal(fs.readFileSync(file,'utf8'),'existing data must not be overwritten');
 assert.deepEqual(normalizeFinishedDownload({
  id:'old',filename:'old.zip',status:'progressing',received:52,
  path:'C:\\Downloads\\old.zip',private:false,canResume:true
 }),{id:'old',filename:'old.zip',status:'interrupted',received:52,
  path:'C:\\Downloads\\old.zip',private:false,canResume:false});
 assert.equal(normalizeFinishedDownload({status:'completed',id:'finished'}).status,'completed');
 assert.equal(normalizeFinishedDownload({status:'cancelled',id:'cancelled'}).status,'cancelled');
 assert.equal(normalizeFinishedDownload(null),null);
 assert.equal(resumeAvailable({canResume:()=>true},'paused'),true);
 assert.equal(resumeAvailable({canResume:()=>true},'interrupted'),true);
 assert.equal(resumeAvailable({canResume:()=>false},'interrupted'),false);
 assert.equal(resumeAvailable({canResume:()=>true},'completed'),false);
 assert.equal(resumeAvailable(null,'paused'),false);
 const main=['main.js','download-ipc.js','downloads-controller.js'].map(file=>fs.readFileSync(path.join(__dirname,'..','electron',file),'utf8')).join('\n'); // the download channels live in their own module
 const ui=appSource();
 assert(main.includes('uniqueDownloadDestination(downloadsDir()'), 'Native handler must prevent overwriting earlier download paths');
 assert(main.includes("store.downloads.map(normalizeFinishedDownload)"), 'Stored download history must drop stale resume promises');
 assert(main.includes('resumeAvailable(download.item,download.record.status)'), 'Native download resume must check the live DownloadItem');
 assert(ui.includes('lastTabPaintSignature')&&ui.includes('tabSignature!==lastTabPaintSignature'),
   'Background download notifications must not recreate tab DOM');
 assert(ui.includes("d.canResume===true"), 'Resume control must be supported by native item');
 assert(ui.includes('if(group?.collapsed&&!active)'),
   'Active tab must remain visible inside a collapsed group');
 // The same file again (Chrome's "download again?"): by address or redirect chain, or by site + name (+ size).
 {const {siteOf,sameDownload}=require('../electron/download-state.js');
  assert.equal(siteOf('blob:https://web.whatsapp.com/9f2c'),'https://web.whatsapp.com','a blob address belongs to its site');
  const sheet={filename:'Report.xlsx',url:'',site:'https://web.whatsapp.com',total:2048};
  assert(sameDownload(sheet,{filename:'report.xlsx',url:'',site:'https://web.whatsapp.com',total:2048},['blob:https://web.whatsapp.com/aa']),'a fresh blob address of the same file is the same file');
  assert(!sameDownload(sheet,{filename:'report.xlsx',url:'',site:'https://web.whatsapp.com',total:4096},['blob:https://web.whatsapp.com/bb']),'a changed size is a new file');
  assert(!sameDownload(sheet,{filename:'report.xlsx',url:'',site:'https://mail.example',total:2048},['blob:https://mail.example/cc']),'the same name from another site is another file');
  assert(sameDownload({filename:'a.zip',url:'https://cdn.example/a.zip?sig=1',sourceUrl:'https://site.example/get/7'},{filename:'b.zip',url:'https://cdn.example/a.zip?sig=2',sourceUrl:'https://site.example/get/7'},['https://site.example/get/7','https://cdn.example/a.zip?sig=2']),'the same first address with a new signed redirect is the same file');
  assert(!sameDownload({filename:'a.zip',url:'https://site.example/a.zip'},{filename:'b.zip',url:'https://site.example/b.zip'},['https://site.example/b.zip']),'another file on the same site is not asked about');
  const ctl=fs.readFileSync(path.join(__dirname,'..','electron','downloads-controller.js'),'utf8');
  assert(ctl.includes("active?{kind:'again',earlier:active.record,still:true}"),'a copy still downloading is asked about too'); // behaviour: download-hold-qa.js
  assert(!/require\('electron'\)\.dialog/.test(ctl),"the questions use main's dialog (KINAN's own message box), never Electron's native one");}
 console.log('PASS: download collision prevention, historical integrity and honest native resumability.');
}finally{dispose()}
