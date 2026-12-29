
'use strict';
// Synthetic clear HLS/DASH only. Run each revision in a new Node process for A/B memory sampling.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {HLSDownload,DASHDownload,parsePlaylist,parseMPD}=require(process.env.KINAN_MEDIA_QA_MODULE||'../electron/media-download.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-chunks-')),site='http://127.0.0.1:21491';
const KiB=1024,MiB=1024*1024,chunk=128*KiB;
const hashing=async file=>{const hash=createHash('sha256');for await(const b of fs.createReadStream(file))hash.update(b);return hash.digest('hex')};
const expected=(blocks)=>{const h=createHash('sha256');for(let [length,fill] of blocks){const b=Buffer.alloc(Math.min(chunk,length),fill);while(length){const n=Math.min(length,b.length);h.update(b.subarray(0,n));length-=n;}}return h.digest('hex')};
const fresh=()=>new Promise(resolve=>setImmediate(resolve));
const plan=(segments,map='')=>({segments,map,extension:'ts'});
const counts=new Map();
function fetchImpl(target,{signal,headers}){
 const key=new URL(target).pathname;const ranges=headers?.Range;counts.set(key,1+(counts.get(key)||0));
 const sizes={'/init':[24,8],'/big':[48*MiB,19],'/small':[MiB,3],'/retry':[3*MiB,211],'/cancel':[4*MiB,82],'/wrong':[5,7],'/dash':[257*KiB,18]};
 const [length,fill]=sizes[key];let sent=0;
 const body=new ReadableStream({async pull(c){
  await fresh();
  if(signal?.aborted){c.error(signal.reason);return}
  if(sent===length){c.close();return}
  const size=Math.min(length-sent,chunk);sent+=size;c.enqueue(Buffer.alloc(size,fill));
 }});
 return Promise.resolve(new Response(body,{status:ranges?206:200,headers:ranges?{'content-range':'bytes 0-5/6'}:{}}));
}
async function run({label,paths,kind=HLSDownload,map='',maxBytes,hook=null}){
 const out=path.join(root,label+'.ts'),item=new kind({url:site+'/manifest',fetchImpl,maxBytes});
 item.plan=plan(paths.map(x=>typeof x==='string'?{url:site+x}:{url:site+x.path,range:x.range}),map?site+map:'');item.setSavePath(out);
 const measures={start:process.memoryUsage(),rss:0,arrayBuffers:0};
 function sample(){const m=process.memoryUsage();measures.rss=Math.max(measures.rss,m.rss);measures.arrayBuffers=Math.max(measures.arrayBuffers,m.arrayBuffers);}
 item.on('updated',()=>{sample();hook?.(item)});const poll=setInterval(sample,3);
 await item.start();clearInterval(poll);sample();
 assert(!fs.readdirSync(root).some(n=>n.endsWith('.part')),'no partial files remain');
 return {item,out,measures};
}
(async()=>{
 if(global.gc)global.gc();
 const big=await run({label:'bounded',paths:['/big'],map:'/init'});
 assert.equal(big.item.getState(),'completed');assert.equal(big.item.getReceivedBytes(),48*MiB+24);assert.equal(await hashing(big.out),expected([[24,8],[48*MiB,19]]));
 console.log('MEASURE '+JSON.stringify({bytes:48*MiB+24,peakArrayBufferMiB:+((big.measures.arrayBuffers-big.measures.start.arrayBuffers)/MiB).toFixed(2),peakRssMiB:+((big.measures.rss-big.measures.start.rss)/MiB).toFixed(2)}));
 let paused=false;
 const retry=await run({label:'resume',paths:['/small','/retry'],hook:item=>{
  if(!paused&&item.received===MiB&&item.pending>0){paused=true;item.pause();setTimeout(()=>item.resume(),15);}
 }});
 assert(paused);assert.equal(counts.get('/retry'),2);assert.equal(retry.item.getState(),'completed');assert.equal(await hashing(retry.out),expected([[MiB,3],[3*MiB,211]]));
 const cancelled=await run({label:'cancelled',paths:['/cancel'],hook:item=>{if(item.pending>0&&!item.cancelled)item.cancel()}});
 assert.equal(cancelled.item.getState(),'cancelled');assert(!fs.existsSync(cancelled.out));
 const wrong=await run({label:'wrong',paths:[{path:'/wrong',range:{start:0,length:6}}]});
 assert.equal(wrong.item.error,'media-range-size');assert(!fs.existsSync(wrong.out));
 const capped=await run({label:'cap',paths:['/small'],maxBytes:33*KiB});
 assert.equal(capped.item.error,'media-too-large');assert(!fs.existsSync(capped.out));
 const dash=await run({label:'dash',paths:['/dash'],kind:DASHDownload});
 assert.equal(dash.item.getState(),'completed');assert.equal(await hashing(dash.out),expected([[257*KiB,18]]));
 assert.throws(()=>parsePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\npart.ts\n#EXT-X-ENDLIST',site),/media-encrypted/);
 assert.throws(()=>parseMPD('<MPD><ContentProtection/></MPD>',site),/media-encrypted/);
 console.log('PASS HLS/DASH byte identity, init, pause/refetch without duplication, cancel, byte range, limit and encrypted-source refusal.');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{
 for(const f of fs.readdirSync(root))fs.rmSync(path.join(root,f),{force:true});
 fs.rmdirSync(root);
});
