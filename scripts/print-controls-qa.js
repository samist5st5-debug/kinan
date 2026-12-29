'use strict';
// Print preview controls (npm run check:print-controls). The print preview rules live in docs/project/main-process.md
// («معاينة الطباعة»); rules for agents and the current status in AGENTS.md.
// print-preview-qa.js proves the preview module end to end and print-qa.js the wiring; this one runs the REAL sidebar
// preload (electron/print-preview-preload.js) inside the REAL print-preview.html (linkedom + vm, ipcRenderer faked)
// and unit-checks the option maps exported by electron/print-preview.js:
//   - page ranges as text («1-3,5»): PDF gets a 1-based string, the real print an array of zero-based {from,to};
//     legacy {from,to} is still read; «Custom» stays selected with an empty, enabled field, and Print is disabled for
//     an empty, invalid or reversed range (never a silent «all»), in the sidebar and again in the main process;
//   - scaleFactor is the percent (150), PDF scale the fraction (1.5); one-sided sends duplexMode:'simplex';
//   - the PDF header carries the HTML-escaped document title;
//   - grayscale for the paper and the saved PDF is print-media CSS inserted on the source and removed in finally,
//     even when the layout fails; PDF jobs on one source never overlap; printToPDF never gets a `color` option;
//   - Collate shows only past one copy; copies, collate, two-sided and pages per sheet are disabled for Save as PDF
//     (colour stays, PDF has grayscale);
//   - paper sizes are only the common names Electron accepts for both print and PDF (no driver form names);
//   - remembered printer options re-render the paper, a stale layout never replaces a newer one, and closing the
//     preview removes its navigation listeners;
//   - an Arabic/English hint says two-sided and pages per sheet apply to real printing only.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const root=path.join(__dirname,'..');
const printPreview=require('../electron/print-preview.js');
const {normalizeOptions,parseRanges,printOptions,pdfOptions,createPrintPreview,PAPER_SIZES,PDF_DEST}=printPreview;
const locales=require(path.join(root,'ui','i18n.js'));

// ---- 1. The option maps (module exports, no Electron) ----
assert.equal(typeof parseRanges,'function','print-preview.js exports parseRanges');
assert.equal(typeof printOptions,'function','print-preview.js exports printOptions');
assert.equal(typeof pdfOptions,'function','print-preview.js exports pdfOptions');
assert.deepEqual(parseRanges('1-3,5'),[{from:1,to:3},{from:5,to:5}],'«1-3,5» is two ranges');
assert.deepEqual(parseRanges(' 2 – 4 , 7 '),[{from:2,to:4},{from:7,to:7}],'spaces and an en dash are fine');
assert.deepEqual(parseRanges('٢-٤'),[{from:2,to:4}],'Arabic-Indic digits are read');
assert.deepEqual(parseRanges('1،3'),[{from:1,to:1},{from:3,to:3}],'the Arabic comma separates too');
for(const bad of ['','  ','0','-1','3-1','1,,2','1-','x','NaN','1e2','1.5','9007199254740992',null,undefined,{},[]])
 assert.equal(parseRanges(bad),null,'invalid range is rejected: '+JSON.stringify(bad));

assert.equal(normalizeOptions({pageRanges:'1-3,5'}).pageRanges,'1-3,5','a text range is kept (canonical)');
assert.equal(normalizeOptions({pageRanges:' 1 - 3 ,5 '}).pageRanges,'1-3,5','and written canonically');
assert.equal(normalizeOptions({pageRanges:{from:2,to:4}}).pageRanges,'2-4','legacy {from,to} is still read');
assert.equal(normalizeOptions({pageRanges:{from:3,to:3}}).pageRanges,'3','a one-page legacy range');
assert.equal(normalizeOptions({pageRanges:'invalid'},{pageRanges:'2-3'}).pageRanges,'2-3','an invalid patch keeps the prior range');
assert.equal(normalizeOptions({pageRanges:'3-1'},{pageRanges:null}).pageRanges,null,'a reversed text range never becomes a range');
assert.equal(normalizeOptions({pageRanges:null},{pageRanges:'2-3'}).pageRanges,null,'null is «all»');
assert.equal(normalizeOptions({pageRanges:'all'},{pageRanges:'2-3'}).pageRanges,null,'«all» is «all»');
assert.ok(Array.isArray(PAPER_SIZES)&&PAPER_SIZES.includes('A4')&&PAPER_SIZES.includes('Letter'),'the common paper names are exported');
for(const size of PAPER_SIZES)assert.ok(['A0','A1','A2','A3','A4','A5','A6','Legal','Letter','Tabloid'].includes(size),
 size+' is accepted by both webContents.print and printToPDF in Electron 45');
assert.equal(normalizeOptions({paperSize:'Letter'}).paperSize,'Letter');
assert.equal(normalizeOptions({paperSize:'letter'}).paperSize,'Letter','case is normalised to Electron\'s name');
assert.equal(normalizeOptions({paperSize:'Unsupported driver form'}).paperSize,'','a driver form name is dropped');
assert.equal(normalizeOptions({paperSize:'A4 (210 x 297 mm)'}).paperSize,'','a localised driver name is dropped');
assert.equal(normalizeOptions({margins:'toString'}).margins,'default','prototype names are not margin types');

const session=(opts,extra={})=>({title:'تقرير <b>&"\'',dir:'rtl',deviceName:'Tank 580',source:{getURL:()=>'https://example.test/r'},
 opts:normalizeOptions(opts),...extra});
{
 const s=session({pageRanges:'1-3,5',scale:150,headers:true,duplex:'none',color:false});
 const job=printOptions(s,false),paper=pdfOptions(s,false);
 assert.deepEqual(job.pageRanges,[{from:0,to:2},{from:4,to:4}],'the real print gets zero-based ranges');
 assert.equal(paper.pageRanges,'1-3,5','PDF gets the 1-based string');
 assert.equal(job.scaleFactor,150,'webContents.print scaleFactor is the percent');
 assert.equal(paper.scale,1.5,'printToPDF scale is the fraction');
 assert.equal(job.duplexMode,'simplex','one-sided is sent explicitly');
 assert.equal(job.color,false,'the real print carries colour:false to the driver');
 assert.equal('color' in paper,false,'printToPDF never gets an unsupported color option');
 assert.match(paper.headerTemplate,/تقرير &lt;b&gt;&amp;&quot;&#39;/,'the PDF header carries the escaped title');
 assert.doesNotMatch(paper.headerTemplate,/<b>/,'and no raw markup from the title');
 assert.equal(printOptions(session({duplex:'long'}),false).duplexMode,'longEdge');
 assert.equal(printOptions(session({duplex:'short'}),false).duplexMode,'shortEdge');
 assert.equal(printOptions(session({scale:100}),false).scaleFactor,undefined,'100% sends no scale');
 assert.equal(printOptions(session({}),false).pageRanges,undefined,'all pages sends no range');
 assert.deepEqual(printOptions(session({pageRanges:{from:2,to:5}}),false).pageRanges,[{from:1,to:4}],'legacy range prints');
 assert.equal(pdfOptions(session({pageRanges:{from:2,to:5}}),false).pageRanges,'2-5');
 assert.equal(printOptions(session({paperSize:'A4'}),false).pageSize,'A4');
 assert.equal(pdfOptions(session({paperSize:'A4'}),false).pageSize,'A4');
 // A legacy session whose opts never went through normalizeOptions still maps.
 const legacy=printOptions({...s,opts:{...s.opts,pageRanges:{from:2,to:4}}},false);
 assert.deepEqual(legacy.pageRanges,[{from:1,to:3}],'raw legacy opts still print the right pages');
}

// ---- 2. The real sidebar: print-preview.html + print-preview-preload.js ----
const html=fs.readFileSync(path.join(root,'electron','print-preview.html'),'utf8');
const code=fs.readFileSync(path.join(root,'electron','print-preview-preload.js'),'utf8');
function sidebar(){
 const {window,document}=parseHTML(html),handlers={},sent=[];
 Object.defineProperty(document,'readyState',{value:'complete'});
 // linkedom does not emulate <select>.value / .options; give it the browser's shape.
 for(const select of document.querySelectorAll('select')){
  let value=select.querySelector('option')?.getAttribute('value')||'';
  Object.defineProperty(select,'options',{get:()=>[...select.querySelectorAll('option')]});
  Object.defineProperty(select,'value',{get:()=>value,set:v=>{const s=String(v);value=[...select.querySelectorAll('option')].some(o=>o.getAttribute('value')===s)?s:''}});
 }
 const ipcRenderer={send:(channel,payload)=>sent.push({channel,payload}),on:(channel,fn)=>{handlers[channel]=fn}};
 vm.runInNewContext(code,{require:name=>{assert.equal(name,'electron');return {ipcRenderer}},document,window,console,Event:window.Event});
 const node=id=>{const n=document.getElementById(id);assert.ok(n,'missing #'+id);return n};
 const fire=(id,value,event='change')=>{if(value!==undefined)node(id).value=value;node(id).dispatchEvent(new window.Event(event))};
 const state=(over={})=>handlers['kinan:pp-state']({}, {dir:'rtl',deviceName:'Tank 580',pdfDest:PDF_DEST,saveLabel:'PDF',
  printers:[{name:'Tank 580',label:'Tank'}],caps:{paper:'localized invalid size',sizes:['Unsupported driver form','A4','Letter']},
  paperSizes:PAPER_SIZES,strings:{},pages:6,...over,opts:normalizeOptions(over.opts||{})});
 const prints=()=>sent.filter(m=>m.channel==='kinan:pp-print');
 const sets=()=>sent.filter(m=>m.channel==='kinan:pp-set');
 return {window,document,handlers,sent,node,fire,state,prints,sets};
}
{
 const ui=sidebar();
 assert.equal(ui.sent[0]?.channel,'kinan:pp-ready','the sidebar asks for its state');
 ui.state();
 assert.equal(ui.node('printButton').disabled,false,'Print is enabled with «all»');
 // Choosing «Custom» keeps it selected and opens an empty, enabled field; Print waits for a valid range.
 ui.fire('pagesSelect','range');
 assert.equal(ui.node('pagesSelect').value,'range','custom stays selected even when empty');
 assert.equal(ui.node('pagesFrom').hidden,false,'the range field shows at once');
 assert.equal(ui.node('pagesFrom').disabled,false,'and is enabled before any range exists');
 assert.equal(ui.node('printButton').disabled,true,'an empty custom range must not silently print all pages');
 ui.state(); // a settings reply arriving now must not flip it back to «all»
 assert.equal(ui.node('pagesSelect').value,'range','a state reply keeps an empty custom range selected');
 assert.equal(ui.node('printButton').disabled,true,'and Print still disabled');
 ui.node('printButton').dispatchEvent(new ui.window.Event('click'));
 assert.equal(ui.prints().length,0,'a click on the disabled Print does nothing');
 ui.fire('pagesFrom','1-3,5','input');
 assert.equal(ui.sets().at(-1).payload.pageRanges,'1-3,5','a valid text range reaches the main process as text');
 assert.equal(ui.node('printButton').disabled,false,'a valid range enables Print');
 ui.fire('pagesFrom','3-1','input');
 assert.equal(ui.node('printButton').disabled,true,'a reversed range is invalid');
 ui.fire('pagesFrom','1,,2','input');
 assert.equal(ui.node('printButton').disabled,true,'a malformed range is invalid');
 const setsBefore=ui.sets().length;
 ui.fire('pagesFrom',undefined,'change');
 assert.equal(ui.sets().length,setsBefore,'an invalid range is never sent as «all»');
 ui.node('pagesFrom').dispatchEvent(Object.assign(new ui.window.Event('keydown'),{key:'Enter'}));
 ui.document.dispatchEvent(Object.assign(new ui.window.Event('keydown'),{key:'Enter'}));
 assert.equal(ui.prints().length,0,'Enter never prints an invalid range');
 ui.fire('pagesFrom','2-4','input');
 ui.node('printButton').dispatchEvent(new ui.window.Event('click'));
 assert.equal(ui.prints().length,1,'a valid range prints');
 assert.equal(ui.prints()[0].payload.pageRanges,'2-4','and the print request carries the range itself');
 handlers_status(ui,'ok');
 ui.fire('pagesSelect','all');
 assert.equal(ui.sets().at(-1).payload.pageRanges,null,'«All» clears the range');
 assert.equal(ui.node('printButton').disabled,false);
 assert.equal(ui.node('pagesFrom').hidden,true,'and hides the field');
 ui.node('printButton').dispatchEvent(new ui.window.Event('click'));
 assert.equal(ui.prints().at(-1).payload.pageRanges,null,'«All» prints with no range');
 handlers_status(ui,'ok');
 // A state with a range selects «Custom» and fills the field.
 ui.state({opts:{pageRanges:'1-3,5'}});
 assert.equal(ui.node('pagesSelect').value,'range');
 assert.equal(ui.node('pagesFrom').value,'1-3,5');
 // A busy print is not re-enabled by a late settings reply.
 handlers_status(ui,'busy');
 ui.state({opts:{pageRanges:'1-3,5'}});
 assert.equal(ui.node('printButton').disabled,true,'a late state reply cannot re-enable an active print job');
 handlers_status(ui,'ok');
 assert.equal(ui.node('printButton').disabled,false);
 // Collate only past one copy.
 ui.state({opts:{copies:3}});assert.equal(ui.node('collateWrap').hidden,false,'Collate shows for several copies');
 ui.state({opts:{copies:1}});assert.equal(ui.node('collateWrap').hidden,true,'and hides for one');
 // Paper sizes: only Electron's common names, never a driver form, never a UI-only selection.
 const sizes=[...ui.node('paperSizeSelect').options].map(o=>o.getAttribute('value'));
 assert.equal(sizes[0],'','Default comes first');
 assert.equal(sizes.includes('Unsupported driver form'),false,'a driver form name is never offered');
 for(const size of sizes.slice(1))assert.ok(PAPER_SIZES.includes(size),size+' is a common Electron paper name');
 assert.equal(ui.node('paperSizeSelect').value,'','the driver default is not shown as a size that is never sent');
 ui.state({opts:{paperSize:'Letter'}});
 assert.equal(ui.node('paperSizeSelect').value,'Letter');
 // Printer: every printer control enabled.
 ui.state({opts:{copies:2}});
 for(const id of ['copiesInput','collateInput','duplexInput','duplexSelect','perSheetSelect'])
  assert.equal(ui.node(id).disabled,false,id+' is enabled for a printer');
 // Save as PDF: copies, collate, two-sided and pages per sheet are printer-only; colour (grayscale) stays.
 ui.state({deviceName:PDF_DEST,printers:[],caps:{},opts:{color:false,copies:2}});
 for(const id of ['copiesInput','collateInput','duplexInput','duplexSelect','perSheetSelect'])
  assert.equal(ui.node(id).disabled,true,id+' is disabled for Save as PDF');
 assert.equal(ui.node('colorWrap').hidden,false,'colour stays for PDF (grayscale)');
 assert.equal(ui.node('colorSelect').disabled,false,'and is usable');
 assert.equal(ui.node('colorSelect').value,'bw');
 const pdfSizes=[...ui.node('paperSizeSelect').options].map(o=>o.getAttribute('value')).slice(1);
 assert.ok(pdfSizes.length>0&&pdfSizes.every(size=>PAPER_SIZES.includes(size)),'PDF offers the common sizes');
 // The printer-only hint.
 const hint=ui.node('printerOnlyHint');
 assert.ok(hint.textContent.trim().length>0,'the printer-only hint is painted');
}
function handlers_status(ui,tone){ui.handlers['kinan:pp-status']({}, {tone,message:''})}
// The hint is bilingual, each key once, no Latin letters in the Arabic.
for(const key of ['kxPpPrinterOnlyHint','kxPpRangeInvalid','kxPpRangeHint']){
 const ar=locales.t('ar',key),en=locales.t('en',key);
 assert.ok(ar&&ar!==key&&en&&en!==key&&ar!==en,key+' exists in Arabic and English');
 assert.doesNotMatch(ar,/[A-Za-z]/,key+' has no Latin letters in Arabic');
}
assert.match(locales.t('en','kxPpRangeHint'),/,/,'the range hint shows a list example');
assert.ok(fs.readFileSync(path.join(root,'electron','print-preview.js'),'utf8').includes("'kxPpPrinterOnlyHint'"),'the hint key reaches the sidebar');

// ---- 3. The main process: grayscale, serialised PDF jobs, stale layouts, remembered options, cleanup ----
(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-print-controls-'));
 const listened=new Map(),views=[],loaded=[];
 class Contents{constructor(){this.sent=[];this.handlers={}}setWindowOpenHandler(){}on(n,h){this.handlers[n]=h}isDestroyed(){return false}close(){this.closed=true}
  async loadURL(url){this.url=url;if(url.startsWith('file:'))loaded.push(fs.readFileSync(new URL(url.split('#')[0]),'latin1'))}focus(){}send(c,p){this.sent.push({channel:c,payload:p})}setBackgroundColor(){}}
 class View{constructor(o){this.options=o;this.webContents=new Contents();views.push(this)}setBounds(b){this.bounds=b}setVisible(){}}
 const tick=async(n=10)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r))};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const events=[];let active=0,overlap=false,failNext=false,slow=0,cssKeys=0;
 const listeners=new Map();
 const source={isDestroyed:()=>false,getURL:()=>'https://example.test/doc',
  on(n,h){listeners.set(n,h)},once(n,h){listeners.set(n,h)},removeListener(n,h){if(listeners.get(n)===h)listeners.delete(n)},
  getPrintersAsync:async()=>[{name:'Tank 580',displayName:'Tank'}],
  insertCSS:async(css,options)=>{events.push(['css',css,options]);return 'key'+(++cssKeys)},
  removeInsertedCSS:async key=>{events.push(['remove',key])},
  print:(options,done)=>{events.push(['print',options]);done(true)},
  printToPDF:async options=>{
   events.push(['pdf',options]);
   active+=1;if(active>1)overlap=true;
   const delay=slow;await wait(delay);active-=1;
   if(failNext){failNext=false;throw new Error('expected failure')}
   return Buffer.from('%PDF /Type /Page '+JSON.stringify(options));
  }};
 const prefs={saved:{},read(){return this.saved},write(device,patch){this.saved[device]={...(this.saved[device]||{}),...patch}}};
 const printers={defaultPrinter:async()=>'Tank 580',capabilities:async()=>({online:true,sizes:['Unsupported driver form','A4']}),forget(){},openPreferences:async()=>({ok:true})};
 const preview=createPrintPreview({WebContentsView:View,ipcMain:{on:(k,v)=>listened.set(k,v)},
  app:{getPath:name=>name==='temp'?temp:path.join(temp,'downloads')},fs,path,
  dialog:{showSaveDialog:async()=>({canceled:false,filePath:path.join(temp,'saved')})},
  nativeText:key=>'['+key+']',direction:()=>'ltr',printers,prefs,
  contract:{top(){},remove(){},rect:()=>({x:0,y:0,width:1000,height:600}),canTakeEsc:()=>true}});
 const owner={win:{isDestroyed:()=>false},p:{activeId:1}};
 // The sidebar of the open preview (a printed job closes its preview, owner 2026-12-11 item 6: the test opens another).
 let barAt=0;
 const emit=(channel,payload)=>listened.get(channel)({sender:views[barAt].webContents},payload);
 const statusOf=()=>views[barAt].webContents.sent.filter(m=>m.channel==='kinan:pp-status').pop()?.payload;
 const stateOf=()=>views[barAt].webContents.sent.filter(m=>m.channel==='kinan:pp-state').pop()?.payload;
 try{
  // Grayscale paper: print-media CSS on the source around the layout, removed after it.
  assert.equal(await preview.show(owner,source,{saved:{color:false},title:'<script>x</script>'}),true,'the preview opens');
  assert.deepEqual(events.map(e=>e[0]),['css','pdf','remove'],'grayscale CSS wraps the layout');
  assert.match(events[0][1],/@media\s+print/,'the grayscale CSS is scoped to print media');
  assert.match(events[0][1],/grayscale/,'and is a grayscale filter');
  assert.equal(events[2][1],'key1','the very CSS inserted is removed');
  assert.equal('color' in events[1][1],false,'printToPDF gets no color option');
  assert.ok(listeners.has('did-navigate'),'navigation closes the preview while open');
  // The remembered printer options load with the state: the paper is laid out again with them.
  prefs.saved['Tank 580']={scale:150,paperSize:'A4'};
  events.length=0;
  emit('kinan:pp-ready');
  await tick();await wait(300);await tick();
  const relaid=events.filter(e=>e[0]==='pdf');
  assert.ok(relaid.length>=1,'remembered printer options re-render the paper');
  assert.equal(relaid.at(-1)[1].scale,1.5,'with the remembered scale');
  assert.equal(relaid.at(-1)[1].pageSize,'A4','and paper');
  const st=stateOf();
  assert.ok(Array.isArray(st.paperSizes)&&st.paperSizes.length>0,'the state carries the paper sizes');
  assert.ok(st.paperSizes.every(size=>PAPER_SIZES.includes(size)),'only common Electron names');
  assert.equal(st.paperSizes.includes('Unsupported driver form'),false,'never the driver\'s form names');
  // A failing layout still removes the grayscale CSS.
  events.length=0;failNext=true;
  emit('kinan:pp-set',{color:false,scale:120});
  await wait(300);await tick();
  assert.deepEqual(events.map(e=>e[0]),['css','pdf','remove'],'a failed layout cannot leave the page filtered');
  // Stale results: a slow layout overtaken by a newer one never replaces it; PDF jobs on one source never overlap.
  events.length=0;overlap=false;slow=500;loaded.length=0;
  const paperWc=views[1].webContents;
  emit('kinan:pp-set',{scale:130});
  await wait(250); // the first layout (500ms) is now in flight
  slow=10;
  emit('kinan:pp-set',{scale:140}); // its layout starts (and queues) while the first is still running
  await wait(900);await tick();
  assert.equal(overlap,false,'PDF jobs on one source are serialised');
  const order=events.filter(e=>e[0]==='pdf').map(e=>e[1].scale);
  assert.deepEqual(order,[1.3,1.4],'both layouts ran, in order');
  assert.match(decodeURIComponent(paperWc.url),/-v\d+\.pdf/,'the paper shows a laid-out file');
  const shown=fs.readFileSync(new URL(paperWc.url.split('#')[0]),'latin1');
  assert.match(shown,/"scale":1.4/,'the newest layout is the one on screen');
  assert.equal(loaded.some(text=>/"scale":1.3/.test(text)),false,'the overtaken layout was dropped, never shown');
  slow=0;
  // Save as PDF: grayscale too, wrapped and removed, serialised with the paper.
  events.length=0;
  emit('kinan:pp-set',{deviceName:PDF_DEST,color:false});
  await wait(300);await tick();
  events.length=0;
  emit('kinan:pp-save',{});
  await wait(100);await tick();
  assert.deepEqual(events.map(e=>e[0]),['css','pdf','remove'],'the saved PDF is grayscale and the CSS is removed');
  assert.equal(fs.existsSync(path.join(temp,'saved.pdf')),true,'and is written');
  // An invalid range never prints «all»: the main process refuses it too.
  emit('kinan:pp-set',{deviceName:'Tank 580'});
  await wait(300);await tick();
  events.length=0;
  emit('kinan:pp-print',{pageRanges:'3-1'});
  await tick();
  assert.equal(events.some(e=>e[0]==='print'),false,'an invalid range is not printed');
  assert.equal(statusOf().tone,'error','and the sidebar is told');
  emit('kinan:pp-print',{pageRanges:'1-3,5'});
  await tick();
  const job=events.find(e=>e[0]==='print')?.[1];
  assert.ok(job,'a valid range prints');
  assert.deepEqual(job.pageRanges,[{from:0,to:2},{from:4,to:4}],'with zero-based ranges');
  assert.equal(job.duplexMode,'simplex','and one-sided explicitly');
  assert.equal(job.scaleFactor,140,'and the percent scale');
  // The printer took it: the preview closed, as in Chrome. The rest runs in a new one.
  await tick();
  assert.equal(views[barAt].webContents.closed,true,'a printed job closes the preview');
  assert.equal(await preview.show(owner,source,{saved:{color:true}}),true,'the preview opens again');
  barAt=views.length-2;
  emit('kinan:pp-set',{deviceName:'Tank 580'});await wait(300);await tick();
  // The real print never runs while a grayscale layout has its CSS on the page: a colour job would come out grey.
  events.length=0;slow=400;
  emit('kinan:pp-set',{color:false});
  await wait(250); // the grayscale layout is in flight, its print-media CSS on the source
  emit('kinan:pp-print',{color:true});
  await wait(900);await tick();slow=0;
  const seq=events.map(e=>e[0]),cssAt=seq.indexOf('css'),removedAt=seq.indexOf('remove'),printedAt=seq.indexOf('print');
  assert.ok(cssAt>=0&&removedAt>cssAt&&printedAt>=0,'a grayscale layout and a print both ran: '+seq.join(','));
  assert.ok(printedAt>removedAt,'the colour print waits until the grayscale CSS is removed: '+seq.join(','));
  assert.equal(events[printedAt][1].color,true,'and is a colour job');
  // Closing removes the navigation listeners it added, and leaves no laid-out paper in the temporary folder.
  preview.close();
  await tick();
  assert.deepEqual(fs.readdirSync(temp).filter(name=>/^kinan-print-/.test(name)),[],'no temporary paper is left behind');
  assert.equal(listeners.has('did-navigate'),false,'closing removes the did-navigate listener');
  assert.equal(listeners.has('destroyed'),false,'and the destroyed listener');
  // A source without insertCSS still lays out (grayscale is best effort).
  const bare={...source,insertCSS:undefined,removeInsertedCSS:undefined,on(){},once(){},removeListener(){}};
  views.length=0;
  assert.equal(await preview.show(owner,bare,{saved:{color:false}}),true,'a source without insertCSS still previews');
  preview.close();
 }finally{preview.close();fs.rmSync(temp,{recursive:true,force:true})}
 console.log('PASS print controls: text page ranges (PDF 1-based string, print zero-based array, legacy read, empty/invalid/reversed blocked), percent scaleFactor, explicit simplex, escaped PDF title, grayscale print CSS removed in finally, serialised PDF jobs, stale layouts dropped, remembered options re-render, Collate past one copy, printer-only controls disabled for PDF, common paper names only, listeners cleaned up, bilingual printer-only hint.');
})().catch(error=>{console.error(error);process.exit(1)});
