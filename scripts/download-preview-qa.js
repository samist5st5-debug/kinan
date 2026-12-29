'use strict';
const assert=require('node:assert/strict');
const {createDownloadPreview,previewKind,MAX_IMAGE_BYTES,MAX_RESULT_BYTES}=require('../electron/download-preview.js');
assert.equal(previewKind('C:\\d\\photo.JPG'),'image');
for(const name of ['a.jpeg','a.png','a.webp','a.gif','a.bmp'])assert.equal(previewKind(name),'image');
for(const name of ['a.pdf','a.zip','a.exe','noext','a.svg'])assert.equal(previewKind(name),'icon','only raster images are decoded: '+name);
const calls={create:0,thumb:0,icon:0};
const picture=(width,height,bytes=1000)=>({isEmpty:()=>false,getSize:()=>({width,height}),resize:size=>picture(size.width,size.height,bytes),toJPEG:()=>Buffer.alloc(bytes,7)});
const empty={isEmpty:()=>true,getSize:()=>({width:0,height:0})};
const files=new Map(),testPictures=new Map();
let releaseStat;
let releaseRead,opened=0,closed=0,requested=0;
const fs={promises:{open:async file=>{
  opened++;let reads=0;
  return {
    async read(buffer,offset,length,position){
      reads++;requested=Math.max(requested,position+length);
      if(file==='broken.png')throw Error('EIO');
      if(file==='delay.png'&&!offset)await new Promise(resolve=>{releaseRead=resolve});
      const bytesRead=Math.min(length,2048);
      buffer.fill(7,offset,offset+bytesRead);
      testPictures.get(file)?.copy(buffer,offset,position,position+bytesRead);
      return {bytesRead};
    },
    async stat(){
      if(file==='swapped.png')return stat({ino:2n});
      if(file==='device.png')return stat({isFile:()=>false});
      return reads&&file==='growth.png'?stat({size:MAX_IMAGE_BYTES+1}):files.get(file)},
    async close(){closed++}
  };
},lstat:async file=>{
  if(file==='waiting.png'&&!releaseStat)await new Promise(resolve=>{releaseStat=resolve});
  const found=files.get(file);if(!found)throw Error('ENOENT');return found;
}}};
const stat=(extra={})=>({isFile:()=>true,isSymbolicLink:()=>false,dev:1n,ino:1n,mtimeNs:1n,ctimeNs:1n,size:5000,...extra});
const app={getFileIcon:async()=>{calls.icon++;return{isEmpty:()=>false,toDataURL:()=>'data:image/png;base64,ICON'}}};
function service(nativeImage,limits){return createDownloadPreview({fs,nativeImage,app,limits})}
(async()=>{
  files.set('p.png',stat());
  let nativeImage={createFromBuffer:()=>{calls.create++;return picture(640,320)}};
  let preview=service(nativeImage);
  const first=await preview.preview('p.png');
  assert(/^data:image\/jpeg;base64,/.test(first),'an image gets a real thumbnail');
  assert.equal(calls.icon,0,'no system icon when the thumbnail works');
  await preview.preview('p.png');assert.equal(calls.create,1,'the same file and time are served from the cache');
  files.set('p.png',stat({mtimeNs:2n}));await preview.preview('p.png');assert.equal(calls.create,2,'a changed file is read again');
  assert.equal(opened,2,'cache hit avoids reopening the image');
  let decoded;
  const slow=service({createFromBuffer:data=>{decoded=data;return picture(40,30)}});
  files.set('delay.png',stat());
  const pending=slow.preview('delay.png');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof releaseRead,'function');
  assert.equal(decoded,undefined,'never decode before the bytes arrive');
  releaseRead();
  assert.match(await pending,/^data:image\/jpeg/);
  assert.deepEqual(decoded,Buffer.alloc(5000,7),'partial reads fill the buffer');
  decoded=undefined;
  for(const file of ['growth.png','broken.png']){
    requested=0;
    files.set(file,stat({size:32}));
    assert.equal(await slow.preview(file),'data:image/png;base64,ICON');
    assert.equal(requested,32,'read bounded by original size even on growth');
    assert.equal(decoded,undefined);
    assert.equal(closed,opened,'close on failure or growth');
  }
  for(const file of ['swapped.png','device.png']){
    files.set(file,stat());requested=0;
    await slow.preview(file);
    assert.equal(requested,0,'reject changed identity or non-file before reading');
    assert.equal(opened,closed);
  }
  files.set('swap.webp',stat());
  let fallback=0;
  const swap=service({
    createFromBuffer(){files.set('swap.webp',stat({ino:9n}));return empty},
    async createThumbnailFromPath(){fallback++;return picture(30,30)}
  });
  assert.equal(await swap.preview('swap.webp'),'');
  assert.equal(fallback,0,'do not hand a replacement path to the shell');
  files.set('late.webp',stat());
  const late=service({createFromBuffer:()=>empty,async createThumbnailFromPath(){
    files.set('late.webp',stat({isSymbolicLink:()=>true}));return picture(30,30);
  }});
  assert.equal(await late.preview('late.webp'),'','discard shell result on path change');
  let scale;
  files.set('test@2x.png',stat());
  await service({createFromBuffer(_data,options){scale=options.scaleFactor;return picture(30,30)}}).preview('test@2x.png');
  assert.equal(scale,2);
  const header=Buffer.alloc(33);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(header);header.write('IHDR',12);header.writeUInt32BE(12,16);header.writeUInt32BE(7,20);
  testPictures.set('small.png',header);files.set('small.png',stat({size:33}));
  let pictureCalls=0;const decoder={createFromBuffer(){pictureCalls++;return picture(12,7)}};
  assert.equal(await service(decoder,{edge:10,maxPixels:100}).preview('small.png'),'data:image/png;base64,ICON');
  assert.equal(pictureCalls,0,'a reduced test budget refuses a recognized image before decoder invocation');
  assert.match(await service(decoder).preview('small.png'),/^data:image\/jpeg;base64,/);
  assert.equal(pictureCalls,1,'the original budget still decodes the same ordinary picture');
  const before=opened;
  // everything that is not a plain, small, readable image falls back silently
  files.set('doc.pdf',stat());assert.equal(await preview.preview('doc.pdf'),'data:image/png;base64,ICON','non-images get the system icon');
  files.set('big.png',stat({size:MAX_IMAGE_BYTES+1}));calls.create=0;assert.equal(await preview.preview('big.png'),'data:image/png;base64,ICON');assert.equal(calls.create,0,'oversized images are never decoded');
  files.set('dir',stat({isFile:()=>false}));assert.equal(await preview.preview('dir'),'','directories are refused');
  files.set('link.png',stat({isSymbolicLink:()=>true}));assert.equal(await preview.preview('link.png'),'','symbolic links are refused');
  assert.equal(await preview.preview('missing.png'),'','a deleted file does not throw');
  assert.equal(opened,before,'ineligible files are never opened');
  // undecodable image: the shell thumbnail is tried, then the system icon
  files.set('odd.webp',stat());
  preview=service({createFromBuffer:()=>empty,createThumbnailFromPath:async()=>{calls.thumb++;return picture(300,300)}});
  assert(/^data:image\/jpeg/.test(await preview.preview('odd.webp')),'the shell thumbnail covers formats the decoder misses');
  files.set('bad.webp',stat());
  preview=service({createFromBuffer:()=>empty,createThumbnailFromPath:async()=>{throw Error('no thumbnail')}});
  assert.equal(await preview.preview('bad.webp'),'data:image/png;base64,ICON','a failing thumbnail falls back to the icon');
  files.set('huge.png',stat());
  preview=service({createFromBuffer:()=>picture(50,50,MAX_RESULT_BYTES+1)});
  assert.equal(await preview.preview('huge.png'),'data:image/png;base64,ICON','an oversized thumbnail is dropped');
  const smallSource=picture(40,30);let resized=0;smallSource.resize=()=>{resized++;return smallSource};
  files.set('tiny.png',stat());preview=service({createFromBuffer:()=>smallSource});await preview.preview('tiny.png');assert.equal(resized,0,'images that are already small are not scaled up');
  const sizes=[];files.set('wide.png',stat());
  preview=service({createFromBuffer:()=>({...picture(1280,320),resize:size=>{sizes.push(size);return picture(size.width,size.height)}})});
  await preview.preview('wide.png');assert.deepEqual([sizes[0].width,sizes[0].height],[256,64],'the shorter side becomes 64px');
  files.set('waiting.png',stat());
  const wait=service({createFromBuffer:()=>picture(40,30)}).preview('waiting.png');
  assert.equal(typeof releaseStat,'function','metadata lookup starts asynchronously');
  let settled=false;void wait.then(()=>{settled=true});
  await Promise.resolve();assert.equal(settled,false);
  releaseStat();
  assert.match(await wait,/^data:image\/jpeg/);
  console.log('OK download previews: raster thumbnails, system icons, size/symlink/missing guards, cache, silent fallbacks.');
})().catch(error=>{console.error(error);process.exit(1)});
