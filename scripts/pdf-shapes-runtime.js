'use strict';
// Verify the compact Shapes menu and direct editing tools in the real PDF editor.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-shapes-'));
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
const SHAPES=['rect','ellipse','line','arrow','arrow2','carrow','polygon','polyline','triangle','diamond','hexagon','starshape','callout'];
const DIRECT=['hand','marker','highlight','eraser','underline','strike','date'];
const code=s=>ed.executeJavaScript(s,true);
(async()=>{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 win=await until('shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 await until('shell ready',()=>js('typeof browser!=="undefined"&&!!browser.activeId'));
 if(win.isMinimized()||win.isMaximized())win.restore();win.show();win.focus();
 for(const lang of ['ar','en']){
  if(ed&&!ed.isDestroyed()){ed.close();await pause(200)}
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');
  await js('kinan.pdfEditorOpen({})');
  ed=await until('PDF editor',()=>editors().find(e=>!e.isLoading()));
  nextOpen=fx.plain;await domClick('[data-act="open-file"]');
  await until('document open',async()=> (await state()).pages.length===3);
  assert.equal(await code('document.documentElement.lang'),lang);
  for(const dock of ['l','t']){
   await domClick('[data-act="rail-grip"]');await domClick('[data-dock="'+dock+'"]');
   await until('rail dock',()=>code('document.querySelector(".kpdf-rail").classList.contains("is-row")==='+String(dock==='t')));
   const layout=await code('(()=>{const r=document.querySelector(".kpdf-rail");return {shape:r.querySelectorAll("[data-group-more=shapes]").length,tools:[...r.querySelectorAll("[data-tool]")].map(b=>b.dataset.tool)}})()');
   assert.equal(layout.shape,1);
   assert(DIRECT.every(t=>layout.tools.includes(t))&&!SHAPES.some(t=>layout.tools.includes(t)));
   await domClick('[data-group-more="shapes"]');
   const menu=await code('(()=>{const m=document.querySelector(".kpdf-menu[data-menu=shapes]"),r=m.getBoundingClientRect();return {names:[...m.querySelectorAll("[data-tool]")].map(b=>b.dataset.tool),label:m.getAttribute("aria-label"),fits:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}})()');
   assert.deepEqual(menu.names,SHAPES);
   assert.equal(menu.label,await code('KINAN_I18N.t('+JSON.stringify(lang)+',"pdfGroupShapes")'));assert(menu.fits);
   await domClick('.kpdf-menu[data-menu="shapes"] [data-tool="triangle"]');
   assert.equal((await state()).tool,'triangle');
   assert.equal(await code('document.querySelector("[data-group-more=shapes]").getAttribute("aria-pressed")'),'true');
   await domClick('[data-group-more="more"]');
   const more=await code('[...document.querySelectorAll(".kpdf-menu[data-menu=more] [data-tool]")].map(b=>b.dataset.tool)');
   assert(more.includes('check')&&more.includes('whiteout')&&!SHAPES.concat(DIRECT).some(t=>more.includes(t)));
   await code('document.querySelector(".kpdf-menu").remove();true');
   console.log('PASS '+lang+' '+dock+' 13 unique shapes; 7 direct frequent tools; drawer fits window');
  }
 }
 clearTimeout(deadline);console.log('PDF_SHAPES_PASS 4/4');app.exit(0);
})().catch(e=>{clearTimeout(deadline);console.error(e.stack);app.exit(1)});