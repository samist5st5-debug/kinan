'use strict';
// «Insert image» lands right under the zoom and the scroll (Sami 2026-12-13, item 5 step 4 of
// docs/HANDOFF-editor-redesign.md). Zoomed in and scrolled to a corner, a picture inserted without a press (the
// picture editor's «إدراج صورة» button, Ctrl+V in either editor) is placed in the middle of what is seen and wholly in
// sight; a dropped picture lands under the pointer. Before: the picture editor put it in the middle of the whole
// picture (out of sight when zoomed), and Ctrl+V of a picture with a PDF open did nothing.
// Real Electron, real clipboard, Arabic and English. Run: npm run check:insert-image-view (xvfb-run -a … on Linux).
const {app,BrowserWindow,dialog,webContents,nativeImage,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-insert-view-'));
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
const mouse=(wc,type,x,y)=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1});
async function clickIn(wc,sel){const r=await until(sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el||el.closest('[hidden]'))return null;const r=el.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`,true),8000);
 mouse(wc,'mouseMove',r.x,r.y);mouse(wc,'mouseDown',r.x,r.y);await pause(30);mouse(wc,'mouseUp',r.x,r.y);await pause(150)}
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const deadline=setTimeout(()=>{console.error('FAIL insert image view: deadline');app.exit(1)},240000);
function solid(w,h,rgb){const b=Buffer.alloc(w*h*4);for(let i=0;i<b.length;i+=4){b[i]=rgb[2];b[i+1]=rgb[1];b[i+2]=rgb[0];b[i+3]=255}return nativeImage.createFromBitmap(b,{width:w,height:h})}
// ── picture editor ──
const seen=`(()=>{const c=document.querySelector('#captureEditorCanvas'),s=document.querySelector('#captureEditor .capture-editor-stage');const a=c.getBoundingClientRect(),b=s.getBoundingClientRect(),k=c.width/a.width;
 const x0=Math.max(a.left,b.left),x1=Math.min(a.right,b.left+s.clientWidth),y0=Math.max(a.top,b.top),y1=Math.min(a.bottom,b.top+s.clientHeight);
 return {x:(x0-a.left)*k,y:(y0-a.top)*k,w:(x1-x0)*k,h:(y1-y0)*k,pw:c.width,ph:c.height}})()`;
const lastImage=`(()=>{const o=KinanEditor._qa.ops().filter(o=>o.type==='image').pop();if(!o)return null;const x=Math.min(o.x,o.x2),y=Math.min(o.y,o.y2);return {x,y,w:Math.abs(o.x2-o.x),h:Math.abs(o.y2-o.y),n:KinanEditor._qa.ops().filter(o=>o.type==='image').length}})()`;
async function openZoomed(){
 await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
 win.webContents.send('kinan:open-image-editor',{dataUrl:solid(1600,1100,[230,230,230]).toDataURL(),name:'big.png'});
 await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(300);
 for(let i=0;i<6;i++){await clickIn(win.webContents,'#captureEditorZoomIn');await pause(60)}
 await pause(300);
 // scrolled to the far bottom corner of the picture
 await js(`(()=>{const s=document.querySelector('#captureEditor .capture-editor-stage');s.scrollLeft=document.documentElement.dir==='rtl'?-s.scrollWidth:s.scrollWidth;s.scrollTop=s.scrollHeight;return 1})()`);await pause(300);
 const v=await js(seen);must(v.w<v.pw*.7&&v.h<v.ph*.7,'not zoomed in enough: seen '+Math.round(v.w)+'x'+Math.round(v.h)+' of '+v.pw+'x'+v.ph);
 return v;
}
// SHOTS=<dir>: a capture of each placement, to look at
async function shot(wc,name){if(!process.env.SHOTS)return;fs.mkdirSync(process.env.SHOTS,{recursive:true});await pause(250);fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),(await wc.capturePage()).toPNG())}
function inSight(box,v,label){
 const cx=box.x+box.w/2,cy=box.y+box.h/2,mx=v.x+v.w/2,my=v.y+v.h/2;
 must(box.x>=v.x-1&&box.y>=v.y-1&&box.x+box.w<=v.x+v.w+1&&box.y+box.h<=v.y+v.h+1,label+' is not wholly in sight: '+JSON.stringify({box:[box.x,box.y,box.w,box.h].map(Math.round),seen:[v.x,v.y,v.w,v.h].map(Math.round)}));
 must(Math.abs(cx-mx)<=v.w*.05+2&&Math.abs(cy-my)<=v.h*.05+2,label+' centre '+Math.round(cx)+','+Math.round(cy)+' is not the middle of what is seen '+Math.round(mx)+','+Math.round(my));
 return 'centre '+Math.round(cx)+','+Math.round(cy)+' in the seen '+[v.x,v.y,v.w,v.h].map(Math.round).join('/');
}
// Electron 45's clipboard is the W3C one (no writeImage): a picture goes in as a ClipboardItem (as electron/capture/capture-ipc.js)
async function putImage(img){if(typeof clipboard.writeImage==='function')return clipboard.writeImage(img);
 await clipboard.write([new (require('electron').ClipboardItem)({'image/png':new Blob([img.toPNG()],{type:'image/png'})})])}
const pngData=solid(240,160,[40,120,220]).toDataURL();
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setContentSize(1440,900);await pause(300);
 for(const lang of ['ar','en']){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await row(L+'picture editor: «'+(lang==='ar'?'إدراج صورة':'Insert image')+'» zoomed in and scrolled places the picture in the middle of what is seen',async()=>{
   const v=await openZoomed();
   await js(`(async()=>{const b=await (await fetch(${JSON.stringify(pngData)})).blob();const dt=new DataTransfer();dt.items.add(new File([b],'blue.png',{type:'image/png'}));
    const input=document.querySelector('#captureEditorInsertFile');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`);
   const box=await until('a placed picture',()=>js(lastImage),5000);await shot(win.webContents,'picture-insert-'+lang);return inSight(box,v,'the inserted picture');
  });
  await row(L+'picture editor: Ctrl+V of a picture zoomed in and scrolled places it in the middle of what is seen',async()=>{
   const v=await openZoomed();await putImage(solid(240,160,[200,60,90]));
   win.webContents.focus();win.webContents.paste();
   const box=await until('a pasted picture',()=>js(lastImage),5000);return inSight(box,v,'the pasted picture');
  });
  await row(L+'picture editor: a picture dropped zoomed in lands under the pointer',async()=>{
   const v=await openZoomed();
   const p=await js(`(()=>{const s=document.querySelector('#captureEditor .capture-editor-stage').getBoundingClientRect();return {x:s.left+s.width*.4,y:s.top+s.height*.55}})()`);
   const want=await js(`(()=>{const c=document.querySelector('#captureEditorCanvas'),a=c.getBoundingClientRect(),k=c.width/a.width;return {x:(${p.x}-a.left)*k,y:(${p.y}-a.top)*k}})()`);
   await js(`(async()=>{const b=await (await fetch(${JSON.stringify(pngData)})).blob();const dt=new DataTransfer();dt.items.add(new File([b],'blue.png',{type:'image/png'}));
    document.querySelector('#captureEditor .capture-editor-stage').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:${p.x},clientY:${p.y}}));return 1})()`);
   const box=await until('a dropped picture',()=>js(lastImage),5000);
   const cx=box.x+box.w/2,cy=box.y+box.h/2;
   must(Math.abs(cx-want.x)<=3&&Math.abs(cy-want.y)<=3,'dropped at '+Math.round(want.x)+','+Math.round(want.y)+' but centred at '+Math.round(cx)+','+Math.round(cy));
   inSight(box,{...v,x:want.x-v.w/2,y:want.y-v.h/2},'the dropped picture');
   return 'under the pointer at '+Math.round(cx)+','+Math.round(cy);
  });
  await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
  // ── PDF editor ──
  await row(L+'PDF editor: Ctrl+V of a picture with a file open, zoomed in and scrolled, places it in the middle of what is seen of the page',async()=>{
   for(const e of editors())try{e.close()}catch{}await pause(300);
   must((await js('kinan.pdfEditorOpen({})')).ok,'the editor opens');
   ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
   nextOpen=fx.plain;await clickIn(ed,'[data-act="open-file"]');
   await until('pdf open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")&&window.__kpdfState().pages.length>0',true),20000);
   for(let i=0;i<4;i++){await clickIn(ed,'[data-act="zoom-in"]');await pause(120)}
   await pause(400);
   // the second page in view, scrolled toward its far bottom corner
   await ed.executeJavaScript(`(()=>{const m=document.querySelector('#kpdfMain'),s=document.querySelector('.kpdf-sheet[data-index="1"]');const r=s.getBoundingClientRect(),b=m.getBoundingClientRect();
    m.scrollTop+=r.top-b.top+r.height*.55-m.clientHeight/2;m.scrollLeft+=(r.left-b.left)+r.width*.7-m.clientWidth/2;return 1})()`,true);await pause(400);
   const v=await ed.executeJavaScript(`(()=>{const m=document.querySelector('#kpdfMain'),b=m.getBoundingClientRect();const st=window.__kpdfState();
    for(const s of document.querySelectorAll('.kpdf-sheet')){const r=s.getBoundingClientRect(),i=+s.dataset.index,k=r.width/st.pages[i].w;
     const x0=Math.max(r.left,b.left),x1=Math.min(r.right,b.left+m.clientWidth),y0=Math.max(r.top,b.top),y1=Math.min(r.bottom,b.top+m.clientHeight);
     if((x1-x0)*(y1-y0)>m.clientWidth*m.clientHeight*.5&&x1>x0&&y1>y0)return {page:i,x:(x0-r.left)/k,y:(y0-r.top)/k,w:(x1-x0)/k,h:(y1-y0)/k,pw:st.pages[i].w,ph:st.pages[i].h}}return null})()`,true);
   must(v,'no page fills most of the view after zooming in');must(v.w<v.pw*.8,'not zoomed in enough: '+Math.round(v.w)+' of '+v.pw+'pt seen');
   const before=(await ed.executeJavaScript('window.__kpdfState()',true)).pages[v.page].list.filter(i=>i.type==='image').length;
   await putImage(solid(240,160,[40,160,90]));ed.focus();ed.paste();
   const it=await until('a pasted picture on page '+(v.page+1),async()=>{const l=(await ed.executeJavaScript('window.__kpdfState()',true)).pages[v.page].list.filter(i=>i.type==='image');return l.length>before?l[l.length-1]:null},6000)
    .catch(async()=>{const s=await ed.executeJavaScript('window.__kpdfState()',true);throw Error('no picture placed (images per page: '+s.pages.map(p=>p.list.filter(i=>i.type==='image').length).join(',')+')')});
   await shot(ed,'pdf-paste-'+lang);return inSight(it,v,'the pasted picture');
  });
  for(const e of editors())try{e.close()}catch{}await pause(200);
 }
 const width=Math.max(...rows.map(r=>r.name.length));
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name.padEnd(width)+'  '+r.note);
 const failed=rows.filter(r=>!r.ok).length;
 console.log((failed?'FAIL':'PASS')+' insert image view '+(rows.length-failed)+'/'+rows.length+' (ar, en)');
 clearTimeout(deadline);app.exit(failed?1:0);
}catch(error){console.error('FAIL insert image view:',error&&error.stack||error);app.exit(1)}})();
