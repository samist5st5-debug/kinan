'use strict';
// Run the main-process copy helper against test doubles, without networking or decoding real files.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
const code=main.slice(main.indexOf('async function copyImageFrom'),main.indexOf('const {popupNativeMenu'));
const {imageDimensions:copyImageDimensions,pictureFits:copyPictureFits}=require('../ui/image-dimensions.js');
const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
const decoded=[],written=[];
const image={isEmpty:()=>false};
const wc={isDestroyed:()=>false,getURL:()=>'https://example.test/'};
let response,bodyCancelled=0,readCancelled=0,released=0;
const make=(chunks,length)=>{
 let i=0;
 return {ok:true,headers:{get:()=>length},body:{cancel:async()=>{bodyCancelled++},getReader:()=>({
  read:async()=>i<chunks.length?{value:chunks[i++],done:false}:{done:true},
  cancel:async()=>{readCancelled++},releaseLock:()=>{released++}
 })}};
};
const fn=vm.runInNewContext(code+'\ncopyImageFrom',{
 Buffer,MAX_COPY_IMAGE_BYTES:64,MAX_COPY_IMAGE_DATA_URL:200,safeWebURL:url=>url.startsWith('https:'),
 copyImageDimensions,copyPictureFits,
 sessionFetch:async()=>response,
 nativeImage:{createFromBuffer:buf=>{decoded.push(buf);return image},createFromDataURL:url=>{decoded.push(url);return image}},
 clipboard:{writeImage:value=>written.push(value)}
});
(async()=>{
 const hdr=header(12,7);
 const data='data:image/png;base64,'+hdr.toString('base64');
 assert.equal(await fn(wc,data),true);
 assert.equal(await fn(wc,data,{edge:10,maxPixels:100}),false,'low test threshold rejects an ordinary 12x7 picture before native decode');
 assert.equal(await fn(wc,'data:image/png;base64,'+header(9000,9000).toString('base64')),false,'huge header is rejected before native decode');
 assert.equal(decoded.length,1,'only the accepted data URL reached nativeImage');
 response=make([hdr.subarray(0,16),hdr.subarray(16)],null);
 assert.equal(await fn(wc,'https://example.test/image'),true);
 assert.deepEqual(decoded,[data,hdr]);
 assert.deepEqual(written,[image,image]);
 response=make([header(9000,9000)],null);
 assert.equal(await fn(wc,'https://example.test/image'),false,'huge HTTP header is rejected before nativeImage');
 assert.equal(decoded.length,2);
 assert.equal(await fn(wc,'data:image/gif;base64,'+'a'.repeat(200)),false);
 response=make([hdr],70);
 assert.equal(await fn(wc,'https://example.test/image'),false);
 assert.equal(bodyCancelled,1);
 response=make([hdr,Buffer.alloc(40)],null);
 assert.equal(await fn(wc,'https://example.test/image'),false);
 assert.equal(readCancelled,1);
 assert.equal(released,3);
 assert.equal(decoded.length,2,'only approved input reaches nativeImage');
 console.log('PASS copy image: bounded data URL and streamed response, header bounds before native decode, low test threshold, clipboard behavior unchanged for normal input.');
})().catch(error=>{console.error(error);process.exitCode=1});
