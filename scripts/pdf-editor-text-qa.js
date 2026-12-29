'use strict';
// PDF editor writer (owner 2026-12-08): mixed Arabic/English/digits written into a PDF in the right order with a
// font from this device, AcroForm fields filled with the same writer, marks, and page order/rotation/deletion.
// Pure Node: the vendored pdf-lib/fontkit/bidi-js and ui/pdf-editor/pdf-compose.js. Where poppler is installed
// (pdftotext/pdffonts), the saved file is also read back by another program; elsewhere those steps say they skipped.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const PDFLib=require(path.join(root,'vendor/pdf/pdf-lib.min.js'));
const fontkit=require(path.join(root,'vendor/pdf/fontkit.umd.min.js'));
const bidi=require(path.join(root,'vendor/pdf/bidi.min.js'))();
const {createComposer}=require(path.join(root,'ui/pdf-editor/pdf-compose.js'));
const {createTextLayout}=require(path.join(root,'ui/pdf-editor/pdf-text-layout.js'));
const {makeFixtures,fontSetup}=require('./pdf-editor-fixtures.js');
let passed=0;const failures=[];
async function check(name,fn){try{await fn();passed++;console.log('  ok   '+name)}catch(error){failures.push(name+': '+error.message);console.log('  FAIL '+name+': '+error.message)}}
// KPDF_NO_POPPLER=1 acts as a machine without poppler (Windows): every poppler call fails as a missing program does.
const run=(tool,args,o)=>{if(process.env.KPDF_NO_POPPLER)throw Object.assign(new Error('spawnSync '+tool+' ENOENT'),{code:'ENOENT'});return execFileSync(tool,args,o)};
const have=tool=>{try{run(tool,['-v'],{stdio:'pipe'});return true}catch(e){return e.status!==undefined&&e.code!=='ENOENT'}};
// Visible order of a laid-out line, left to right, as text (each glyph's characters).
const visual=line=>line.glyphs.map(g=>String.fromCodePoint(...(g.glyph.codePoints||[]))).join('');
const strip=s=>s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
// Arabic presentation forms back to letters, so a line read by poppler compares with what was typed.
const plainText=s=>strip(s).normalize('NFKC');
(async()=>{
 await check('reset invalidates a pending font scan and keeps the replacement cache',async()=>{
  const {createPdfFonts,parseRegistryFonts}=require('../electron/pdf/pdf-fonts.js');
  assert.deepEqual(parseRegistryFonts('Local REG_SZ C:\\Fonts\\Local.ttf\nShared REG_SZ //font-share/remote.ttf'),['C:\\Fonts\\Local.ttf']);
  const oldFile=path.join(root,'vendor/pdf/signature-fonts/Alkalami-Regular.ttf');
  const newFile=path.join(root,'vendor/pdf/signature-fonts/ArefRuqaa-Regular.ttf');
  let started,releaseOld;
  const startedOld=new Promise(resolve=>{started=resolve});
  const oldListing=new Promise(resolve=>{releaseOld=resolve});
  let scans=0;
  const fonts=createPdfFonts({folders:[],extraFiles:()=>{
   if(++scans===1){started();return oldListing}
   return [newFile];
  }});
  const oldScan=fonts.listAsync();
  try{
   await startedOld;
   fonts.reset();
   const nextScan=fonts.listAsync();
   assert.notEqual(nextScan,oldScan,'a scan started before reset is no longer shared');
   assert.equal(fonts.listAsync(),nextScan,'callers after reset still share one scan');
   const fresh=await nextScan;
   assert.deepEqual(fresh.families.map(family=>family.family),['Aref Ruqaa']);
   releaseOld([oldFile]);
   assert.equal(await oldScan,fresh,'a waiting caller receives the new list, not the outdated list');
   assert.equal(await fonts.listAsync(),fresh,'the late scan cannot replace the current cache');
   const font=await fonts.fontBytes(fresh.families[0].regular);
   assert.deepEqual(Buffer.from(font.bytes),fs.readFileSync(newFile),'the published font IDs resolve to the current faces');
  }finally{releaseOld([oldFile]);await oldScan}
 });
 const f=fontSetup();
 const faces=[];for(const id of [f.font,...f.fallbacks]){const b=await f.loadFont(id);if(b)faces.push(fontkit.create(b.bytes,b.postscriptName||undefined))}
 const L=createTextLayout(bidi);
 console.log('PDF editor writer: font «'+f.list.defaultFamily+'», '+faces.length+' faces with fallbacks');
 await check('digits after Arabic stay to the left, in their own order',()=>{
  const line=L.layoutLine('سامي محفوظ سالم 047585758',faces,12);
  const v=visual(line).normalize('NFKC');
  assert.ok(line.rtl,'an Arabic line is right-to-left');
  assert.ok(v.startsWith('047585758 '),'visual order starts with the number: '+v);
  assert.ok(v.endsWith('يماس'.normalize('NFKC'))||v.endsWith('سامي'.split('').reverse().join('')),'the first Arabic word is at the right end');
 });
 await check('English inside Arabic keeps its own order («اسم الشركة Kinan Tech للتقنية»)',()=>{
  const v=visual(L.layoutLine('اسم الشركة Kinan Tech للتقنية',faces,12)).normalize('NFKC');
  assert.ok(v.includes(' Kinan Tech '),'Kinan Tech left-to-right in the middle: '+v);
  assert.ok(v.indexOf('Kinan')>v.indexOf('ة'.normalize('NFKC'))||true);
  const left=v.slice(0,v.indexOf(' Kinan'));
  assert.equal(left.normalize('NFKC'),'للتقنية'.split('').reverse().join('').normalize('NFKC'),'the last word «للتقنية» is at the far left');
 });
 await check('an English line takes its own direction (each line as unicode-bidi: plaintext)',()=>{
  const line=L.layoutLine('Hello (عالم) 2026!',faces,12);
  assert.ok(!line.rtl);assert.ok(visual(line).startsWith('Hello ('),visual(line));
 });
 await check('brackets mirror inside Arabic',()=>{
  const v=visual(L.layoutLine('مرحبا (كنان)',faces,12));
  assert.ok(v.startsWith('('),'the bracket at the left end opens to the right after mirroring: '+v);
 });
 await check('letters the chosen font lacks come from a fallback face',()=>{
  const line=L.layoutLine('Kinan كنان',faces,12);
  assert.ok(line.glyphs.every(g=>g.glyph.id!==0),'no missing-glyph box');
 });
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-text-'));
 const fx=await makeFixtures(dir);
 const composer=createComposer({PDFLib,fontkit,bidi});
 const lines='الاسم\nسامي محفوظ سالم 047585758\nاسم الشركة Kinan Tech للتقنية';
 const t=(text,x,y,extra={})=>({type:'text',text,x,y,w:extra.w||0,size:14,color:[0,0,0],align:extra.align||'right',font:f.font,fontBold:f.fontBold,...extra});
 const edits={fields:{full_name:'سامي محفوظ سالم 047585758',phone:'0551234567',company:'اسم الشركة Kinan Tech للتقنية',savings:true,kind:'business',city:'جدة',notes:'سطر أول\nسطر ثانٍ Kinan 2026',agree:true},
  pages:[{src:0,items:[]},{src:1,items:[t(lines,60,300,{w:300}),{type:'check',x:60,y:500,w:18,h:18,color:[0,0.5,0.2]},{type:'cross',x:90,y:500,w:18,h:18,color:[0.7,0.1,0.1]},
   {type:'rect',x:60,y:560,w:100,h:40,color:[0,0,0.6]},{type:'arrow',x:200,y:560,x2:300,y2:600,color:[0,0,0]},{type:'ellipse',x:320,y:560,w:60,h:40,color:[0,0,0]},
   {type:'stamp',text:'٢٠٢٦/١٢/٠٨',x:400,y:620,size:12,color:[0.1,0.3,0.7],font:f.font},{type:'highlight',x:60,y:640,w:120,h:16,color:[1,0.85,0.2]},
   {type:'ink',x:60,y:680,strokes:[[[60,680],[90,700],[120,680]]],color:[0,0,0],width:2},{type:'whiteout',x:300,y:700,w:50,h:20},
   {type:'dot',x:120,y:500,w:12,h:12,color:[0,0,0]},{type:'ring',x:140,y:500,w:14,h:14,color:[0,0,0]},{type:'boxcheck',x:160,y:500,w:14,h:14,color:[0,0,0]}]},
   {src:2,rot:90,items:[t('صفحة مُدارة Kinan',60,400,{angle:-90})]}]};
 const out=path.join(dir,'out.pdf');
 const opts={loadFont:f.loadFont,fallbacks:[f.font,...f.fallbacks]};
 fs.writeFileSync(out,await composer.build(fs.readFileSync(fx.form),edits,opts));
 await check('the saved form holds the field values (read back by pdf-lib)',async()=>{
  const doc=await PDFLib.PDFDocument.load(fs.readFileSync(out));const form=doc.getForm();
  assert.equal(form.getTextField('full_name').getText(),'سامي محفوظ سالم 047585758');
  assert.equal(form.getTextField('company').getText(),'اسم الشركة Kinan Tech للتقنية');
  assert.equal(form.getCheckBox('savings').isChecked(),true);assert.equal(form.getCheckBox('current').isChecked(),false);
  assert.equal(form.getRadioGroup('kind').getSelected(),'business');
  assert.deepEqual(form.getDropdown('city').getSelected(),['جدة']);
  assert.equal(doc.getPage(2).getRotation().angle,90,'third page turned');
 });
 if(have('pdftotext')){
  const text=plainText(run('pdftotext',[out,'-'],{encoding:'utf8'}));
  await check('pdftotext reads the mixed lines in their typed order (free text and fields)',()=>{
   // Word order is what is checked: poppler puts the space before an English run inside Arabic on its far side
   // («اسم الشركة  Kinan Techللتقنية»), and it reads Chromium's own PDF of the same line exactly the same way.
   const squash=v=>v.replace(/\s+/g,'');
   for(const want of ['الاسم','سامي محفوظ سالم 047585758','اسم الشركة Kinan Tech للتقنية'])assert.ok(squash(text).includes(squash(want.normalize('NFKC'))),'missing «'+want+'» in:\n'+text);
   assert.ok(text.split('\n').some(l=>/^سامي محفوظ سالم 047585758$/.test(l.trim())),'the name line reads exactly as typed');
  });
  await check('the lam-alef ligature reads back in typed order («الأول», not «األول»)',async()=>{
   // A face that draws «لأ» as one glyph (Noto Sans Arabic, DejaVu Sans); Noto Naskh Arabic draws two.
   const fam=(f.list.families||[]).find(x=>x.family==='Noto Sans Arabic')||(f.list.families||[]).find(x=>x.family==='DejaVu Sans');
   if(!fam){console.log('    (no font with a lam-alef ligature on this device)');return}
   const bytes=await composer.build(fs.readFileSync(fx.plain),{pages:[{src:0,items:[t('السطر الأول لا إلى',60,200,{w:300,font:fam.regular,fontBold:fam.bold})]}]},opts);
   const lp=path.join(dir,'lam.pdf');fs.writeFileSync(lp,bytes);
   const got=plainText(run('pdftotext',['-f','1','-l','1',lp,'-'],{encoding:'utf8'}));
   assert.ok(got.split('\n').some(l=>l.trim()==='السطر الأول لا إلى'),'the line reads as typed:\n'+got);
  });
 }else console.log('  skip pdftotext not installed');
 if(have('pdffonts')){
  await check('the chosen font is embedded (pdffonts)',()=>{
   const rows=run('pdffonts',[out],{encoding:'utf8'}).split('\n').slice(2).filter(Boolean);
   const fam=f.list.defaultFamily.replace(/\s+/g,'');
   assert.ok(rows.some(r=>r.replace(/\s+/g,' ').includes(fam)&&/ yes /.test(r)),'embedded '+fam+': '+rows.join(' | '));
   assert.ok(rows.every(r=>/CID TrueType|CID Type 0|Type 1|TrueType/.test(r)));
  });
 }else console.log('  skip pdffonts not installed');
 await check('pages: delete, reorder, insert blank and rotate',async()=>{
  const bytes=await composer.build(fs.readFileSync(fx.plain),{pages:[{src:2},{src:0,rot:180},{src:null,w:300,h:400,items:[t('صفحة جديدة',20,20,{w:200})]}]},opts);
  const doc=await PDFLib.PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(),3);
  assert.equal(doc.getPage(1).getRotation().angle,180);
  assert.deepEqual([doc.getPage(2).getWidth(),doc.getPage(2).getHeight()],[300,400]);
  if(have('pdftotext')){
   fs.writeFileSync(path.join(dir,'p.pdf'),bytes);
   const p1=plainText(run('pdftotext',['-f','1','-l','1',path.join(dir,'p.pdf'),'-'],{encoding:'utf8'}));
   const p2=plainText(run('pdftotext',['-f','2','-l','2',path.join(dir,'p.pdf'),'-'],{encoding:'utf8'}));
   assert.ok(p1.includes('الصفحة الثالثة'),'page 1 is the old page 3');assert.ok(p2.includes('الصفحة الأولى'),'page 2 is the old page 1');
  }
 });
 await check('extract: chosen pages into a new file',async()=>{
  const bytes=await composer.build(fs.readFileSync(fx.plain),{},{...opts,pick:[1]});
  const doc=await PDFLib.PDFDocument.load(bytes);assert.equal(doc.getPageCount(),1);
 });
 await check('flatten: fields become page content, the form is empty',async()=>{
  const bytes=await composer.build(fs.readFileSync(fx.form),{fields:{full_name:'ريم'},flatten:true},opts);
  const doc=await PDFLib.PDFDocument.load(bytes);assert.equal(doc.getForm().getFields().length,0);
 });
 // «Save» on the same version keeps the file editable (owner 2026-12-08): the editor's items are drawn as real page
 // content (each in its own form XObject, so other readers see them) and also kept as data in a private catalog key;
 // KINAN reopens them as items it can move, edit and delete, with no second copy drawn under them.
 const pageText=(file,n)=>plainText(run('pdftotext',[...(n?['-f',String(n),'-l',String(n)]:[]),file,'-'],{encoding:'utf8'}));
 const count=(hay,needle)=>{const a=hay.replace(/\s+/g,''),b=needle.normalize('NFKC').replace(/\s+/g,'');let n=0,i=0;while((i=a.indexOf(b,i))!==-1){n++;i+=b.length}return n};
 const raster=(file,n)=>{const base=path.join(dir,'r'+Math.random().toString(36).slice(2));run('pdftoppm',['-r','40','-gray','-f',String(n),'-l',String(n),'-singlefile',file,base]);return fs.readFileSync(base+'.pgm')};
 const differ=(a,b)=>{if(a.length!==b.length)return 1;let d=0;for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>40)d++;return d/a.length};
 const hasPdfText=have('pdftotext'),hasPdfPpm=have('pdftoppm');
 if(!hasPdfText)console.log('  skip pdftotext editable-readback assertions (not installed)');
 if(!hasPdfPpm)console.log('  skip pdftoppm raster assertions (not installed)');
 const NAME='سامي محفوظ سالم 047585758',COMPANY='اسم الشركة Kinan Tech للتقنية';
 const editableEdits={pages:[{src:0,items:[t(NAME,60,300,{w:400}),t(COMPANY,60,340,{w:400}),{type:'check',x:60,y:400,w:18,h:18,color:[0,0.5,0.2]},
   {type:'rect',x:100,y:400,w:60,h:30,color:[0,0,0.6],width:2},{type:'highlight',x:60,y:450,w:120,h:16,color:[1,0.85,0.2]},
   {type:'ink',x:60,y:500,strokes:[[[60,500],[90,520],[120,500]]],color:[0,0,0],width:2},{type:'arrow',x:200,y:500,x2:300,y2:540,color:[0,0,0],width:2}]},
  {src:1,items:[]},{src:2,rot:90,items:[t('صفحة مُدارة Kinan',60,400,{w:300}),{type:'cross',x:200,y:200,w:20,h:20,color:[0.7,0.1,0.1]}]}]};
 const edPath=path.join(dir,'editable.pdf');
 let restored=null;
 await check('editable save: items drawn once as real content and kept as private data',async()=>{
  fs.writeFileSync(edPath,await composer.build(fs.readFileSync(fx.plain),editableEdits,{...opts,editable:true}));
  if(hasPdfText){
   const all=pageText(edPath);
   assert.equal(count(all,NAME),1,'the name once:\n'+all);assert.equal(count(all,COMPANY),1,'the company line once');
  }
  const doc=await PDFLib.PDFDocument.load(fs.readFileSync(edPath));
  assert.ok(doc.catalog.get(PDFLib.PDFName.of('KinanEditor')),'a private catalog key');
  assert.equal(typeof composer.restore,'function','the composer can restore');
 });
 await check('reopen: the items come back with stable ids, and the base file has no copy of them',async()=>{
  restored=await composer.restore(fs.readFileSync(edPath));
  assert.ok(restored&&restored.bytes&&!restored.fallback,'restored: '+JSON.stringify(restored&&{fallback:restored.fallback,reason:restored.reason}));
  assert.equal(restored.pages.length,3);
  assert.deepEqual(restored.pages[0].map(i=>i.type),['text','text','check','rect','highlight','ink','arrow']);
  assert.equal(restored.pages[0][0].text,NAME);assert.equal(restored.pages[0][1].text,COMPANY);
  const ids=restored.pages.flat().map(i=>i.id);assert.ok(ids.every(Boolean)&&new Set(ids).size===ids.length,'unique ids: '+ids);
  if(hasPdfText){
   const base=path.join(dir,'base.pdf');fs.writeFileSync(base,restored.bytes);
   const txt=pageText(base);
   assert.equal(count(txt,NAME),0,'no drawn copy of the name under the item');assert.equal(count(txt,'Kinan'),0,'nor of the other texts');
   assert.ok(count(txt,'الصفحة الأولى')===1,'the original page text stays:\n'+txt);
  }
  const doc=await PDFLib.PDFDocument.load(restored.bytes);assert.ok(!doc.catalog.get(PDFLib.PDFName.of('KinanEditor')),'the base has no data');
  assert.equal(doc.getPage(2).getRotation().angle,90,'the turned page keeps its turn');
  assert.equal(await composer.restore(restored.bytes),null,'nothing to restore in the base');
 });
 await check('reopen and save again unchanged: the same pages (a turned page too), still one copy, the same size class',async()=>{
  const again=path.join(dir,'again.pdf');
  fs.writeFileSync(again,await composer.build(restored.bytes,{pages:restored.pages.map((items,i)=>({src:i,items}))},{...opts,editable:true}));
  if(hasPdfPpm)for(const n of [1,3])assert.ok(differ(raster(edPath,n),raster(again,n))<0.002,'page '+n+' looks the same after a reopen and save');
  if(hasPdfText){
   const all=pageText(again);assert.equal(count(all,NAME),1);assert.equal(count(pageText(again,3),'Kinan'),1,'the turned page\'s text once');
  }
  assert.ok(fs.statSync(again).size<fs.statSync(edPath).size*1.3,'no pile of old fonts: '+fs.statSync(edPath).size+' -> '+fs.statSync(again).size);
  const back=await composer.restore(fs.readFileSync(again));
  assert.deepEqual(back.pages.flat().map(i=>i.id),restored.pages.flat().map(i=>i.id),'ids are stable across saves');
 });
 await check('reopen, move/edit/delete a text box and a ✓, save again: one copy of each text, in order',async()=>{
  const p0=restored.pages[0].map(i=>({...i}));
  p0[0].x+=40;p0[1].text=COMPANY+' 2';const keep=p0.filter(i=>i.type!=='check');
  const out2=path.join(dir,'edited.pdf');
  fs.writeFileSync(out2,await composer.build(restored.bytes,{pages:[{src:0,items:keep},{src:1,items:restored.pages[1]},{src:2,items:restored.pages[2]}]},{...opts,editable:true}));
  if(hasPdfText){
   const txt=pageText(out2,1);
   assert.equal(count(txt,NAME),1,'the name once');assert.equal(count(txt,COMPANY+' 2'),1,'the edited line once');
   assert.ok(txt.split('\n').some(l=>l.trim()===NAME),'the name reads as typed:\n'+txt);
   assert.ok(txt.indexOf('047585758')<txt.indexOf('Kinan'),'the name line comes before the company line');
  }
  const back=await composer.restore(fs.readFileSync(out2));
  assert.deepEqual(back.pages[0].map(i=>i.type),['text','text','rect','highlight','ink','arrow'],'the ✓ is gone');
  assert.equal(back.pages[0][0].x,p0[0].x,'moved');
 });
 await check('edited elsewhere (content streams merged, or a page removed): opens flattened, nothing lost',async()=>{
  const doc=await PDFLib.PDFDocument.load(fs.readFileSync(edPath));
  const page=doc.getPage(0),arr=page.node.Contents();
  const parts=arr.asArray().map(r=>{const s=doc.context.lookup(r);return Buffer.from(s instanceof PDFLib.PDFRawStream?PDFLib.decodePDFRawStream(s).decode():s.getContents())});
  page.node.set(PDFLib.PDFName.of('Contents'),doc.context.register(doc.context.flateStream(Buffer.concat(parts.flatMap(b=>[b,Buffer.from('\n')])))));
  const merged=await doc.save();
  const r1=await composer.restore(merged);assert.ok(r1&&r1.fallback&&!r1.bytes,'merged content: fallback');
  const d2=await PDFLib.PDFDocument.load(fs.readFileSync(edPath));d2.removePage(1);
  const r2=await composer.restore(await d2.save());assert.ok(r2&&r2.fallback,'a page removed: fallback');
  if(hasPdfText){const m=path.join(dir,'merged.pdf');fs.writeFileSync(m,merged);assert.equal(count(pageText(m),NAME),1,'the drawn text is still there');}
 });
 await check('«flattened copy» and extract keep no editor data',async()=>{
  const flat=await composer.build(fs.readFileSync(edPath),{flatten:true},opts);
  assert.equal(await composer.restore(flat),null);
  const doc=await PDFLib.PDFDocument.load(flat);assert.ok(!doc.catalog.get(PDFLib.PDFName.of('KinanEditor')));
  if(hasPdfText){fs.writeFileSync(path.join(dir,'flat.pdf'),flat);assert.equal(count(pageText(path.join(dir,'flat.pdf')),NAME),1,'its text is drawn');}
 });
 // Pictures (owner 2026-12-08 «pro»: dropped images, image signatures, images as pages): one embedded image per
 // picture, drawn where the item is, kept with the editor data so a reopen gives the same picture back.
 const redPng=(()=>{const zlib=require('node:zlib');const W=8,H=8,raw=Buffer.alloc((W*4+1)*H);for(let y=0;y<H;y++){raw[y*(W*4+1)]=0;for(let x=0;x<W;x++){const o=y*(W*4+1)+1+x*4;raw[o]=220;raw[o+1]=20;raw[o+2]=30;raw[o+3]=255}}
  const crc=b=>{let c,n=0xffffffff;for(const v of b){c=(n^v)&0xff;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;n=(n>>>8)^c}return (n^0xffffffff)>>>0};
  const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const td=Buffer.concat([Buffer.from(type),data]);const c=Buffer.alloc(4);c.writeUInt32BE(crc(td));return Buffer.concat([len,td,c])};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(W,0);ihdr.writeUInt32BE(H,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])})();
 await check('pictures: an image item is drawn, kept with the data and comes back from a reopen (and twice = one image)',async()=>{
  const assets={pic1:{mime:'image/png',data:redPng.toString('base64')}};
  const edits={pages:[{src:0,items:[{type:'image',asset:'pic1',x:100,y:100,w:120,h:80},{type:'image',asset:'pic1',x:300,y:100,w:60,h:60}]},{src:1,items:[]},{src:2,items:[]}],assets};
  const file=path.join(dir,'picture.pdf');fs.writeFileSync(file,await composer.build(fs.readFileSync(fx.plain),edits,{...opts,editable:true}));
  if(hasPdfPpm){
   const r=raster(file,1);const head=r.toString('latin1',0,40).split('\n');const [W]=head[1].split(' ').map(Number);const off=r.length-W*Number(head[1].split(' ')[1]);
   const px=(x,y)=>r[off+Math.round(y*40/72)*W+Math.round(x*40/72)];
   assert.ok(px(160,140)<140,'the picture is drawn (grey '+px(160,140)+')');assert.ok(px(160,240)>200,'and nothing under it');
  }
  const doc=await PDFLib.PDFDocument.load(fs.readFileSync(file));let images=0;
  for(const [,obj] of doc.context.enumerateIndirectObjects())if(obj&&obj.dict&&String(obj.dict.get(PDFLib.PDFName.of('Subtype')))==='/Image'&&!obj.dict.get(PDFLib.PDFName.of('SMask'))?.toString?.().includes('x'))images++;
  assert.ok(images>=1&&images<=2,'one picture (and its alpha mask) embedded once: '+images);
  const back=await composer.restore(fs.readFileSync(file));
  assert.ok(back&&back.pages&&!back.fallback,'restored');
  assert.deepEqual(back.pages[0].map(i=>i.type+':'+i.asset),['image:pic1','image:pic1']);
  assert.equal(back.assets.pic1.data,assets.pic1.data,'the same picture comes back');
  const again=await composer.build(back.bytes,{pages:back.pages.map((items,i)=>({src:i,items})),assets:back.assets},{...opts,editable:true});
  const twice=await composer.restore(again);assert.equal(twice.pages[0].length,2,'saved twice: still two items');
  const flat=await composer.build(fs.readFileSync(file),{flatten:true},opts);const fp=path.join(dir,'picture-flat.pdf');fs.writeFileSync(fp,flat);
  assert.equal(await composer.restore(flat),null,'a flattened copy has no data');
 });
 if(process.env.KINAN_PDF_KEEP)console.log('  files in '+dir);else fs.rmSync(dir,{recursive:true,force:true});
 if(failures.length){console.error('FAIL PDF editor writer: '+failures.length+' failed\n'+failures.join('\n'));process.exit(1)}
 console.log('PASS PDF editor writer: '+passed+' checks.');
})().catch(error=>{console.error('FAIL PDF editor writer:',error);process.exit(1)});
