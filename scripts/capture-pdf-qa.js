'use strict';
// The screenshot PDF writer (screenshot-pro, phase 1b), with Node only. A real 1x1 JPEG is embedded as
// DCTDecode, and the bytes written are read back: %PDF header, one page per picture, a MediaBox exactly the
// picture's size, an /Im0 that is a JPEG stream, and an xref table whose offsets really point at their objects.
const assert=require('node:assert/strict');
const {MAX_SIDE_POINTS,tilesFor,buildImagePdf,isJpeg}=require('../electron/pdf/pdf-writer.js');
// The shortest baseline JPEG there is (1x1, white), so the test never invents image bytes.
const JPEG_1PX=Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==','base64');
assert(isJpeg(JPEG_1PX),'the sample is a JPEG');
assert(!isJpeg(Buffer.from('not a picture')),'a PNG or text is not accepted');

// Page splitting: a picture is cut into pages of at most 200 in, never cropped, and every pixel is on one page.
assert.deepEqual(tilesFor(800,600),[{x:0,y:0,width:800,height:600}],'a normal capture is one page');
const tall=tilesFor(1200,20000);
assert.equal(tall.length,2);
assert.deepEqual(tall[0],{x:0,y:0,width:1200,height:MAX_SIDE_POINTS});
assert.deepEqual(tall[1],{x:0,y:MAX_SIDE_POINTS,width:1200,height:20000-MAX_SIDE_POINTS});
assert.equal(tall.reduce((sum,t)=>sum+t.height,0),20000,'every row is on exactly one page');
const wide=tilesFor(30000,900);
assert.deepEqual(wide.map(t=>[t.x,t.width]),[[0,MAX_SIDE_POINTS],[MAX_SIDE_POINTS,MAX_SIDE_POINTS],[MAX_SIDE_POINTS*2,30000-MAX_SIDE_POINTS*2]]);
assert.equal(tilesFor(10,10).length,1);

// The document itself.
const one=buildImagePdf([{width:800,height:600,jpeg:JPEG_1PX}]);
assert.equal(one.subarray(0,5).toString('latin1'),'%PDF-','a PDF starts with %PDF');
assert(/%%EOF\n$/.test(one.toString('latin1')),'and ends with %%EOF');
const text=one.toString('latin1');
assert(/\/Type \/Catalog/.test(text)&&/\/Type \/Pages \/Kids \[3 0 R\] \/Count 1/.test(text),'catalog and one page');
assert(/\/MediaBox \[0 0 800 600\]/.test(text),'the page is exactly the picture size (1 px = 1 pt)');
assert(/\/Filter \/DCTDecode/.test(text)&&/\/Width 800 \/Height 600/.test(text),'the picture is embedded as a JPEG');
assert(one.includes(JPEG_1PX),'the JPEG bytes are inside the document');
// The xref table: every offset points at "<n> 0 obj".
const xrefAt=text.lastIndexOf('\nxref\n')+1;
assert(xrefAt>0);
const startxref=Number((text.slice(text.lastIndexOf('startxref')+10).match(/\d+/)||[])[0]);
assert.equal(startxref,xrefAt,'startxref points at the xref table');
const rows=text.slice(xrefAt).split('\n').slice(2).filter(row=>/ n $/.test(row));
assert.equal(rows.length,5,'one free entry + catalog, pages, page, contents, image');
rows.forEach((row,index)=>{
 const offset=Number(row.slice(0,10));
 assert.equal(text.slice(offset,offset+String(index+1).length+6),String(index+1)+' 0 obj','object '+(index+1)+' is where the xref says');
});
// Two pictures → two pages, in order, each with its own MediaBox.
const two=buildImagePdf([{width:1200,height:14400,jpeg:JPEG_1PX},{width:1200,height:5600,jpeg:JPEG_1PX}]);
const twoText=two.toString('latin1');
assert(/\/Count 2/.test(twoText));
assert(/\/MediaBox \[0 0 1200 14400\]/.test(twoText)&&/\/MediaBox \[0 0 1200 5600\]/.test(twoText));
assert.ok(twoText.indexOf('14400')<twoText.indexOf('5600'),'pages keep the capture order');
// Refusals: nothing is written for an empty, oversized or non-JPEG page.
assert.throws(()=>buildImagePdf([]),/pdf-no-pages/);
assert.throws(()=>buildImagePdf([{width:0,height:10,jpeg:JPEG_1PX}]),/pdf-bad-size/);
assert.throws(()=>buildImagePdf([{width:10,height:10,jpeg:Buffer.from('x')}]),/pdf-not-jpeg/);
assert.throws(()=>buildImagePdf([{width:MAX_SIDE_POINTS+1,height:10,jpeg:JPEG_1PX}]),/pdf-page-too-large/);
// The same input always writes the same bytes (no date, no id): a diff of two builds is the whole check.
assert.deepEqual(buildImagePdf([{width:64,height:48,jpeg:JPEG_1PX}]),buildImagePdf([{width:64,height:48,jpeg:JPEG_1PX}]));
console.log('PASS capture PDF: %PDF header, exact page sizes, JPEG (DCTDecode) embedded, xref offsets valid, 200 in split without cropping, refusals.');

// The editor uses this writer's valid bytes as a normal streamed-open fixture; native views and HTTP are fakes.
(async()=>{
 const {EventEmitter}=require('node:events');
 const {createPdfEditor,readBoundedFile}=require('../electron/pdf/pdf-editor.js');
 let response,seq=0,selected=[],downloads=[];
 const opened=[],pictures=[];let permissionCheck,permissionRequest,closedFile=0,encoded=0;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
 const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
 let clipboardSize={width:1,height:1};
 const file=await readBoundedFile('local-fixture.pdf',4,async()=>({
  stat:async()=>({size:4,isFile:()=>true}),
  read:async(buf,start,length,offset)=>{if(offset===4)return {bytesRead:1};buf.fill(65,start,start+length);return {bytesRead:length}},
  close:async()=>{closedFile++}
 }));
 assert.deepEqual(file,{error:'too-big'},'on-disk growth is bounded on the opened descriptor');
 assert.equal(closedFile,1);
 const p={private:false,tabs:[],win:{isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(_ch,image)=>pictures.push(image)},contentView:{removeChildView(){}}}};
 const fakeSession={protocol:{handle(){}},webRequest:{onBeforeRequest(){}},setPermissionRequestHandler(fn){permissionRequest=fn},setPermissionCheckHandler(fn){permissionCheck=fn}};
 class Contents extends EventEmitter{
  id=++seq;
  isDestroyed(){return false}
  setWindowOpenHandler(){}
  async loadURL(){}
  send(){}
  close(){this.emit('destroyed')}
 }
 const api=createPdfEditor({session:{fromPartition:()=>fakeSession},WebContentsView:class{
  webContents=new Contents();
  setBackgroundColor(){}
 },getStore:()=>({downloads}),newTab:(_p,url)=>opened.push(url),closeTab(){},notify(){},nativeText:k=>k,
 dialog:{showOpenDialog:async()=>({filePaths:selected})},sessionFetch:async()=>response,unclaimedMs:40,
 clipboard:{readImage:()=>({isEmpty:()=>false,getSize:()=>clipboardSize,toPNG:()=>{encoded++;return png}})}});
 assert.equal((await api.clipboardImage()).ok,true);
 clipboardSize={width:9000,height:9000};
 assert.deepEqual(await api.clipboardImage(),{ok:false,error:'too-big'});
 assert.equal(encoded,1,'reject oversized native clipboard dimensions before PNG encoding');
 // Clipboard replaced inside the test: W3C PNG bytes are checked before the native fallback.
 const clock={bytes:png,items:null,readImage:0};
 const limited=createPdfEditor({session:{fromPartition:()=>fakeSession},WebContentsView:class{webContents=new Contents();setBackgroundColor(){}},getStore:()=>({}),newTab(){},closeTab(){},notify(){},nativeText:k=>k,
  dialog:{showOpenDialog:async()=>({canceled:true,filePaths:[]})},sessionFetch:async()=>new Response('',{status:404}),unclaimedMs:40,
  clipboard:{readImage:()=>{clock.readImage++;;return {isEmpty:()=>true}},read:async()=>[{getType:async type=>type==='image/png'?new Blob([limited.bytes],{type:'image/png'}):null}]},
  imageLimits:{edge:10,maxPixels:100,remoteMaxBytes:500,localMaxBytes:500}});
 limited.bytes=png;
 let w3c=await limited.clipboardImage();assert.equal(w3c.ok,true);assert.deepEqual(Buffer.from(w3c.png),png);
 limited.bytes=header(12,7);
 assert.deepEqual(await limited.clipboardImage(),{ok:false,error:'too-big'},'low test threshold rejects an ordinary 12x7 clipboard PNG');
 limited.bytes=Buffer.concat([png,Buffer.alloc(600)]);
 assert.deepEqual(await limited.clipboardImage(),{ok:false,error:'too-big'},'W3C PNG blob over the byte budget is refused before reading');
 assert.equal(clock.readImage,0,'native clipboard reader is never called when a W3C PNG item is present');
 const limitedNative=createPdfEditor({session:{fromPartition:()=>fakeSession},WebContentsView:class{webContents=new Contents();setBackgroundColor(){}},getStore:()=>({}),newTab(){},closeTab(){},notify(){},nativeText:k=>k,
  dialog:{},sessionFetch:async()=>new Response('',{status:404}),unclaimedMs:40,
  clipboard:{readImage:()=>({isEmpty:()=>false,getSize:()=>({width:12,height:7}),toPNG:()=>{limitedNative.encoded=(limitedNative.encoded||0)+1;return png}})},
  imageLimits:{edge:10,maxPixels:100,remoteMaxBytes:500}});
 assert.deepEqual(await limitedNative.clipboardImage(),{ok:false,error:'too-big'},'native fallback also checks low dimensions before PNG encoding');
 assert.equal(limitedNative.encoded,undefined);
 const dataUrl='data:image/png;base64,'+png.toString('base64');
 const beforePicture=opened.length;
 assert.deepEqual(api.openPictureAsPdf(p,{dataUrl,name:'page'}),{ok:true});
 assert.deepEqual(api.openPictureAsPdf(p,{dataUrl:'data:image/jpeg;base64,'+JPEG_1PX.toString('base64'),name:'jpeg'}),{ok:true});
 assert.deepEqual(api.openPictureAsPdf(p,{dataUrl:dataUrl.replace('image/png','image/jpeg'),name:'wrong'}),{ok:false,error:'bad-bytes'});
 assert.equal(opened.length,beforePicture+2,'only supported, validated pictures open tabs');
 opened.splice(beforePicture);
 assert.deepEqual(await api.imageEditor({p},{picture:{dataUrl,name:'page'}}),{ok:true});
 assert.equal(pictures[0].dataUrl,dataUrl);
 assert.deepEqual(await api.imageEditor({p},{picture:{dataUrl:'data:image/png;base64,YQ=='}}),{ok:false,error:'bad-bytes'});
 assert.equal(pictures.length,1,'unrecognized raster does not enter the shell editor');
 const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kinan-pdf-picture-pick-'));
 try{
  const files=[];const fx=require('./pdf-image-fixtures.js');
  for(const [kind,bytes] of [['png',png],['jpeg',JPEG_1PX],...['avif','svg','ico'].map(k=>[k,Buffer.from(fx[k],'base64')])]){
   const file=path.join(dir,'photo.'+kind);await fs.writeFile(file,bytes);files.push(file);
  }
  selected=files;
  const picked=await api.pickFiles({p},{kind:'pages',multi:true});
  assert.deepEqual(picked.files.map(x=>x.mime),['image/png','image/jpeg','image/avif','image/svg+xml','image/x-icon']);
  assert.deepEqual(picked.failed,[]);
  // Low thresholds use ordinary small files: 12x7 PNG header, 1x1 PNG, and a small local byte cap.
  const hdr12=path.join(dir,'small-header.png');await fs.writeFile(hdr12,header(12,7));
  const lowPick=createPdfEditor({session:{fromPartition:()=>fakeSession},WebContentsView:class{webContents=new Contents();setBackgroundColor(){}},getStore:()=>({}),newTab(){},closeTab(){},notify(){},nativeText:k=>k,
   dialog:{showOpenDialog:async()=>({filePaths:[hdr12,path.join(dir,'photo.png')]})},sessionFetch:async()=>new Response('',{status:404}),unclaimedMs:40,clipboard:{readImage:()=>({isEmpty:()=>true})},
   imageLimits:{edge:10,maxPixels:100,localMaxBytes:1024,remoteMaxBytes:1024}});
  let low=await lowPick.pickFiles({p},{kind:'images',multi:true});
  assert.deepEqual(low.files.map(x=>x.name),['photo.png']);
  assert.deepEqual(low.failed,[{name:'small-header.png',messageKey:'pdfImageTooBig',format:'PNG'}]);
  const lowBytes=createPdfEditor({session:{fromPartition:()=>fakeSession},WebContentsView:class{webContents=new Contents();setBackgroundColor(){}},getStore:()=>({}),newTab(){},closeTab(){},notify(){},nativeText:k=>k,
   dialog:{showOpenDialog:async()=>({filePaths:[path.join(dir,'photo.png')]})},sessionFetch:async()=>new Response('',{status:404}),unclaimedMs:40,clipboard:{readImage:()=>({isEmpty:()=>true})},
   imageLimits:{edge:16384,maxPixels:64000000,localMaxBytes:10,remoteMaxBytes:10}});
  low=await lowBytes.pickFiles({p},{kind:'images',multi:true});
  assert.deepEqual(low.failed,[{name:'photo.png',messageKey:'pdfImageTooBig',format:''}],'low test byte cap rejects a normal 1x1 PNG before its format is read');
  // «Open picture as PDF» checks the data URL bytes and header before registering a document.
  const beforeOpen=opened.length;
  assert.deepEqual(await api.openPictureAsPdf(p,{dataUrl:'data:image/png;base64,'+header(9000,9000).toString('base64'),name:'big.png'}),{ok:false,error:'bad-bytes'});
  assert.deepEqual(await api.openPictureAsPdf(p,{dataUrl:'data:image/png;base64,'+header(12,7).toString('base64'),name:'header.png'}),{ok:true});
  assert.deepEqual(await limited.openPictureAsPdf(p,{dataUrl:'data:image/png;base64,'+header(12,7).toString('base64'),name:'header.png'}),{ok:false,error:'bad-bytes'},'low test threshold rejects an ordinary 12x7 picture page');
  assert.equal(opened.length,beforeOpen+1,'rejected pictures never open a tab');
  // Valid 16,400-by-1 grayscale strip (only 16,400 pixels), wider than the supported canvas.
  const strip=path.join(dir,'strip.png');await fs.writeFile(strip,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAQBAAAAABCAAAAAAkWmhsAAAAJ0lEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAIA7A0ARAAFCRLGlAAAAAElFTkSuQmCC','base64'));
  selected=[strip,files[0]];
  const limitedPick=await api.pickFiles({p},{kind:'images',multi:true});
  assert.deepEqual(limitedPick.files.map(x=>x.name),['photo.png']);
  assert.deepEqual(limitedPick.failed,[{name:'strip.png',messageKey:'pdfImageTooBig',format:'PNG'}]);
  downloads=[
   {id:'missing',status:'completed',path:path.join(dir,'missing.png'),endTime:3},
   {id:'strip',status:'completed',path:strip,endTime:2},
   {id:'normal',status:'completed',path:files[0],endTime:1},
  ];
  assert.deepEqual((await api.recentDownloads(p)).map(x=>x.id),['strip','normal']);
  assert.deepEqual(await api.recentDownloads({...p,private:true}),[]);
  assert.deepEqual(await api.downloadThumb(p,'strip'),{ok:false,error:'too-big'});
  const thumb=await api.downloadThumb(p,'normal');
  assert.equal(thumb.ok,true);assert.equal(thumb.mime,'image/png');
  assert.deepEqual(await api.downloadThumb(p,'normal',{stamp:thumb.stamp,png:new Uint8Array(await fs.readFile(strip))}),{ok:false,error:'bad-bytes'});
  assert.deepEqual(await api.downloadThumb(p,'normal',{stamp:thumb.stamp,png:new Uint8Array(png)}),{ok:true});
  assert.deepEqual(Buffer.from((await api.downloadThumb(p,'normal')).png),png);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
 const pdf=buildImagePdf([{width:8,height:8,jpeg:JPEG_1PX}]);
 response=new Response(pdf);
 assert.deepEqual(await api.openUrl(p,'https://fixture.example/first.pdf'),{ok:true});
 const mount=url=>{
  const t={id:p.tabs.length+1};p.tabs.push(t);
  api.attach(p,t,url);
  return api.editorOf(t.view.webContents);
 };
 const editor=mount(opened[0]),original=editor.token,shared=mount(opened[0]);
 const viewURL='kinan-pdf://app/editor/index.html', origin='kinan-pdf://app';
 let allowed;
 permissionRequest(editor.wc,'media',value=>{allowed=value},{requestingUrl:viewURL,isMainFrame:true,mediaTypes:['video']});
 assert.equal(allowed,true);
 assert.equal(permissionCheck(editor.wc,'media',origin,{isMainFrame:true,mediaType:'video'}),true);
 assert.equal(permissionCheck(editor.wc,'media',origin,{isMainFrame:true,mediaType:'audio'}),false);
 assert.equal(permissionCheck(editor.wc,'media','https://fixture.example',{isMainFrame:true,mediaType:'video'}),false);
 api.attach(p,shared.t,opened[0]);
 assert.equal(api.docs.has(original),true,'replacing the view with the same document never discards it');
 const newShared=api.editorOf(shared.t.view.webContents);
 response=new Response(pdf);
 assert.deepEqual(await api.openUrl(p,'https://fixture.example/second.pdf',{record:editor}),{ok:true});
 assert.notEqual(editor.token,original);
 assert.equal(api.docs.has(original),true,'another live view still owns the former document');
 newShared.wc.emit('destroyed');
 assert.equal(api.docs.has(original),false,'closing the final former view releases its document');
 const previous=editor.token;response=new Response(pdf);
 assert.deepEqual(await api.openUrl(p,'https://fixture.example/third.pdf',{record:editor}),{ok:true});
 assert.equal(api.docs.has(previous),false,'replacing a document in the same tab releases the previous unshared token');

 let cancelled=0,reads=0;
 // Reuse the same one-megabyte buffer throughout; the test validates byte accounting without a large allocation.
 const chunk=new Uint8Array(1024*1024);
 response={ok:true,headers:new Headers({'content-type':'image/png'}),body:{
  getReader(){return {read:async()=>{reads++;return {done:false,value:chunk}},cancel:async()=>{cancelled++},releaseLock(){}}}
 },arrayBuffer:async()=>{throw Error('no bulk read for streamed response')}};
 assert.deepEqual(await api.fetchImage(p,'https://fixture.example/photo.png'),{ok:false,error:'too-big'});
 assert.equal(reads,26,'the reader stops at the first chunk beyond the image cap');
 assert.equal(cancelled,1,'an over-limit body is cancelled');
 response={ok:true,headers:new Headers({'content-length':String(api.MAX_BYTES+1)}),body:{
  cancel:async()=>{cancelled++},getReader(){throw Error('declared oversize must not be read')}
 }};
 assert.deepEqual(await api.openUrl(p,'https://fixture.example/large.pdf'),{ok:false,error:'too-big'});
 assert.equal(cancelled,2);
 response=new Response(pdf);
 assert.deepEqual(await api.openUrl(p,'https://fixture.example/unclaimed.pdf'),{ok:true});
 const orphan=new URL(opened.at(-1)).searchParams.get('doc');
 await new Promise(resolve=>setTimeout(resolve,60));
 assert.equal(api.docs.has(orphan),false,'a token never mounted expires without further imports');
 assert.equal(api.docs.has(editor.token),true,'an attached document survives the pending timer');
 console.log('PASS PDF editor counts body bytes before allocation, checks clipboard/file/picture headers with low test budgets, and releases unshared document tokens');
})().catch(error=>{console.error(error);process.exitCode=1});
