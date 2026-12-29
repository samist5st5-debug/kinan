'use strict';
// Run with Electron. A hidden PDF viewer, a synthetic two-page article and a fake printer.
const {app,BrowserWindow,WebContentsView,ipcMain,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {createPrintPreview,PDF_DEST,countPdfPages}=require('../electron/print-preview.js');
const {createPdfEditor}=require('../electron/pdf/pdf-editor.js');
const temp=fs.mkdtempSync(path.join(app.getPath('temp'),'kinan-paper-test-'));
app.setPath('userData',temp);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){
 const end=Date.now()+5000;
 while(Date.now()<end){if(await check())return;await pause(35)}
 throw Error('Timed out waiting for paper');
}
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1400,height:860,webPreferences:{offscreen:true,backgroundThrottling:false}});
 const file=path.join(temp,'result.pdf'),paths={getPath:()=>temp};
 await win.loadURL('data:text/html,'+encodeURIComponent('<p style="color:red;font-size:44px;print-color-adjust:exact">Colour sample</p><p style="break-before:page">Second page</p>'));
 const bytes=await win.webContents.printToPDF({printBackground:true});
 assert.equal(countPdfPages(bytes),2);
 let session,job;
 const preview=createPrintPreview({ipcMain,app:paths,fs,path,dialog:{showSaveDialog:async()=>({filePath:file})},
  WebContentsView:class extends WebContentsView{constructor(o){super({webPreferences:{...o.webPreferences,offscreen:true,backgroundThrottling:false}})}},
  printers:{defaultPrinter:async()=>'Test',capabilities:async()=>({color:true})},
  contract:{top(s){session=s;win.contentView.addChildView(s.bar);win.contentView.addChildView(s.paper)},rect:()=>({x:0,y:0,width:1400,height:860}),remove(){}}});
 const editor=createPdfEditor({app:paths,webContentsApi:webContents,pathToFileURL,removeFile:f=>fs.rmSync(f,{force:true}),
  openPrintPreview:(p,copy,options)=>preview.show({win,p},{
   getPrintersAsync:async()=>[{name:'Test'}],print:(o,cb)=>{job=o;cb(false,'test')},
   printToPDF:o=>copy.printToPDF(o),isDestroyed:()=>copy.isDestroyed(),close:()=>copy.close(),
   on(){},once(){},removeListener(){}
  },options)});
 assert((await editor.print({p:{activeId:1},t:{title:'Test'}},bytes)).ok);
 const bar=session.bar.webContents,paper=session.paper.webContents;
 const change=(id,value)=>bar.executeJavaScript(`(()=>{const e=document.getElementById('${id}');e.value='${value}';e.dispatchEvent(new Event('change'))})()`);
 const print=()=>bar.executeJavaScript("document.getElementById('printButton').click()");
 async function matches(color){
  const image=await paper.capturePage().catch(()=>null);
  if(!image)return false;
  const b=image.toBitmap(),width=image.getSize().width;
  let red=0,white=0,ink=0;
  for(let i=0;i<b.length;i+=16){
   const x=i/4%width;
   if(x<width*.30||x>width*.70)continue;
   if(b[i+2]-b[i]>80)red++;
   if(b[i]>240)white++;
   if(b[i]<120&&b[i+2]<120)ink++;
  }
  return white>5000&&ink>20&&(color?red>30:red===0);
 }
 await until(()=>matches(true));
 await change('pagesSelect','range');await change('pagesFrom','1');
 await until(()=>session.pages===1);
 for(const mode of ['bw','color','bw']){
  const version=session.version;
  for(const value of [mode,mode==='bw'?'color':'bw',mode])await change('colorSelect',value);
  await until(()=>session.version>version&&matches(mode==='color'));
  await pause(300);assert(await matches(mode==='color'),'latest colour stays visible');
 }
 await print();await until(()=>job);
 assert.equal(job.deviceName,'Test');assert.equal(job.color,false);assert.deepEqual(job.pageRanges,[{from:0,to:0}]);
 await change('printerSelect',PDF_DEST);await until(()=>session.deviceName===PDF_DEST);
 await pause(350);await print();await until(()=>fs.existsSync(file));
 assert.equal(countPdfPages(fs.readFileSync(file)),1);
 await paper.loadURL(pathToFileURL(file).href+'#toolbar=0&navpanes=0');await pause(400);
 await until(()=>matches(false));
 preview.close();fs.rmSync(file,{force:true});
 console.log('PASS PDF editor print: colour, grayscale, fast changes, page one and saved PDF');
 app.exit(0);
}).catch(error=>{console.error(error);app.exit(1)});

