'use strict';
// The fonts installed on the device in the PDF editor's font list (owner 2026-12-13 15:04 on Windows: «the picker does
// not list the system's fonts»). Fonts many people install, such as Google's Cairo, Rubik or Tajawal, come as variable
// TrueType fonts, which the list left out; on Windows a font can also be installed anywhere and named in the registry
// (parser checked in qa.js). Here one variable font is installed for this user only (~/.fonts): it must be listed with
// its Arabic letters, chosen for Arabic and English text, and embedded in the saved file; a font without Arabic letters
// chosen for Arabic text says that the Arabic is written in another font, and the file still holds the Arabic.
// Real Electron, Arabic then English. Run: npm run check:pdf-system-fonts (Linux: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-sysfonts-'));
const home=path.join(temp,'home');fs.mkdirSync(path.join(home,'.fonts'),{recursive:true});
fs.copyFileSync(path.join(__dirname,'..','assets','fonts','Alexandria-Variable.ttf'),path.join(home,'.fonts','Alexandria-Variable.ttf'));process.env.HOME=home;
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
const deadline=setTimeout(()=>{console.error('FAIL pdf system fonts: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
let ed;
const state=()=>ed.executeJavaScript('window.__kpdfState()',true);
const items=(p=0)=>ed.executeJavaScript('window.__kpdfItems()['+p+']',true);
const mouse=(type,x,y,extra={})=>ed.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
const kb=(keyCode,mods=[])=>{for(const t of ['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function rectOf(sel,scroll=true){return until('element '+sel,()=>ed.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;${scroll?"el.scrollIntoView({block:'nearest',inline:'nearest'});":''}const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(x,y){mouse('mouseMove',x,y);mouse('mouseDown',x,y);await pause(30);mouse('mouseUp',x,y);await pause(150)}
async function click(sel){const r=await rectOf(sel);await clickAt(r.x+r.w/2,r.y+r.h/2)}
async function tool(name){
 const where=await ed.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click('.kpdf-rail [data-tool="'+name+'"]');else{await click('[data-group-more="'+where+'"]');await click('.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state()).tool===name,3000);
}
// page points of page p → window pixels; scroll=true brings the point to the middle of the view first
async function pt(x,y,p=0,scroll=true){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${p}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(${scroll}&&(py<m.top+80||py>m.bottom-80))main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
const {execFileSync}=require('node:child_process');
async function openEditor(fx){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('editor ready',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000);
 nextOpen=fx.plain;await click('[data-act="open-file"]');
 await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},45000);await pause(400)}
const q=c=>ed.executeJavaScript(c,true);
async function finalBytes(){const a=await q('(async()=>Array.from(await window.__kpdfBuildFinal()))()');return Buffer.from(a)}
async function clear(){for(let i=0;i<40;i++){const all=await ed.executeJavaScript('window.__kpdfItems().flat().length',true);if(!all)return;kb('Escape');ed.focus();kb('Z',['control']);await pause(60)}}
const fontsOf=f=>execFileSync('pdffonts',[f],{encoding:'utf8'}).split('\n').slice(2).filter(Boolean).map(l=>l.split(/\s+/)[0]);
const textOf=f=>execFileSync('pdftotext',['-layout',f,'-'],{encoding:'utf8'});
async function typeText(x,y,text){await tool('text');const p=await pt(x,y);await clickAt(p.x,p.y);await until('typing',async()=>(await state()).editing,3000);ed.insertText(text);await pause(150);kb('Escape');await pause(250);
 const n=(await items()).length-1;await tool('select');const r=await rectOf('.kpdf-item[data-page="0"][data-item="'+n+'"]');await clickAt(r.x+r.w/2,r.y+r.h/2);await until('selected',async()=>(await state()).sel?.index===n,3000);await pause(150);return n}
async function pickFont(family){await until('font select',()=>q('!!document.querySelector("#kpdfProps select[data-act=font]")'),4000);
 return q(`(()=>{const s=document.querySelector('#kpdfProps select[data-act="font"]');if(![...s.options].some(o=>o.value===${JSON.stringify(family)}))return false;s.value=${JSON.stringify(family)};s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`)}
const toastText=()=>q(`document.querySelector('.kpdf-toast')?.textContent||''`);
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openEditor(fx);
  const s0=await until('font list',async()=>{const s=await state();return s.families.length?s:null},20000);
  await row(L+'a variable font installed for this user (Alexandria, ~/.fonts) is in the list, with its Arabic letters',async()=>{
   const f=s0.families.find(x=>x.family==='Alexandria');must(f,'not listed among '+s0.families.length+' families');must(f.arabic,'listed without its Arabic letters');
   return s0.families.length+' families, Alexandria included'});
  await row(L+'chosen for Arabic and English text it is the item\'s font, drawn in it on the page',async()=>{
   const n=await typeText(120,160,'مرحبا بكم KINAN');must(await pickFont('Alexandria'),'not in the picker');await pause(250);
   const it=(await items())[n],fam=(await state()).families.find(x=>x.family==='Alexandria');must(it.font&&it.font===fam.regular,'item font '+it.font);
   const css=await q(`getComputedStyle(document.querySelector('.kpdf-item[data-item="${n}"]')).fontFamily`);must(/^"?Alexandria/.test(css),'drawn in '+css);return css.split(',')[0]});
  await row(L+'the saved file embeds it and keeps the Arabic and English text',async()=>{
   const f=path.join(temp,'alex-'+lang+'.pdf');fs.writeFileSync(f,await finalBytes());const names=fontsOf(f);
   must(names.some(n=>/Alexandria/i.test(n)),'fonts in the file: '+names.join(','));const tx=textOf(f);must(/KINAN/.test(tx)&&/مرحبا/.test(tx),'text read back: '+tx.slice(0,120).replace(/\s+/g,' '));
   return names.filter(n=>/Alexandria/i.test(n)).join(',')});
  await row(L+'a font without Arabic letters chosen for Arabic text says the Arabic is written in another font; the file still has it',async()=>{
   const latin=(await state()).families.find(x=>x.family==='DejaVu Serif'&&!x.arabic)||(await state()).families.find(x=>!x.arabic&&x.latin&&!/mono|math/i.test(x.family));must(latin,'no Latin-only font here');
   must(await pickFont(latin.family),'not in the picker: '+latin.family);await pause(200);
   const msg=await until('notice',toastText,3000).catch(()=>'');must(msg.includes(latin.family),'no notice naming the font: «'+msg+'»');if(lang==='ar')must(!/[A-Za-z]/.test(msg.replace(latin.family,'').replace(/«[^»]*»/g,'')),'Latin in «'+msg+'»');
   const f=path.join(temp,'latin-'+lang+'.pdf');fs.writeFileSync(f,await finalBytes());const tx=textOf(f);must(/مرحبا/.test(tx),'Arabic lost: '+tx.slice(0,120));
   return latin.family+': «'+msg+'»'});
  await clear();
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf system fonts: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
