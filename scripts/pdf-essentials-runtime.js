'use strict';
// The PDF editor's three essential tools, each through its labelled place (Sami 2026-12-12, PDF24 redesign step 2:
// «field detection, text, translation - each with a regression test»):
//  1. fields: the Fields tab › «اكتشاف الحقول» finds the drawn squares and the blank line, a press on a square ticks
//     it, «تحويل إلى حقول حقيقية» makes them real form fields;
//  2. text: the Text tab extracts the page's text, «نسخ» copies it, a word selected on the page copies with Ctrl+C,
//     a text box is typed, edited (double press) and saved, and the saved file reads it back in the Text tab;
//  3. translation: the Translate tab › «ترجمة الملف كله» shows the translation (the device translator is stubbed
//     here, so the success path runs offline), and a translator that fails shows the message, not an empty box.
// Real Electron (electron/main.js, throwaway profile, stubbed dialogs, real mouse and keys); the fixture is printed
// here by Chromium. Arabic and English (KPDF_LANG=en). Run: npm run check:pdf-essentials. Not a Windows test.
const {app,BrowserWindow,dialog,webContents,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-essentials-'));
const profile=path.join(temp,'profile'),work=path.join(temp,'files');for(const d of [profile,work])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showSaveDialog=async()=>({canceled:true});
dialog.showMessageBox=async()=>({response:1});dialog.showMessageBoxSync=()=>1;
// The device translator, stubbed: 'ok' answers each line, 'fail' throws (as a missing or broken language pack does).
const tr={mode:'ok',calls:0};
const PT=require('../electron/translation/page-translation.js'),makePT=PT.createPageTranslation;
PT.createPageTranslation=o=>makePT({...o,translator:{...(o&&o.translator),available:()=>true,
 translate:async lines=>{tr.calls++;if(tr.mode==='fail')throw Error('stub: no language pack');return lines.map((_l,i)=>'Stub translation line '+(i+1))}}});
require('../electron/main.js');
const I18N=require('../ui/i18n.js'),T=I18N.translations[LANG];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const squash=v=>String(v).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').normalize('NFKC').replace(/\s+/g,'');
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
function mouse(wc,type,x,y,extra={}){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra})}
async function clickAt(wc,x,y,count=1){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y,{clickCount:count});await pause(30);mouse(wc,'mouseUp',x,y,{clickCount:count});await pause(140)}
async function click(wc,sel){const r=await rectOf(wc,sel);await clickAt(wc,r.x+r.w/2,r.y+r.h/2);return r}
function key(wc,keyCode,modifiers=[]){wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})}
// The side panel is closed when a file opens (PDF24 layout): its switch in the top bar opens it, then the tab.
async function sideTab(wc,id){if(await wc.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click(wc,'.kpdf-toolbar [data-act="side-toggle"]');await click(wc,'.kpdf-seg [data-panel="'+id+'"]')}
async function tool(wc,name){
 const where=await wc.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(wc,'.kpdf-rail [data-tool="'+name+'"]');
 else{await click(wc,'[data-group-more="'+where+'"]');await click(wc,'.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state(wc)).tool===name,3000);
}
async function pagePoint(wc,index,x,y){
 return wc.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${index}"]'),z=window.__kpdfState().zoom*96/72;s.scrollIntoView({block:'nearest'});const r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z}})()`,true);
}
async function openFile(file){
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!before.has(e.id)&&!e.isLoading()));
 nextOpen=file;await click(ed,'[data-act="open-file"]');
 await until('document '+path.basename(file),async()=>{const s=await state(ed);return s&&s.name===path.basename(file)&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet .textLayer span")',true)},20000);
 return ed;
}
async function panelText(ed){await sideTab(ed,'text');return until('text panel',async()=>{const v=await ed.executeJavaScript('document.querySelector("#kpdfText")?.textContent||""',true);return v.trim()?v:null},8000)}
const SHEET=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
@page{size:A4;margin:14mm}body{font:13pt/1.6 sans-serif;color:#111;margin:0}
.ck{display:inline-block;width:3mm;height:3mm;border:1px solid #333;margin-inline-end:2mm;vertical-align:-.4mm}
.fill{display:inline-block;width:60mm;border-bottom:1px solid #333;height:6mm;vertical-align:baseline}
p.en{direction:ltr;text-align:left}</style></head><body>
<h1>طلب خدمة</h1><p class="en">KINAN essentials check 2026</p><p>الاسم: <span class="fill"></span></p>
<ul style="list-style:none;padding:0">${['البند الأول','البند الثاني','البند الثالث','البند الرابع'].map(x=>'<li><span class="ck"></span>'+x+'</li>').join('')}</ul>
</body></html>`;
const clip=async()=>String(await clipboard.readText()||'');
const results=[];
async function step(name,fn){try{const ev=await fn();results.push({name,ok:true});console.log('  PASS '+name+(ev?' — '+ev:''))}catch(e){results.push({name,ok:false});console.log('  FAIL '+name+' — '+String(e&&e.message||e).slice(0,700))}}
const deadline=setTimeout(()=>{console.error('FAIL pdf essentials: deadline');app.exit(1)},280000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 const maker=new BrowserWindow({show:false});await maker.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(SHEET));await pause(300);
 const FILE=path.join(work,'essentials.pdf');fs.writeFileSync(FILE,await maker.webContents.printToPDF({pageSize:'A4',printBackground:true,preferCSSPageSize:true}));maker.destroy();
 const ed=await openFile(FILE);
 // ---- 1. fields
 await step('fields: detected in the Fields tab, a square ticks, converted to real fields',async()=>{
  await sideTab(ed,'fields');await click(ed,'[data-act="detect-fields"]');
  const kinds=await until('spots',()=>ed.executeJavaScript('(()=>{const s=[...document.querySelectorAll(".kpdf-spot")].map(x=>x.dataset.kind);return s.length?s:null})()',true));
  assert.equal(kinds.filter(k=>k==='check').length,4,'the four squares: '+JSON.stringify(kinds));
  assert.equal(kinds.filter(k=>k==='line').length,1,'the blank line: '+JSON.stringify(kinds));
  const n0=(await state(ed)).pages[0].items;
  await click(ed,'.kpdf-sheet[data-index="0"] .kpdf-spot[data-kind="check"]');
  await until('ticked',async()=>(await state(ed)).pages[0].items===n0+1,4000);
  assert.equal((await state(ed)).pages[0].list.at(-1).type,'check','the square takes a tick');
  key(ed,'Escape');await pause(150);await sideTab(ed,'fields');
  await click(ed,'[data-act="convert-fields"]');
  const fields=await until('real fields',async()=>{const f=(await state(ed)).fields;return f&&f.length>=4?f:null},8000);
  return '4 squares + 1 line found, a tick placed, '+fields.length+' real fields';
 });
 // ---- 2. text
 await step('text: extracted in the Text tab and copied with «Copy»',async()=>{
  const text=await panelText(ed);
  assert.ok(squash(text).includes(squash('KINAN essentials check 2026')),'the English line is extracted: '+text.slice(0,200));
  assert.ok(/[\u0600-\u06ff]{3}/.test(text),'the Arabic lines are extracted: '+text.slice(0,200));
  await clipboard.writeText('-');await click(ed,'[data-act="copy-text"]');
  await until('copied',async()=>squash(await clip()).includes(squash('KINAN essentials')),4000).catch(async e=>{throw Error(e.message+' clipboard «'+(await clip()).slice(0,80)+'» toast «'+await ed.executeJavaScript('[...document.querySelectorAll(".kpdf-toast,[role=status]")].map(x=>x.textContent).join(" | ")',true)+'» btn '+JSON.stringify(await rectOf(ed,'[data-act="copy-text"]')))});
  return 'extracted '+text.length+' characters, copied';
 });
 await step('text: a word selected on the page copies with Ctrl+C',async()=>{
  key(ed,'Escape');await pause(100);await tool(ed,'select');
  const ok=await ed.executeJavaScript(`(()=>{const sp=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .textLayer span')].find(s=>/essentials/.test(s.textContent));if(!sp)return false;
   const n=[...sp.childNodes].find(c=>c.nodeType===3)||sp.firstChild,i=n.textContent.indexOf('essentials');const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+'essentials'.length);
   const s=getSelection();s.removeAllRanges();s.addRange(r);return s.toString()})()`,true);
  assert.ok(ok&&/essentials/.test(ok),'a word on the page is selected: '+ok);
  await clipboard.writeText('-');ed.focus();key(ed,'C',['control']);
  const got=await until('Ctrl+C',async()=>{const v=await clip();return v!=='-'?v:null},4000);
  assert.ok(/essentials/.test(got)&&!/2026/.test(got),'only the selected word is copied: «'+got+'»');
  await ed.executeJavaScript('getSelection().removeAllRanges(),1',true);
  return '«'+got+'»';
 });
 const SAVED=path.join(work,'essentials-saved.pdf');
 await step('text: a text box typed, edited and saved; the saved file reads it back',async()=>{
  await tool(ed,'text');const p=await pagePoint(ed,0,90,430);await clickAt(ed,p.x,p.y);
  await until('text box open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),5000);
  ed.focus();await ed.insertText('KINAN typed 1');await pause(100);key(ed,'Escape');await pause(200);
  let s=await state(ed);const k=s.pages[0].list.length-1;assert.equal(s.pages[0].list[k].text,'KINAN typed 1','typed');
  await tool(ed,'select');const r=await rectOf(ed,'.kpdf-item[data-page="0"][data-item="'+k+'"]');
  await clickAt(ed,r.x+r.w/2,r.y+r.h/2);await clickAt(ed,r.x+r.w/2,r.y+r.h/2,2);
  await until('editing',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-item[contenteditable]")',true),4000);
  await ed.executeJavaScript('(()=>{const e=document.querySelector(".kpdf-item[contenteditable]");const r=document.createRange();r.selectNodeContents(e);const s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()',true);
  await ed.insertText('KINAN edited 2');await pause(100);key(ed,'Escape');await pause(200);
  s=await state(ed);assert.equal(s.pages[0].list[k].text,'KINAN edited 2','edited: '+JSON.stringify(s.pages[0].list.map(i=>i.text||i.type)));
  await click(ed,'#kpdfSave');
  await until('save dialog',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="save"] [data-answer="save"]\')',true),8000);
  await ed.executeJavaScript(`(()=>{const i=document.querySelector('.kpdf-dialog [data-field="name"]');i.value=${JSON.stringify(path.basename(SAVED))};i.dispatchEvent(new Event('input'));return 1})()`,true);
  if((await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))!==work){nextOpen=work;await click(ed,'.kpdf-dialog [data-act="save-folder"]');await until('folder',async()=>(await ed.executeJavaScript('document.querySelector(".kpdf-dialog .kpdf-save-path").textContent',true))===work,4000)}
  await ed.executeJavaScript('(()=>{const k=document.querySelector(\'.kpdf-dialog input[data-kind="final"]\');if(k)k.click();document.querySelector(\'.kpdf-dialog [data-answer="save"]\').click();return 1})()',true);
  await until('saved',()=>fs.existsSync(SAVED)&&fs.statSync(SAVED).size>0,20000);
  const back=await openFile(SAVED);const text=await panelText(back);
  assert.ok(squash(text).includes(squash('KINAN edited 2'))&&!squash(text).includes(squash('KINAN typed 1')),'the saved file has the edited text, once: '+text.slice(0,300));
  return 'typed → edited → saved → read back';
 });
 // ---- 3. translation
 await step('translation: «translate the whole file» shows the translation (stubbed translator)',async()=>{
  tr.mode='ok';const c0=tr.calls;await sideTab(ed,'translate');await click(ed,'[data-act="translate-all"]');
  const v=await until('translation',async()=>{const x=(await state(ed)).translation;return x&&(x.text||x.message)?x:null},15000);
  assert.ok(tr.calls>c0,'the translator was asked');
  assert.ok(/^Stub translation line 1/.test(v.text||''),'the translation is shown: '+JSON.stringify(v));
  const shown=await ed.executeJavaScript('document.querySelector("#kpdfTranslated")?.textContent||""',true);
  assert.ok(/Stub translation line 1/.test(shown),'on the panel: «'+shown.slice(0,80)+'»');
  return '«'+shown.slice(0,40)+'…»';
 });
 await step('translation: a failing translator shows its message',async()=>{
  tr.mode='fail';await click(ed,'[data-act="translate-all"]');
  const v=await until('message',async()=>{const x=(await state(ed)).translation;return x&&x.message?x:null},15000);
  assert.equal(v.message,T.translateLocalFailed,'the message in the interface language');
  assert.ok(!v.text,'no translation text');
  return '«'+v.message+'»';
 });
 const failed=results.filter(r=>!r.ok);clearTimeout(deadline);
 console.log((failed.length?'FAIL':'PASS')+' pdf essentials ('+LANG+'): '+(results.length-failed.length)+' of '+results.length+(failed.length?'; failing: '+failed.map(r=>r.name).join(' | '):' - fields, text, translation'));
 app.exit(failed.length?1:0);
}catch(e){console.error('FAIL pdf essentials:',e.stack||e);clearTimeout(deadline);app.exit(1)}})();
