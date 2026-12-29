'use strict';
// Data-safety batch 1 (owner-approved 2026-12-26), synthetic fixtures only:
// 1 clipboard clear-on-close must wait for the quit decision (a cancelled quit keeps the history);
// 2 emptying an existing PDF text box is one undo step (a fresh empty box still leaves no step);
// 13 a failed PDF save removes its temporary file on write, sync and rename failure alike;
// mp4 merge fallback must keep both tracks and must not report completed when a rename fails.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {fakeSafeStorage}=require('./fake-safe-storage.js');
const {registerClipboardIpc}=require('../electron/clipboard-ipc.js');
const {atomicWrite}=require('../electron/pdf/pdf-editor.js');
const {JoinedDownload,mergeFiles}=require('../electron/mp4-merge.js');
const root=path.join(__dirname,'..');
(async()=>{
 // 1. Clipboard: no before-quit listener of its own; main clears only after the quit is decided.
 const store={clipboardHistory:[],clipboardClearOnClose:true,clipboardRecording:false},handlers={},events={};
 let persisted=0;
 const api=registerClipboardIpc({handle:(n,f)=>{handlers[n]=f},clipboard:{readText:async()=>'',writeText:async()=>{}},
  getStore:()=>store,storeWriter:{update:({apply})=>{apply(store);return{ok:true}}},safeStorage:fakeSafeStorage(),
  getVaultSecrets:()=>[],isPrivateFocused:()=>false,app:{on:(e,f)=>{events[e]=f}},persistNow:()=>{persisted++}});
 assert.equal(typeof api.clearForQuit,'function','clipboard exposes an explicit clearForQuit');
 assert.equal(events['before-quit'],undefined,'clipboard does not clear on an undecided before-quit');
 const main=fs.readFileSync(path.join(root,'electron','main.js'),'utf8');
 const confirmAt=main.indexOf('confirmCloseWithDownloads(BrowserWindow.getFocusedWindow()');
 const clearAt=main.indexOf('clipboardManager.clearForQuit()');
 assert(confirmAt>=0&&clearAt>confirmAt,'main clears the clipboard only after the downloads quit decision');
 store.clipboardHistory=[{id:'x',text:'fixture',pinned:false,at:1}];
 api.clearForQuit();
 assert.deepEqual(store.clipboardHistory,[],'decided quit clears the saved history');
 assert.equal(persisted,1,'decided quit persists the cleared history');
 api.clearForQuit();assert.equal(persisted,1,'clearing for quit happens once');
 api.stop();

 // 2. PDF text undo: run the real commitText from the editor source against a synthetic state.
 const editor=fs.readFileSync(path.join(root,'ui','pdf-editor','pdf-editor.js'),'utf8');
 const start=editor.indexOf('function commitText()');
 const end=editor.indexOf('function deleteSelected()',start);
 assert(start>=0&&end>start,'commitText found in the PDF editor');
 const commitTextSource=editor.slice(start,end);
 const runCommit=(pages,editing,undo)=>{
  const S={pages,values:{},changed:new Set(),undo,redo:[{state:'redo-fixture'}],sel:{page:0,index:0},editing};
  const commitText=new Function('S','drawItems','changed','hideFormatBar',commitTextSource+';return commitText;')(S,()=>{},()=>{},()=>{});
  commitText();return S;
 };
 const existing={text:'',w:10};
 const beforePages=JSON.stringify([{items:[{text:'keep me',w:10}]}]);
 const emptied=runCommit([{items:[existing]}],{page:0,item:existing,before:beforePages,fresh:false,el:null},[]);
 assert.deepEqual(emptied.pages,[{items:[]}],'emptied existing text box is removed');
 assert.equal(emptied.undo.length,1,'emptying an existing text box leaves one undo step');
 assert.equal(JSON.parse(emptied.undo[0].state).pages[0].items[0].text,'keep me','undo restores the emptied text');
 assert.deepEqual(emptied.redo,[],'emptying clears redo');
 const freshItem={text:'',w:10};
 const fresh=runCommit([{items:[freshItem]}],{page:0,item:freshItem,before:null,fresh:true,el:null},[{state:'creation'}]);
 assert.deepEqual(fresh.pages,[{items:[]}],'fresh empty text box is removed');
 assert.equal(fresh.undo.length,0,'fresh empty text box leaves no undo step');

 // 13. PDF atomic write cleanup on every failure stage.
 assert.equal(typeof atomicWrite,'function','atomicWrite is exported for its cleanup check');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-atomic-'));
 try{
  const target=path.join(dir,'fixture.pdf');
  await atomicWrite(target,Buffer.from('%PDF-fixture'));
  assert.equal(fs.readFileSync(target,'utf8'),'%PDF-fixture','atomic write lands the file');
  assert.deepEqual(fs.readdirSync(dir),['fixture.pdf'],'successful write leaves no temporary file');
  for(const stage of ['writeFile','sync','rename']){
   const failing={
    open:async(...args)=>{const handle=await fs.promises.open(...args);
     return{writeFile:async(...a)=>{if(stage==='writeFile')throw Error('fixture-write');return handle.writeFile(...a)},
      sync:async()=>{if(stage==='sync')throw Error('fixture-sync');return handle.sync()},
      close:()=>handle.close()}},
    rename:async(...a)=>{if(stage==='rename')throw Error('fixture-rename');return fs.promises.rename(...a)},
    rm:(...a)=>fs.promises.rm(...a)};
   await assert.rejects(()=>atomicWrite(path.join(dir,stage+'.pdf'),Buffer.from('%PDF-fixture'),failing),/fixture-/);
   assert.deepEqual(fs.readdirSync(dir).filter(n=>n.includes('.kinan-tmp')),[],stage+' failure leaves no temporary file');
  }
  // A pre-existing file at the first temporary name is not ours: it must survive untouched,
  // and the save must land through another exclusive temporary name.
  let collisions=0,sentinel=null;
  const colliding={
   open:async(file,flags,...rest)=>{
    if(!collisions++){sentinel=file;fs.writeFileSync(file,'not ours');
     const e=Error('fixture-exists');e.code='EEXIST';throw e}
    assert.equal(flags,'wx','temporary file is created exclusively');
    return fs.promises.open(file,flags,...rest)},
   rename:(...a)=>fs.promises.rename(...a),rm:(...a)=>fs.promises.rm(...a)};
  await atomicWrite(path.join(dir,'collision.pdf'),Buffer.from('%PDF-collision'),colliding);
  assert.equal(fs.readFileSync(path.join(dir,'collision.pdf'),'utf8'),'%PDF-collision','save lands despite a temporary-name collision');
  assert.equal(fs.readFileSync(sentinel,'utf8'),'not ours','pre-existing temporary-name file is neither deleted nor replaced');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}

 // mp4 merge fallback: both tracks kept, honest state when a rename fails.
 const mediaDir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-mp4-merge-'));
 const part=(name,bytes)=>{const p=new EventEmitter();p.plan={extension:'m4a'};
  p.getFilename=()=>name;p.getURL=()=>'https://example.invalid/'+name;p.getTotalBytes=()=>bytes.length;p.getReceivedBytes=()=>bytes.length;
  p.setSavePath=f=>{p.file=f};p.start=()=>{fs.writeFileSync(p.file,bytes);queueMicrotask(()=>p.emit('done',{},'completed'))};return p};
 try{
  const okPath=path.join(mediaDir,'movie.mp4');
  const ok=new JoinedDownload(part('movie.mp4',Buffer.from('not fragmented video')),part('movie.m4a',Buffer.from('not fragmented audio')));
  ok.setSavePath(okPath);await ok.start();
  assert.equal(ok.state,'completed','unmergeable tracks still complete as two files');
  assert.equal(ok.joinFailed,true,'join failure is reported');
  assert.equal(fs.readFileSync(okPath,'utf8'),'not fragmented video','video kept under the chosen name');
  assert.equal(fs.readFileSync(path.join(mediaDir,'movie.audio.m4a'),'utf8'),'not fragmented audio','audio kept beside it');

  const blocked=path.join(mediaDir,'blocked.mp4');fs.mkdirSync(blocked); // the chosen name cannot be replaced
  const bad=new JoinedDownload(part('blocked.mp4',Buffer.from('video bytes')),part('blocked.m4a',Buffer.from('audio bytes')));
  bad.setSavePath(blocked);await bad.start();
  assert.notEqual(bad.state,'completed','a failed fallback rename is not reported completed');
  assert.equal(bad.joinFailed,true,'join failure is still reported');
  assert.equal(fs.readFileSync(path.join(mediaDir,'blocked.audio.m4a'),'utf8'),'audio bytes','audio is not discarded when the video rename fails');
  const leftovers=fs.readdirSync(mediaDir).filter(n=>n.includes('.kinan-'));
  assert.equal(leftovers.length,1,'the unrenamed video file is preserved, not deleted');
  assert.equal(fs.readFileSync(path.join(mediaDir,leftovers[0]),'utf8'),'video bytes','preserved video bytes are intact');

  // An audio sidecar destination that appeared meanwhile is not replaced: both tracks stay
  // where they are and the state is honest instead of completed.
  const racePath=path.join(mediaDir,'race.mp4');
  fs.writeFileSync(path.join(mediaDir,'race.audio.m4a'),'appeared meanwhile');
  const race=new JoinedDownload(part('race.mp4',Buffer.from('race video')),part('race.m4a',Buffer.from('race audio')));
  race.setSavePath(racePath);await race.start();
  assert.notEqual(race.state,'completed','audio destination conflict is not reported completed');
  assert.equal(race.joinFailed,true,'join failure is reported on audio conflict');
  assert.equal(fs.readFileSync(path.join(mediaDir,'race.audio.m4a'),'utf8'),'appeared meanwhile','appeared audio destination is not replaced');
  assert.equal(fs.existsSync(racePath),false,'video is not published over a conflicted fallback');
  const raceLeft=fs.readdirSync(mediaDir).filter(n=>n.startsWith('race.mp4.kinan-')).sort();
  assert.equal(raceLeft.length,2,'both tracks are preserved on audio conflict');
  assert.deepEqual(raceLeft.map(n=>fs.readFileSync(path.join(mediaDir,n),'utf8')).sort(),['race audio','race video'],'preserved track bytes are intact');

  // Fallback destination that appeared meanwhile is not replaced either: the audio sidecar
  // is kept, the video track stays in its temporary file, and the state is interrupted.
  const latePath=path.join(mediaDir,'late.mp4');
  fs.writeFileSync(latePath,'appeared meanwhile');
  const late=new JoinedDownload(part('late.mp4',Buffer.from('late video')),part('late.m4a',Buffer.from('late audio')));
  late.setSavePath(latePath);await late.start();
  assert.notEqual(late.state,'completed','late fallback destination is not reported completed');
  assert.equal(fs.readFileSync(latePath,'utf8'),'appeared meanwhile','appeared fallback destination is not replaced');
  assert.equal(fs.readFileSync(path.join(mediaDir,'late.audio.m4a'),'utf8'),'late audio','audio sidecar is kept on late destination');
  const lateLeft=fs.readdirSync(mediaDir).filter(n=>n.startsWith('late.mp4.kinan-'));
  assert.equal(lateLeft.length,1,'video track is preserved on late destination');
  assert.equal(fs.readFileSync(path.join(mediaDir,lateLeft[0]),'utf8'),'late video','preserved late video bytes are intact');

  // Merge temporary collision: a pre-existing file at the first temporary name survives and
  // the joined file lands through another exclusive name. Minimal fragmented MP4 fixtures.
  const bx=(type,body)=>{const h=Buffer.alloc(8);h.writeUInt32BE(8+body.length);h.write(type,4,'latin1');return Buffer.concat([h,body])};
  const frag=handler=>{
   const mvhd=Buffer.alloc(100);mvhd.writeUInt32BE(1000,12);
   const tkhd=Buffer.alloc(92);tkhd.writeUInt32BE(1,12);
   const hdlr=Buffer.alloc(24);hdlr.write(handler,8,'latin1');
   const mdhd=Buffer.alloc(32);mdhd.writeUInt32BE(1000,12);
   const trex=Buffer.alloc(24);trex.writeUInt32BE(1,4);
   const moov=bx('moov',Buffer.concat([bx('mvhd',mvhd),bx('trak',Buffer.concat([bx('tkhd',tkhd),bx('mdia',Buffer.concat([bx('hdlr',hdlr),bx('mdhd',mdhd)]))])),bx('mvex',bx('trex',trex))]));
   const mfhd=Buffer.alloc(8);mfhd.writeUInt32BE(1,4);
   const tfhd=Buffer.alloc(8);tfhd.writeUInt32BE(1,4);
   const tfdt=Buffer.alloc(8);
   const moof=bx('moof',Buffer.concat([bx('mfhd',mfhd),bx('traf',Buffer.concat([bx('tfhd',tfhd),bx('tfdt',tfdt)]))]));
   return Buffer.concat([bx('ftyp',Buffer.from('isom\0\0\x02\0isomiso6mp41','latin1')),moov,moof,bx('mdat',Buffer.from('fixture'))]);
  };
  const vFile=path.join(mediaDir,'v.part'),aFile=path.join(mediaDir,'a.part'),joinedPath=path.join(mediaDir,'joined.mp4');
  fs.writeFileSync(vFile,frag('vide'));fs.writeFileSync(aFile,frag('soun'));
  let mergeCollisions=0,mergeSentinel=null;
  const mergeFs={stat:(...a)=>fs.promises.stat(...a),readFile:(...a)=>fs.promises.readFile(...a),
   open:async(file,...rest)=>{if(!mergeCollisions++){mergeSentinel=file;fs.writeFileSync(file,'not ours');
     const e=Error('fixture-exists');e.code='EEXIST';throw e}return fs.promises.open(file,...rest)},
   link:(...a)=>fs.promises.link(...a),rm:(...a)=>fs.promises.rm(...a)};
  await mergeFiles(vFile,aFile,joinedPath,mergeFs);
  assert(fs.statSync(joinedPath).size>0,'joined file lands despite a merge temporary collision');
  assert.equal(fs.readFileSync(mergeSentinel,'utf8'),'not ours','pre-existing merge temporary file is neither deleted nor replaced');

  // A destination that appeared before the joined file is published is not replaced,
  // and the owned joined temporary is cleaned up.
  const lateJoined=path.join(mediaDir,'late-joined.mp4');
  fs.writeFileSync(lateJoined,'appeared meanwhile');
  await assert.rejects(()=>mergeFiles(vFile,aFile,lateJoined),e=>e.code==='EEXIST');
  assert.equal(fs.readFileSync(lateJoined,'utf8'),'appeared meanwhile','appeared joined destination is not replaced');
  assert.deepEqual(fs.readdirSync(mediaDir).filter(n=>n.startsWith('late-joined.mp4.kinan-join-')),[],'refused joined publish leaves no temporary');

  // ENOSPC part-way through writing the joined temporary: the partial file this call
  // created is removed, and no destination is published.
  const enospcPath=path.join(mediaDir,'enospc.mp4');
  const enospcFs={stat:(...a)=>fs.promises.stat(...a),readFile:(...a)=>fs.promises.readFile(...a),
   open:async(file,...rest)=>{const handle=await fs.promises.open(file,...rest);
    return{writeFile:async bytes=>{await handle.writeFile(bytes.subarray(0,20));
      const e=Error('fixture-enospc');e.code='ENOSPC';throw e},
     close:()=>handle.close()}},
   link:(...a)=>fs.promises.link(...a),rm:(...a)=>fs.promises.rm(...a)};
  await assert.rejects(()=>mergeFiles(vFile,aFile,enospcPath,enospcFs),e=>e.code==='ENOSPC');
  assert.equal(fs.existsSync(enospcPath),false,'ENOSPC merge publishes no destination');
  assert.deepEqual(fs.readdirSync(mediaDir).filter(n=>n.startsWith('enospc.mp4.kinan-join-')),[],'ENOSPC partial joined temporary is cleaned up');
 }finally{fs.rmSync(mediaDir,{recursive:true,force:true})}
 console.log('OK data-safety batch 1: clipboard quit decision, PDF text undo, PDF temp cleanup, mp4 merge fallback');
})().catch(e=>{console.error(e);process.exit(1)});
