'use strict';
// The preview's sidebar (print-preview.html), laid out as Chrome's: «Print» and the sheet count on top; Destination
// (the printers with Windows' default first pick, and «Save as PDF»), Pages, Copies (with Collate past one copy),
// Layout and Colour; «More settings» folds paper size, pages per sheet, margins, scale, two-sided, headers/footers and
// background graphics; the Windows print dialog (by request only) is the last link; Print and Cancel sit at the
// bottom. Every change is one kinan:pp-set message; colour is local, other changes get the full state, so this file only
// paints what it is told and never guesses.
const {ipcRenderer}=require('electron');
const PDF='__kinan-pdf__';
const state={deviceName:'',opts:null,busy:false,printers:[],pdfDest:'',strings:{},expanded:false,pages:0,dir:'rtl',rangeMode:false};
// Electron's common paper names (print-preview.js PAPER_SIZES); the state normally brings the list itself.
const PAPER_SIZES=['A3','A4','A5','Letter','Legal','Tabloid'];
const IDS=['title','sheetCount','statusText','destinationRow','destinationLabel','printerSelect','printerStatus',
 'preferencesButton','pagesWrap','pagesLabel','pagesSelect','pagesAll','pagesRange','pagesFrom','copiesField','copiesLabel',
 'copiesInput','collateWrap','collateInput','collateLabel','layoutRow','layoutLabel','layoutSelect','portraitButton',
 'landscapeButton','colorWrap','colorModeLabel','colorSelect','colorOn','colorOff','moreButton','moreLabel','advBody',
 'paperLabel','paperSizeSelect','perSheetLabel','perSheetSelect','marginsLabel','marginsSelect','marginsDefault',
 'marginsNone','marginsMinimum','scaleRow','scaleLabel','scaleSelect','scaleDefault','scaleCustom','scaleInput','duplexRow',
 'duplexLabel','duplexInput','duplexPrintLabel','duplexSelect','duplexLong','duplexShort','optionsLabel','headersLabel',
 'headersInput','backgroundsLabel','backgroundsInput','nativeButton','printButton','printLabel','closeButton','pagesHint',
 'printerOnlyHint'];
const ui={};
function pickUi(){for(const id of IDS)ui[id]=document.getElementById(id);return ui}
function send(channel,payload){try{ipcRenderer.send(channel,payload||{})}catch{}}
function showStatus(tone,message){
 const node=ui.statusText;if(!node)return;
 node.textContent=message||'';
 if(tone)node.dataset.tone=tone;else delete node.dataset.tone;
}
function tr(key,fallback){return state.strings[key]||fallback}
function clampCopies(value){
 const number=Math.round(Number(value));
 return Number.isFinite(number)?Math.min(99,Math.max(1,number)):1;
}
const isPdf=()=>state.deviceName===PDF;
// Arabic counts as Chrome's Arabic does: one, two, three to ten, eleven and up.
function counted(n,one,two,few,many){
 const key=n===1?one:n===2?two:n%100>=3&&n%100<=10?few:many;
 return tr(key,'{n}').replace('{n}',String(n)).replace('{العدد}',String(n));
}
// Chrome's header: «N sheets of paper» for a printer (pages per sheet, two-sided and copies counted), «N pages» for PDF.
function paintSheets(){
 const node=ui.sheetCount;if(!node)return;
 const pages=Math.max(0,Math.round(state.pages||0));
 if(!pages){node.textContent=tr('kxPpLoading','');return}
 if(isPdf()){node.textContent=counted(pages,'kxPpPageOne','kxPpPageTwo','kxPpPageFew','kxPpPageMany');return}
 const o=state.opts||{};
 let sheets=Math.ceil(pages/Math.max(1,o.pagesPerSheet||1));
 if(o.duplex&&o.duplex!=='none')sheets=Math.ceil(sheets/2);
 sheets*=clampCopies(o.copies);
 node.textContent=counted(sheets,'kxPpSheetOne','kxPpSheetTwo','kxPpSheetFew','kxPpSheetMany');
}
function paintStrings(){
 document.documentElement.dir=state.dir;
 document.documentElement.lang=state.dir==='ltr'?'en':'ar';
 const put=(id,key,fallback)=>{if(ui[id])ui[id].textContent=tr(key,fallback)};
 put('title','kxPrint','طباعة');
 put('destinationLabel','kxPpDestination','الوجهة');
 put('preferencesButton','kxPpPreferences','تفضيلات الطابعة');
 put('pagesLabel','kxPpPages','الصفحات');
 put('pagesAll','kxPpPagesAll','الكل');
 put('pagesRange','kxPpCustom','مخصّص');
 put('copiesLabel','kxPpCopies','النسخ');
 put('collateLabel','kxPpCollate','ترتيب النسخ');
 put('layoutLabel','kxPpLayout','التخطيط');
 put('portraitButton','kxPpPortrait','عمودي');
 put('landscapeButton','kxPpLandscape','أفقي');
 put('colorModeLabel','kxPpColorMode','اللون');
 put('colorOn','kxPpColorOn','ملوّن');
 put('colorOff','kxPpBlackWhite','أبيض وأسود');
 put('moreLabel','kxPpMoreSettings','المزيد من الإعدادات');
 put('paperLabel','kxPpPaper','حجم الورق');
 put('perSheetLabel','kxPpPerSheet','صفحات لكل ورقة');
 put('marginsLabel','kxPpMargins','الهوامش');
 put('marginsDefault','kxPpDefault','افتراضي');
 put('marginsNone','kxPpNone','بدون');
 put('marginsMinimum','kxPpMinimum','الحد الأدنى');
 put('scaleLabel','kxPpScale','المقياس');
 put('scaleDefault','kxPpDefault','افتراضي');
 put('scaleCustom','kxPpCustom','مخصّص');
 put('duplexLabel','kxPpTwoSided','على الوجهين');
 put('duplexPrintLabel','kxPpTwoSidedPrint','الطباعة على الوجهين');
 put('duplexLong','kxPpTwoSidedLong','القلب على الحافة الطويلة');
 put('duplexShort','kxPpTwoSidedShort','القلب على الحافة القصيرة');
 put('optionsLabel','kxPpOptions','خيارات');
 put('headersLabel','kxPpHeaders','الرؤوس والتذييلات');
 put('backgroundsLabel','kxPpBackgrounds','رسومات الخلفية');
 put('nativeButton','kxPpNativeDialog','الطباعة باستخدام مربع حوار ويندوز');
 put('closeButton','kxPpCancel','إلغاء');
 put('printerOnlyHint','kxPpPrinterOnlyHint','الطباعة على الوجهين وعدد الصفحات لكل ورقة يُطبَّقان عند الطباعة الفعلية فقط، لا في المعاينة ولا في الملف المحفوظ.');
 put('pagesHint','kxPpRangeInvalid','نطاق الصفحات غير صالح؛ اكتب أرقامًا مثل 1-3,5');
 if(ui.printerSelect)ui.printerSelect.setAttribute('aria-label',tr('kxPpDestination','الوجهة'));
 if(ui.copiesInput)ui.copiesInput.setAttribute('aria-label',tr('kxPpCopies','النسخ'));
 if(ui.pagesFrom)ui.pagesFrom.placeholder=tr('kxPpRangeHint','1-3,5');
}
function paintPrinter(payload){
 state.printers=Array.isArray(payload.printers)?payload.printers:[];
 state.pdfDest=payload.pdfDest||PDF;
 const select=ui.printerSelect;if(!select)return;
 while(select.firstChild)select.removeChild(select.firstChild);
 const add=(value,label)=>{const option=document.createElement('option');option.value=value;option.textContent=label;select.appendChild(option);return option};
 // The printers are still being asked (print-preview.js quickState): the row waits, shimmering, and Print waits.
 document.documentElement.classList.toggle('pp-printers-loading',payload.loading===true);
 if(payload.loading===true){add('','…');select.disabled=true;if(ui.printerStatus)ui.printerStatus.hidden=true;if(ui.preferencesButton)ui.preferencesButton.hidden=true;return}
 // Chrome lists the printers first and «Save as PDF» after them.
 for(const printer of state.printers)add(printer.name,printer.label||printer.name);
 add(state.pdfDest,payload.saveLabel||tr('kxPpSavePdfDest','حفظ بتنسيق PDF'));
 select.disabled=false;
 if(isPdf())select.value=state.pdfDest;
 else if(state.deviceName&&state.printers.some(printer=>printer.name===state.deviceName))select.value=state.deviceName;
 if(ui.printerStatus){
  ui.printerStatus.hidden=payload.offline!==true||isPdf();
  ui.printerStatus.textContent=tr('kxPpOffline','غير متصلة');
 }
 if(ui.preferencesButton)ui.preferencesButton.hidden=isPdf()||!state.deviceName;
}
function paintOptions(){
 const o=state.opts||{};
 const pdf=isPdf();
 if(ui.copiesInput&&document.activeElement!==ui.copiesInput)ui.copiesInput.value=String(clampCopies(o.copies));
 if(ui.collateWrap)ui.collateWrap.hidden=clampCopies(o.copies)<2;
 if(ui.collateInput)ui.collateInput.checked=o.collate!==false;
 // «Custom» is a mode of its own: chosen, it stays chosen with an empty field until «All» is picked again.
 const ranges=rangeText(o.pageRanges);
 if(ranges)state.rangeMode=true;
 if(ui.pagesSelect)ui.pagesSelect.value=state.rangeMode?'range':'all';
 if(ui.pagesFrom){
  ui.pagesFrom.hidden=!state.rangeMode;
  ui.pagesFrom.disabled=false;
  // Never over what is being typed, nor over a range the person is still fixing.
  const typed=ui.pagesFrom.value||'';
  if(ranges&&document.activeElement!==ui.pagesFrom&&(!typed.trim()||parseRanges(typed)))ui.pagesFrom.value=ranges;
 }
 if(ui.layoutSelect)ui.layoutSelect.value=o.landscape?'landscape':'portrait';
 if(ui.colorSelect)ui.colorSelect.value=o.color===false?'bw':'color';
 if(ui.perSheetSelect)ui.perSheetSelect.value=String(o.pagesPerSheet||1);
 if(ui.marginsSelect)ui.marginsSelect.value=o.margins||'default';
 const scale=o.scale||100;
 if(ui.scaleSelect&&document.activeElement!==ui.scaleSelect&&!ui.scaleSelect.dataset.custom)ui.scaleSelect.value=scale===100?'default':'custom';
 if(ui.scaleInput){ui.scaleInput.hidden=ui.scaleSelect?.value!=='custom';if(document.activeElement!==ui.scaleInput)ui.scaleInput.value=String(scale)}
 const duplex=o.duplex&&o.duplex!=='none';
 if(ui.duplexInput)ui.duplexInput.checked=duplex;
 if(ui.duplexSelect){ui.duplexSelect.hidden=!duplex;ui.duplexSelect.value=o.duplex==='short'?'short':'long'}
 if(ui.headersInput)ui.headersInput.checked=o.headers===true;
 if(ui.backgroundsInput)ui.backgroundsInput.checked=o.backgrounds!==false;
 // Save as PDF: copies, collate, two-sided and pages per sheet belong to a printer, so they are disabled (not hidden,
 // the hint under them says why); colour stays, since the PDF can be black and white. The button says «Save».
 for(const id of ['copiesInput','collateInput','duplexInput','duplexSelect','perSheetSelect'])if(ui[id])ui[id].disabled=pdf;
 if(ui.copiesField)ui.copiesField.hidden=false;
 if(ui.colorWrap)ui.colorWrap.hidden=false;
 if(ui.duplexRow)ui.duplexRow.hidden=false;
 if(ui.printLabel)ui.printLabel.textContent=pdf?tr('kxPpSaveButton','حفظ'):tr('kxPrint','طباعة');
 paintSheets();
 paintPrintButton();
}
function paintPaperSizes(payload){
 const select=ui.paperSizeSelect;if(!select)return;
 const current=state.opts?.paperSize||'';
 while(select.firstChild)select.removeChild(select.firstChild);
 const blank=document.createElement('option');blank.value='';blank.textContent=tr('kxPpDefault','افتراضي');
 select.appendChild(blank);
 // Only Electron's common names, which both the job and the paper accept; the driver's own form names never appear,
 // and its default is shown as «Default», not as a size that would never be sent.
 const offered=Array.isArray(payload.paperSizes)?payload.paperSizes:PAPER_SIZES;
 const list=offered.filter(size=>PAPER_SIZES.includes(size));
 for(const size of (list.length?list:PAPER_SIZES)){const option=document.createElement('option');option.value=size;option.textContent=size;select.appendChild(option)}
 select.value=[...select.options].some(option=>option.value===current)?current:'';
}
// Its own window (print-preview.js PREVIEW_SIZE): the title area shows the page's title and a × named «إغلاق»/«Close»
// (kxPpClose) that closes the preview, like Esc.
function paintWindowTitle(payload){
 document.documentElement.classList.toggle('pp-windowed',payload.windowed===true);
 const title=document.getElementById('ppWinTitle'),close=document.getElementById('ppWinClose');
 if(title)title.textContent=payload.title||tr('kxPrint','طباعة');
 if(close){const name=tr('kxPpClose','إغلاق');close.title=name;close.setAttribute('aria-label',name);
  if(!close.dataset.wired){close.dataset.wired='1';close.addEventListener('click',()=>send('kinan:pp-close'))}}
}
// KINAN's theme (print-preview.js themeLook): the sidebar's colours from the theme as it is now, light or dark with KINAN.
const COLOUR=/^[\w\s#(),.%\/-]{1,120}$/;
function applyLook(look){
 if(!look||typeof look!=='object')return;
 const root=document.documentElement,ok=v=>typeof v==='string'&&COLOUR.test(v);
 if(!['surface','text','accent'].every(k=>ok(look[k])))return;
 const mix=(a,p,b)=>'color-mix(in oklch,'+a+' '+p+'%,'+b+')';
 const accentInk=ok(look.accentText)?look.accentText:look.accent,line=ok(look.border)?look.border:mix(look.text,14,look.surface);
 const set={'--bg':look.surface,'--text':look.text,'--label':look.text,'--muted':ok(look.muted)?look.muted:mix(look.text,60,look.surface),
  '--line':line,'--field':look.surface,'--field-line':line,'--field-hover':mix(look.text,6,look.surface),
  '--accent':look.accent,'--accent-hover':mix(look.accent,86,look.text),'--accent-text':ok(look.onAccent)?look.onAccent:look.surface,
  '--link':accentInk,'--cancel-text':accentInk,'--cancel-hover':ok(look.accentSoft)?look.accentSoft:mix(look.accent,10,'transparent'),
  '--focus':mix(look.accent,40,'transparent')};
 for(const [k,v] of Object.entries(set))root.style.setProperty(k,v);
 root.style.colorScheme=look.dark?'dark':'light';
 root.classList.toggle('pp-kinan-dark',!!look.dark);
}
function apply(payload){
 if(!payload)return;
 if(Number.isFinite(payload.rk))document.documentElement.style.setProperty('--r-k',String(payload.rk));
 applyLook(payload.look);
 state.deviceName=payload.deviceName||'';
 state.strings=payload.strings||{};
 state.opts=payload.opts||state.opts;
 state.dir=payload.dir==='ltr'?'ltr':'rtl';
 if(Number.isFinite(payload.pages)&&payload.pages>0)state.pages=payload.pages;
 if(payload.paperReady===true)paperReady();
 document.title=payload.title||'';
 paintStrings();
 paintWindowTitle(payload);
 paintPrinter(payload);
 paintPaperSizes(payload);
 paintOptions();
}
// Print waits for a printer (or Save as PDF), for the job in flight, and for a valid range when «Custom» is chosen:
// an empty, malformed or reversed range disables it instead of printing every page.
function rangeOk(){return !state.rangeMode||!!parseRanges(ui.pagesFrom?.value)}
function paintPrintButton(){
 const ok=rangeOk();
 if(ui.printButton)ui.printButton.disabled=state.busy||(!state.deviceName&&!isPdf())||!ok;
 const typed=String(ui.pagesFrom?.value||'').trim();
 const invalid=state.rangeMode&&!!typed&&!ok;
 if(ui.pagesFrom){if(invalid)ui.pagesFrom.setAttribute('aria-invalid','true');else ui.pagesFrom.removeAttribute('aria-invalid')}
 if(ui.pagesHint)ui.pagesHint.hidden=!invalid;
}
function setBusy(busy){
 state.busy=busy;
 paintPrintButton();
}
function setExpanded(expanded){
 state.expanded=expanded;
 if(ui.advBody)ui.advBody.hidden=!expanded;
 if(ui.moreButton)ui.moreButton.setAttribute('aria-expanded',String(expanded));
}
function patch(extra){send('kinan:pp-set',{...(extra||{})})}
function local(extra){state.opts={...state.opts,...extra};paintOptions()}
// The same rules as print-preview.js parseRanges (this sandboxed page cannot require it): «1-3,5», 1-based, Arabic-Indic
// digits and the Arabic comma read; empty, zero, reversed or malformed is null.
function parseRanges(text){
 if(typeof text!=='string')return null;
 const clean=text.replace(/[\u0660-\u0669]/g,d=>String(d.charCodeAt(0)-0x660)).replace(/[\u06F0-\u06F9]/g,d=>String(d.charCodeAt(0)-0x6F0))
  .replace(/[\u060C]/g,',').replace(/[\u2013\u2014]/g,'-').trim();
 if(!clean)return null;
 const ranges=[];
 for(const part of clean.split(',')){
  const m=/^\s*(\d{1,6})\s*(?:-\s*(\d{1,6})\s*)?$/.exec(part);
  if(!m)return null;
  const from=Number(m[1]),to=m[2]===undefined?from:Number(m[2]);
  if(from<1||to<from||to>100000)return null;
  ranges.push({from,to});
 }
 return ranges.length?ranges:null;
}
// The range as canonical text; a legacy {from,to} from an older state is read too.
function rangeText(value){
 if(!value)return '';
 const ranges=typeof value==='string'?parseRanges(value):(Number.isFinite(+value.from)?[{from:+value.from,to:Math.max(+value.from,+value.to||+value.from)}]:null);
 return ranges?ranges.map(r=>r.from===r.to?String(r.from):r.from+'-'+r.to).join(','):'';
}
function typedRange(){return rangeText(ui.pagesFrom?.value||'')}
function wire(){
 const select=ui.printerSelect;
 if(select)select.addEventListener('change',()=>{
  state.deviceName=select.value===state.pdfDest?PDF:select.value;
  paintOptions();
  patch({deviceName:state.deviceName,paperSize:'',duplex:'none'});
 });
 if(ui.copiesInput){
  ui.copiesInput.addEventListener('change',()=>{const copies=clampCopies(ui.copiesInput.value);ui.copiesInput.value=String(copies);local({copies});patch({copies})});
  ui.copiesInput.addEventListener('input',()=>{if(ui.copiesInput.value.length>2)ui.copiesInput.value=String(clampCopies(ui.copiesInput.value))});
 }
 if(ui.collateInput)ui.collateInput.addEventListener('change',()=>{local({collate:ui.collateInput.checked});patch({collate:ui.collateInput.checked})});
 if(ui.pagesSelect)ui.pagesSelect.addEventListener('change',()=>{
  if(ui.pagesSelect.value==='all'){state.rangeMode=false;local({pageRanges:null});patch({pageRanges:null});return}
  state.rangeMode=true;
  if(ui.pagesFrom){ui.pagesFrom.hidden=false;ui.pagesFrom.disabled=false;ui.pagesFrom.focus?.()}
  const range=typedRange();
  if(range){local({pageRanges:range});patch({pageRanges:range})}
  else paintOptions(); // custom with an empty field: chosen, and Print waits
 });
 // Each valid range is sent as typed (canonical text); an invalid one is never sent, so it can never mean «all».
 const rangeTyped=()=>{
  if(!state.rangeMode)return;
  const range=typedRange();
  if(range&&range!==rangeText(state.opts?.pageRanges)){state.opts={...state.opts,pageRanges:range};patch({pageRanges:range})}
  paintPrintButton();
 };
 if(ui.pagesFrom){ui.pagesFrom.addEventListener('input',rangeTyped);ui.pagesFrom.addEventListener('change',rangeTyped)}
 if(ui.layoutSelect)ui.layoutSelect.addEventListener('change',()=>{const landscape=ui.layoutSelect.value==='landscape';local({landscape});patch({landscape})});
 if(ui.colorSelect)ui.colorSelect.addEventListener('change',()=>{const color=ui.colorSelect.value!=='bw';local({color});patch({color})});
 if(ui.moreButton)ui.moreButton.addEventListener('click',()=>setExpanded(!state.expanded));
 if(ui.paperSizeSelect)ui.paperSizeSelect.addEventListener('change',()=>patch({paperSize:ui.paperSizeSelect.value}));
 if(ui.perSheetSelect)ui.perSheetSelect.addEventListener('change',()=>{const pagesPerSheet=+ui.perSheetSelect.value;local({pagesPerSheet});patch({pagesPerSheet})});
 if(ui.marginsSelect)ui.marginsSelect.addEventListener('change',()=>patch({margins:ui.marginsSelect.value}));
 if(ui.scaleSelect)ui.scaleSelect.addEventListener('change',()=>{
  if(ui.scaleSelect.value==='default'){delete ui.scaleSelect.dataset.custom;local({scale:100});patch({scale:100});return}
  ui.scaleSelect.dataset.custom='1';
  if(ui.scaleInput){ui.scaleInput.hidden=false;ui.scaleInput.focus();ui.scaleInput.select?.()}
 });
 if(ui.scaleInput)ui.scaleInput.addEventListener('change',()=>{
  const n=Math.round(Number(ui.scaleInput.value));
  const scale=Number.isFinite(n)?Math.min(200,Math.max(10,n)):100;
  ui.scaleInput.value=String(scale);local({scale});patch({scale});
 });
 const duplex=()=>ui.duplexInput?.checked?(ui.duplexSelect?.value==='short'?'short':'long'):'none';
 if(ui.duplexInput)ui.duplexInput.addEventListener('change',()=>{const value=duplex();local({duplex:value});patch({duplex:value})});
 if(ui.duplexSelect)ui.duplexSelect.addEventListener('change',()=>{const value=duplex();local({duplex:value});patch({duplex:value})});
 if(ui.headersInput)ui.headersInput.addEventListener('change',()=>patch({headers:ui.headersInput.checked}));
 if(ui.backgroundsInput)ui.backgroundsInput.addEventListener('change',()=>patch({backgrounds:ui.backgroundsInput.checked}));
 if(ui.preferencesButton)ui.preferencesButton.addEventListener('click',()=>send('kinan:pp-advanced',{deviceName:state.deviceName}));
 if(ui.nativeButton)ui.nativeButton.addEventListener('click',()=>send('kinan:pp-native'));
 if(ui.printButton)ui.printButton.addEventListener('click',()=>{
  if(state.busy||ui.printButton.disabled||!rangeOk())return;
  setBusy(true);
  send('kinan:pp-print',{deviceName:state.deviceName,copies:state.opts?.copies,landscape:state.opts?.landscape,color:ui.colorSelect?ui.colorSelect.value!=='bw':state.opts?.color,
   pageRanges:state.rangeMode?typedRange():null});
 });
 if(ui.closeButton)ui.closeButton.addEventListener('click',()=>send('kinan:pp-close'));
 // Enter prints from anywhere in the sidebar but a list or a button, as in Chrome.
 document.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||event.defaultPrevented)return;
  const tag=event.target?.tagName;
  if(tag==='SELECT'||tag==='BUTTON')return;
  if(event.target===ui.pagesFrom||event.target===ui.scaleInput||event.target===ui.copiesInput)event.target.dispatchEvent(new Event('change'));
  event.preventDefault();
  ui.printButton?.click();
 });
}
// The paper is in (print-preview.js shows its view over this page): the loading sheet under it goes.
function paperReady(){document.documentElement.classList.add('pp-paper-ready')}
// The layout and the reading direction come with the address (print-preview.js show), so the very first frame is
// the window's own layout, right to left or left to right, with the loading sheet where the paper goes.
function earlyLayout(){
 let query;try{query=new URLSearchParams(location.search)}catch{return}
 const root=document.documentElement;if(!root)return;
 if(query.get('layout')==='window')root.classList.add('pp-windowed');
 const dir=query.get('dir');if(dir==='ltr'||dir==='rtl'){root.dir=dir;root.lang=dir==='ltr'?'en':'ar';state.dir=dir}
}
function ready(){
 earlyLayout();
 pickUi();
 if(!ui.printButton)return;
 wire();
 // A settings reply repaints but never ends a job in flight: only a status does (pp-status).
 ipcRenderer.on('kinan:pp-state',(event,payload)=>{apply(payload);paintPrintButton()});
 ipcRenderer.on('kinan:pp-pages',(event,payload)=>{state.pages=Math.max(0,Number(payload?.pages)||0);paintSheets();if(state.pages>0)paperReady()});
 ipcRenderer.on('kinan:pp-status',(event,payload)=>{
  if(!payload)return;
  setBusy(payload.tone==='busy');
  showStatus(payload.tone||'',payload.message||'');
 });
 send('kinan:pp-ready');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready);
else ready();
