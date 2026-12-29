'use strict';
// Print preview on a machine with no printers at all (owner 2026-12-07): the destination is «حفظ بتنسيق PDF» at once, so
// the main button reads «حفظ» and is enabled; it never waits disabled for a printer that does not exist. With printers
// the default printer still comes first (print-preview-qa.js). The bar's own rules (label and enabled state from the
// destination) are read from electron/print-preview-preload.js. Node only: npm run check runs it.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createPrintPreview,PDF_DEST}=require('../electron/print-preview.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-print-none-'));
let ids=0;
class FakeContents{
 constructor(){this.id=++ids;this.closed=false;this.sent=[];this.handlers={};this.visible=true}
 isDestroyed(){return this.closed}send(channel,payload){this.sent.push({channel,payload})}
 setWindowOpenHandler(){}on(n,h){this.handlers[n]=h}once(n,h){this.handlers[n]=h}removeListener(){}
 async loadURL(url){this.url=url;return true}close(){this.closed=true}setBackgroundColor(){}setBounds(){}setVisible(v){this.visible=v}getVisible(){return this.visible}focus(){}
}
const views=[];
class FakeView{constructor(options){this.options=options;this.webContents=new FakeContents();views.push(this)}setBounds(){}setVisible(v){this.webContents.setVisible(v)}getVisible(){return this.webContents.visible}}
const listened=new Map(),ipcMain={on:(channel,handler)=>listened.set(channel,handler)};
const emit=(channel,sender,payload)=>listened.get(channel)({sender},payload);
const tick=async(n=10)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r))};
const contract={top(){},remove(){},rect(){return {x:0,y:132,width:1100,height:768}},canTakeEsc(){return true}};
const owner={win:{isDestroyed:()=>false,contentView:{children:[],addChildView(){},removeChildView(){}}},p:{activeId:7}};
function makeSource(list){return {isDestroyed:()=>false,getURL:()=>'https://example.test/receipt',getPrintersAsync:async()=>list,
 printToPDF:async()=>Buffer.from('%PDF-1.4 /Type /Page'),print:(o,done)=>done(true),on(){},once(){},removeListener(){}}}
async function stateFor(list,defaultPrinter){
 views.length=0;listened.clear();
 const printers={defaultPrinter:async()=>defaultPrinter,capabilities:async()=>({}),status:async()=>({online:true}),forget(){},openPreferences:async()=>({ok:true})};
 const preview=createPrintPreview({WebContentsView:FakeView,ipcMain,app:{getPath:n=>n==='temp'?dir:path.join(dir,'downloads')},fs,path,
  dialog:{showSaveDialog:async()=>({canceled:true})},nativeText:k=>'['+k+']',icon:'icon.png',direction:()=>'rtl',printers,prefs:{saved:{},read(){return this.saved},write(){}},contract});
 assert.equal(await preview.show(owner,makeSource(list)),true,'the preview opens');
 const bar=views[0].webContents;emit('kinan:pp-ready',bar);await tick();
 const states=bar.sent.filter(m=>m.channel==='kinan:pp-state');
 assert(states.length>0,'the bar gets its state');
 return states.pop().payload;
}
(async()=>{
 // No printers at all, and Windows names no default printer: Save as PDF.
 const none=await stateFor([],'');
 assert.equal(none.printers.length,0,'no printers listed');
 assert.equal(none.deviceName,PDF_DEST,'with no printers the destination is «حفظ بتنسيق PDF» ('+JSON.stringify(none.deviceName)+')');
 // A stale default printer name that is not installed any more: still Save as PDF.
 const stale=await stateFor([],'Gone printer');
 assert.equal(stale.deviceName,PDF_DEST,'a default printer that is not installed is not chosen');
 // With printers: the default printer, as before.
 const some=await stateFor([{name:'Fax',displayName:'Fax'},{name:'Tank 580',displayName:'Tank 580'}],'Tank 580');
 assert.equal(some.deviceName,'Tank 580','with printers the Windows default printer comes first');
 // The bar: with the PDF destination the main button reads «حفظ» and is enabled once the paper is ready.
 const ui=fs.readFileSync(path.join(__dirname,'..','electron','print-preview-preload.js'),'utf8');
 assert(/ui\.printLabel\.textContent=pdf\?tr\('kxPpSaveButton','حفظ'\)/.test(ui),'PDF destination: the button reads «حفظ»');
 assert(/ui\.printButton\.disabled=state\.busy\|\|\(!state\.deviceName&&!isPdf\(\)\)\|\|!ok/.test(ui),'PDF destination: the button is enabled (only busy, no destination or a bad range disable it)');
 assert(/state\.deviceName=payload\.deviceName\|\|''/.test(ui)&&/const PDF='__kinan-pdf__'/.test(ui)&&PDF_DEST==='__kinan-pdf__','the bar takes the destination from main as the PDF one');
 console.log('PASS print preview with no printers: Save as PDF is chosen, the button reads «حفظ» and is enabled; with printers the default printer still comes first.');
})().catch(error=>{console.error(error);process.exit(1)});
