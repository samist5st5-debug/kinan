'use strict';
// «فتح ملف» in the PDF editor takes pictures too (owner 2026-12-13 15:04 on Windows: it took PDFs only). The open dialog
// offers PDFs and pictures (PNG, JPG, WEBP, GIF, BMP); a picture opens as a one-page PDF the picture's shape, named after
// it, unsaved, and fitted so the whole page is in view (it opened at the width fit, up to 150%, so a tall picture ran
// off the view); a picture dropped on the start page opens the same way. Real Electron, Arabic then English.
// Run: npm run check:pdf-open-pictures (Linux: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-openimg-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
let lastOpen=null;
dialog.showOpenDialog=async(_w,o)=>{lastOpen=o||_w;const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
// A reduced SVG-only test budget exercises the real picker without creating oversized images.
let testSvgPixels=null;
const imagePolicy=require('../electron/pdf/pdf-image-policy.js'),headerFits=imagePolicy.pictureHeaderFits;
imagePolicy.pictureHeaderFits=(kind,bytes)=>(kind==='svg'||kind==='svg+xml')&&testSvgPixels!==null?
 headerFits(kind,bytes,size=>size.width*size.height<=testSvgPixels):headerFits(kind,bytes);
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf open pictures: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
let ed;
const q=c=>ed.executeJavaScript(c,true);
// Activate the real button without screen coordinates; the native file chooser is mocked above.
const choosePicture=()=>q('document.querySelector("[data-act=open-file]").click(),true');
const {nativeImage}=require('electron');
const WEBP='UklGRkoBAABXRUJQVlA4ID4BAAAQDwCdASrIAGQAPm02l0gkIyIhJqgAgA2JZW7hbnEDVv/APwg0wH4QUoDxAcwBtAHr/84BwAH63ej1/qv8B8IYDYZIZbNs8W8eNl6BS1AIpV610GWvpqbIQxIE2zqMSdJT9s5s0wCbh6CkPdCy5hpusnxkqfPfm2eLgA52zbPFvEAA/vvm1Na/E2eJs+ESwLxBntKACa8RcjGenfU2NBxDDkeR8kr/vV/8f87ym3fgA/MF1I4Kj83Gnor7+NbVH4K+rtEU/hPRJ8KbDaiD+4baw7DRRL0HF6doW1gPvZIj/edybFaEleOT3IN4Cah0mMiAKgu1S+pScqKR+1Aw0QkytgX7/IYUINez2s5cB4b+2b/zr37266NAbZM3br0MOpd099q6ZgDdxI78ww51Qvitv+FSv+rgNE3nQAAAAAA=',GIF='R0lGODdhPAAoAIEAAPDIKB5ayAAAAAAAACwAAAAAPAAoAEAIhgADCBxIsKDBgwgTKlzIsKHDhw8BSJxIsaLFixMhNsTIsSNFjSBDihxJsmRCjygxmiyYsuXHlQNdyoRJs6bNmzhzGpTp0ibPlj5/ogwqtCPRoiprIjWqs6nTp1CjSp1KtarVm0s5Hs36kibXi1u/Agj7lSxXs1nRLlWLlG3Rq3Djyp1L12lAADs=';
// a 24-bit BMP drawn here (no encoder needed): blue with a yellow middle
function bmp(w,h){const row=Math.ceil(w*3/4)*4,size=54+row*h,b=Buffer.alloc(size);b.write('BM',0);b.writeUInt32LE(size,2);b.writeUInt32LE(54,10);b.writeUInt32LE(40,14);b.writeInt32LE(w,18);b.writeInt32LE(h,22);b.writeUInt16LE(1,26);b.writeUInt16LE(24,28);b.writeUInt32LE(row*h,34);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const mid=x>w/4&&x<3*w/4&&y>h/4&&y<3*h/4,o=54+y*row+x*3;b[o]=mid?40:200;b[o+1]=mid?200:90;b[o+2]=mid?240:30}return b}
function pictureFiles(dir){fs.mkdirSync(dir,{recursive:true});
 const canvas=(w,h)=>{const px=Buffer.alloc(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const mid=x>w/4&&x<3*w/4&&y>h/4&&y<3*h/4,o=(y*w+x)*4;px[o]=mid?40:200;px[o+1]=mid?200:90;px[o+2]=mid?240:30;px[o+3]=255}return nativeImage.createFromBitmap(px,{width:w,height:h})};
 const out={png:{w:400,h:300,file:path.join(dir,'لقطة شاشة.png'),bytes:canvas(400,300).toPNG()},jpg:{w:300,h:500,file:path.join(dir,'photo.jpg'),bytes:canvas(300,500).toJPEG(90)},
  webp:{w:200,h:100,file:path.join(dir,'banner.webp'),bytes:Buffer.from(WEBP,'base64')},gif:{w:60,h:40,file:path.join(dir,'icon.gif'),bytes:Buffer.from(GIF,'base64')},bmp:{w:90,h:120,file:path.join(dir,'scan.bmp'),bytes:bmp(90,120)}};
 for(const k in out)fs.writeFileSync(out[k].file,out[k].bytes);return out}
async function openStart(){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('start page',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000)}
// the newest editor holding a one-page document (a picture may open in this tab or a new one)
async function onePage(){return until('one-page document',async()=>{for(const e of editors().reverse()){try{const s=await e.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
 if(s&&s.pages.length===1&&await e.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)){ed=e;return s}}catch{}}return null},20000)}
const fitted=()=>q(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="0"]').getBoundingClientRect(),m=document.querySelector('#kpdfMain').getBoundingClientRect();
 return {inView:s.top>=m.top-1&&s.bottom<=m.bottom+1&&s.left>=m.left-1&&s.right<=m.right+1,sheet:[Math.round(s.width),Math.round(s.height)],main:[Math.round(m.width),Math.round(m.height)]}})()`);
async function expectPicturePdf(pic,stem){const s=await onePage();await pause(700);
 const r=s.pages[0].w/s.pages[0].h,want=pic.w/pic.h;must(Math.abs(r-want)/want<0.02,'page '+s.pages[0].w+'x'+s.pages[0].h+' for a '+pic.w+'x'+pic.h+' picture');
 must(s.name===stem+'.pdf','named «'+s.name+'»');const f=await fitted();must(f.inView,'the page is not all in view at '+Math.round(s.zoom*100)+'%: '+JSON.stringify(f));
 const ink=await q(`(()=>{const c=document.querySelector('.kpdf-sheet[data-index="0"] canvas'),x=c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data;return [x[0],x[1],x[2]]})()`);
 must(ink[0]>180&&ink[1]>150&&ink[2]<120,'the picture is not drawn on the page: middle '+ink);
 return s.pages[0].w+'x'+s.pages[0].h+' at '+Math.round(s.zoom*100)+'%, «'+s.name+'»'}
(async()=>{try{
 await app.whenReady();
 const pics=pictureFiles(path.join(temp,'pictures'));
 const svg={w:12,h:7,file:path.join(temp,'fixed-size.svg')};
 fs.writeFileSync(svg.file,'<svg xmlns="http://www.w3.org/2000/svg" width="12px" height="7"><rect width="12" height="7" fill="#f0c828"/></svg>');
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 if(win.isMinimized()||win.isMaximized())win.restore();win.show();win.focus();win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await row(L+'fixed-size SVG respects the exact picker budget and draws as a PDF page',async()=>{
   try{
    await openStart();nextOpen=svg.file;testSvgPixels=83;
    const refused=await q('kinanPdf.pickFiles("pages",false)');
    must(!refused.files?.length&&refused.failed?.[0]?.messageKey==='pdfImageTooBig','picker returned bytes above the test-only size cap');
    nextOpen=svg.file;testSvgPixels=84;
    const accepted=await q('kinanPdf.pickFiles("pages",false)');
    must(accepted.files?.length===1&&accepted.files[0].mime==='image/svg+xml','picker did not return SVG at the exact cap');
    nextOpen=svg.file;await choosePicture();
    return expectPicturePdf(svg,'fixed-size');
   }finally{testSvgPixels=null}
  });
  await row(L+'the open dialog offers PDFs and pictures (png, jpg, jpeg, webp, gif, bmp)',async()=>{
   await openStart();lastOpen=null;nextOpen=null;await choosePicture();await until('dialog',()=>lastOpen,4000);
   const all=(lastOpen.filters||[]).flatMap(f=>f.extensions.map(e=>e.toLowerCase())),first=(lastOpen.filters||[])[0]?.extensions||[];
   for(const e of ['pdf','png','jpg','jpeg','webp','gif','bmp'])must(first.includes(e),'the first filter lacks '+e+': '+JSON.stringify(lastOpen.filters));
   if(lang==='ar')must(!(lastOpen.filters||[]).some(f=>/[A-Za-z]/.test(f.name)),'Latin in a filter name: '+lastOpen.filters.map(f=>f.name).join('|'));
   return (lastOpen.filters||[]).map(f=>f.name+' ('+f.extensions.join(',')+')').join('; ')+' — '+all.length+' extensions'});
  for(const k of ['png','jpg','webp','gif','bmp'])await row(L+'«فتح ملف» with a '+k.toUpperCase()+' picture opens it as a one-page PDF of its shape, named after it, the whole page in view',async()=>{
   await openStart();nextOpen=pics[k].file;await choosePicture();return expectPicturePdf(pics[k],path.basename(pics[k].file).replace(/\.[^.]+$/,''))});
  await row(L+'a tall JPG picture dropped on the start page opens the same way, the whole page in view',async()=>{
   await openStart();const b64=fs.readFileSync(pics.jpg.file).toString('base64');
   await q(`(()=>{const bin=atob(${JSON.stringify(b64)}),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
    const dt=new DataTransfer();dt.items.add(new File([u],'photo.jpg',{type:'image/jpeg'}));const z=document.querySelector('#kpdfDrop')||document.body;
    z.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));z.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));return 1})()`);
   const s=await onePage();await pause(700);const r=s.pages[0].w/s.pages[0].h;must(Math.abs(r-0.6)<0.02,'page '+s.pages[0].w+'x'+s.pages[0].h);
   const f=await fitted();must(f.inView,'not all in view at '+Math.round(s.zoom*100)+'%: '+JSON.stringify(f));return s.pages[0].w+'x'+s.pages[0].h+' at '+Math.round(s.zoom*100)+'%'});
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf open pictures: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
