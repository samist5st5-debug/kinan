import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {sep as pathSeparator} from 'node:path';
import {readFileSync} from 'node:fs';
import {makeJbig2Scan} from './pdf-jbig2-fixture.js';
// PDF.js imports DOM primitives even though this source-only test reads the decoded pixels, not a canvas.
globalThis.DOMMatrix??=class {};
Uint8Array.prototype.toHex??=function(){return Buffer.from(this).toString('hex')};
Map.prototype.getOrInsertComputed??=function(key,make){
 if(!this.has(key))this.set(key,make(key));
 return this.get(key);
};
const pdfjs=await import('../vendor/pdf/pdfjs/pdf.min.mjs');
pdfjs.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdf/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
const wasmUrl=fileURLToPath(new URL('../vendor/pdf/pdfjs/wasm/',import.meta.url)).split(pathSeparator).join('/');
const instantiate=WebAssembly.instantiate;
const decoder=readFileSync(new URL('../vendor/pdf/pdfjs/wasm/jbig2.wasm',import.meta.url));
let usedBundledDecoder=false;
WebAssembly.instantiate=(source,...args)=>{
 if(ArrayBuffer.isView(source)&&decoder.equals(Buffer.from(source.buffer,source.byteOffset,source.byteLength))) usedBundledDecoder=true;
 return instantiate(source,...args);
};
const task=pdfjs.getDocument({data:await makeJbig2Scan(),wasmUrl,useWasm:true,useWorkerFetch:false});
let timeout;
try{
 const readPixels=async()=>{
  const page=await (await task.promise).getPage(1),ops=await page.getOperatorList();
  const i=ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject);
  assert(i>=0,'the scan is present as a decoded image');
  const image=await new Promise(resolve=>page.objs.get(ops.argsArray[i][0],resolve));
  assert.equal(image.width,32);assert.equal(image.height,32);
  // Each row has 16 white and 16 black packed 1-bit pixels.
  assert.deepEqual(Buffer.from(image.data),Buffer.from('ffff0000'.repeat(32),'hex'),'all packed scan pixels match the fixture');
  assert(usedBundledDecoder,'the bundled JBIG2 WASM decoder was instantiated');
 };
 await Promise.race([readPixels(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('JBIG2 decode timed out')),10000)})]);
 console.log('PASS offline JBIG2: bundled WASM decoded real fixture pixels.');
}finally{clearTimeout(timeout);WebAssembly.instantiate=instantiate;await task.destroy()}
