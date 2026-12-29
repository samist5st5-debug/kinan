'use strict';
// The contextual bar on the selected item (owner 2026-12-13, PDF24 demo video 13:38, sheets 1-3): attached just above
// the item and following it while it is moved or turned; a picture or stamp shows opacity, comment, duplicate, delete
// and close; a text box being typed in shows bold, italic, underline, strikethrough and colour swatches; a selected
// text box shows swatches, opacity, size, font, bold, italic, underline, strikethrough, comment, duplicate and delete.
// The floating options pill does not move. A comment is saved as a PDF note; underline is drawn in the saved file.
// Real Electron, real mouse, Arabic then English. Run: npm run check:pdf-context-bar (Linux: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-ctxbar-'));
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
const deadline=setTimeout(()=>{console.error('FAIL pdf context bar: deadline');app.exit(1)},300000);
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
async function drag(a,b,mods=[],steps=10,mid){mouse('mouseMove',a.x,a.y,{modifiers:mods});mouse('mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse('mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(30)}
 if(mid)await mid();
 mouse('mouseUp',b.x,b.y,{modifiers:mods});await pause(220)}
const sel=(k,p=0)=>'.kpdf-item[data-page="'+p+'"][data-item="'+k+'"]';
const {execFileSync}=require('node:child_process');
const {nativeImage}=require('electron');
async function openEditor(fx){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('editor ready',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000);
 nextOpen=fx.plain;await click('[data-act="open-file"]');
 await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},45000);await pause(400)}
const q=c=>ed.executeJavaScript(c,true);
const barInfo=()=>q(`(()=>{const b=document.querySelector('.kpdf-ctxbar');if(!b||b.style.visibility==='hidden')return null;const r=b.getBoundingClientRect();const el=document.querySelector('.kpdf-item.is-selected')||document.querySelector('.kpdf-item[contenteditable]');const i=el?el.getBoundingClientRect():null;
 const acts=[...b.querySelectorAll('[data-act]')].map(x=>x.dataset.act);const sw=b.querySelectorAll('[data-swatch]').length;
 const named=[...b.querySelectorAll('button')].every(x=>x.getAttribute('aria-label')&&(x.classList.contains('k-ib')?x.dataset.kTip:true));const latin=[...b.querySelectorAll('[aria-label]')].map(x=>x.getAttribute('aria-label')).filter(t=>/[A-Za-z]/.test(t.replace(/\\d+%/,'')));
 return {x:r.left,y:r.top,w:r.width,h:r.height,cx:r.left+r.width/2,bottom:r.bottom,item:i&&{x:i.left,y:i.top,w:i.width,h:i.height,cx:i.left+i.width/2,bottom:i.bottom},acts,sw,named,latin}})()`);
const pill=()=>q(`(()=>{const p=document.querySelector('#kpdfProps');const r=p.getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top)}})()`);
async function selectLast(){const n=(await items()).length-1;await tool('select');const r=await rectOf(sel(n));await clickAt(r.x+r.w/2,r.y+r.h/2);await until('selected',async()=>(await state()).sel?.index===n,3000);await pause(150);return n}
async function placeStamp(x,y){await click('.kpdf-rail [data-tool="stamp"]');await until('stamp dialog',()=>q(`!!document.querySelector('.kpdf-dialog[data-dialog="stamp"]')`),4000);
 await click('.kpdf-dialog [data-stamp="pdfStampApproved"]');const p=await pt(x,y);await clickAt(p.x,p.y);await pause(300)}
async function placeQr(x,y){await click('.kpdf-rail [data-tool="qr"]');await until('qr dialog',()=>q(`!!document.querySelector('.kpdf-dialog[data-dialog="qr"]')`),4000);
 await click('.kpdf-dialog [data-field="qr-text"]');ed.insertText('kinan');await until('qr ready',()=>q(`!document.querySelector('.kpdf-dialog [data-answer="insert"]').disabled`),8000);
 await click('.kpdf-dialog [data-answer="insert"]');const p=await pt(x,y);await clickAt(p.x,p.y);await pause(400)}
async function finalBytes(){const a=await q('(async()=>Array.from(await window.__kpdfBuildFinal()))()');return Buffer.from(a)}
function inkIn(file,box){execFileSync('pdftoppm',['-r','72','-f','1','-l','1','-png','-singlefile',file,file+'-p']);const img=nativeImage.createFromPath(file+'-p.png');const b=img.toBitmap(),W=img.getSize().width;let n=0;
 for(let y=Math.max(0,Math.floor(box.y));y<Math.ceil(box.y+box.h);y++)for(let x=Math.max(0,Math.floor(box.x));x<Math.ceil(box.x+box.w);x++){const i=(y*W+x)*4;if(b[i]+b[i+1]+b[i+2]<300)n++}return n}
async function clear(){for(let i=0;i<40;i++){const all=await ed.executeJavaScript('window.__kpdfItems().flat().length',true);if(!all)return;kb('Escape');ed.focus();kb('Z',['control']);await pause(60)}}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openEditor(fx);
  await row(L+'a placed stamp: the bar sits just above it, centred, with opacity, comment, duplicate, delete and close; each control named',async()=>{
   await placeStamp(220,300);await selectLast();const b=await until('bar',barInfo,3000);
   must(b.item,'no selected item');must(b.bottom<=b.item.y+1&&b.item.y-b.bottom<40,'not just above: bar bottom '+Math.round(b.bottom)+' item top '+Math.round(b.item.y));
   must(Math.abs(b.cx-b.item.cx)<4,'not centred: '+Math.round(b.cx)+' vs '+Math.round(b.item.cx));
   must(b.acts.join(',')==='ctx-opacity,ctx-comment,ctx-duplicate,ctx-delete,ctx-close','controls '+b.acts.join(','));must(b.named,'a control without a name or tip');if(lang==='ar')must(!b.latin.length,'Latin: '+b.latin.join('|'));
   return b.acts.join(',')});
  await row(L+'the bar follows the item while it is dragged and after it is turned; the floating pill stays where it was',async()=>{
   const p0=await pill(),b0=await barInfo();const r=await rectOf('.kpdf-item.is-selected');
   const seen=[];await drag({x:r.x+r.w/2,y:r.y+r.h/2},{x:r.x+r.w/2+90,y:r.y+r.h/2+70},[],10,async()=>{seen.push(await barInfo())});
   const mid=seen[0];must(mid&&Math.abs(mid.cx-mid.item.cx)<4&&mid.bottom<=mid.item.y+1,'not following mid-drag: '+JSON.stringify(mid&&{bar:[mid.cx,mid.bottom],item:[mid.item.cx,mid.item.y]}));
   const b1=await barInfo();must(Math.abs(b1.cx-b0.cx-90)<4&&Math.abs(b1.y-b0.y-70)<4,'moved by '+Math.round(b1.cx-b0.cx)+','+Math.round(b1.y-b0.y));
   const rot=await rectOf('.kpdf-item.is-selected [data-handle="rotate"]');
   await drag({x:rot.x+rot.w/2,y:rot.y+rot.h/2},{x:rot.x+rot.w/2+60,y:rot.y+rot.h/2-10},[],8);
   const it=(await items()).at(-1);must(Math.abs(it.angle||0)>5,'not turned: '+it.angle);
   const b2=await barInfo();must(b2.bottom<=b2.item.y+1&&Math.abs(b2.cx-b2.item.cx)<4,'not above the turned item');
   const p1=await pill();must(p1.x===p0.x&&p1.y===p0.y,'the pill moved: '+JSON.stringify([p0,p1]));
   return 'followed by 90,70; above at '+Math.round(it.angle)+'°; pill kept'});
  await row(L+'opacity from the bar; duplicate and delete from the bar',async()=>{
   const n0=(await items()).length;
   await q(`(()=>{const r=document.querySelector('.kpdf-ctxbar [data-act="ctx-opacity"]');r.value='50';r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'));return 1})()`);await pause(200);
   must(Math.abs(((await items()).at(-1).opacity||1)-.5)<.01,'opacity '+(await items()).at(-1).opacity);
   await click('.kpdf-ctxbar [data-act="ctx-duplicate"]');await until('duplicated',async()=>(await items()).length===n0+1,3000);
   await until('bar again',barInfo,3000);await click('.kpdf-ctxbar [data-act="ctx-delete"]');await until('deleted',async()=>(await items()).length===n0,3000);
   must(!(await barInfo()),'the bar stayed after delete');return 'opacity 50%; duplicate and delete'});
  await row(L+'a picture (QR code): the same controls; «close» lets it go and the bar goes',async()=>{
   await placeQr(320,520);await selectLast();const b=await until('bar',barInfo,3000);
   must(b.acts.join(',')==='ctx-opacity,ctx-comment,ctx-duplicate,ctx-delete,ctx-close','controls '+b.acts.join(','));
   await click('.kpdf-ctxbar [data-act="ctx-close"]');await pause(200);must(!(await state()).sel&&!(await barInfo()),'still selected');return 'ok'});
  await row(L+'comment from the bar: kept on the item and saved as a note in the file',async()=>{
   await selectLast();await click('.kpdf-ctxbar [data-act="ctx-comment"]');await until('comment dialog',()=>q(`!!document.querySelector('.kpdf-dialog[data-dialog="comment"]')`),3000);
   await click('.kpdf-dialog [data-field="comment-text"]');ed.insertText(lang==='ar'?'راجع هذا الرمز':'Check this code');await click('.kpdf-dialog [data-answer="save"]');await pause(200);
   const it=(await items()).at(-1);must(it.comment===(lang==='ar'?'راجع هذا الرمز':'Check this code'),'comment '+it.comment);
   must(await q(`document.querySelector('.kpdf-ctxbar [data-act="ctx-comment"]')?.getAttribute('aria-pressed')==='true'`),'the comment button is not shown as set');
   const f=path.join(temp,'c-'+lang+'.pdf');fs.writeFileSync(f,await finalBytes());
   const {PDFDocument,PDFName}=require('../vendor/pdf/pdf-lib.min.js');const doc=await PDFDocument.load(fs.readFileSync(f));
   const ann=doc.getPage(0).node.Annots();const notes=ann?ann.asArray().map(r=>doc.context.lookup(r)).filter(a=>a.get(PDFName.of('Subtype'))?.toString()==='/Text'):[];
   must(notes.length===1,'notes in the file: '+notes.length);const c=notes[0].get(PDFName.of('Contents'));must(c&&c.decodeText()===it.comment,'note text '+(c&&c.decodeText()));
   return 'note «'+c.decodeText()+'»'});
  await clear();
  await row(L+'typing in a new text box: the bar shows bold, italic, underline, strikethrough and colours; underline applies and typing goes on',async()=>{
   await tool('text');const p=await pt(150,640);await clickAt(p.x,p.y);await until('typing',async()=>(await state()).editing,3000);ed.insertText('KINAN');await pause(200);
   const b=await until('bar',barInfo,3000);must(b.acts.join(',')==='ctx-bold,ctx-italic,ctx-underline,ctx-strike'&&b.sw>=5,'typing bar '+b.acts.join(',')+' swatches '+b.sw);
   must(b.bottom<=b.item.y+1,'not above the text');
   await click('.kpdf-ctxbar [data-act="ctx-underline"]');must((await state()).editing,'typing ended');ed.insertText(' 1');await pause(150);
   await click('.kpdf-ctxbar [data-swatch="red"]');kb('Escape');await pause(250);
   const it=(await items()).at(-1);must(it.text==='KINAN 1'&&it.underline&&it.color[0]>.5&&it.color[1]<.4,'text '+JSON.stringify({t:it.text,u:it.underline,c:it.color}));return 'KINAN 1, underlined, red'});
  await row(L+'a selected text box: swatches, opacity, size, font, B, I, U, S, comment, duplicate, delete; size from the bar; underline and strikethrough drawn in the saved file',async()=>{
   const k=await selectLast();const b=await until('bar',barInfo,3000);
   must(b.acts.join(',')==='ctx-opacity,ctx-size,ctx-font,ctx-bold,ctx-italic,ctx-underline,ctx-strike,ctx-comment,ctx-duplicate,ctx-delete'&&b.sw>=5,'text bar '+b.acts.join(',')+' swatches '+b.sw);
   await q(`(()=>{const i=document.querySelector('.kpdf-ctxbar [data-act="ctx-size"]');i.value='30';i.dispatchEvent(new Event('change'));return 1})()`);await pause(200);
   const it=(await items())[k];must(it.size===30,'size '+it.size);
   const f1=path.join(temp,'u1-'+lang+'.pdf');fs.writeFileSync(f1,await finalBytes());
   await click('.kpdf-ctxbar [data-act="ctx-underline"]');must(!(await items())[k].underline,'underline still on');
   const f0=path.join(temp,'u0-'+lang+'.pdf');fs.writeFileSync(f0,await finalBytes());
   const box={x:it.x-4,y:it.y,w:(it.w||120)+12,h:it.size*1.6};const with_=inkIn(f1,box),without=inkIn(f0,box);
   must(with_>without+40,'underline not drawn in the file: '+with_+' vs '+without);
   await click('.kpdf-ctxbar [data-act="ctx-strike"]');must((await items())[k].strike,'strikethrough not set');
   const f2=path.join(temp,'s1-'+lang+'.pdf');fs.writeFileSync(f2,await finalBytes());const struck=inkIn(f2,box);
   must(struck>without+40,'strikethrough not drawn in the file: '+struck+' vs '+without);
   return 'size 30; ink '+with_+' underlined, '+struck+' struck through, '+without+' plain'});
  await clear();
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf context bar: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
