'use strict';
// Audit item B-SH7 (2026-12-18): what the PDF editor writes to the console when a save or a file tool fails
// never carries the document's name, a path on the device, or what the document holds.
// The failure is a real one: the editor's own writer (ui/pdf-editor/pdf-compose.js with the vendored pdf-lib) refuses
// a form value, and pdf-lib's message names the field and lists its choices (the document's content). The failing
// functions are taken from ui/pdf-editor/pdf-editor.js as they are and run in a small stubbed page; every console
// call they make is captured and searched for the fake name, path and content. Their toasts must stay the same.
// Pure Node, no Electron.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const PDFLib=require(path.join(root,'vendor/pdf/pdf-lib.min.js'));
const fontkit=require(path.join(root,'vendor/pdf/fontkit.umd.min.js'));
const bidi=require(path.join(root,'vendor/pdf/bidi.min.js'))();
const {createComposer}=require(path.join(root,'ui/pdf-editor/pdf-compose.js'));
const source=fs.readFileSync(path.join(root,'ui/pdf-editor/pdf-editor.js'),'utf8').replace(/\r\n/g,'\n');

const NAME='سري-عقد.pdf',FOLDER='/home/user/private',FILE='/home/user/private/secret.pdf';
const FIELD='سري-عقد',CHOICE='تشخيص-خاص-بالمريض',TYPED='رقم-الهوية-1099';
const SECRETS=[NAME,FOLDER,FILE,FIELD,CHOICE,TYPED,'secret.pdf','سري'];

// A top-level function of the editor, exactly as written there (up to its closing brace at the start of a line).
function fnSource(name){
 const at=source.search(new RegExp('^(async )?function '+name+'\\(','m'));
 if(at<0)return '';
 const end=source.indexOf('\n}',at);assert.ok(end>at,name+' ends');
 return source.slice(at,end+2);
}
const FUNCTIONS=['writeSave','mergePdf','splitPdf','compressPdf','redactedCopy','currentPagePicture','switchToPicture'];
// The editor's diagnostic helper, when it has one (any top-level function the failing functions call by a name
// that is not stubbed below is taken from the editor too).
const HELPERS=['logFailure'];

let passed=0;const failures=[];
async function check(name,fn){try{await fn();passed++;console.log('  ok   '+name)}catch(error){failures.push(name+': '+error.message);console.log('  FAIL '+name+': '+error.message)}}

// Everything a console argument can show: its text, message, stack, name, code and own properties.
function shown(arg){
 if(arg==null)return String(arg);
 if(typeof arg!=='object')return String(arg);
 const parts=[String(arg),arg.message,arg.stack,arg.name,arg.code,arg.cause&&shown(arg.cause)];
 try{parts.push(JSON.stringify(arg,Object.getOwnPropertyNames(arg)))}catch{}
 try{parts.push(require('node:util').inspect(arg,{depth:4,showHidden:true}))}catch{}
 return parts.filter(x=>x!=null).join('\n');
}

async function realFormError(){
 const doc=await PDFLib.PDFDocument.create();const page=doc.addPage([400,400]);const form=doc.getForm();
 const rg=form.createRadioGroup(FIELD);rg.addOptionToPage(CHOICE,page,{x:10,y:10});rg.addOptionToPage('B',page,{x:60,y:10});
 const tf=form.createTextField(FIELD+'-id');tf.setMaxLength(3);tf.addToPage(page,{x:10,y:100});
 doc.setTitle(NAME);
 const bytes=await doc.save();
 const c=createComposer({PDFLib,fontkit,bidi});
 const errors=[];
 // a radio value the field does not list (pdf.js and pdf-lib name a choice differently): the message lists the choices
 for(const fields of [{[FIELD]:TYPED},{[FIELD+'-id']:TYPED}]){
  try{await c.build(bytes,{fields},{loadFont:async()=>null,fallbacks:[],flatten:true})}catch(error){errors.push(error)}
 }
 return {bytes,errors};
}

function harness({buildError,ipcError}){
 const logs=[],toasts=[];
 const record=method=>(...args)=>logs.push({method,text:args.map(shown).join(' ')});
 const fakeConsole={error:record('error'),warn:record('warn'),log:record('log'),info:record('info'),debug:record('debug'),trace:record('trace')};
 const reject=()=>Promise.reject(ipcError);
 const S={busy:false,saving:false,locked:false,readOnly:false,editing:null,pdf:{},bytes:new Uint8Array(2000),name:NAME,current:0,
  pages:[{src:0,w:400,h:400,rot:0,items:[{type:'whiteout',x:1,y:1,w:5,h:5}]},{src:1,w:400,h:400,rot:0,items:[]}],pendingSave:null};
 const api={
  saveTo:reject,saveImage:reject,print:reject,openBytes:reject,imageEditor:reject,fileExists:async()=>false,
  pickFiles:async()=>({ok:true,files:[{name:NAME,path:FILE,bytes:new Uint8Array([37,80,68,70])}]}),
  saveTarget:async()=>({folder:FOLDER,name:NAME}),
 };
 const ctx={
  console:fakeConsole,S,api,Uint8Array,Promise,Error,TypeError,Math,Number,String,Array,Object,Set,Map,JSON,
  lastDirty:null,
  toast:text=>toasts.push(text),
  t:(key,vars)=>'«'+key+'»'+(vars?JSON.stringify(vars):''),
  setBusy:()=>{},commitText:()=>{},changed:()=>{},snapshot:()=>'k',render:()=>{},
  build:async()=>{throw buildError},
  targetPages:()=>[0],
  reopen:async()=>{},saveDialog:async()=>({ok:false}),
  loadComposer:async()=>({}),
  stemOf:n=>String(n||'').replace(/\.pdf$/i,''),fmtBytes:n=>String(n),
  copyDialog:async()=>({folder:FOLDER,name:NAME}),
  savePdfCopy:async()=>{throw ipcError},
  scanDecoders:{},pdfjs:{getDocument:()=>({promise:Promise.reject(buildError)})},
  setTimeout:()=>0,
 };
 ctx.window={PDFLib:{PDFDocument:{load:async()=>{throw buildError},create:async()=>{throw buildError}}}};
 ctx.document={createElement:()=>{throw buildError}};
 vm.createContext(ctx);
 const helpers=HELPERS.map(fnSource).filter(Boolean);
 vm.runInContext(helpers.join('\n')+'\n'+FUNCTIONS.map(n=>{const s=fnSource(n);assert.ok(s,'pdf-editor.js has '+n);return s}).join('\n'),ctx,{filename:'pdf-editor.js (functions)'});
 return {ctx,logs,toasts};
}

function assertClean(logs,label){
 assert.ok(logs.length>0,label+': the failure is still written to the console (diagnostic kept)');
 for(const l of logs)for(const s of SECRETS)assert.ok(!l.text.includes(s),label+': console.'+l.method+' shows «'+s+'»: '+l.text.slice(0,240).replace(/\s+/g,' '));
}

(async()=>{
 console.log('PDF editor failure logs (B-SH7): nothing of the document in the console');
 const {errors}=await realFormError();
 await check('the writer\'s own refusals carry the document (so the test is real)',()=>{
  assert.equal(errors.length,2,'both form values are refused by pdf-lib');
  assert.ok(errors[0].message.includes(CHOICE)&&errors[0].message.includes(TYPED),'radio refusal lists the choices and the value: '+errors[0].message);
  assert.ok(errors[1].message.includes(FIELD),'text refusal names the field: '+errors[1].message);
 });
 // An IPC rejection as Electron shapes it when main throws: the channel, then main's message (a path).
 const ipcError=new Error("Error invoking remote method 'kinan:pdf-save-to': Error: EACCES: permission denied, open '"+FILE+"'");
 Object.assign(ipcError,{code:'EACCES',path:FILE});
 // A thrown Error built with the name (a future change must not log it either).
 const named=new Error('could not write '+NAME+' to '+FOLDER);
 const cases=[['radio refusal',errors[0]],['text refusal',errors[1]],['error with name and path',named]];
 const runs=[
  ['writeSave (Save / Ctrl+S)',c=>c.writeSave({kind:'final',folder:FOLDER,name:NAME}),['«pdfSaveFailed»']],
  ['mergePdf (Merge)',c=>c.mergePdf(),['«pdfToolsWorking»','«pdfToolsFailed»']],
  ['splitPdf (Split)',c=>c.splitPdf(),['«pdfToolsWorking»','«pdfToolsFailed»']],
  ['compressPdf (Compress)',c=>c.compressPdf(),['«pdfToolsWorking»','«pdfToolsFailed»']],
  ['redactedCopy (Redacted copy)',c=>c.redactedCopy(),['«pdfToolsWorking»','«pdfToolsFailed»']],
  ['switchToPicture (PDF → picture)',c=>c.switchToPicture(),['«pdfToolsFailed»']],
 ];
 for(const [label,run,toasts] of runs)for(const [kind,error] of cases){
  await check(label+' · '+kind,async()=>{
   const h=harness({buildError:error,ipcError});
   await run(h.ctx);
   assertClean(h.logs,label);
   assert.deepEqual(h.toasts,toasts,label+': the person sees the same message');
  });
 }
 // The IPC side of the same paths: the build succeeds and main's answer rejects with a path.
 await check('splitPdf · saveTo rejects with a path',async()=>{
  const h=harness({buildError:null,ipcError});h.ctx.build=async()=>new Uint8Array(4);
  await h.ctx.splitPdf();assertClean(h.logs,'splitPdf');assert.deepEqual(h.toasts,['«pdfToolsWorking»','«pdfToolsFailed»']);
 });
 await check('writeSave · saveTo rejects with a path',async()=>{
  const h=harness({buildError:null,ipcError});h.ctx.build=async()=>new Uint8Array(4);
  await h.ctx.writeSave({kind:'final',folder:FOLDER,name:NAME});assertClean(h.logs,'writeSave');assert.deepEqual(h.toasts,['«pdfSaveFailed»']);
 });
 // «no font» keeps its own message (behaviour unchanged), and the fixed code may be named.
 await check('writeSave · no-font keeps «pdfNoFont»',async()=>{
  const h=harness({buildError:new Error('no-font'),ipcError});
  await h.ctx.writeSave({kind:'final',folder:FOLDER,name:NAME});assertClean(h.logs,'writeSave');assert.deepEqual(h.toasts,['«pdfNoFont»']);
 });
 // Statically: none of these functions hands an error object to the console.
 await check('no console call in these functions passes the error itself',()=>{
  for(const n of FUNCTIONS){const s=fnSource(n);assert.ok(!/console\.\w+\([^)]*\berror\b/.test(s),n+' passes the error to the console')}
 });
 console.log('\n'+passed+' passed, '+failures.length+' failed');
 if(failures.length){for(const f of failures)console.log('  - '+f);process.exit(1)}
})().catch(error=>{console.error(error);process.exit(1)});
