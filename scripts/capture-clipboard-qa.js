'use strict';
// Screenshot clipboard decisions (screenshot-pro, phase 1), with Node only:
//  - the three «after capture» modes, including an old profile that has no captureAfter at all;
//  - a page split into several files and a picture past the clipboard limit are saved and say why;
//  - 'copy' mode falls back to saving when the clipboard write fails, so a capture is never lost;
//  - a private window copies but writes nothing, unless the person asked for that capture by name;
//  - a PDF is never copied as a picture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {AFTER,DEFAULT_AFTER,CLIPBOARD_MAX_SIDE,CLIPBOARD_MAX_PIXELS,normalizeAfter,clipboardTooLarge,planCapture,planPdf}=require('../electron/capture/capture-plan.js');

// A profile saved before this feature has no captureAfter: it reads as 'both' (what the browser did until now).
for(const raw of [undefined,null,'','copyy',0,false,{},[]])assert.equal(normalizeAfter(raw),DEFAULT_AFTER,'missing/unknown after reads as both: '+String(raw));
for(const value of AFTER)assert.equal(normalizeAfter(value),value);

assert.equal(clipboardTooLarge(800,600),false);
assert.equal(clipboardTooLarge(0,10),true,'an empty picture cannot be copied');
assert.equal(clipboardTooLarge(CLIPBOARD_MAX_SIDE+1,10),true,'a side past the texture limit');
assert.equal(clipboardTooLarge(CLIPBOARD_MAX_SIDE,100),false,'the side limit itself is allowed');
assert.equal(clipboardTooLarge(CLIPBOARD_MAX_SIDE,CLIPBOARD_MAX_SIDE),true,'a square at the side limit is past the pixel limit');
assert.equal(clipboardTooLarge(8000,6000),true,'48 MP is past the pixel limit');
assert.equal(clipboardTooLarge(8000,4000),false,'32 MP is allowed');
assert(CLIPBOARD_MAX_PIXELS<CLIPBOARD_MAX_SIDE*CLIPBOARD_MAX_SIDE,'the pixel limit is the real ceiling for a square picture');

// Both: the ordinary capture copies and saves.
assert.deepEqual(planCapture({after:'both',width:800,height:600}),{after:'both',copy:true,save:true,copyReason:'',lost:false,saveOnCopyFailure:true});
// Save only.
assert.deepEqual(planCapture({after:'save',width:800,height:600}),{after:'save',copy:false,save:true,copyReason:'save-mode',lost:false,saveOnCopyFailure:false});
// Copy only: no file is written; a failed copy is a reason to save, not to lose the picture.
assert.deepEqual(planCapture({after:'copy',width:800,height:600}),{after:'copy',copy:true,save:false,copyReason:'',lost:false,saveOnCopyFailure:true});
// A page taller than 16000 px is written as several files: there is no single picture to copy.
const split=planCapture({after:'both',parts:3,width:1200,height:16000});
assert.equal(split.copy,false);assert.equal(split.copyReason,'split');assert.equal(split.save,true);
const giant=planCapture({after:'both',width:9000,height:9000});
assert.equal(giant.copy,false);assert.equal(giant.copyReason,'too-large');assert.equal(giant.save,true);
// A giant picture in 'copy' mode is still saved: refusing to copy must not be refusing the capture.
const giantCopy=planCapture({after:'copy',width:9000,height:9000});
assert.equal(giantCopy.save,true);assert.equal(giantCopy.lost,false);
// Private window: the clipboard only, whatever the preference says.
assert.deepEqual(planCapture({after:'both',width:800,height:600,privateWindow:true}),{after:'both',copy:true,save:false,copyReason:'',lost:false,saveOnCopyFailure:true});
assert.deepEqual(planCapture({after:'save',width:800,height:600,privateWindow:true}),{after:'save',copy:true,save:false,copyReason:'private',lost:false,saveOnCopyFailure:true});
// …unless the person asked for this one capture to be written.
assert.equal(planCapture({after:'both',width:800,height:600,privateWindow:true,saveRequested:true}).save,true);
// A private window can still lose what cannot be copied: it is reported, never written silently.
const privateSplit=planCapture({after:'both',parts:2,width:1200,height:16000,privateWindow:true});
assert.equal(privateSplit.copy,false);assert.equal(privateSplit.save,false);assert.equal(privateSplit.lost,true);
// A PDF is a document: it is never put on the clipboard as a picture.
assert.deepEqual(planPdf({after:'both'}),{after:'both',copy:false,save:true,copyReason:'pdf',lost:false});
assert.equal(planPdf({after:'copy'}).save,true,'a PDF is saved even when «copy» is the preference');
assert.equal(planPdf({after:'copy',privateWindow:true}).save,false);
assert.equal(planPdf({after:'both',privateWindow:true,saveRequested:true}).save,true);

// The channel wiring: capture-prefs answers the preference, capture-screenshot answers copied/saved, and the
// handler writes the clipboard in the main process only (never the shell).
const source=fs.readFileSync(path.join(__dirname,'..','electron','capture','capture-ipc.js'),'utf8');
assert(/handle\('capture-prefs',\(\)=>\(\{folder:folder\(\),after:captureAfter\(\)\}\)\)/.test(source),'capture-prefs returns folder and after');
assert(/handle\('capture-prefs-set'/.test(source),'capture-prefs-set exists');
// Electron 45 has no writeImage: the picture goes in as a ClipboardItem of image/png through the async write.
assert(/new ClipboardItem\(\{'image\/png':blob\}\)/.test(source)&&/await clipboard\.write\(\[new ClipboardItem/.test(source),'the main process writes the clipboard through ClipboardItem');
assert(/clipboard\.writeImage\(image\)/.test(source),'an older Electron still copies through writeImage');
assert(/copied,saved|out\.copied/.test(source)&&/saved:files\.length>0/.test(source),'the reply carries copied and saved');
for(const f of ['app-events.js','app-commands.js','app.js','command-actions.js'])assert(!/clipboard\.writeImage|navigator\.clipboard\.write\(/.test(require('./ui-source.js').partSource(f)),'the shell never writes the clipboard image ('+f+')');
const policy=fs.readFileSync(path.join(__dirname,'..','electron','channel-policy.js'),'utf8');
assert(/'capture-prefs-set':\{private:'deny',refuse:\{ok:false,error:'private'\},writes:'store'\}/.test(policy),'capture-prefs-set is refused for private windows');
assert(/'capture-screenshot':\{private:'custom',writes:'none'\}/.test(policy),'capture-screenshot is decided by its handler for a private window');
console.log('PASS capture clipboard: 3 «after capture» modes, split and too-large saved with a reason, copy falls back to saving, private copies only, PDF never copied.');

// Exercise the handlers against deterministic fake page/clipboard interfaces, without an OS or real media capture.
(async()=>{
 const os=require('node:os'),{EventEmitter}=require('node:events');
 const {registerCaptureIpc}=require('../electron/capture/capture-ipc.js');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-capture-qa-'));
 try{
  const store={captureAfter:'copy',downloads:[]},handlers={};
  let copied=0,copyAvailable=true,scroll=0,frameSize={width:12,height:12},pageHeight=12,chosenPath='';
  const image=size=>({isEmpty:()=>false,getSize:()=>size,toBitmap:()=>Buffer.alloc(size.width*size.height*4),toPNG:()=>Buffer.from('image'),toJPEG:()=>Buffer.from('preview')});
  registerCaptureIpc({handle:(name,fn)=>{handlers[name]=fn},getStore:()=>store,
   clipboard:{writeImage:()=>{if(!copyAvailable)throw Error('clipboard unavailable');copied++}},
   nativeImage:{createFromBuffer:()=>image(frameSize),createFromBitmap:(_buffer,size)=>image(size)},
   storeWriter:{update:({apply})=>{apply(store);return{ok:true}}},notifyAll:()=>{},resizeView:()=>{},
   app:{getPath:()=>root},dialog:{showSaveDialog:async()=>({filePath:chosenPath})}});
  const makeWindow=()=>{
   let ready;
   const win=Object.assign(new EventEmitter(),{getMediaSourceId:()=> 'fixture-window',isDestroyed:()=>false});
   const wc=Object.assign(new EventEmitter(),{isDestroyed:()=>false,capturePage:async()=>image(frameSize),
    executeJavaScriptInIsolatedWorld:async(_world,[{code}])=>{
     if(code.includes('var left='))return await new Promise(resolve=>{ready=resolve});
     if(code.includes('scrollHeight')&&code.includes('viewportWidth'))return{height:pageHeight,viewportHeight:frameSize.height,viewportWidth:frameSize.width};
     const set=/\.scrollTop=(\d+)/.exec(code);if(set){scroll=Number(set[1]);return}
     if(code.endsWith('.scrollTop'))return scroll;
    }});
   return {p:{win,tabs:[{id:1,view:{webContents:wc,getBounds:()=>frameSize}}],activeId:1},ready:()=>ready?.(true)};
  };
  const {p,ready}=makeWindow(),other=makeWindow().p;
  const capture=()=>handlers['capture-screenshot'](p,{mode:'full'});
  const first=await capture();
  assert.equal(first.ok,true);assert.equal(first.copied,true);assert.equal(first.saved,false);
  assert.deepEqual(first.files,[]);assert.deepEqual(fs.readdirSync(root),[]);assert.equal(copied,1);
  copyAvailable=false;
  assert.deepEqual(await capture(),{ok:false,error:'copy-failed'});assert.deepEqual(fs.readdirSync(root),[]);
  frameSize={width:2,height:16000};pageHeight=16001;
  assert.deepEqual(await capture(),{ok:false,error:'too-large',copyReason:'split'});
  assert.deepEqual(fs.readdirSync(root),[]);assert.deepEqual(store.downloads,[]);

  frameSize={width:12,height:12};
  const start=handlers['capture-record-start'](p,{delay:1});
  assert.deepEqual(await handlers['capture-record-start'](p),{ok:false,error:'cancelled'});
  assert.equal(await handlers['capture-record-cancel'](other),true);
  ready();
  assert.equal((await start).ok,true);assert.equal(p.capturingVideo,true);
  assert.deepEqual(await handlers['capture-record-save'](other,{buffer:new ArrayBuffer(1)}),{ok:false});
  assert.equal(p.capturingVideo,true);
  assert.deepEqual(await handlers['capture-record-save'](p,{buffer:new ArrayBuffer(129*1024*1024)}),{ok:false});
  assert.equal(p.capturingVideo,false);assert.deepEqual(fs.readdirSync(root),[]);
  assert.equal((await handlers['capture-record-start'](other)).ok,true);
  const out=await handlers['capture-record-save'](other,{buffer:Uint8Array.from([26,69,223,163,0])});
  assert.equal(out.ok,true);assert.equal(other.capturingVideo,false);assert.equal(store.downloads.length,1);
  console.log('PASS full copy-only capture leaves no files; recording reservation, window ownership, byte cap and cleanup');
  const original=path.join(root,'original.png');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
  fs.writeFileSync(original,png);
  const token=require('../electron/editor-files.js').register(original);
  const dataUrl='data:image/png;base64,'+png.toString('base64');
  const exportImage=payload=>handlers['capture-edit-export'](p,{format:'png',dataUrl,token,...payload});
  chosenPath=original;
  assert.deepEqual(await exportImage(),{ok:false,error:'original'});
  assert.deepEqual(fs.readFileSync(original),png);
  chosenPath=path.join(root,'copy.png');
  assert.deepEqual(await exportImage({format:'jpeg',dataUrl:dataUrl.replace('image/png','image/jpeg')}),{ok:false,error:'invalid'});
  assert.equal(fs.existsSync(chosenPath),false);
  assert.equal((await exportImage()).ok,true);
  assert.deepEqual(fs.readFileSync(chosenPath),png);
  frameSize={width:6000,height:5000};
  assert.equal((await handlers['capture-edit-save'](p,{dataUrl,token})).error,'too-large');
  assert.deepEqual(fs.readFileSync(original),png);
  console.log('PASS editor export protects original, validates byte type and enforces save pixel cap');

 }finally{fs.rmSync(root,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
