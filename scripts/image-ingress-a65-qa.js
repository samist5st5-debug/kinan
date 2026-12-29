'use strict';
// A-6.5 image ingress checks without Electron: header dimensions (including ICO, SVG, negative BMP height),
// low test thresholds, PDF picture gate, favicon bounds, media-panel picture bounds, and real Windows WIC
// conversion with a tiny lowered pixel budget on the existing small TIFF fixture.
const assert=require('node:assert/strict');
const DIM=require('../ui/image-dimensions.js');
const GATE=require('../ui/pdf-editor/pdf-picture-gate.js');
const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
const jpeg=(w,h)=>{const b=Buffer.alloc(16);b[0]=0xff;b[1]=0xd8;b[2]=0xff;b[3]=0xc0;b.writeUInt16BE(11,4);b[6]=8;b.writeUInt16BE(h,7);b.writeUInt16BE(w,9);return b};
const webp=(w,h)=>{const b=Buffer.alloc(30);b.write('RIFF',0,'latin1');b.writeUInt32LE(22,4);b.write('WEBP',8,'latin1');b.write('VP8X',12,'latin1');b.writeUInt32LE(10,16);b[24]=w-1;b.writeUInt16BE(0,25);b[27]=h-1;return b};
const gif=(w,h)=>{const b=Buffer.alloc(10);b.write('GIF89a',0,'latin1');b.writeUInt16LE(w,6);b.writeUInt16LE(h,8);return b};
const bmp=(w,h)=>{const b=Buffer.alloc(26);b.write('BM',0,'latin1');b.writeUInt32LE(40,14);b.writeInt32LE(w,18);b.writeInt32LE(h,22);return b};
const ico=entries=>{const b=Buffer.alloc(6+entries.length*16);b.writeUInt16LE(0,0);b.writeUInt16LE(1,2);b.writeUInt16LE(entries.length,4);entries.forEach(([w,h],i)=>{b[6+i*16]=w===256?0:w;b[7+i*16]=h===256?0:h});return b};
const svg=text=>Buffer.from(text,'utf8');

assert.deepEqual(DIM.imageDimensions(header(12,7)),{kind:'png',width:12,height:7});
assert.deepEqual(DIM.imageDimensions(jpeg(12,7)),{kind:'jpeg',width:12,height:7});
assert.deepEqual(DIM.imageDimensions(webp(12,7)),{kind:'webp',width:12,height:7});
assert.deepEqual(DIM.imageDimensions(gif(12,7)),{kind:'gif',width:12,height:7});
assert.deepEqual(DIM.imageDimensions(bmp(12,-7)),{kind:'bmp',width:12,height:7},'negative BMP height is read as pixels');
assert.deepEqual(DIM.imageDimensions(ico([[12,7]])),{kind:'ico',width:12,height:7});
assert.deepEqual(DIM.imageDimensions(ico([[16,16],[256,0]])),{kind:'ico',width:256,height:256},'ICO zero dimension means 256 and the largest entry wins');
assert.equal(DIM.imageDimensions(ico([[12,7]]).subarray(0,10)),null,'truncated ICO directory is refused');
assert.equal(DIM.imageDimensions(Buffer.from('ftypavis\0\0\0\0avif','latin1')),null,'sequence AVIF dimensions are deferred to the decoder check');
assert.deepEqual(DIM.svgDimensions(svg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 7"></svg>')),{kind:'svg',width:12,height:7});
assert.deepEqual(DIM.svgDimensions(svg('<svg width="100%" height="100%" viewBox="0 0 12 7"></svg>')),{kind:'svg',width:12,height:7},'percentage SVG sizes fall back to the viewBox');
assert.deepEqual(DIM.svgDimensions(svg('<svg width="20000" height="10"></svg>')),{kind:'svg',width:20000,height:10});
assert.equal(DIM.svgDimensions(svg('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),null,'missing SVG size is allowed to use the default canvas');
assert.equal(DIM.pictureFits({width:12,height:7}),true);
assert.equal(DIM.pictureFits({width:12,height:7},{edge:10,maxPixels:100}),false,'low test edge rejects an ordinary 12x7 picture');
assert.equal(DIM.pictureFits({width:12,height:7},{edge:20,maxPixels:50}),false,'low test pixel cap rejects an ordinary 12x7 picture');
assert.equal(DIM.pictureFits({width:9000,height:9000}),false,'64 MP default cap rejects a small header with huge dimensions');
assert.equal(DIM.pictureFits({width:16385,height:1}),false,'default edge cap');

assert.equal(GATE.checkBytes(33,{maxBytes:33}),null);
assert.equal(GATE.checkBytes(34,{maxBytes:33}),'pdfImageTooBig');
assert.equal(GATE.checkBytes(10,{remoteMaxBytes:9},true),'pdfImageTooBig');
assert.deepEqual(GATE.checkBlob(new Blob([header(12,7)],{type:'image/png'}),'png',{...GATE.DEFAULTS,maxBytes:20},'PNG'),{key:'pdfImageTooBig',format:'PNG'});
assert.equal(GATE.checkHeader(header(12,7),'png',{...GATE.DEFAULTS,edge:10}),'pdfImageTooBig');
assert.equal(GATE.checkHeader(header(12,7),'png'),null);
assert.equal(GATE.maxDataUrlLength({maxBytes:30}),40+1024);

(async()=>{
  // Favicon service checks header bounds before nativeImage.
  const {createWebsiteIconService}=require('../electron/site-icons.js');
  let iconDecodes=0;
  const iconNative={createFromBuffer:()=>{iconDecodes++;return {isEmpty:()=>false,resize:()=>({toDataURL:()=>'data:image/png;base64,AAAA'})}}};
  const responseFor=bytes=>async()=>new Response(bytes,{status:200,headers:{'content-type':'image/png'}});
  let icons=createWebsiteIconService(iconNative,{},()=>{},responseFor(header(12,7)));
  assert.match(await icons.download('https://site.example/favicon.png'),/^data:image\/png;base64,/);
  assert.equal(iconDecodes,1);
  icons=createWebsiteIconService(iconNative,{},()=>{},responseFor(header(9000,9000)));
  await assert.rejects(()=>icons.download('https://site.example/favicon.png'),/Oversized icon/);
  assert.equal(iconDecodes,1,'oversized favicon header never reaches nativeImage');
  icons=createWebsiteIconService(iconNative,{},()=>{},responseFor(svg('<svg width="20000" height="10"></svg>')));
  await assert.rejects(()=>icons.download('https://site.example/favicon.svg'),/Oversized icon/);
  assert.equal(iconDecodes,1,'oversized SVG favicon never reaches nativeImage');

  // Media panel: bounded HTTP stream, data URL bytes, and low header threshold before decode.
  const {registerMediaPanelIpc,readBoundedResponse}=require('../electron/media-panel-ipc.js');
  const handlers=new Map();
  let nativeDecodes=0;
  const wc={isDestroyed:()=>false,getURL:()=>'https://page.test/',session:{},executeJavaScript:async()=>''};
  const p={activeId:1,tabs:[{id:1,view:{webContents:wc}}]};
  let response=new Response(header(12,7),{status:200,headers:{'content-type':'image/png'}});
  const nativeImage={createFromBuffer:bytes=>{nativeDecodes++;return {isEmpty:()=>false,getSize:()=>({width:12,height:7}),toDataURL:()=>'data:image/png;base64,AAAA',toPNG:()=>Buffer.from([1]),resize:()=>({toPNG:()=>Buffer.from([1])})}}};
  const register=(imageLimits)=>registerMediaPanelIpc({handle:(name,fn)=>handlers.set(name,fn),mediaCatalog:{list:()=>[]},saveMedia:async()=>true,clipRecorder:{},sessionFetch:async()=>response,nativeImage,imageDecoder:async()=>({}),dialog:{},app:{getPath:()=>''},imageLimits});
  register(null);
  let r=await handlers.get('media-panel-image-data')(p,'https://page.test/pic.png');
  assert.equal(r.ok,true);assert.equal(nativeDecodes,1);
  response=new Response(header(9000,9000),{status:200,headers:{'content-type':'image/png'}});
  r=await handlers.get('media-panel-image-data')(p,'https://page.test/huge.png');
  assert.deepEqual(r,{ok:false,error:'screenshotEditTooLarge'});
  assert.equal(nativeDecodes,1,'huge media header never reaches nativeImage');
  response=new Response(header(12,7),{status:200,headers:{'content-type':'image/png'}});
  register({edge:10,maxPixels:100,editPixels:100,maxBytes:1024});
  r=await handlers.get('media-panel-image-data')(p,'https://page.test/small.png');
  assert.deepEqual(r,{ok:false,error:'screenshotEditTooLarge'},'low media threshold rejects an ordinary 12x7 header');
  assert.equal(nativeDecodes,1);
  register({maxBytes:16});
  response=new Response(header(12,7),{status:200,headers:{'content-type':'image/png'}});
  r=await handlers.get('media-panel-image-data')(p,'https://page.test/small.png');
  assert.deepEqual(r,{ok:false,error:'mediaPanelImageFailed'},'low byte cap rejects a normal 33-byte picture');
  r=await handlers.get('media-panel-image-data')(p,'data:image/png;base64,'+header(12,7).toString('base64'));
  assert.deepEqual(r,{ok:false,error:'mediaPanelImageFailed'},'low byte cap rejects a data URL before decode');
  assert.equal(nativeDecodes,1);
  let cancels=0,reads=0;
  const stream={ok:true,headers:{get:()=>null},body:{getReader:()=>({read:async()=>{reads++;return reads===1?{done:false,value:new Uint8Array(10)}:reads===2?{done:false,value:new Uint8Array(10)}:{done:true}},cancel:async()=>{cancels++},releaseLock(){}})}};
  assert.equal(await readBoundedResponse(stream,16),null,'streamed response over the byte cap returns null');
  assert.equal(reads,2,'reader stops at the first chunk beyond the cap');
  assert.equal(cancels,1,'over-limit reader is cancelled');
  response=stream;
  r=await handlers.get('media-panel-image-data')(p,'https://page.test/stream.png');
  assert.deepEqual(r,{ok:false,error:'mediaPanelImageFailed'});

  // Real WIC conversion with a tiny lowered pixel budget on the existing small TIFF fixture (Windows only).
  if(process.platform==='win32'){
    const IMG=require('../electron/pdf/pdf-image-convert.js'),FX=require('./pdf-image-fixtures.js');
    const tiff=Buffer.from(FX.tiff,'base64');IMG.setBackend(null);
    const low=await IMG.convert(tiff,'sample.tif',{maxPixels:1});
    assert.deepEqual([low.ok,low.error,low.messageKey],[false,'too-big','pdfImageTooBig'],'real WIC rejects the tiny TIFF frame under a 1-pixel test budget');
    const normal=await IMG.convert(tiff,'sample.tif');
    assert.equal(normal.ok,true);assert.equal(normal.images.length,2);
    normal.images.forEach((frame,i)=>{const size=DIM.imageDimensions(frame.bytes);assert.equal(size?.kind,'png');assert(DIM.pictureFits(size));console.log('WIC frame '+(i+1)+': '+size.width+'x'+size.height)});
  } else console.log('WIC real-conversion check skipped (not win32)');
  console.log('PASS image ingress A-6.5: header formats (ICO, SVG, negative BMP), low thresholds, PDF gate, favicon, media panel, WIC budget');
})().catch(error=>{console.error(error);process.exit(1)});
