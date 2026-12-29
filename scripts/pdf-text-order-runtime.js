'use strict';
// The PDF editor reads Arabic in a file printed by Chromium (KINAN's «Save as PDF», Chrome, Edge) in reading order
// (owner 2026-12-12 batch B item 5: the text panel showed «اهتطيرخو تارصتخالا» for «الاختصارات وخريطتها»). Such a
// file writes one glyph per piece, left to right as drawn; an Arabic line with a code or an English word in it was
// read in the wrong direction, numbers after an English word came out swapped («488f40cb F11»), brackets turned
// round, a vowel mark split its word, and an English line in an Arabic paragraph lost its full stop to the front.
// Real Electron (electron/main.js, throwaway profile, stubbed open dialog); the fixture is printed here by Chromium
// itself (webContents.printToPDF), nothing binary is kept. Checks the text panel and a copy from the page.
// Run: npm run check:pdf-text-order   (screenshot: KINAN_QA_CAPTURE_DIR=<dir>, pdf-text-order.png). Not a Windows test.
const {app,BrowserWindow,dialog,webContents,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-text-order-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf text order: deadline');app.exit(1)},150000);
// The owner's report as KINAN shows it (an Arabic page, codes in a monospace font), printed by Chromium.
const LINES=['عمل الليل','الاختصارات وخريطتها 0ef02c27','الكوبونات e0d3d334 — لم تُجرّب على المتاجر الحية','الوميض الأبيض للنافذة 5060c414',
 'مسجّل المقاطع وفتح المحرر من المشغّل b3b24d41','Esc يخرج من ملء الشاشة (F11)، والفيديو أولاً ثم F11 488f40cb — فحص حي ١٥/١٥',
 'فحص ألوان النافذة العائمة كان هو الخاطئ لا الكود 090c173a','Plain English line here.'];
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
const codeHtml=s=>esc(s).replace(/\b([0-9a-f]{8})\b/g,'<code>$1</code>');
const HTML='<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:sans-serif;font-size:15px;margin:40px">'+
 '<h3>'+LINES[0]+'</h3><ul>'+LINES.slice(1,-1).map(l=>'<li>'+codeHtml(l)+'</li>').join('')+'</ul><p>'+LINES.at(-1)+'</p></body></html>';
const clean=s=>s.split(/\r?\n/).map(x=>x.replace(/[\u200e\u200f]/g,'').replace(/\s+/g,' ').trim().normalize('NFKC')).filter(Boolean);
(async()=>{let failed=0;try{
 await app.whenReady();
 const printer=new BrowserWindow({show:false,width:900,height:1000});
 await printer.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(HTML));await pause(300);
 const file=path.join(temp,'report.pdf');fs.writeFileSync(file,await printer.webContents.printToPDF({}));printer.destroy();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 nextOpen=file;await until('open button',()=>ed.executeJavaScript('(()=>{const b=document.querySelector(\'[data-act="open-file"]\');if(!b)return false;b.click();return true})()',true),10000);
 await until('report.pdf open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true),20000);
 await until('text tab',()=>ed.executeJavaScript('(()=>{const b=document.querySelector(\'.kpdf-seg [data-panel="text"]\');if(!b)return false;b.click();return true})()',true),8000);
 const panel=clean(await until('panel text',async()=>{const v=await ed.executeJavaScript('document.querySelector("#kpdfText")?.textContent',true);return v&&v.length>40?v:null},8000));
 const want=LINES.map(l=>l.normalize('NFKC'));
 const report=(what,got)=>{const bad=want.filter(w=>!got.includes(w));console.log((bad.length?'  FAIL ':'  ok   ')+what+(bad.length?': missing '+JSON.stringify(bad)+'\n         read '+JSON.stringify(got):''));if(bad.length)failed++};
 report('the text panel reads every line of a Chromium-printed Arabic page in reading order (Arabic with codes, a mark on its letter, English and numbers in an Arabic line, brackets, an English line)',panel);
 // shown as on the page: «Esc» at the right end of its Arabic line; the English phrase in the Arabic paragraph has its
 // full stop drawn at its left (its text still ends with it)
 const place=await ed.executeJavaScript(`(()=>{const box=document.querySelector('#kpdfText'),tn=box.firstChild,s=tn.data,p=box.getBoundingClientRect();
  const at=(str,from=0)=>{const i=s.indexOf(str,from);if(i<0)return null;const r=document.createRange();r.setStart(tn,i);r.setEnd(tn,i+str.length);const b=r.getClientRects()[0];return b&&{l:b.left-p.left,r:p.right-b.right}};
  const esc=at('Esc'),word=at('يخرج'),here=at('here'),dot=at('.',s.indexOf('here'));return {esc,word,here,dot}})()`,true);
 const shown=place.esc&&place.word&&place.esc.r<place.word.r&&place.here&&place.dot&&place.dot.l<place.here.l;
 console.log((shown?'  ok   ':'  FAIL ')+'the panel shows the lines as the page does: «Esc …» an Arabic line (Esc at its right end), the English phrase of an Arabic paragraph with its full stop at its left: '+JSON.stringify(place));if(!shown)failed++;
 // a copy of the whole page from the page itself (select all in its text layer, «Copy»)
 await ed.executeJavaScript(`document.querySelector('.kpdf-rail [data-tool="select"]')?.click()`,true);
 await until('text layer',()=>ed.executeJavaScript('document.querySelectorAll(".kpdf-sheet[data-index=\'0\'] .textLayer span").length>50',true),8000);
 await ed.executeJavaScript('(()=>{const l=document.querySelector(".kpdf-sheet[data-index=\'0\'] .textLayer");const r=document.createRange();r.selectNodeContents(l);const s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()',true);
 clipboard.writeText('');ed.focus();ed.copy();
 const copied=clean(await until('copied',async()=>clipboard.readText()||null,4000));
 report('a copy of the page reads the same lines',copied);
 if(out)fs.writeFileSync(path.join(out,'pdf-text-order.png'),(await ed.capturePage()).toPNG());
}catch(e){failed++;console.error('  FAIL '+(e.stack||e))}
 clearTimeout(deadline);
 console.log(failed?'FAIL pdf text order ('+failed+')':'PASS pdf text order');
 app.exit(failed?1:0);
})();
