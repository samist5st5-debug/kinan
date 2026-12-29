
'use strict';
// Exact print-preview dialog on synthetic PDF/HTML only. No dialog is sent to a physical printer.
const {app,BrowserWindow,session,webContents}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-colour-viewer-')),scratch=path.join(root,'scratch');
fs.mkdirSync(scratch);app.setPath('userData',root);app.setPath('temp',scratch);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');app.commandLine.appendSwitch('disable-background-networking');
fs.writeFileSync(path.join(root,'kinan-data.json'),JSON.stringify({language:'en'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/legacy-reminder-cleanup.js').retire=async()=>{};
require('../electron/widevine.js').waitForWidevine=async()=>{};
const preview=require('../electron/print-preview.js'),maker=preview.createPrintPreview;
let themeGate=null,themeRequests=0;
preview.createPrintPreview=opts=>maker({...opts,themeLook:async owner=>{if(themeGate){themeRequests++;await themeGate}return opts.themeLook(owner)},printers:{defaultPrinter:async()=>'',capabilities:async()=>({color:true})}});
app.on('web-contents-created',(_,wc)=>{wc.getPrintersAsync=async()=>[];wc.print=()=>{throw Error('No physical print is allowed in this test')}});
require('../electron/main.js');
const {countPdfPages}=preview,VIEWER='chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
const makePdf=async()=>{
 const lib=require('../vendor/pdf/pdf-lib.min.js'),doc=await lib.PDFDocument.create();
 for(const color of [lib.rgb(1,0,0),lib.rgb(0,0,1)]){
  const page=doc.addPage([560,700]);page.drawRectangle({x:88,y:350,width:330,height:240,color});page.drawText('Synthetic invoice',{x:80,y:625,size:31});
 }
 return Buffer.from(await doc.save({useObjectStreams:false}));
};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,check,ms=14000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await check();if(v)return v}catch(e){last=e}await wait(65)}throw Error('Timeout '+label+(last?' / '+last.message:''))}
const url=wc=>wc.getURL().split('#')[0],isBar=wc=>url(wc).split('?')[0].endsWith('/electron/print-preview.html'),
 isPaper=wc=>/^file:.*kinan-print-.*-v\d+\.pdf/.test(url(wc)),all=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()), viewer=wc=>wc.mainFrame.framesInSubtree.find(f=>f.url.startsWith(VIEWER));
const deadline=setTimeout(()=>{console.error('print color fixture deadline');app.exit(3)},125000);
const colorMark=source=>source.capturePage(undefined,{stayHidden:true,stayAwake:true}).then(image=>{
 const b=image.toBitmap();let red=0,blue=0,gray=0,white=0;
 for(let i=0;i<b.length;i+=20){
  const [B,G,R,A]=[b[i],b[i+1],b[i+2],b[i+3]];
  if(A<220)continue;
  if(R>G+65&&R>B+65)red++;
  if(B>G+65&&B>R+65)blue++;
  if(Math.max(B,G,R)-Math.min(B,G,R)<6&&B>95&&B<205)gray++;
  if(B>238&&G>238&&R>238)white++;
 }
 return{red,blue,gray,white};
});
const choose=(bar,id,value)=>bar.executeJavaScript('(()=>{const input=document.getElementById('+JSON.stringify(id)+');input.value='+JSON.stringify(value)+';input.dispatchEvent(new Event("change",{bubbles:true}));return input.value})()',true);
const snapshot=async(paper,kind)=>{
 let last;await until(kind+' pixels',async()=>{last=await colorMark(paper);return last.white>850&&(kind==='gray'?last.red<10&&last.blue<10&&last.gray>175:kind==='blue'?last.blue>175&&last.red<Math.max(100,last.blue*.02):last.red>175)},18000)
 .catch(e=>{throw Error(e.message+' actual '+JSON.stringify(last))});return last;
};
const paperChanged=async(previous)=>until('new paper',()=>{const p=all().find(isPaper);return p&&url(p)!==previous&&viewer(p)?p:null});
const pressViewer=(frame)=>frame.executeJavaScript('(async()=>{const viewer=document.querySelector("pdf-viewer");const bar=viewer?.shadowRoot?.querySelector("viewer-toolbar");const print=bar?.shadowRoot?.querySelector("#print");if(!print||!viewer.documentDimensions)return false;print.click();return true})()',true);
const close=async bar=>{await bar.executeJavaScript('document.getElementById("closeButton").click()',true);await until('preview closed',()=>!all().some(isBar))};
(async()=>{
 await app.whenReady();const pdf=await makePdf();
 await session.defaultSession.protocol.handle('https',req=>{
  const u=new URL(req.url);
  if(u.pathname==='/invoice.pdf')return new Response(pdf,{headers:{'content-type':'application/pdf'}});
  if(u.pathname==='/embed')return new Response('<h1>Host page does not belong in the PDF</h1><embed src="/invoice.pdf" type="application/pdf" width="720" height="550">',{headers:{'content-type':'text/html'}});
  return new Response('<!doctype html><svg width="400" height="230" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="390" height="220" fill="red"/></svg><p>Web print regression</p>',{headers:{'content-type':'text/html'}});
 });
 const win=await until('app shell',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const js=s=>win.webContents.executeJavaScript(s,true);
 await until('shell ready',()=>js('typeof browser!=="undefined"&&browser.activeId'));
 await js('if(window.KINAN_SETUP?.isOpen())window.KINAN_SETUP.close()');
 win.setSize(1280,850);
 const tab=async(pathname,expectViewer=true)=>{
  const address='https://fixture.invalid'+pathname,id=await js('kinan.newTab('+JSON.stringify(address)+')');await js('kinan.activate('+id+')');
  return until('open '+pathname,()=>{const wc=all().find(w=>w.getURL()===address&&!w.isLoading());return wc&&(!expectViewer||viewer(wc))?wc:null});
 };
 const render=async (bar,value,kind)=>{
  const old=url(all().find(isPaper));assert.equal(await choose(bar,'colorSelect',value),value);
  const paper=await paperChanged(old);
  const result=await snapshot(paper,kind);console.log('PASS '+value+' '+kind,JSON.stringify(result));return paper;
 };
 const source=await tab('/invoice.pdf');
 await until('real viewer button',()=>pressViewer(viewer(source)));
 let bar=await until('real PDF toolbar preview',()=>all().find(isBar)),paper=await paperChanged();
 await snapshot(paper,'red');
 paper=await render(bar,'bw','gray');
 paper=await render(bar,'color','red');
 const prev=url(paper);
 await choose(bar,'pagesSelect','range');await choose(bar,'pagesFrom','2');
 paper=await paperChanged(prev);
 await until('one range page',()=>countPdfPages(fs.readFileSync(new URL(url(paper))))===1);
 await snapshot(paper,'blue');
 await render(bar,'bw','gray');await render(bar,'color','blue');await close(bar);
 console.log('PASS native PDF viewer toolbar color round-trip and custom range retained');
 // This is the same browser-owned command used by Ctrl+P; unlike the PDF toolbar it sends no PDF hint.
 assert(await js('api.pagePrint()'));
 bar=await until('browser print command preview',()=>all().find(isBar));paper=await paperChanged();
 await snapshot(paper,'red');await render(bar,'bw','gray');await close(bar);
 console.log('PASS browser print command auto-detects top-level PDF');
 const embedded=await tab('/embed');
 await until('real embedded viewer button',()=>pressViewer(viewer(embedded)));
 bar=await until('embedded PDF preview',()=>all().find(isBar));paper=await paperChanged();await snapshot(paper,'red');
 await render(bar,'bw','gray');await render(bar,'color','red');await close(bar);
 console.log('PASS embedded PDF viewer preview');
 const web=await tab('/web',false);
 await web.executeJavaScript('window.print();true',true);
 bar=await until('web preview',()=>all().find(isBar));
 paper=await paperChanged();await snapshot(paper,'red');
 await render(bar,'bw','gray');await render(bar,'color','red');await close(bar);
 console.log('PASS web page print color unchanged');
 // Keep the first command in theme resolution while a second command enters on the same tab.
 let releaseTheme;themeGate=new Promise(r=>{releaseTheme=r});
 const windowsBefore=BrowserWindow.getAllWindows().length;
 const first=js('api.pagePrint()');await until('first theme lookup',()=>themeRequests===1);
 const second=js('api.pagePrint()');await until('second theme lookup',()=>themeRequests===2);
 assert.equal(BrowserWindow.getAllWindows().length,windowsBefore+1,'only one preview may exist while the theme is pending');
 releaseTheme();themeGate=null;await Promise.all([first,second]);
 bar=await until('concurrent preview',()=>all().find(isBar));
 assert.equal(all().filter(isBar).length,1,'only the newest preview reaches the renderer');
 await close(bar);
 assert.equal(BrowserWindow.getAllWindows().length,windowsBefore,'closing the preview leaves no orphan window');
 console.log('PASS concurrent print preview with slow theme: one window and no orphan');
 clearTimeout(deadline);app.exit(0);
})().catch(e=>{console.error(e.stack);app.exit(1)});

