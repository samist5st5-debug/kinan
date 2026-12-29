import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {sep as pathSeparator} from 'node:path';
import {makeJpxScan} from './pdf-jpx-fixture.js';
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
let instantiations=0;
WebAssembly.instantiate=(...args)=>{instantiations++;return instantiate(...args)};
const task=pdfjs.getDocument({data:await makeJpxScan(),wasmUrl,useWasm:true,useWorkerFetch:false});
let timeout;
try{
 const readPixels=async()=>{
  const page=await (await task.promise).getPage(1),ops=await page.getOperatorList();
  const i=ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject);
  assert(i>=0,'the scan is present as a decoded image');
  const image=await new Promise(resolve=>page.objs.get(ops.argsArray[i][0],resolve));
  assert.equal(image.width,32);assert.equal(image.height,32);
  assert(image.data[0]<70&&image.data.at(-1)>220,'scan has dark and light halves, not a blank page');
  assert(instantiations>0,'the bundled WASM decoder was instantiated');
 };
 await Promise.race([readPixels(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('JPX decode timed out')),10000)})]);
 console.log('PASS offline JPX: bundled WASM decoded real fixture pixels.');
}finally{clearTimeout(timeout);WebAssembly.instantiate=instantiate;await task.destroy()}
