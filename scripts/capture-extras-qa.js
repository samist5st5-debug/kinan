'use strict';
// Screenshot phase 4 without Electron: the 20-entry history, the OCR bridge with a fake runner, the refusals,
// and the bounded picture header checks before the shell decoders.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {registerCaptureExtras,addHistory,createOcr,mergeOcr,ocrLines,HISTORY_MAX,OCR_PROBE,OCR_READ}=require('../electron/capture/capture-extras.js');
const {clearStore}=require('../electron/browsing-data.js');
const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
(async()=>{
 let list=[];
 for(let n=0;n<30;n++)list=addHistory(list,'KINAN-'+n+'.png',n);
 assert.equal(list.length,HISTORY_MAX,'only the last 20 are kept');
 assert.equal(list[0].name,'KINAN-29.png','newest first');
 assert.equal(addHistory(list,'KINAN-29.png',99).length,HISTORY_MAX,'a repeated name moves up, it is not listed twice');
 assert.deepEqual(addHistory(list,'page.pdf',1),list,'a PDF is not a picture to pin or read');
 const store={captureHistory:list};clearStore(store,['downloads'],0);
 assert.deepEqual(store.captureHistory,[],'clearing downloads clears the screenshot history');

 // The path never becomes part of the script, and the scripts hold no double quote that the command line could split on.
 const calls=[];
 const ocr=createOcr({platform:'win32',run:async(script,env)=>{calls.push({script,env});return script===OCR_PROBE?'yes':Buffer.from(JSON.stringify({ar:[[['KINAN',10,10,50,20],['مرحبا',80,10,50,20]]]}),'utf8').toString('base64')}});
 const hostile="C:\\x\\a'; calc;'.png";
 assert.deepEqual(await ocr.read(hostile),{ok:true,text:'مرحبا KINAN'});
 assert.equal(calls[1].env.KINAN_OCR_IMAGE,hostile);
 assert.ok(!calls[1].script.includes('calc'));
 assert.ok(!(OCR_PROBE+OCR_READ).includes('"'));
 assert.equal(await createOcr({platform:'linux',run:()=>{throw Error('must not run')}}).available(),false,'hidden off Windows');
 let tries=0;const flaky=createOcr({platform:'win32',run:async()=>{if(!tries++)throw Error('timeout');return'yes'}});
 assert.equal(await flaky.available(),false);assert.equal(await flaky.available(),true,'a failed probe is not remembered');

  // Windows gives an Arabic line's words from left to right: they are put back by position. The Arabic engine is
 // believed for Arabic, the English one for the rest (and its Latin nonsense over Arabic words is dropped).
 assert.equal(mergeOcr({ar:[[['كنان',10,10,40,20],['في',60,10,20,20],['مرحبا',90,10,50,20]]],en:[[['US',10,10,40,20],['oW',92,10,46,20]]]}),'مرحبا في كنان');
 assert.equal(mergeOcr({ar:[[['Dnwlds',10,10,90,20],['مجلد',110,10,40,20],['من',160,10,20,20],['report.pdf',190,10,90,20],['ملف',290,10,30,20]]],
  en:[[['Downloads',10,10,90,20],['ala',110,10,40,20],['report.pdf',190,10,90,20]]]}),'ملف report.pdf من مجلد Downloads');
 assert.equal(mergeOcr({ar:[[['over',60,40,40,20],['jumps',10,40,40,20]],[['The',10,10,30,20]]],en:[[['The',10,10,30,20]],[['jumps',10,40,40,20],['over',60,40,40,20]]]}),'The\njumps over','lines top to bottom, English left to right');
 assert.equal(mergeOcr({other:[[['Bonjour',10,10,60,20]]]}),'Bonjour');
 assert.equal(mergeOcr({}),'');
 // Lines with their boxes for the PDF editor's «Extract text» (batch 2 item 10), in the size the picture was read at.
 assert.deepEqual(ocrLines({size:[400,300],ar:[[['سطر',10,50,40,20]],[['كنان',10,10,40,20],['في',60,10,20,20],['مرحبا',90,10,50,20]]],en:[[['US',10,10,40,20]]]}),
  {width:400,height:300,lines:[{text:'مرحبا في كنان',x:10,y:10,w:130,h:20},{text:'سطر',x:10,y:50,w:40,h:20}]});
 assert.deepEqual(ocrLines({}),{width:0,height:0,lines:[]});
 assert.ok(OCR_READ.includes("$out['size']"),'the reading says the size it read at');
 const lined=createOcr({platform:'win32',run:async script=>script===OCR_PROBE?'yes':Buffer.from(JSON.stringify({size:[100,50],other:[[['Hi',5,5,20,10]]]}),'utf8').toString('base64')});
 assert.deepEqual(await lined.readLines('C:\\x.png'),{ok:true,width:100,height:50,lines:[{text:'Hi',x:5,y:5,w:20,h:10}]});
 assert.deepEqual(await createOcr({platform:'linux'}).readLines('/x.png'),{ok:false,error:'unavailable'});

 const handlers=new Map();let touched=0;
 registerCaptureExtras({handle:(n,f)=>handlers.set(n,f),getStore:()=>{touched++;return{}},editFile:()=>{touched++;return null},ocr:{available:async()=>{touched++;return true}}});
 for(const name of ['capture-history','capture-pin','capture-ocr'])assert.deepEqual(await handlers.get(name)({private:true},null),{ok:false,error:'private'},name);
 assert.equal(touched,0,'a private window reaches neither the profile, the disk nor OCR');

 // Header and size bounds before the shell thumbnailer, pin window and OCR read.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-capture-extras-'));
 try{
  fs.writeFileSync(path.join(dir,'small.png'),header(12,7));
  fs.writeFileSync(path.join(dir,'giant.png'),header(20000,10));
  fs.writeFileSync(path.join(dir,'tiny.png'),header(12,7));
  const editFile=name=>path.join(dir,String(name));
  const make=(limits)=>{const h=new Map();let decodes=0,thumbs=0,ocrReads=0;
   registerCaptureExtras({handle:(n,f)=>h.set(n,f),getStore:()=>({captureHistory:[{name:'small.png',at:1},{name:'giant.png',at:2}]}),
    editFile,clipboard:{writeText:async()=>{}},BrowserWindow:function(){},
    nativeImage:{createFromBuffer:bytes=>{decodes++;return {isEmpty:()=>true}},createThumbnailFromPath:async()=>{thumbs++;return {toDataURL:()=>{throw Error('must not show')}}}},
    ocr:{available:async()=>true,read:async()=>{ocrReads++;return {ok:true,text:'hello'}}},pictureLimits:limits});
   return {h,counts:()=>({decodes,thumbs,ocrReads})};
  };
  let m=make({edge:20,maxPixels:100});
  assert.deepEqual(await m.h.get('capture-pin')({private:false,win:null},'giant.png'),{ok:false,error:'too-large'});
  assert.equal(m.counts().decodes,0,'an oversized header never reaches nativeImage');
  assert.deepEqual(await m.h.get('capture-pin')({private:false,win:null},'small.png'),{ok:false,error:'failed'});
  assert.equal(m.counts().decodes,1,'a normal 12x7 header reaches nativeImage');
  assert.deepEqual(await m.h.get('capture-ocr')({private:false},'giant.png'),{ok:false,error:'too-large'});
  assert.equal(m.counts().ocrReads,0,'an oversized header never reaches PowerShell OCR');
  const hist=await m.h.get('capture-history')({private:false});
  assert.equal(hist.ok,true);assert.equal(hist.items.length,2);
  assert.equal(hist.items.find(x=>x.name==='small.png').thumb,'');
  assert.equal(m.counts().thumbs,1,'only the normal header reaches the shell thumbnailer');
  m=make({maxBytes:8});
  assert.deepEqual(await m.h.get('capture-pin')({private:false,win:null},'tiny.png'),{ok:false,error:'too-large'},'low byte cap rejects an ordinary 33-byte picture');
  assert.equal(m.counts().decodes,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 console.log('PASS screenshot history, OCR bridge, private refusals and picture header/size bounds');
})().catch(error=>{console.error('FAIL capture extras:',error.message);process.exit(1)});
