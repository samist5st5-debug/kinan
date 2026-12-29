
'use strict';
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
if(process.platform!=='win32'){console.log('SKIP Windows custom-range spool');process.exit(0);}
const requested=process.env.KINAN_QA_PRINT_RANGE||'1,3',expected=requested.split(',').length;
const root=path.join(__dirname,'..'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-range-qa-'));
const sourceFile=path.join(root,'electron','main.js');
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require(path.join(root,'electron','service-fetch.js')).createServiceFetch=()=>async()=>new Response('{}',{status:503});
const content='<article><h1>KINAN QA</h1><p>KINAN test page 1. The library opens every morning at nine and closes in the evening. Read this guide before you borrow a book from the shelves. Ask the librarian if you need help finding a book.</p><p>The city library makes a wide range of novels, reference books and school materials available to all residents. The return dates are printed on the label so visitors can follow them at any time during the week.</p><p>The reading room is located next to the ground floor entrance. Its tables, chairs and green lamps are arranged around the shelves. Visitors can study quietly or read a book in their own time.</p></article>';
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="en"><meta charset=utf-8><title>KINAN QA ONE</title><body>'+content+'</body>');});
const pa=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){let last;const end=Date.now()+ms;while(Date.now()<end){try{const a=await fn();if(a)return a;}catch(e){last=e;}await pa(100);}throw Error(label+' timeout '+(last?.message||''));}
let actual=null,attempts=0;
function finish(code){server.close();app.exit(code);}
let shut=setTimeout(()=>{console.error('DEADLINE');finish(2)},105000);
require(path.join(root,'electron','printers-win.js')).createPrintersWin=()=>({defaultPrinter:async()=>'',capabilities:async()=>({}),status:async()=>({online:true}),forget(){}});
require(sourceFile);
(async()=>{
 await app.whenReady();await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/qa-print';
 const win=await until('shell window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const wc=win.webContents, uj=c=>wc.executeJavaScript(c,true);
 await until('shell loaded',()=>uj('typeof browser!=="undefined"&&!!browser.activeId'));
 await uj('document.querySelector("[data-ks-skip]")?.click();true');
 const proto=Object.getPrototypeOf(wc);proto.getPrintersAsync=async()=>[{name:"KINAN Virtual Test",displayName:"KINAN Virtual Test"}];
 proto.print=function(opts,cb){
  let pageOK=false;try{pageOK=/^file:.*\/kinan-print-range-[a-f0-9-]+\.pdf$/i.test(this.getURL())}catch{};
  const safe=pageOK&&opts?.silent&&opts?.copies===1&&opts.color===false&&/KINAN Virtual Test/i.test(opts?.deviceName||'')&&!opts.pageRanges&&attempts===0;
  if(!safe){console.log('BLOCKED UNEXPECTED PRINT '+JSON.stringify({pageOK,opts}));actual={ok:false,reason:'guard-rejected'};cb(false,'guard-rejected');return;}
  attempts++;
  const {fileURLToPath}=require('node:url'), {PDFDocument}=require(path.join(root,'vendor','pdf','pdf-lib.min.js'));
  const bytes=fs.readFileSync(fileURLToPath(this.getURL()));
  PDFDocument.load(bytes).then(doc=>{
   assert.equal(doc.getPageCount(),expected,'driver must only see the requested subset');
   if(process.env.KINAN_QA_PRINT_OUTPUT)fs.writeFileSync(process.env.KINAN_QA_PRINT_OUTPUT,bytes);
   actual={ok:true,reason:'mock spool accepted exact subset'};cb(true,'');
  }).catch(error=>{console.error(error);actual={ok:false,reason:'wrong subset'};cb(false,'wrong subset')});
 };
 await uj('kinan.newTab('+JSON.stringify(url)+').then(async i=>{await kinan.activate(i);return i;})');
 await until('test page loaded',()=>webContents.getAllWebContents().find(w=>w.getURL()===url&&!w.isLoading()));
 const reader=await uj('kinan.readerToggle()');assert(reader?.ok||reader===true,JSON.stringify(reader));
 await until('reader active',()=>uj('current()?.reader===true'));
 const readerWc=await until('reader contents',()=>win.contentView.children.map(x=>x.webContents).find(x=>x&&x.getURL().startsWith('data:')));
 const one=await readerWc.executeJavaScript('document.body.innerText.includes("KINAN test page 1")');assert(one); const prep=await readerWc.executeJavaScript('(()=>{const s=document.createElement("style");s.textContent="@media print{body > *:not(#proof){display:none!important} body #proof{display:block!important;position:static;font:14px Arial;color:black} #proof p:not(:first-child){break-before:page}}";document.head.append(s);const a=document.createElement("div");a.id="proof";for(const label of ["KINAN QA - PAGE ONE","KINAN QA - PAGE TWO","KINAN QA - PAGE THREE"]){const p=document.createElement("p");p.textContent=label;a.append(p)}document.body.append(a);return true})()');assert(prep); const all=await readerWc.printToPDF({});const {PDFDocument}=require(path.join(root,"vendor","pdf","pdf-lib.min.js"));assert.equal((await PDFDocument.load(all)).getPageCount(),3,"guard: virtual fixture expects three pages");
 const start=uj('kinan.pagePrint()');start.catch(()=>{});
 const bar=await until('print bar',()=>webContents.getAllWebContents().find(x=>x.getURL().includes('/print-preview.html')&&!x.isLoading()),20000);
 const bj=e=>bar.executeJavaScript(e,true);
 const printer=await until('HP destination',()=>bj('[...document.querySelector("#printerSelect").options].find(x=>/KINAN Virtual Test/i.test(x.textContent))?.value'),22000);
 const set=(selector,value,evt='change')=>bj('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event('+JSON.stringify(evt)+',{bubbles:true}));return e.value;})()');
 await set('#printerSelect',printer);await pa(900);
 assert.equal(await set('#pagesSelect','range'),'range');
 assert.equal(await set('#pagesFrom',requested,'input'),requested);
 assert.equal(await set('#colorSelect','bw'),'bw');
 await pa(1400);
 assert(await bj('(()=>{const b=document.querySelector("#printButton");if(b.disabled)return false;b.click();return true;})()'));
 await until('native callback',()=>actual,58000);
 assert.equal(attempts,1);assert.equal(actual.ok,true);console.log('PASS Reader custom range '+requested+': exact subset, grayscale, no native page range, no printer call');clearTimeout(shut);finish(0);
})().catch(e=>{console.error(e.stack);clearTimeout(shut);finish(1);});
