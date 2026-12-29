'use strict';
// A-6.5 real Electron check: PDF editor opens ICO/SVG pictures (not covered by the SVG/AVIF sizing checks),
// normal supported pictures still open, oversized PNG/SVG entries are refused with pdfImageTooBig and leave no
// partial page/item. The clipboard source is replaced inside this test (never real user clipboard) for too-big and
// normal pasted PNG. Run on Windows: node_modules/electron/dist/electron.exe scripts/image-ingress-a65-runtime.js
const electron=require('electron');
const {app,BrowserWindow,dialog,webContents,nativeImage,clipboard}=electron;
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const I18N=require('../ui/i18n.js');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-image-ingress-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
if(process.argv.includes('--pdf-raster-limits'))app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// Replace the clipboard source for the test only. No call reaches the user's real clipboard.
let fakeClipboard=null,clipboardPatched=false;
const emptyImage={isEmpty:()=>true,getSize:()=>({width:0,height:0}),toPNG:()=>Buffer.alloc(0)};
try{
 clipboard.read=async()=>fakeClipboard?.items?await fakeClipboard.items():[];
 clipboard.readImage=()=>fakeClipboard?.image?fakeClipboard.image():emptyImage;
 clipboardPatched=true;
}catch{}
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const FX=require('./pdf-image-fixtures.js');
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
const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
const solid=(w,h,rgb)=>{const b=Buffer.alloc(w*h*4);for(let i=0;i<b.length;i+=4){b[i]=rgb[2];b[i+1]=rgb[1];b[i+2]=rgb[0];b[i+3]=255}return nativeImage.createFromBitmap(b,{width:w,height:h})};
const deadline=setTimeout(()=>{console.error('FAIL image ingress runtime: deadline');app.exit(1)},360000);
let ed=null;
const q=code=>ed.executeJavaScript(code,true);
async function openStart(){for(const e of editors())try{e.close()}catch{}await pause(350);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('start page',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000)}
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const items=st=>st.pages.reduce((n,p)=>n+p.items,0);
async function onePage(){return until('one-page document',async()=>{for(const e of editors().reverse()){try{const s=await state(e),sheet=await e.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true);if(s&&s.pages.length===1&&sheet){ed=e;return s}}catch{}}return null},20000)}
async function inkShare(){return q(`(()=>{const c=document.querySelector('.kpdf-sheet[data-index="0"] canvas');if(!c)return -1;const g=c.getContext('2d'),d=g.getImageData(0,0,c.width,c.height).data;let n=0,h=0;for(let i=0;i<d.length;i+=4*17){n++;if(!(d[i]>245&&d[i+1]>245&&d[i+2]>245))h++}return h/n})()`)}
async function dropFile(file,name,type,targetSel){const b64=fs.readFileSync(file).toString('base64');return dispatchFile('drop',name,type,b64,targetSel)}
async function dropBytes(bytes,name,type,targetSel){return dispatchFile('drop',name,type,bytes.toString('base64'),targetSel)}
async function dispatchFile(kind,name,type,b64,targetSel){return q(`(()=>{const bin=atob(${JSON.stringify(b64)}),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
 const file=new File([u],${JSON.stringify(name)},{type:${JSON.stringify(type)}}),dt=new DataTransfer();dt.items.add(file);
 const z=document.querySelector(${JSON.stringify(targetSel)})||document.body,r=z.getBoundingClientRect(),x=r.left+Math.min(10,Math.max(1,r.width/2)),y=r.top+Math.min(10,Math.max(1,r.height/2));
 if(${JSON.stringify(kind)}==='drop'){z.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:y}));z.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:x,clientY:y}))}
 else{const ev=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(ev,'clipboardData',{value:dt});document.dispatchEvent(ev)}
 return true})()`)}
async function pasteBytes(bytes,name,type){return dispatchFile('paste',name,type,bytes.toString('base64'),'body')}
async function toastText(){return q('document.querySelector(".kpdf-toast")?.textContent||""')}
async function openPlain(file){await openStart();nextOpen=file;ed.focus();await clickIn(ed,'[data-act="open-file"]');const s=await until('plain PDF',async()=>{const s=await state(ed);return s&&s.pages.length>0&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)?s:null},20000);await pause(300);return s}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 const dir=path.join(temp,'images');fs.mkdirSync(dir,{recursive:true});
 const rasterOnly=process.argv.includes('--pdf-raster-limits');
 const dropsOnly=rasterOnly||process.argv.includes('--pdf-drop-limits');
 const normalPngBytes=solid(12,7,[220,40,40]).toPNG();
 const normalPng=path.join(dir,'normal.png');fs.writeFileSync(normalPng,normalPngBytes);
 const ico=path.join(dir,'normal.ico');fs.writeFileSync(ico,Buffer.from(FX.ico,'base64'));
 const svg=path.join(dir,'normal.svg');fs.writeFileSync(svg,'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="7" viewBox="0 0 12 7"><rect width="12" height="7" fill="#1e88e5"/></svg>');
 const bigPng=path.join(dir,'big.png');if(!dropsOnly)fs.writeFileSync(bigPng,header(20000,4000));
 const bigSvg=path.join(dir,'big.svg');if(!dropsOnly)fs.writeFileSync(bigSvg,'<svg xmlns="http://www.w3.org/2000/svg" width="20000" height="10"></svg>');
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setContentSize(1440,900);win.show();win.focus();win.moveTop();await pause(500);
 console.log('clipboard source replaced in test: '+clipboardPatched);
 for(const lang of ['ar','en']){
  const L=lang+': ',T=key=>I18N.t(lang,key);
  win.focus();win.moveTop();await pause(500);await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  if(dropsOnly){
   for(const [kind,mime,bytes,pixels] of rasterOnly?[
    ['png','image/png',normalPngBytes,84],
    ['jpeg','image/jpeg',solid(12,7,[220,40,40]).toJPEG(90),84],
    ...['gif','bmp','webp'].map(k=>[k,'image/'+k,Buffer.from(FX[k],'base64'),1200])
   ]:[
    ['ico','image/x-icon',Buffer.from(FX.ico,'base64'),1024],
    ['avif','image/avif',Buffer.from(FX.avif,'base64'),1200],
    ['svg','image/svg+xml',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="7" style="opacity:1"><rect width="100%" height="100%" fill="green"/></svg>'),84]
   ])await row(L+kind,async()=>{
    if(rasterOnly){
     console.log('Checking '+L+kind);
     await openStart();
     ed.setBackgroundThrottling(false);
     await q(`document.querySelector('[data-act="tile-all"]').click()`);
     await q(`document.querySelector('[data-act="quick-blank"]').click()`);
    }
    const before=rasterOnly?await onePage():await openPlain(fx.plain),n=items(before);
    await q(`(()=>{
      const gate=window.KinanPdfPictureGate,check=gate.checkBlob,bitmap=createImageBitmap,decode=Image.prototype.decode;
      window.count=0;window.cap=${pixels-1};
      gate.checkBlob=(b,k,l,t)=>{l.maxPixels=window.cap;return check(b,k,l,t)};
      window.createImageBitmap=(...args)=>{window.count++;if(window.rejectPicture)return Promise.reject(new DOMException('Decode failed','InvalidStateError'));return bitmap(...args)};
      Image.prototype.decode=function(){window.count++;return decode.call(this)};
    })()`);
    const drop=()=>dropBytes(bytes,'real.'+kind,mime,'.kpdf-sheet[data-index="0"]');
    if(rasterOnly&&['gif','bmp','webp'].includes(kind)){
     await q('window.rejectPicture=true;window.cap=64000000');
     await drop();
     const message=T('pdfImageFormatFailed').replace('{format}',kind==='webp'?'WebP':kind.toUpperCase());
     await until('conversion failure',async()=>await toastText()===message,4000);
     const failed=await state(ed);
     must(await q('window.count')===1&&items(failed)===n&&failed.pages.length===before.pages.length,'decode refusal changed document');
     await q('window.rejectPicture=false;window.count=0;window.cap='+(pixels-1));
    }
    await drop();await until('refusal',async()=>await toastText()===T('pdfImageTooBig'),4000);
    const after=await state(ed),calls=await q('window.count');
    must(calls===(kind==='svg'?1:0),'unexpected decode count '+calls);
    must(items(after)===n&&after.pages.length===before.pages.length,'partial change');
    await q('window.cap=64000000');await drop();
    await until('insert',async()=>items(await state(ed))===n+1,5000);
    return 'cap '+(pixels-1)+' refused, decode calls '+calls+', default inserted';
   });
   continue;
  }
  await row(L+'ICO picture opens as a one-page PDF and draws on the page',async()=>{
   await openStart();nextOpen=ico;await clickIn(ed,'[data-act="open-file"]');const s=await onePage();await pause(500);
   const ink=await inkShare();must(ink>0.01,'ICO page is blank (ink '+ink+')');must(s.name==='normal.pdf','name «'+s.name+'»');
   return s.pages[0].w+'x'+s.pages[0].h+', ink '+Math.round(ink*100)+'%';
  });
  await row(L+'SVG picture opens as a one-page PDF and draws on the page',async()=>{
   await openStart();nextOpen=svg;await clickIn(ed,'[data-act="open-file"]');const s=await onePage();await pause(500);
   const ink=await inkShare();must(ink>0.01,'SVG page is blank (ink '+ink+')');must(s.name==='normal.pdf','name «'+s.name+'»');
   return s.pages[0].w+'x'+s.pages[0].h+', ink '+Math.round(ink*100)+'%';
  });
  await row(L+'supported pasted PNG still inserts an image; oversized PNG paste is refused with the right message and no partial item/page',async()=>{
   await openPlain(fx.plain);const before=await state(ed),n=items(before);
   await pasteBytes(normalPngBytes,'clip.png','image/png');
   const after=await until('image item added',async()=>{const s=await state(ed);return items(s)>n?s:null},6000);
   must(after.pages.length===before.pages.length,'a paste added a page');must(after.pages[0].items>before.pages[0].items,'the normal PNG did not add an item');
   await pasteBytes(header(20000,4000),'big.png','image/png');
   const want=T('pdfImageTooBig');await until('too-big toast',async()=>await toastText()===want,5000);
   const now=await state(ed);must(now.pages.length===before.pages.length&&items(now)===items(after),'oversized paste changed the item/page count: '+items(now)+' vs '+items(after));
   return 'toast «'+want+'», items '+n+' → '+items(after);
  });
  await row(L+'supported dropped SVG still inserts an image; oversized SVG drop is refused with the right message and no partial item/page',async()=>{
   await openPlain(fx.plain);const before=await state(ed),n=items(before);
   await dropFile(svg,'normal.svg','image/svg+xml','.kpdf-sheet[data-index="0"]');
   const after=await until('SVG image item added',async()=>{const s=await state(ed);return items(s)>n?s:null},6000);
   must(after.pages.length===before.pages.length,'a drop added a page');
   await dropFile(bigSvg,'big.svg','image/svg+xml','.kpdf-sheet[data-index="0"]');
   const want=T('pdfImageTooBig');await until('too-big toast',async()=>await toastText()===want,5000);
   const now=await state(ed);must(now.pages.length===before.pages.length&&items(now)===items(after),'oversized SVG drop changed the item/page count: '+items(now)+' vs '+items(after));
   return 'toast «'+want+'», items '+n+' → '+items(after);
  });
  await row(L+'oversized PNG dropped on the start page is refused with pdfImageTooBig and opens no page',async()=>{
   await openStart();await dropBytes(header(20000,4000),'big.png','image/png','#kpdfDrop');
   const want=T('pdfImageTooBig');await until('too-big toast',async()=>await toastText()===want,5000);
   const empty=await q('document.querySelectorAll(".kpdf-sheet").length===0&&!!document.querySelector("#kpdfDrop")');
   must(empty,'the refused start-page drop created a page');
   return 'toast «'+want+'», start page kept';
  });
  if(clipboardPatched) await row(L+'test clipboard source: too-big PNG shows pdfImageTooBig and no page; normal PNG pastes a one-page PDF',async()=>{
   await openStart();
   fakeClipboard={items:async()=>[{getType:async type=>type==='image/png'?new Blob([header(20000,4000)],{type:'image/png'}):null}]};
   await q('document.querySelector(\'#kpdfDrop [data-act="quick-paste"]\').click()');
   const want=T('pdfImageTooBig');await until('too-big clipboard toast',async()=>await toastText()===want,5000);
   must(await q('document.querySelectorAll(".kpdf-sheet").length===0&&!!document.querySelector("#kpdfDrop")'),'refused clipboard inserted a page');
   must(want!==T('pdfHomePasteEmpty'),'too-big clipboard fell back to the empty clipboard message');
   fakeClipboard={items:async()=>[{getType:async type=>type==='image/png'?new Blob([normalPngBytes],{type:'image/png'}):null}]};
   await q('document.querySelector(\'#kpdfDrop [data-act="quick-paste"]\').click()');
   const s=await onePage();await pause(400);const ink=await inkShare();
   must(s.name===T('pdfHomePastedName')+'.pdf','name «'+s.name+'»');must(ink>0.01,'pasted clipboard page is blank');
   return 'toast «'+want+'», then a one-page «'+s.name+'» ink '+Math.round(ink*100)+'%';
  });
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name+(r.note?'  — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' image ingress A-6.5 runtime: '+(rows.length-failed.length)+'/'+rows.length);
 try{const root=fs.realpathSync(os.tmpdir()),owned=fs.realpathSync(temp),relative=path.relative(root,owned);
  if(!path.isAbsolute(relative)&&/^kinan-image-ingress-[^/\\]+$/.test(relative))fs.rmSync(owned,{recursive:true,force:true});
 }catch{}
 app.exit(failed.length?1:0);
})();
