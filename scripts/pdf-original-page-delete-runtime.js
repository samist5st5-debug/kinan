'use strict';
// Regression: selecting an original PDF page after adding a blank must not delete the blank.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-railtools-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf rail tools: deadline');app.exit(1)},300000);
let ed;const state=()=>ed.executeJavaScript('window.__kpdfState()',true);
const assert=require('node:assert/strict');
async function domClick(selector){
 await ed.executeJavaScript('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.disabled)throw Error("unavailable "+'+JSON.stringify(selector)+');e.click();return true})()',true);
 await pause(100);
}
const sources=async()=>(await state()).pages.map(p=>p.src);
const sourceCanvas=()=>ed.executeJavaScript(`!!document.querySelector('.kpdf-sheet[data-index="0"] canvas.kpdf-canvas')`,true);
const sourceText=()=>ed.executeJavaScript(`!!document.querySelector('.kpdf-sheet[data-index="0"] .textLayer span')`,true);
async function prepare(fx,how){
 if(ed&&!ed.isDestroyed())ed.close();
 await pause(150);
 await js('kinan.pdfEditorOpen({})');
 ed=await until('new editor',()=>editors().find(e=>!e.isLoading()));
 nextOpen=fx.plain;
 await domClick('[data-act="open-file"]');
 await until('3 source pages',async()=> (await sources()).length===3);
 if(await ed.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await domClick('.kpdf-toolbar [data-act="side-toggle"]');
 await domClick('.kpdf-seg [data-panel="pages"]');
 await domClick('.kpdf-thumb[data-index="0"]');
 if(how==='menu'){
  await domClick('.kpdf-pages-tools [data-act="insert-menu"]');await domClick('.kpdf-menu [data-act="insert"]');
 }else await domClick('.kpdf-thumb-gap[data-insert="1"] [data-act="gap-blank"]');
 await until('inserted blank after original first page',async()=>JSON.stringify(await sources())==='[0,null,1,2]');
 await until('original page painted with selectable text',async()=>await sourceCanvas()&&await sourceText());
}
(async()=>{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 await until('shell ready',()=>js('typeof browser!=="undefined"&&!!browser.activeId'));
 let failed=0;
 for(const how of ['menu','gap'])for(const route of ['card-delete','select-card','main-page']){
  await prepare(fx,how);
  if(route==='card-delete') await domClick('.kpdf-thumb[data-index="0"] [data-act="page-delete"]');
  else if(route==='select-card'){await domClick('.kpdf-thumb[data-index="0"]');await domClick('[data-act="delete-pages"]')}
  else{
   await ed.executeJavaScript('document.querySelector(\'.kpdf-sheet[data-index="0"]\').scrollIntoView({block:"start"});true',true);
   await ed.executeJavaScript('(()=>{const e=document.querySelector(\'.kpdf-sheet[data-index="0"] .kpdf-layer\')||document.querySelector(\'.kpdf-sheet[data-index="0"]\');e.dispatchEvent(new MouseEvent("pointerdown",{button:0,bubbles:true}));return true})()',true);
   await until('original page is the selected thumbnail',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-thumb[data-index="0"].is-selected\') && document.querySelectorAll(".kpdf-thumb.is-selected").length===1',true));
   await domClick('[data-act="delete-pages"]');
  }
  const actual=await sources(),ok=JSON.stringify(actual)==='[null,1,2]';
  console.log((ok?'PASS ':'FAIL ')+how+' '+route+' => '+JSON.stringify(actual));
  if(!ok)failed++;
  else {
   assert.equal(await sourceCanvas(),false,'the surviving blank has no stale PDF canvas');
   assert.equal(await sourceText(),false,'the surviving blank has no stale PDF text');
   await domClick('.kpdf-toolbar [data-act="undo"]');
   assert.deepEqual(await sources(),[0,null,1,2],'undo restores the deleted original without removing the inserted blank');
   await until('original pixels and text restored by undo',async()=>await sourceCanvas()&&await sourceText());
  }
 }
 await prepare(fx,'menu');
 await domClick('.kpdf-thumb[data-index="1"] [data-act="page-delete"]');
 assert.deepEqual(await sources(),[0,1,2],'deleting the blank preserves all original pages');
 await until('original canvas and text remain after deleting blank',async()=>await sourceCanvas()&&await sourceText());
 await prepare(fx,'menu');
 await domClick('.kpdf-thumb[data-index="0"]');
 await ed.executeJavaScript('document.querySelector(\'.kpdf-thumb[data-index="2"]\').dispatchEvent(new MouseEvent("click",{ctrlKey:true,bubbles:true}));true',true);
 await domClick('[data-act="delete-pages"]');
 assert.deepEqual(await sources(),[null,2],'explicit thumbnail multi-selection still deletes both chosen pages');
 console.log('PASS explicit thumbnail multi-selection');
 console.log('PDF_ORIGINAL_DELETE_EXIT='+Number(failed>0));clearTimeout(deadline);app.exit(Number(failed>0));
})().catch(e=>{console.error(e.stack);clearTimeout(deadline);app.exit(2)});


