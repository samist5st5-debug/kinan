'use strict';
// PDF editor, the Thumbnails tab as PDF24 has it (https://tools.pdf24.org/en/edit-pdf, item 5 step 2 of
// docs/HANDOFF-editor-redesign.md): one column of page cards; on each card its number and its own «rotate left»,
// «rotate right» and «delete» (no need to select the page first); a «+» spot before, between and after the pages that
// shows its buttons on hover: a PDF or pictures, a blank page, a scan; and a page dragged with the mouse to a new place.
// Every button is a .k-ib with data-k-tip and aria-label (Arabic words only in Arabic). Real Electron, real mouse and
// keys (the hover is a real pointer over the spot), Arabic and English.
// Run: npm run check:pdf-thumbs   (Linux without a screen: xvfb-run -a …). Windows uses the source checkout and a fresh profile.
const {app,BrowserWindow,dialog,webContents,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-thumbs-'));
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
let win,ed;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=()=>ed.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const mouse=(type,x,y,extra={})=>ed.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function rectOf(sel){return until('element '+sel,()=>ed.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(x,y){mouse('mouseMove',x,y);mouse('mouseDown',x,y);await pause(30);mouse('mouseUp',x,y);await pause(200)}
async function hover(sel){const r=await rectOf(sel);mouse('mouseMove',r.x+r.w/2,r.y+r.h/2);await pause(320);return r}
// a real pointer: first over the spot (its buttons show only on hover), then on the button
async function press(over,btn){await hover(over);const r=await rectOf(btn);await clickAt(r.x+r.w/2,r.y+r.h/2)}
const kb=(keyCode,mods=[])=>{for(const t of ['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function undo(n){ed.focus();kb('Z',['control']);await until('undo to '+n+' pages',async()=>(await state()).pages.length===n,4000)}
async function click(sel){const r=await rectOf(sel);await clickAt(r.x+r.w/2,r.y+r.h/2)}
const deadline=setTimeout(()=>{console.error('FAIL pdf thumbs: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const card=i=>'.kpdf-thumb[data-index="'+i+'"]',gap=i=>'.kpdf-thumb-gap[data-insert="'+i+'"]';
const srcs=async()=>(await state()).pages.map(p=>p.src);
async function openEditor(lang,file){
 await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
 for(const e of editors())try{e.close()}catch{}
 await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 // a cold first open on Windows (owner 2026-12-13) took past 20 s: wait for the editor's language and its script ready first
 await until('editor ready',()=>ed.executeJavaScript('document.documentElement.lang==='+JSON.stringify(lang)+'&&typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')'),20000);
 nextOpen=file;await click('[data-act="open-file"]');
 await until('pdf open',async()=>{const s=await state();return s&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},45000);
 if(await ed.executeJavaScript('!!document.querySelector(".kpdf-body.no-side")',true))await click('.kpdf-toolbar [data-act="side-toggle"]');
 await click('.kpdf-seg [data-panel="pages"]');
 await until('thumbnails',()=>ed.executeJavaScript('document.querySelectorAll(".kpdf-thumb").length>=3',true),8000);await pause(300);
}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 // a 300x200 picture for «a PDF or pictures»
 const px=Buffer.alloc(300*200*4);for(let i=0;i<px.length;i+=4){px[i]=40;px[i+1]=120;px[i+2]=220;px[i+3]=255}
 const png=path.join(temp,'blue.png');fs.writeFileSync(png,nativeImage.createFromBitmap(px,{width:300,height:200}).toPNG());
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1440,900);await pause(300);
 for(const lang of ['ar','en']){
  const L=lang+': ';
  await openEditor(lang,fx.plain);
  await row(L+'one column of page cards, each with its number and its own rotate left, rotate right and delete (.k-ib, data-k-tip, aria-label)',async()=>{
   const r=await ed.executeJavaScript(`(()=>{const cards=[...document.querySelectorAll('.kpdf-thumb')];const cx=cards.map(c=>{const b=c.getBoundingClientRect();return Math.round(b.left+b.width/2)});
    const btn=(c,a)=>{const b=c.querySelector('[data-act="'+a+'"]');return b?{kib:b.classList.contains('k-ib'),tip:b.dataset.kTip||'',label:b.getAttribute('aria-label')||''}:null};
    return {n:cards.length,cols:new Set(cx).size,nums:cards.map(c=>c.querySelector('.kpdf-thumb-n')?.textContent.trim()),
     tools:cards.map(c=>['page-rotate-left','page-rotate-right','page-delete'].map(a=>btn(c,a)))}})()`,true);
   must(r.n===3,r.n+' cards');must(r.cols===1,'the cards are in '+r.cols+' columns (PDF24: one)');
   must(r.nums.join()==='1,2,3','numbers '+r.nums.join());
   for(const [i,t] of r.tools.entries())for(const [k,b] of t.entries()){
    must(b,'card '+(i+1)+' has no '+['rotate left','rotate right','delete'][k]+' button');
    must(b.kib&&b.tip&&b.label&&b.tip===b.label,'card '+(i+1)+' button '+k+': '+JSON.stringify(b));
    if(lang==='ar')must(!/[A-Za-z]/.test(b.label),'Latin in the Arabic label «'+b.label+'»');
   }
   return r.tools[0].map(b=>b.label).join(' | ');
  });
  await row(L+'«+» spots before, between and after the pages; their buttons (PDF or pictures, blank page, scan) show on hover only',async()=>{
   const n=await ed.executeJavaScript(`document.querySelectorAll('.kpdf-thumb-gap').length`,true);must(n===4,n+' spots for 3 pages (4 wanted)');
   const ids=await ed.executeJavaScript(`[...document.querySelectorAll('.kpdf-thumb-gap')].map(g=>g.dataset.insert).join()`,true);must(ids==='0,1,2,3','spot places '+ids);
   const op=sel=>ed.executeJavaScript(`(()=>{const b=document.querySelector(${JSON.stringify(sel)});return b?+getComputedStyle(b).opacity:-1})()`,true);
   const acts=await ed.executeJavaScript(`[...document.querySelector('.kpdf-thumb-gap[data-insert="1"]').querySelectorAll('button')].map(b=>b.dataset.act+(b.classList.contains('k-ib')&&b.dataset.kTip&&b.dataset.kTip===b.getAttribute('aria-label')?'':'(bare)')).join(' ')`,true);
   must(acts==='gap-files gap-blank gap-scan','spot buttons: '+acts);
   const away=await rectOf('.kpdf-seg');mouse('mouseMove',away.x+4,away.y+4);await pause(320);
   must(await op(gap(1)+' [data-act="gap-blank"]')===0,'the spot buttons show without hover');
   await hover(gap(1));const o=await op(gap(1)+' [data-act="gap-blank"]');must(o===1,'hovering the spot leaves its buttons at opacity '+o);
   if(lang==='ar'){const labels=await ed.executeJavaScript(`[...document.querySelectorAll('.kpdf-thumb-gap[data-insert="1"] button')].map(b=>b.getAttribute('aria-label')).join(' | ')`,true);must(!/[A-Za-z]/.test(labels),'Latin in «'+labels+'»');}
   return acts;
  });
  await row(L+'the spot between pages 1 and 2 inserts a blank page there; undo takes it out',async()=>{
   await press(gap(1),gap(1)+' [data-act="gap-blank"]');
   await until('4 pages',async()=>(await state()).pages.length===4,4000);
   const s=await srcs();must(s[0]===0&&s[1]===null&&s[2]===1&&s[3]===2,'pages after the blank: '+JSON.stringify(s));
   await undo(3);return JSON.stringify(s);
  });
  await row(L+'a card\'s own rotate right / rotate left turn only that page, without selecting it first',async()=>{
   await click(card(0));
   await press(card(1),card(1)+' [data-act="page-rotate-right"]');
   let p=(await state()).pages;must(p[1].rot===90&&p[0].rot===0&&p[2].rot===0,'after rotate right: '+p.map(x=>x.rot).join());
   await press(card(1),card(1)+' [data-act="page-rotate-left"]');await press(card(1),card(1)+' [data-act="page-rotate-left"]');
   p=(await state()).pages;must(p[1].rot===270&&p[0].rot===0&&p[2].rot===0,'after rotate left twice: '+p.map(x=>x.rot).join());
   await press(card(1),card(1)+' [data-act="page-rotate-right"]');p=(await state()).pages;must(p[1].rot===0,'back: '+p[1].rot);
   return 'ok';
  });
  await row(L+'a card\'s own delete removes only that page; undo brings it back',async()=>{
   await click(card(0));
   await press(card(2),card(2)+' [data-act="page-delete"]');
   await until('2 pages',async()=>(await state()).pages.length===2,4000);
   const s=await srcs();must(s.join()==='0,1','left: '+s.join());
   await undo(3);must((await srcs()).join()==='0,1,2','after undo: '+(await srcs()).join());
  });
  await row(L+'the spot after the last page inserts the chosen PDF\'s pages at the end',async()=>{
   nextOpen=fx.plain;await press(gap(3),gap(3)+' [data-act="gap-files"]');
   await until('choose pages',()=>ed.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="pick-pages"] [data-answer="insert"]\')',true),8000);
   await click('.kpdf-dialog[data-dialog="pick-pages"] [data-answer="insert"]');
   await until('6 pages',async()=>(await state()).pages.length===6,8000);
   const s=await srcs();must(s.slice(0,3).join()==='0,1,2'&&s.slice(3).every(v=>v>=3),'pages: '+s.join());
   await undo(3);return s.join();
  });
  await row(L+'the spot before the first page inserts a picture as a page there',async()=>{
   nextOpen=png;await press(gap(0),gap(0)+' [data-act="gap-files"]');
   await until('4 pages',async()=>(await state()).pages.length===4,8000);
   const p=(await state()).pages;must(p[0].src===null&&p[0].list.some(i=>i.type==='image')&&p[1].src===0,'first page: '+JSON.stringify(p[0]).slice(0,160));
   await undo(3);
  });
  await row(L+'a card dragged with the mouse below the second card moves that page there',async()=>{
   const at=k=>ed.executeJavaScript(`(()=>{document.querySelector('#kpdfThumbs').scrollTop=0;const r=document.querySelector('.kpdf-thumb[data-index="${k}"]').getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`,true);
   const a=await at(0),b=await at(1);
   const x=a.x+a.w/2,y0=a.y+a.h/2,y1=b.y+b.h*0.85;
   mouse('mouseMove',x,y0);mouse('mouseDown',x,y0);await pause(60);
   for(let i=1;i<=12;i++){mouse('mouseMove',x,y0+(y1-y0)*i/12,{modifiers:['leftbuttondown']});await pause(30)}
   const mark=await ed.executeJavaScript('!!document.querySelector(".kpdf-thumb.is-dragging")',true);
   mouse('mouseUp',x,y1);await pause(300);
   const s=await srcs();must(s.join()==='1,0,2','order after the drag: '+s.join()+(mark?'':' (no card was dragging)'));
   await undo(3);return s.join();
  });
 }
 // A missing scan decoder can still return a successful render promise and a blank canvas.
 const {makeJpxScan}=require('./pdf-jpx-fixture.js'),{makeJbig2Scan}=require('./pdf-jbig2-fixture.js');
 for(const [codec,makeScan,darkLeft] of [['JPX',makeJpxScan,true],['JBIG2',makeJbig2Scan,false]])for(const lang of ['ar','en']){
  await row(lang+': '+codec+' scan renders on the page and in its thumbnail',async()=>{
   const file=path.join(temp,codec+'.pdf');fs.writeFileSync(file,await makeScan(3));
   await openEditor(lang,file);
   await until(codec+' pixels',()=>ed.executeJavaScript(`['.kpdf-sheet canvas.kpdf-canvas','.kpdf-thumb canvas'].every(sel=>{
    const c=document.querySelector(sel);if(!c||c.width<8)return false;
    const red=x=>c.getContext('2d').getImageData(Math.floor(c.width*x),Math.floor(c.height/2),1,1).data[0];
    return red(${darkLeft ? .25 : .75})<70&&red(${darkLeft ? .75 : .25})>220;
   })`),12000);
  });
 }
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'ok   ':'FAIL ')+r.name+(r.note?' — '+r.note:''));
 const bad=rows.filter(r=>!r.ok);
 if(bad.length){console.error('FAIL pdf thumbs: '+bad.length+' of '+rows.length);app.exit(1)}
 else{console.log('PASS pdf thumbs '+rows.length+'/'+rows.length+' (ar, en)');app.exit(0)}
}catch(error){console.error('FAIL pdf thumbs:',error.stack||error);app.exit(1)}})();
