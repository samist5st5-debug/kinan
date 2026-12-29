'use strict';
// The KINAN Editor start page (Sami's design 2026-12-12), in a real Electron (npm run check:pdf-editor-home): the strip
// (name, subtitle, the gear opening Settings at the editor's card), the drop zone (choose, scan, paste a picture; a
// file dropped on it, Ctrl+V of a picture), each of the eight tiles opening its real feature (merge, compress, pictures
// to PDF, recognise text, background removal, my signatures with their real count, the latest screenshot, all tools
// with their real count), the recent files (PDFs and pictures in Downloads and what the editor opened this session:
// first page or picture, badge, line, the kind filter, a card opens its file; the empty state of a private window),
// and nothing overflowing, touching or breaking a title over two lines at 1100, 1440 and 1920 px.
// KPDF_LANG=en runs it in English; KPDF_HOME_SHOTS=<dir> also saves real window shots (new-light, new-dark, new-1100);
// KPDF_HOME_SAMPLES=<dir> takes the pictures from there (photos), else they are drawn here. Not a Windows test.
const {app,BrowserWindow,dialog,webContents,nativeImage,clipboard}=require('electron');
// The clipboard the start page reads (pdf-paste-image) is a picture held here, never the computer's own clipboard.
let heldPicture=null;
Object.defineProperty(clipboard,'readImage',{value:()=>heldPicture||nativeImage.createEmpty(),configurable:true,writable:true});
const holdPicture=img=>{heldPicture=img};
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-home-'));
const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads'),work=path.join(temp,'files'),shots=path.join(downloads,'KINAN Screenshots');
for(const d of [profile,downloads,work,shots])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('force-device-scale-factor','1');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar',EN=LANG==='en';
const T=require('../ui/i18n.js');const tr=(k,vars={})=>{let s=T.t(LANG,k);for(const [a,b] of Object.entries(vars))s=s.split('{'+a+'}').join(String(b));return s};
const SHOTS=process.env.KPDF_HOME_SHOTS||'',SAMPLES=process.env.KPDF_HOME_SAMPLES||'';
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:Array.isArray(f)?f:[f]}:{canceled:true,filePaths:[]}};
dialog.showSaveDialog=async()=>({canceled:true});
dialog.showMessageBoxSync=()=>1;dialog.showMessageBox=async()=>({response:1});
// A fake OCR (Windows reads the page's picture with Windows.Media.Ocr, electron/pdf/pdf-ocr.js); ocr.on=false answers as
// a computer without it.
const ocr={on:true,calls:0};
require('../electron/pdf/pdf-ocr.js').setBackend({available:async()=>ocr.on,
 readLines:async file=>{ocr.calls++;const {width:W,height:H}=nativeImage.createFromBuffer(fs.readFileSync(file)).getSize();
  return {ok:true,width:W,height:H,lines:[{text:'مرحبا بالعالم',x:W*.2,y:H*.1,w:W*.4,h:H*.03}]}}});
const scanner={calls:0};
require('../electron/pdf/pdf-scanner.js').setBackend({list:async()=>({ok:true,devices:[{id:'fake-1',name:'KINAN Test Scanner'}]}),scan:async()=>{scanner.calls++;return {ok:false,error:'cancelled'}}});
const PDFLib=require('../vendor/pdf/pdf-lib.min.js');
const {makeFixtures,fontSetup}=require('./pdf-editor-fixtures.js');
const {createComposer}=require('../ui/pdf-editor/pdf-compose.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const results=[];
const js=(code,w=win)=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(error){last=error}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const deadline=setTimeout(()=>{console.error('FAIL pdf editor home: deadline');report();app.exit(1)},600000);
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
async function step(name,fn){
 const t0=Date.now();
 try{const evidence=await fn();results.push({name,ok:true});console.log('  PASS '+name+(evidence?' — '+evidence:'')+' ('+(Date.now()-t0)+' ms)')}
 catch(error){results.push({name,ok:false});console.log('  FAIL '+name+' — '+String(error&&error.stack||error).slice(0,1200));
  // the next scenario starts from the window as it was: no editor tab or picture editor left open by this one
  try{await js('window.KinanEditor?.close?.(),1');for(let k=0;k<8&&await js('!!browser.tabs.find(t=>t.id===browser.activeId)?.pdfEditor');k++)await closeTab()}catch{}}
}
function report(){const failed=results.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf editor home ('+LANG+'): '+(results.length-failed.length)+' of '+results.length+' scenarios pass'+(failed.length?'; failing: '+failed.map(r=>r.name).join(' | '):''))}
async function rectOf(wc,selector,ms=8000){
 return until('element '+selector,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),ms);
}
function mouse(wc,type,x,y){wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1})}
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(150)}
async function click(wc,selector){const r=await rectOf(wc,selector);await clickAt(wc,r.x+r.w/2,r.y+r.h/2);return r}
async function openEditorTab(){
 const before=new Set(editors().map(e=>e.id));
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the shell opens an empty editor tab');
 const e=await until('editor view',()=>editors().find(x=>!before.has(x.id)&&!x.isLoading()));
 await until('start page',()=>e.executeJavaScript('!!document.querySelector(".kpdf-home .kpdf-tiles[data-ready]")',true),10000);
 return e;
}
async function loaded(wc,name,ms=20000){return until('document '+name,async()=>{const s=await state(wc);return s&&s.name===name&&s.pages.length&&await wc.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)?s:null},ms)}
async function closeTab(){const id=await js('browser.activeId');await js('kinan.closeTab('+id+')');await pause(250);
 if(!(await js('browser.tabs.some(t=>t.id==='+id+')')))return;
 const sel='.kpdf-dialog[data-dialog="close"] [data-answer="discard"].kpdf-btn';
 const e=await until('close dialog',async()=>{for(const w of editors())if(await w.executeJavaScript('!!document.querySelector('+JSON.stringify(sel)+')',true))return w;return null},5000);
 await e.executeJavaScript('setTimeout(()=>document.querySelector('+JSON.stringify(sel)+').click(),0),1',true).catch(()=>{});
 await until('tab closed',async()=>!(await js('browser.tabs.some(t=>t.id==='+id+')')),15000)}
const pictureOpen=()=>js('(()=>{const s=window.KinanEditor?.state?.();return s&&s.open?{open:true,w:s.width,h:s.height,focus:document.activeElement?.id||""}:null})()');
async function closePicture(){await js('window.KinanEditor.close(),1');await pause(200)}
// The start page as it is laid out: every box that must not overflow, touch or wrap.
const LAYOUT=`(()=>{const q=s=>document.querySelector(s),R=el=>{const b=el.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height}};
 const start=q('.kpdf-start'),card=q('.kpdf-home-card'),drop=q('#kpdfDrop'),tiles=q('.kpdf-tiles'),c=R(card),d=R(drop),ts=R(tiles);
 const lines=el=>{const r=document.createRange();r.selectNodeContents(el);const rs=[...r.getClientRects()].filter(x=>x.width>1);if(!rs.length)return 0;
  const cs=getComputedStyle(el),lh=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.5;return Math.max(...rs.map(x=>x.bottom))-Math.min(...rs.map(x=>x.top))>lh*1.5?2:1};
 const cut=el=>el.scrollWidth>el.clientWidth+1;
 const texts=[...document.querySelectorAll('.kpdf-tile-title,.kpdf-tile-sub,.kpdf-drop-title,.kpdf-drop-formats,.kpdf-drop-actions .kpdf-btn span,.kpdf-home-name h1,.kpdf-home-filter button,.kpdf-card-meta,.kpdf-home-status>span')].filter(el=>el.getClientRects().length);
 // the cards in the row as it shows (the rest are a sideways scroll away)
 const row=R(q('.kpdf-cards')),tileRects=[...document.querySelectorAll('.kpdf-tiles>.kpdf-tile')].map(R),cards=[...document.querySelectorAll('.kpdf-cards>li:not([hidden])')].map(R).filter(x=>x.l>=row.l-0.5&&x.r<=row.r+0.5);
 const overlap=(a,b)=>a.l<b.r-0.5&&b.l<a.r-0.5&&a.t<b.b-0.5&&b.t<a.b-0.5;let touching=0;
 for(const list of [tileRects,cards])for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++)if(overlap(list[i],list[j]))touching++;
 const gaps=[];for(let i=1;i<tileRects.length;i++){const a=tileRects[i-1],b=tileRects[i];if(Math.abs(a.t-b.t)<2)gaps.push(Math.round(Math.abs(a.l-b.l)-Math.min(a.w,b.w)))}
 const rows=new Set(cards.map(x=>Math.round(x.t))).size,perRow=cards.filter(x=>Math.round(x.t)===Math.round(cards[0]?.t)).length;
 return {width:innerWidth,fits:c.b<=R(start).b-4,stacked:ts.t>=d.b-1,inCard:[d,ts,...cards].every(x=>x.l>=c.l-0.5&&x.r<=c.r+0.5),pageScrollX:start.scrollWidth>start.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1,
  wrapped:texts.filter(el=>lines(el)>1).map(el=>el.textContent),clipped:texts.filter(cut).map(el=>el.textContent),touching,minGap:Math.min(...gaps,99),
  dropTiles:overlap(d,ts),perRow,rows,tileCols:new Set(tileRects.map(x=>Math.round(x.l))).size}})()`;
async function windowShot(name){
 if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});
 for(const e of editors())await e.executeJavaScript("document.querySelectorAll('.kpdf-toast').forEach(n=>n.remove());document.activeElement?.blur?.();1",true).catch(()=>{});
 const b=win.getBounds();mouse(editors().at(-1),'mouseMove',4,b.height-4);await pause(900);
 execFileSync('import',['-window','root','-crop',b.width+'x'+b.height+'+'+b.x+'+'+b.y,'+repage',path.join(SHOTS,name+'.png')]);
 console.log('  shot '+path.join(SHOTS,name+'.png'));
}
async function size(w,h){win.setBounds({x:0,y:0,width:w,height:h});await pause(900)}
// ---- the files
const pngBytes=(w,h,paint)=>{const px=Buffer.alloc(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const [r,g,b]=paint(x/w,y/h),i=(y*w+x)*4;px[i]=b;px[i+1]=g;px[i+2]=r;px[i+3]=255}return nativeImage.createFromBitmap(px,{width:w,height:h})};
async function seed(){
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 const f=fontSetup(),composer=createComposer({PDFLib,fontkit:require('../vendor/pdf/fontkit.umd.min.js'),bidi:require('../vendor/pdf/bidi.min.js')()});
 const label=(text,y,size=14,bold=false)=>({type:'text',text,x:60,y,w:475,size,color:[0.1,0.1,0.1],align:'right',font:f.font,fontBold:f.fontBold,bold});
 const doc=async(pages,editable=false)=>{const d=await PDFLib.PDFDocument.create();for(let i=0;i<pages.length;i++)d.addPage([595.28,841.89]);
  return composer.build(await d.save(),{pages:pages.map((items,i)=>({src:i,items}))},{loadFont:f.loadFont,fallbacks:f.fallbacks,editable})};
 const lines=title=>[label(title,70,20,true),...Array.from({length:9},(_,k)=>label('بند '+(k+1)+': نص تجريبي في سطر من سطور هذا المستند المطبوع.',130+k*28,12))];
 // the pictures: photos from KPDF_HOME_SAMPLES when given (the shots), else drawn here
 const samples=SAMPLES&&fs.existsSync(SAMPLES)?fs.readdirSync(SAMPLES).filter(n=>/\.(jpe?g|png)$/i.test(n)).sort():[];
 const photo=(file,w,h,k)=>{const img=samples[k]?nativeImage.createFromPath(path.join(SAMPLES,samples[k])):pngBytes(w,h,(x,y)=>k?[40+x*60,90+y*80,140+y*90]:[200-y*90+x*30,120-y*60,60+y*40]);
  fs.writeFileSync(file,/\.png$/i.test(file)?img.toPNG():img.toJPEG(88));return img.getSize()};
 const now=Date.now(),make={
  'عرض سعر - مؤسسة الريان.pdf':async p=>fs.writeFileSync(p,await doc([lines('عرض سعر'),lines('الشروط'),lines('التوقيع')])),
  'البلد-الغروب.jpg':async p=>photo(p,1600,1200,0),
  'نموذج فتح حساب.pdf':async p=>fs.copyFileSync(fx.form,p),
  'عقد التوريد.pdf':async p=>fs.writeFileSync(p,await doc([lines('عقد توريد'),lines('الملحق')],true)),
  'واجهة-المحل.png':async p=>photo(p,1200,900,1),
  'شهادة الخبرة.pdf':async p=>fs.writeFileSync(p,await doc([lines('شهادة خبرة')]))};
 for(const d of DOWNLOADED)await make[d.filename](d.path);
 // the latest screenshot, three saved signatures, a scanned page (a picture only), two PDFs to merge, two pictures
 const shotFile=path.join(shots,'KINAN-2026-12-12_10-00-00.png');fs.writeFileSync(shotFile,pngBytes(640,400,(x,y)=>[230-y*40,235-y*30,245]).toPNG());
 const sigPng=pngBytes(120,40,(x,y)=>Math.abs(y-.5-Math.sin(x*9)*.3)<.08?[20,30,120]:[255,255,255]).toPNG().toString('base64');
 fs.writeFileSync(path.join(profile,'pdf-signatures.json'),JSON.stringify({v:1,list:[1,2,3].map(n=>({id:'s'+n,at:now-n*1000,data:sigPng}))}));
 const scanned=await PDFLib.PDFDocument.create(),img=await scanned.embedPng(pngBytes(400,560,(x,y)=>Math.abs(y*20%1-.5)<.1&&x>.15&&x<.85?[30,30,30]:[250,250,248]).toPNG());
 scanned.addPage([595.28,841.89]).drawImage(img,{x:0,y:0,width:595.28,height:841.89});fs.writeFileSync(path.join(work,'scanned.pdf'),await scanned.save());
 fs.copyFileSync(fx.plain,path.join(work,'plain.pdf'));fs.copyFileSync(fx.form,path.join(work,'form.pdf'));
 fs.writeFileSync(path.join(work,'a.png'),pngBytes(60,40,()=>[200,20,30]).toPNG());fs.writeFileSync(path.join(work,'b.jpg'),pngBytes(60,40,()=>[20,160,40]).toJPEG(90));
 return {shotFile,PLAIN:path.join(work,'plain.pdf'),FORM:path.join(work,'form.pdf'),SCANNED:path.join(work,'scanned.pdf'),A:path.join(work,'a.png'),B:path.join(work,'b.jpg')};
}

// The Downloads list as KINAN keeps it (the files themselves are written once the app is ready, seed()).
const DOWNLOADED=[['عرض سعر - مؤسسة الريان.pdf',10*60000],['البلد-الغروب.jpg',60*60000],['نموذج فتح حساب.pdf',26*3600000],['عقد التوريد.pdf',27*3600000],['واجهة-المحل.png',2*86400000+3600000],['شهادة الخبرة.pdf',4*86400000]]
 .map(([name,ago],i)=>({id:'dl-'+(i+1),filename:name,status:'completed',totalBytes:200000+i*1000,receivedBytes:200000+i*1000,path:path.join(downloads,name),
  mime:/\.pdf$/.test(name)?'application/pdf':/\.png$/.test(name)?'image/png':'image/jpeg',endTime:Date.now()-ago,url:'http://127.0.0.1/'+i}));
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',downloads:DOWNLOADED}));
require('../electron/main.js');
(async()=>{try{
 await app.whenReady();
 const fx=await seed();
 await until('shell ready',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.show();win.focus();await js("setTheme('soft');1");await size(1440,900);
 // the cards are drawn as they come into view: the last one is scrolled into view, then the page back to its top
 const thumbsSettled=async e=>{const n=await until('thumbnails',()=>e.executeJavaScript('(()=>{const l=[...document.querySelectorAll("#kpdfRecent .kpdf-cards>li:not([hidden])")];(l.find(x=>!x.dataset.thumb)||l.at(-1))?.scrollIntoView({block:"nearest",inline:"nearest"});return l.length&&l.every(x=>x.dataset.thumb)?l.length:0})()',true),20000).catch(async error=>{throw Error(error.message+' '+await e.executeJavaScript('JSON.stringify([...document.querySelectorAll("#kpdfRecent .kpdf-cards>li")].map(l=>[l.querySelector("button").dataset.download,l.hidden,l.dataset.thumb||"",Math.round(l.getBoundingClientRect().left),Math.round(l.getBoundingClientRect().top)]))',true))});
  await e.executeJavaScript('document.querySelector(".kpdf-start").scrollTop=0;document.querySelector(".kpdf-cards").scrollLeft=0;1',true);await pause(150);return n};

 await step('strip, drop zone and tiles: the name, its subtitle and the gear; «drop a file», the formats the editor opens (no HEIC or TIFF), choose/scan/paste; eight tiles in order with the real counts',async()=>{
  const e=await openEditorTab();
  const look=await e.executeJavaScript(`(()=>{const q=s=>document.querySelector(s);return {name:q('.kpdf-home-bar h1')?.textContent,chip:q('.kpdf-home-chip')?.textContent,gear:!!q('.kpdf-home-bar [data-act="home-settings"].k-ib'),
   drop:q('.kpdf-drop-title')?.textContent,formats:q('.kpdf-drop-formats')?.textContent,buttons:[...document.querySelectorAll('.kpdf-drop-actions .kpdf-btn')].map(b=>b.dataset.act+(b.classList.contains('primary')?'*':'')),
   tiles:[...document.querySelectorAll('.kpdf-tiles>.kpdf-tile')].map(b=>({act:b.dataset.act,title:b.querySelector('.kpdf-tile-title').textContent,sub:b.querySelector('.kpdf-tile-sub')?.textContent||'',off:b.disabled})),
   privacy:q('.kpdf-home-status .kpdf-private')?.textContent,hint:q('.kpdf-home-hint')?.textContent}})()`,true);
  assert.equal(look.name,tr('pdfEditorTitle'));assert.equal(look.chip,tr('kxSub_pdfEditorTitle'));assert(look.gear,'the gear');
  assert.equal(look.drop,tr('pdfHomeDrop'));assert(!/HEIC|TIFF/.test(look.formats),'only formats the editor opens: '+look.formats);
  assert.deepEqual(look.buttons,['open-file*','quick-scan','quick-paste']);
  assert.deepEqual(look.tiles.map(x=>x.act),['tile-merge','tile-compress','tile-images','tile-ocr','tile-bg','tile-signatures','tile-screenshot','tile-all']);
  assert(look.tiles.every(x=>x.title&&x.sub&&!x.off),'every tile named, described and on: '+JSON.stringify(look.tiles));
  assert.equal(look.tiles[5].sub,EN?'3 saved signatures':'3 توقيعات محفوظة','the real count of saved signatures');
  const n=Number((look.tiles[7].sub.match(/\d+/)||[])[0]);assert(n>=10,'all tools counted: '+look.tiles[7].sub);
  if(!EN)assert(look.tiles.every(x=>!/[A-Za-z]/.test(x.title+x.sub)),'no Latin in the Arabic tiles');
  assert.equal(look.privacy,tr('pdfHomePrivacy'));assert.equal(look.hint,tr('pdfHomeDragHint'));
  return look.tiles.map(x=>x.title+' – '+x.sub).join(' | ');
 });

 await step('recent files: the PDFs and pictures in Downloads as cards with their first page or picture, a badge (PDF, picture, draft) and a line (when · pages, a picture\'s size, empty fields); the filter; a card opens its file',async()=>{
  const e=editors().at(-1)||await openEditorTab();await thumbsSettled(e);
  const cards=await e.executeJavaScript(`[...document.querySelectorAll('#kpdfRecent .kpdf-cards>li:not([hidden])')].map(li=>({id:li.querySelector('button').dataset.download,kind:li.dataset.kind,thumb:li.dataset.thumb,img:!!li.querySelector('.kpdf-card-thumb img'),
   badge:li.querySelector('.kpdf-card-badge').textContent,name:li.querySelector('.kpdf-card-name').textContent,meta:li.querySelector('.kpdf-card-meta').textContent.replace(/[\\u200e\\u200f\\u2066-\\u2069]/g,'')}))`,true);
  assert.deepEqual(cards.map(c=>c.id),['dl-1','dl-2','dl-3','dl-4','dl-5','dl-6'],'newest first');
  assert(cards.every(c=>c.thumb==='ok'&&c.img),'every card shows its first page or picture: '+JSON.stringify(cards.map(c=>c.id+':'+c.thumb)));
  const by=id=>cards.find(c=>c.id===id);
  assert.equal(by('dl-1').badge,tr('pdfHomeBadgePdf'));assert.equal(by('dl-2').badge,tr('pdfHomeBadgeImage'));assert.equal(by('dl-4').badge,tr('pdfHomeBadgeDraft'),'a draft of this editor');
  assert(by('dl-1').meta.includes(EN?'3 pages':'3 صفحات')&&by('dl-1').meta.includes('·'),'when · pages: '+by('dl-1').meta);
  assert(/\d+ × \d+/.test(by('dl-2').meta),'a picture\'s size: '+by('dl-2').meta);
  assert(by('dl-3').meta.includes(tr('pdfHomeEmptyFields')),'a form with empty fields: '+by('dl-3').meta);
  assert(by('dl-6').meta.includes(EN?'1 page':'صفحة واحدة'),'one page: '+by('dl-6').meta);
  const shown=()=>e.executeJavaScript('[...document.querySelectorAll("#kpdfRecent .kpdf-cards>li")].filter(l=>!l.hidden).map(l=>l.dataset.kind).join(",")',true);
  await click(e,'.kpdf-home-filter [data-filter="pdf"]');assert.equal(await shown(),'pdf,pdf,pdf,pdf','PDF only');
  await click(e,'.kpdf-home-filter [data-filter="image"]');assert.equal(await shown(),'image,image','pictures only');
  assert.equal(await e.executeJavaScript('document.querySelector(\'.kpdf-home-filter [data-filter="image"]\').getAttribute("aria-selected")',true),'true');
  await click(e,'.kpdf-home-filter [data-filter="all"]');assert.equal((await shown()).split(',').length,6,'all');
  // one row: as many cards as the width holds, the rest stay out of the way
  assert.equal(await e.executeJavaScript('new Set([...document.querySelectorAll("#kpdfRecent .kpdf-cards>li:not([hidden])")].map(l=>Math.round(l.getBoundingClientRect().top))).size',true),1,'one row of cards');
  assert.equal(await e.executeJavaScript('(()=>{const u=document.querySelector(".kpdf-cards");return u.scrollWidth<=u.clientWidth+1})()',true),true,'six files fill the row at 1440 without a sideways scroll');
  await windowShot('new-light');
  await click(e,'#kpdfRecent [data-download="dl-1"]');await loaded(e,'عرض سعر - مؤسسة الريان.pdf');await closeTab();
  const e2=await openEditorTab();await thumbsSettled(e2);
  await click(e2,'#kpdfRecent [data-download="dl-2"]');const pic=await until('picture editor',pictureOpen,8000);await closePicture();
  return cards.map(c=>c.badge+' '+c.name+' ('+c.meta+')').join(' | ')+'; picture opened '+pic.w+'×'+pic.h;
 });

 await step('dark: the same page in the dark theme (and its shot)',async()=>{
  await size(1440,900);await js("setTheme('midnight');1");await pause(1500);
  const e=await openEditorTab();await thumbsSettled(e);
  const dark=await e.executeJavaScript('document.documentElement.style.colorScheme==="dark"||document.body.classList.contains("theme-midnight")||getComputedStyle(document.body).colorScheme.includes("dark")',true);
  const L=await e.executeJavaScript(LAYOUT,true);assert.deepEqual(L.wrapped,[]);assert.deepEqual(L.clipped,[]);
  await windowShot('new-dark');await closeTab();await js("setTheme('soft');1");await pause(800);
  return 'dark scheme '+dark;
 });

 await step('layout at 1100, 1440 and 1920: nothing overflows, touches or breaks a title over two lines; side by side from 1440, the tiles under the drop zone at 1100, fewer cards per row when narrower',async()=>{
  const out=[];
  for(const [w,h] of [[1920,1080],[1440,900],[1100,900]]){
   await size(w,h);const e=await openEditorTab();await thumbsSettled(e);await pause(300);
   const L=await e.executeJavaScript(LAYOUT,true);
   assert(!L.pageScrollX&&L.inCard,w+': inside the card, no sideways scroll: '+JSON.stringify(L));
   assert.deepEqual(L.wrapped,[],w+': no text breaks over two lines');assert.deepEqual(L.clipped,[],w+': no text cut short');
   assert.equal(L.touching,0,w+': no tile or card overlaps another');assert(L.minGap>=8,w+': tiles keep a gap: '+L.minGap);assert(!L.dropTiles,w+': the tiles clear the drop zone');
   assert.equal(L.stacked,w<1200,w+': '+(w<1200?'tiles under the drop zone':'side by side'));
   assert.equal(L.rows,1,w+': one row of cards');if(w>=1440)assert(L.fits,w+': the whole card shows without scrolling, as in the design');
   out.push(w+': '+(L.stacked?'stacked':'side by side')+', '+L.tileCols+' tile columns, '+L.perRow+' cards a row');
   if(w===1100)await windowShot('new-1100');
   await closeTab();
  }
  const per=out.map(x=>Number(x.match(/(\d+) cards a row/)[1]));assert(per[0]>=per[1]&&per[1]>per[2],'fewer cards per row when narrower: '+per.join(' ≥ '));
  return out.join('; ');
 });

 await step('the tiles open their features: merge (one new document), compress (the file, then the compressor), pictures to PDF, recognise text (the file, then the OCR), background removal (the picture editor at its background tools), my signatures (the file, then the signature list), the latest screenshot, all tools',async()=>{
  const seen=[];let e=await openEditorTab();
  // merge: two PDFs chosen become one new document of their pages
  nextOpen=[fx.PLAIN,fx.FORM];await click(e,'[data-act="tile-merge"]');let s=await loaded(e,tr('pdfHomeMergedName')+'.pdf');assert.equal(s.pages.length,6,'3 + 3 pages');seen.push('merge '+s.pages.length+' pages');await closeTab();
  // compress: the chosen file opens and the compressor runs on it (a copy dialog, or «no smaller»)
  e=await openEditorTab();nextOpen=fx.PLAIN;await click(e,'[data-act="tile-compress"]');await loaded(e,'plain.pdf');
  const c=await until('compressed',()=>e.executeJavaScript(`(()=>{const d=document.querySelector('.kpdf-dialog[data-dialog="file-tool"]'),t=document.querySelector('.kpdf-toast')?.textContent||'';return d?'dialog':t&&t!==${JSON.stringify(tr('pdfToolsWorking'))}?t:''})()`,true),10000);
  seen.push('compress → '+c);await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"]\')?.click(),1',true);await closeTab();
  // pictures to PDF
  e=await openEditorTab();nextOpen=[fx.A,fx.B];await click(e,'[data-act="tile-images"]');s=await loaded(e,tr('pdfStartImagesName')+'.pdf');assert.equal(s.pages.length,2);seen.push('pictures → '+s.pages.length+' pages');await closeTab();
  // recognise text on a scanned file
  e=await openEditorTab();nextOpen=fx.SCANNED;const calls=ocr.calls;await click(e,'[data-act="tile-ocr"]');await loaded(e,'scanned.pdf');
  await until('ocr read',()=>e.executeJavaScript('(document.querySelector("#kpdfText")?.textContent||"").includes("مرحبا بالعالم")',true),15000);assert(ocr.calls>calls);seen.push('ocr → text panel');await closeTab();
  // background removal: a picture in the picture editor, its background tools focused
  e=await openEditorTab();nextOpen=fx.A;await click(e,'[data-act="tile-bg"]');let p=await until('picture editor',pictureOpen,8000);
  assert.equal(p.focus,'captureEditorBgRemove','the background tools come first');await closePicture();seen.push('background → picture editor');
  // my signatures: the file opens and the signature list shows the three saved ones
  nextOpen=fx.PLAIN;await click(e,'[data-act="tile-signatures"]');await loaded(e,'plain.pdf');
  const sigs=await until('signatures',()=>e.executeJavaScript('(()=>{const d=document.querySelector(\'.kpdf-dialog[data-dialog="signature"]\');return d?d.querySelectorAll(".kpdf-sig-list li,[data-sig]").length||-1:0})()',true),8000);
  assert.equal(sigs,3,'the three saved signatures');seen.push('signatures → '+sigs);await e.executeJavaScript('document.querySelector(\'.kpdf-dialog [data-answer="cancel"]\')?.click(),1',true);await closeTab();
  // the latest screenshot
  e=await openEditorTab();await click(e,'[data-act="tile-screenshot"]');p=await until('screenshot in the picture editor',pictureOpen,8000);assert.deepEqual([p.w,p.h],[640,400]);await closePicture();seen.push('screenshot '+p.w+'×'+p.h);
  // all tools: as many as the tile says, and one of them runs (a blank document)
  const said=Number((await e.executeJavaScript('document.querySelector(\'[data-act="tile-all"] .kpdf-tile-sub\').textContent',true)).match(/\d+/)[0]);
  await click(e,'[data-act="tile-all"]');const listed=await until('all tools',()=>e.executeJavaScript('document.querySelectorAll(\'.kpdf-dialog[data-dialog="all-tools"] .kpdf-tile\').length',true),5000);
  assert.equal(listed,said,'the tile counts the tools listed');
  await click(e,'.kpdf-dialog[data-dialog="all-tools"] [data-act="quick-blank"]');await loaded(e,tr('pdfStartBlankName')+'.pdf');seen.push('all tools '+listed+' → blank');await closeTab();
  // what the editor opened this session comes first in the recent files
  e=await openEditorTab();await thumbsSettled(e);
  const names=await e.executeJavaScript('[...document.querySelectorAll("#kpdfRecent .kpdf-card")].map(b=>b.title)',true); // shown and kept back
  assert.equal(names[0],path.basename(fx.shotFile),'the file opened last comes first: '+names.join(', '));
  for(const n of ['plain.pdf','scanned.pdf','a.png'])assert(names.includes(n),'what the editor opened is listed: '+n+' in '+names.join(', '));
  assert.equal(names.length,10,'six downloads and the four files the editor opened (a download opened again is listed once)');
  return seen.join('; ')+'; recent: '+names.slice(0,4).join(', ')+'…';
 });

 await step('a computer without text recognition shows the tile disabled and says so; «All tools» counts one fewer',async()=>{
  const e=await openEditorTab();const before=Number((await e.executeJavaScript('document.querySelector(\'[data-act="tile-all"] .kpdf-tile-sub\').textContent',true)).match(/\d+/)[0]);
  await closeTab();ocr.on=false;
  // the editor asks once per page load: a new tab asks again
  const e2=await openEditorTab();const t=await e2.executeJavaScript(`(()=>{const b=document.querySelector('[data-act="tile-ocr"]');return {off:b.disabled,sub:b.querySelector('.kpdf-tile-sub').textContent,n:Number(document.querySelector('[data-act="tile-all"] .kpdf-tile-sub').textContent.match(/\\d+/)[0])}})()`,true);
  ocr.on=true;assert(t.off&&t.sub===tr('pdfHomeUnavailable'),JSON.stringify(t));assert.equal(t.n,before-1);
  return t.sub+'; '+before+' → '+t.n+' tools';
 });

 await step('drop and paste: a picture dropped on the drop zone, «Paste a picture» and Ctrl+V each become a new PDF; nothing on the clipboard is said',async()=>{
  let e=await openEditorTab();
  await e.executeJavaScript(`(async()=>{const c=document.createElement('canvas');c.width=60;c.height=40;c.getContext('2d').fillRect(0,0,60,40);const blob=await new Promise(r=>c.toBlob(r,'image/png'));
   const dt=new DataTransfer();dt.items.add(new File([blob],'drop.png',{type:'image/png'}));const el=document.querySelector('#kpdfDrop'),r=el.getBoundingClientRect();
   for(const type of ['dragenter','dragover','drop'])el.dispatchEvent(new DragEvent(type,{dataTransfer:dt,bubbles:true,cancelable:true,clientX:r.left+20,clientY:r.top+20}));return 1})()`,true);
  // one dropped picture: the PDF takes the picture's name (owner 2026-12-13, f7410d28)
  await loaded(e,'drop.pdf');await closeTab();
  holdPicture(pngBytes(50,30,()=>[10,120,200]));
  e=await openEditorTab();await click(e,'[data-act="quick-paste"]');await loaded(e,tr('pdfHomePastedName')+'.pdf');await closeTab();
  e=await openEditorTab();e.focus();await click(e,'.kpdf-home-bar h1');e.sendInputEvent({type:'keyDown',keyCode:'V',modifiers:['control']});e.sendInputEvent({type:'keyUp',keyCode:'V',modifiers:['control']});
  await loaded(e,tr('pdfHomePastedName')+'.pdf');await closeTab();
  holdPicture(null);e=await openEditorTab();await click(e,'[data-act="quick-paste"]');
  await until('nothing to paste',()=>e.executeJavaScript('document.querySelector(".kpdf-toast")?.textContent',true).then(v=>v===tr('pdfHomePasteEmpty')),5000);
  return 'drop, button and Ctrl+V → «'+tr('pdfHomePastedName')+'.pdf»; text only → «'+tr('pdfHomePasteEmpty')+'»';
 });

 // owner 2026-12-23: «Paste a picture» on the start page must open the picture as a NEW document, never into the file
 // opened last. A file is open in one tab (and stays the active editor's neighbour); a new editor tab's start page pastes
 // by the button and by Ctrl+V: each makes a new document in its own tab, and the open file keeps its pages and pixels.
 await step('paste on the start page opens a new document, never into the file opened last (button and Ctrl+V)',async()=>{
  const pix=wc=>wc.executeJavaScript('(()=>{const c=document.querySelector(".kpdf-sheet canvas");if(!c)return null;const d=c.getContext("2d").getImageData(c.width>>1,c.height>>1,1,1).data;return [d[0],d[1],d[2]]})()',true);
  const near=(a,b)=>!!a&&!!b&&a.every((v,i)=>Math.abs(v-b[i])<=12);
  holdPicture(pngBytes(60,40,()=>[200,20,30]));
  const a=await openEditorTab();await click(a,'[data-act="quick-paste"]');await loaded(a,tr('pdfHomePastedName')+'.pdf');
  const aBefore={pages:(await state(a)).pages.length,px:await pix(a)};assert(near(aBefore.px,[200,20,30]),'the first paste drew its own picture '+JSON.stringify(aBefore.px));
  const seen=[];
  for(const [how,colour] of [['button',[20,160,40]],['Ctrl+V',[20,20,200]]]){
   holdPicture(pngBytes(50,70,()=>colour));const tabsBefore=await js('browser.tabs.length');
   const b=await openEditorTab();
   if(how==='button')await click(b,'[data-act="quick-paste"]');
   else{b.focus();await click(b,'.kpdf-home-bar h1');b.sendInputEvent({type:'keyDown',keyCode:'V',modifiers:['control']});b.sendInputEvent({type:'keyUp',keyCode:'V',modifiers:['control']})}
   await loaded(b,tr('pdfHomePastedName')+'.pdf');await pause(400);
   const bPx=await pix(b),aNow={pages:(await state(a)).pages.length,px:await pix(a)};
   assert(near(bPx,colour),how+': the new document shows the pasted picture '+JSON.stringify(bPx));
   assert.deepEqual(aNow,aBefore,how+': the file opened before is untouched');
   assert.equal(await js('browser.tabs.length'),tabsBefore+1,how+': one tab more (the start page took the picture), no tab replaced');
   seen.push(how+' → new document '+JSON.stringify(bPx));await closeTab();
  }
  await closeTab();
  return seen.join('; ')+'; the earlier file kept '+aBefore.pages+' page and its picture';
 });

 await step('the gear opens Settings at the KINAN Editor card',async()=>{
  const e=await openEditorTab();await click(e,'[data-act="home-settings"]');
  const open=await until('settings',()=>js(`(()=>{const tab=browser.tabs.find(t=>t.id===browser.activeId);const c=document.querySelector('#settingsView [data-kx-addon="pdfEditor"]');return tab?.url==='kinan://settings'&&c&&!c.classList.contains('kx-folded')?c.querySelector('.kx-group-toggle')?.textContent.trim():''})()`),8000);
  assert(open.includes(tr('pdfEditorTitle')),open);await closeTab();
  return 'Settings › '+open.slice(0,40);
 });

 await step('a private window: the recent files are not listed (a tidy empty state), background removal and the latest screenshot are off',async()=>{
  const before=new Set(BrowserWindow.getAllWindows().map(w=>w.id));await js('kinan.private()');
  const pw=await until('private window',()=>BrowserWindow.getAllWindows().find(w=>!before.has(w.id)&&w.webContents.getURL().endsWith('/ui/index.html')),10000);
  await until('private shell',()=>js('typeof browser!=="undefined"&&!!browser.activeId',pw),20000);
  const ids=new Set(editors().map(x=>x.id));await js('kinan.pdfEditorOpen({})',pw);
  const e=await until('private editor',()=>editors().find(x=>!ids.has(x.id)&&!x.isLoading()));
  await until('start',()=>e.executeJavaScript('!!document.querySelector(".kpdf-home .kpdf-tiles[data-ready]")',true),10000);
  const r=await until('empty',()=>e.executeJavaScript(`(()=>{const q=s=>document.querySelector(s);return q('.kpdf-home-empty')&&!q('.kpdf-home-empty').hidden?{cards:document.querySelectorAll('.kpdf-cards>li').length,filter:!q('.kpdf-home-filter').hidden,bg:q('[data-act="tile-bg"]').disabled,shot:q('[data-act="tile-screenshot"]').disabled,text:q('.kpdf-home-empty-title').textContent}:null})()`,true),8000);
  assert.deepEqual([r.cards,r.filter,r.bg,r.shot],[0,false,true,true],JSON.stringify(r));pw.close();
  return r.text;
 });
 report();clearTimeout(deadline);app.exit(results.every(r=>r.ok)?0:1);
}catch(error){console.error('FAIL pdf editor home:',error);report();app.exit(1)}})();
