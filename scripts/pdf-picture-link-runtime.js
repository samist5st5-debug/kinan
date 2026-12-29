'use strict';
// PDF ↔ picture (Sami 2026-12-13, item 5 step 4 of docs/HANDOFF-editor-redesign.md). The picture editor's
// «فتح محرر كنان» takes its picture along, edits applied, as a one-page PDF (the page the picture's shape, unsaved) in
// a new editor tab; the PDF editor's «صورة», with a file open, takes the current page as it looks now (its items drawn
// in) to the picture editor. Before: the picture was dropped and the PDF editor opened empty, and «صورة» only asked
// for a picture file. Real Electron, real mouse and clipboard, Arabic and English.
// Run: npm run check:pdf-picture-link (xvfb-run -a … on Linux).
const {app,BrowserWindow,dialog,webContents,nativeImage,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-picture-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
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
const mouse=(wc,type,x,y,mods)=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...(mods?{modifiers:mods}:{})});
async function clickIn(wc,sel){const r=await until(sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el||el.closest('[hidden]'))return null;const r=el.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`,true),8000);
 mouse(wc,'mouseMove',r.x,r.y);mouse(wc,'mouseDown',r.x,r.y);await pause(30);mouse(wc,'mouseUp',r.x,r.y);await pause(200)}
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const deadline=setTimeout(()=>{console.error('FAIL pdf picture link: deadline');app.exit(1)},240000);
function solid(w,h,rgb){const b=Buffer.alloc(w*h*4);for(let i=0;i<b.length;i+=4){b[i]=rgb[2];b[i+1]=rgb[1];b[i+2]=rgb[0];b[i+3]=255}return nativeImage.createFromBitmap(b,{width:w,height:h})}
async function putImage(img){if(typeof clipboard.writeImage==='function')return clipboard.writeImage(img);
 await clipboard.write([new (require('electron').ClipboardItem)({'image/png':new Blob([img.toPNG()],{type:'image/png'})})])}
// the share of sampled pixels of a canvas near a colour
const share=(sel,rgb)=>`(()=>{const c=document.querySelector(${JSON.stringify(sel)});if(!c)return -1;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0,hit=0;
 for(let i=0;i<d.length;i+=4*13){n++;if(Math.abs(d[i]-${rgb[0]})+Math.abs(d[i+1]-${rgb[1]})+Math.abs(d[i+2]-${rgb[2]})<60)hit++}return hit/n})()`;
// SHOTS=<dir>: a capture of each result, to look at
async function shot(wc,name){if(!process.env.SHOTS)return;fs.mkdirSync(process.env.SHOTS,{recursive:true});await pause(300);fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),(await wc.capturePage()).toPNG())}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setContentSize(1440,900);await pause(300);
 for(const lang of ['ar','en']){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  for(const e of editors())try{e.close()}catch{}await pause(300);
  await row(L+'picture → PDF: «'+(lang==='ar'?'فتح محرر كنان':'Open the KINAN Editor')+'» opens the picture, its edits applied, as a one-page PDF of its shape (unsaved)',async()=>{
   await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
   win.webContents.send('kinan:open-image-editor',{dataUrl:solid(600,400,[40,110,220]).toDataURL(),name:'two.png'});
   await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(300);
   // an edit: a filled yellow frame (the presentation frame, in the current colour)
   await clickIn(win.webContents,'[data-editor-color="#f5b300"]');await clickIn(win.webContents,'#captureEditorFrame');
   await until('framed',()=>js('KinanEditor.state().ops>0'),3000);const pic=await js('KinanEditor.state()');
   const before=editors().length;await clickIn(win.webContents,'#captureEditorModePdf');
   // (the old switch asked «discard the picture?» first: answered yes, so the old behaviour shows what it did)
   await pause(300);await js(`(()=>{const b=document.querySelector('[data-kinan-confirm-shade] .modalactions [data-kinan-confirm="yes"]');if(b)b.click();return !!b})()`);
   const ed=await until('a new PDF editor',()=>editors().length>before&&editors().find(e=>!e.isLoading()&&e.getURL().includes('doc=')),15000)
    .catch(()=>{throw Error('no PDF editor with a document opened (editors '+editors().length+', urls '+editors().map(e=>e.getURL().replace(/^.*editor\//,'')).join(' ')+')')});
   const s=await until('its pages',()=>ed.executeJavaScript('window.__kpdfState&&window.__kpdfState().pages.length?window.__kpdfState():null',true),15000);
   must(s.pages.length===1,s.pages.length+' pages');
   const ratio=s.pages[0].w/s.pages[0].h,want=pic.width/pic.height;must(Math.abs(ratio-want)<.02,'page ratio '+ratio.toFixed(3)+' (picture '+want.toFixed(3)+')');
   must(/^two\.pdf$/i.test(s.name),'name «'+s.name+'»');must(s.dirty,'the new PDF is not marked unsaved');
   await until('page drawn',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true),10000);await pause(600);
   const blue=await ed.executeJavaScript(share('.kpdf-sheet canvas',[40,110,220]),true),yellow=await ed.executeJavaScript(share('.kpdf-sheet canvas',[245,179,0]),true);
   must(blue>.4,'the picture is not on the page (blue '+Math.round(blue*100)+'%)');must(yellow>.02,'the edit (yellow frame) is not on the page ('+Math.round(yellow*100)+'%)');
   must(!(await js('KinanEditor.state().open')),'the picture editor stayed open');await shot(ed,'picture-to-pdf-'+lang);
   return s.pages[0].w+'×'+s.pages[0].h+' pt, blue '+Math.round(blue*100)+'%, frame '+Math.round(yellow*100)+'%';
  });
  for(const e of editors())try{e.close()}catch{}await pause(300);
  await row(L+'PDF → picture: «'+(lang==='ar'?'صورة':'Picture')+'» with a file open takes the current page, its items drawn in, to the picture editor',async()=>{
   must((await js('kinan.pdfEditorOpen({})')).ok,'the editor opens');
   const ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
   nextOpen=fx.plain;await clickIn(ed,'[data-act="open-file"]');
   await until('pdf open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")&&window.__kpdfState().pages.length>0',true),20000);
   // to page 2, and an item on it: a green picture pasted in the middle of what is seen
   await clickIn(ed,'[data-act="page-next"]');await pause(500);
   await putImage(solid(240,160,[40,170,90]));ed.focus();ed.paste();
   const p=await until('a pasted picture',async()=>{const s=await ed.executeJavaScript('window.__kpdfState()',true);const i=s.pages.findIndex(pg=>pg.list.some(x=>x.type==='image'));return i>=0?{i,s}:null},6000);
   const page=p.s.pages[p.i];nextOpen=null;
   await js('KinanEditor.state().open?KinanEditor.close():0');
   await clickIn(ed,'[data-act="mode-picture"]');
   const st=await until('the picture editor opens',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0?KinanEditor.state():null'),10000)
    .catch(()=>{throw Error('the picture editor did not open with the page')});
   const ratio=st.width/st.height,want=page.w/page.h;must(Math.abs(ratio-want)<.02,'picture ratio '+ratio.toFixed(3)+' (page '+want.toFixed(3)+')');
   must(st.width>=page.w,'the page picture is small: '+st.width+'×'+st.height);
   const name=await js(`document.querySelector('#captureEditor')?.dataset.name||''`).catch(()=>'');
   const green=await js(`(()=>{const c=KinanEditor._qa.picture(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0,h=0;for(let i=0;i<d.length;i+=4*13){n++;if(Math.abs(d[i]-40)+Math.abs(d[i+1]-170)+Math.abs(d[i+2]-90)<60)h++}return h/n})()`);
   must(green>.01,'the pasted item is not in the picture (green '+(green*100).toFixed(1)+'%)');
   await shot(win.webContents,'pdf-to-picture-'+lang);await js('KinanEditor.close()');
   return st.width+'×'+st.height+' px from page '+(p.i+1)+', item '+(green*100).toFixed(1)+'%'+(name?' '+name:'');
  });
  for(const e of editors())try{e.close()}catch{}await pause(200);
 }
 const width=Math.max(...rows.map(r=>r.name.length));
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name.padEnd(width)+'  '+r.note);
 const failed=rows.filter(r=>!r.ok).length;
 console.log((failed?'FAIL':'PASS')+' pdf picture link '+(rows.length-failed)+'/'+rows.length+' (ar, en)');
 clearTimeout(deadline);app.exit(failed?1:0);
}catch(error){console.error('FAIL pdf picture link:',error&&error.stack||error);app.exit(1)}})();
