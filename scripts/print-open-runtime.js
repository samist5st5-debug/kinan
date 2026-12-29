'use strict';
// «طباعة» opens at once, themed, never blank (owner 2026-12-06: the print page was slow to appear and showed blank at
// first). Real Electron, real page, Chromium's PDF viewer; the Windows printer questions (default printer, a printer's
// capabilities: reg.exe / PowerShell, often 1–3 s) are made slow on purpose (PRINTER_DELAY ms). Checked, in Arabic
// (and English for the labels), light and dark:
//  - the preview window is shown within 600 ms of the request;
//  - every frame from the first: its own window layout (title area + sidebar at the side), the window's title, the settings in the language, and a themed loading sheet where the paper goes, never an empty / one-colour frame;
//  - the bar does not wait for the slow printer questions: labels and options are there long before they answer,
//    and the printer row fills in when they do;
//  - the paper is laid out in parallel and shown as soon as it is ready (before the printer questions answer), and
//    the loading sheet is gone once it is.
// Screenshots (SHOTS=<dir>): print-open-ar-{light,dark}-{first,loaded}.png.
// Run: npm run check:print-open
const PRINTER_DELAY=1500;
const {app,BrowserWindow,nativeTheme,nativeImage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-print-open-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP kinan-fixture.test 127.0.0.1, MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const asked=[];
require('../electron/printers-win.js').createPrintersWin=()=>({
 defaultPrinter:async()=>{asked.push(['default',Date.now()]);await pause(PRINTER_DELAY);return ''},
 capabilities:async()=>{asked.push(['caps',Date.now()]);await pause(PRINTER_DELAY);return {}},
 status:async()=>({online:true}),forget(){},openPreferences:async()=>false});
const rows=Array.from({length:60},(_,i)=>'<p>سطر '+(i+1)+' في تقرير تجريبي للطباعة.</p>').join('');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html dir="rtl"><meta charset="utf-8"><title>تقرير الطباعة</title><body>'+rows+'</body></html>')});
require('../electron/main.js');
const failures=[];let passed=0;const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(25)}throw Error('Timeout: '+label)}
// distinct colours on a coarse grid: a blank frame has one or two
function colours(img){const {width,height}=img.getSize(),bmp=img.toBitmap(),set=new Set();
 for(let y=4;y<height;y+=Math.max(1,Math.floor(height/40)))for(let x=4;x<width;x+=Math.max(1,Math.floor(width/40))){const i=(y*width+x)*4;set.add((bmp[i+2]>>4)+','+(bmp[i+1]>>4)+','+(bmp[i]>>4))}
 return set.size}
// the window as seen: the bar (whole window) with the paper view drawn over its bounds when it is shown
async function composite(bar,paper,win){
 const base=await bar.webContents.capturePage(),size=base.getSize(),out=Buffer.from(base.toBitmap());
 const b=paper.getBounds();
 if(paper.getVisible?.()!==false&&b.width>4&&b.height>4&&(!win||win.contentView.children.at(-1)===paper)){
  const top=await paper.webContents.capturePage(),ts=top.getSize(),tb=top.toBitmap();
  for(let y=0;y<Math.min(ts.height,size.height-b.y);y++)tb.copy(out,((b.y+y)*size.width+b.x)*4,y*ts.width*4,(y*ts.width+Math.min(ts.width,size.width-b.x))*4);
 }
 return nativeImage.createFromBitmap(out,{width:size.width,height:size.height});
}
app.whenReady().then(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://kinan-fixture.test:'+server.address().port;
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')),20000);
 const js=c=>win.webContents.executeJavaScript(c,true);win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kinan!=='undefined'"),20000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 await js('kinan.newTab('+JSON.stringify(base+'/report')+')');
 await until('page',()=>win.contentView.children.some(v=>v.webContents&&v.webContents.getURL()===base+'/report'&&!v.webContents.isLoading()));
 for(const [lang,scheme] of [['ar','light'],['ar','dark'],['en','light']]){
  const tag=`${lang} ${scheme}`;nativeTheme.themeSource=scheme;
  await js(`setLanguage('${lang}');1`);await pause(300);asked.length=0;
  let preview=null,shownAt=0;const frames=[];
  const onCreated=(_e,w)=>{if(w===win)return;preview=w;w.once('show',()=>{shownAt=Date.now()})};
  app.on('browser-window-created',onCreated);
  const t0=Date.now();const opened=js('kinan.pagePrint()');
  await until(tag+' preview window shown',()=>shownAt>0,8000);app.removeListener('browser-window-created',onCreated);
  const showMs=shownAt-t0;
  check(showMs<=600,`${tag}: the preview window is shown ${showMs} ms after the request (≤600)`);
  const kids=preview.contentView.children,bar=kids.find(v=>/print-preview\.html/.test(v.webContents.getURL())),paper=kids.find(v=>v!==bar);
  const read=()=>bar.webContents.executeJavaScript(`(()=>{const h=document.documentElement,sk=document.getElementById('ppSkeleton'),sel=document.getElementById('printerSelect');
   const vis=e=>!!e&&getComputedStyle(e).display!=='none'&&e.getClientRects().length>0;
   return{windowed:h.classList.contains('pp-windowed'),dir:h.dir,title:document.getElementById('ppWinTitle')?.textContent||'',
    head:document.getElementById('title')?.textContent||'',copies:document.getElementById('copiesLabel')?.textContent||'',skeleton:vis(sk),
    printerOptions:sel?sel.options.length:0,bg:getComputedStyle(document.body).backgroundColor}})()`,true);
  // the first frames, as fast as they can be taken, until the paper shows
  let paperAt=0,firstImg=null,loadedAt=0;
  while(Date.now()-shownAt<6000){
   const s=await read().catch(()=>null);const img=await composite(bar,paper,preview).catch(()=>null);
   if(s&&img){const shown=paper.getBounds().width>4&&paper.getVisible?.()!==false&&preview.contentView.children.at(-1)===paper;let drawn=false;
    // drawn: its PDF is the address and the viewer shows more than its plain backdrop (a page on it)
    if(shown&&/kinan-print-/.test(paper.webContents.getURL())){const pc=await paper.webContents.capturePage().catch(()=>null);drawn=!!pc&&colours(pc)>=3}frames.push({t:Date.now()-shownAt,s,n:colours(img),paper:shown&&drawn,emptyPaper:shown&&!drawn});if(!firstImg)firstImg=img}
   if(!paperAt&&frames.length&&frames.at(-1).paper&&!frames.at(-1).s.skeleton)paperAt=Date.now()-shownAt;
   if(paperAt&&asked.length&&Date.now()-Math.max(...asked.map(a=>a[1]))>PRINTER_DELAY+200)break;
   await pause(15);
  }
  await opened.catch(()=>0);loadedAt=Date.now()-shownAt;
  const first=frames[0];
  check(!!first,`${tag}: frames were taken`);
  if(first){
   check(first.s.windowed,`${tag}: the first frame already has its window layout (title area + side panel)`);
   check(first.s.dir===(lang==='ar'?'rtl':'ltr'),`${tag}: the first frame reads ${lang==='ar'?'right to left':'left to right'} (${first.s.dir})`);
   check(first.s.skeleton||first.paper,`${tag}: the first frame shows the loading sheet (or the paper itself) where the paper goes`);
   check(!!first.s.title&&first.s.title===frames.at(-1).s.title,`${tag}: the first frame already has the window's title (${first.s.title})`);
  }
  check(frames.every(f=>f.n>=4),`${tag}: no blank frame (fewest colours ${Math.min(...frames.map(f=>f.n))})`);
  check(frames.every(f=>f.s.windowed),`${tag}: no frame without the window layout`);
  check(frames.every(f=>f.s.skeleton||f.paper),`${tag}: the paper area is never empty (loading sheet until the paper is drawn)`);
  check(!frames.some(f=>f.emptyPaper),`${tag}: the paper view is never shown before its PDF is loaded (${frames.filter(f=>f.emptyPaper).length} frames of an empty viewer)`);
  const firstLabels=frames.find(f=>f.s.copies===(lang==='ar'?'النسخ':'Copies'));
  check(!!firstLabels&&firstLabels.t<PRINTER_DELAY/2,`${tag}: settings in the language ${firstLabels?firstLabels.t+' ms':'never'} after showing, without waiting for the printers (${PRINTER_DELAY} ms)`);
  check(paperAt>0&&paperAt<PRINTER_DELAY,`${tag}: the paper is shown ${paperAt||'never'} ms after the window, before the slow printer questions answer`);
  const last=frames.at(-1);
  check(!!last&&!last.s.skeleton&&last.paper,`${tag}: once loaded the loading sheet is gone and the paper is shown`);
  check(!!last&&last.s.printerOptions>=1,`${tag}: the printer row fills in (${last?.s.printerOptions} options)`);
  console.log("FRAMES",JSON.stringify(frames.slice(0,4).map(f=>({t:f.t,sk:f.s.skeleton,w:f.s.windowed,p:f.paper,e:f.emptyPaper,n:f.n}))));
  console.log(`${tag}: shown ${showMs} ms, labels ${firstLabels?.t} ms, paper ${paperAt} ms, ${frames.length} frames, loaded ${loadedAt} ms`);
  if(process.env.SHOTS&&lang==='ar'){
   fs.writeFileSync(path.join(process.env.SHOTS,`print-open-ar-${scheme}-first.png`),firstImg.toPNG());
   fs.writeFileSync(path.join(process.env.SHOTS,`print-open-ar-${scheme}-loaded.png`),(await composite(bar,paper,preview)).toPNG());
  }
  preview.close();await until(tag+' closed',()=>preview.isDestroyed(),5000).catch(()=>0);await pause(300);
 }
 nativeTheme.themeSource='system';
 console.log(`print open: ${passed} passed, ${failures.length} failed`);server.close();app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
