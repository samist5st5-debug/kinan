'use strict';
// Live check (Electron): the «⋯» menu beside the address field names every tool it holds in the interface language
// (Sami 2026-12-12, Windows, Arabic: the menu read «bookmarks», «split», «hark», «history», «private», «canvas»,
// «pdfEditor», «extensions» - the tools' ids - and only «الرئيسية (Alt+Home)» and «التنزيلات» came out in Arabic).
// Every tool the toolbar can fold into the menu is put there (its toolbar button hovered first, as a pointer would,
// which moves a native title into the tip), the menu is opened, and each row's label is read, in Arabic and English:
// no label is the tool's id or an i18n key, the Arabic has no Latin letters outside a shortcut hint in brackets
// («(Alt+Home)»), and the English is not the Arabic. Run: npm run check:toolbar-more-labels
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-more-labels-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const I18N=require('../ui/i18n.js');
const KEYS=new Set(Object.keys(I18N.translations.en));
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
// A shortcut hint in brackets stays as it is (Latin key names): «الرئيسية (Alt+Home)».
const withoutHint=s=>String(s).replace(/\s*[([]\s*[A-Za-z0-9+\-\s,،/←→↑↓]+\s*[)\]]\s*/g,' ').trim();
const deadline=setTimeout(()=>{console.error('FAIL toolbar more labels: deadline');app.exit(1)},150000);
const READ=`(()=>{
 const ids=[...Object.keys(toolbarNodes()),'forward','reload'];
 // a pointer over each button first: kinan-hint moves its native title into the tip
 for(const id of ids){const n=toolbarNodes()[id]||document.getElementById(id);n?.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))}
 closeToolbarMore();toolbarOverflowItems=ids;openToolbarMore();
 const menu=document.getElementById('toolbarMoreMenu');
 const rows=[...menu.querySelectorAll('[data-toolbar-overflow]')].map(b=>({id:b.dataset.toolbarOverflow,label:b.lastElementChild.textContent.trim()}));
 closeToolbarMore();return {open:!!rows.length,rows,lang:document.documentElement.lang}})()`;
app.whenReady().then(async()=>{try{
 await until('window',()=>(win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'))),20000);
 win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof toolbarNodes==='function'"),30000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");await pause(600);
 const seen={};
 for(const lang of ['ar','en']){
  await js(`(()=>{setLanguage('${lang}');return 1})()`);await pause(700);
  const r=await js(READ);seen[lang]=r.rows;
  check(r.open&&r.rows.length>=18,lang+': the menu opens with every tool ('+r.rows.length+')');
  for(const {id,label} of r.rows){
   check(label&&label!==id&&!KEYS.has(label),lang+' «'+id+'»: a name, not an id or a key: «'+label+'»');
   if(lang==='ar')check(!/[A-Za-z]/.test(withoutHint(label)),'ar «'+id+'»: no Latin outside a shortcut hint: «'+label+'»');
  }
  console.log(lang+': '+r.rows.map(x=>x.id+'='+x.label).join(' | '));
 }
 for(const {id,label} of seen.en||[]){const ar=(seen.ar||[]).find(x=>x.id===id);check(!ar||ar.label!==label,'en «'+id+'» is not the Arabic: «'+label+'»')}
 // a real press on the «⋯» button opens the same rows
 await js(`(()=>{setLanguage('ar');return 1})()`);await pause(500);
 const real=await js(`(()=>{closeToolbarMore();toolbarOverflowItems=['bookmarks','split','hark','history','private','canvas','pdfEditor','extensions'];const b=document.getElementById('toolbarMore');b.hidden=false;b.click();const m=document.getElementById('toolbarMoreMenu');const out=[...m.querySelectorAll('[data-toolbar-overflow]')].map(x=>x.lastElementChild.textContent.trim());closeToolbarMore();return out})()`);
 check(real.length===8&&real.every(l=>!/[A-Za-z]/.test(withoutHint(l))),'ar: the «⋯» button opens the eight tools Sami saw, all in Arabic: '+real.join(' | '));
 clearTimeout(deadline);
 if(failures.length){console.log('FAIL toolbar more labels: '+failures.length+' failed, '+passed+' passed');app.exit(1)}
 else{console.log('PASS toolbar more labels: '+passed+' checks, every row named in Arabic and English');app.exit(0)}
}catch(e){console.error('FAIL toolbar more labels:',e.message||e);clearTimeout(deadline);app.exit(1)}});
