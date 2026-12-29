'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'../ui/pdf-editor',file),'utf8');
const html=read('index.html');
assert(html.indexOf('src="pdf-geometry.js"')>=0&&html.indexOf('src="pdf-geometry.js"')<html.indexOf('src="pdf-editor.js"'));
assert(html.indexOf('src="pdf-geometry.js"')<html.indexOf('src="pdf-compose.js"'),'PDF composer opens after its geometry dependency');
const context={window:{}};
vm.runInNewContext(read('pdf-geometry.js'),context);
const {LINE_TOOLS,itemBounds,overflow,shiftItem,keepOnPage,placeBox,cropOf,turnQuarter,displaySize}=context.window.KinanPdfGeometry;
const page={w:120,h:90,rot:0};
for(const type of LINE_TOOLS){
 const line={type,x:-4,y:11,x2:36,y2:97};
 keepOnPage(page,line);
 assert.deepEqual(line,{type,x:0,y:4,x2:40,y2:90});
}
for(const item of [
 {type:'ink',x:0,y:0,strokes:[[[-2,9],[18,30]],[[23,97],[45,87]]]},
 {type:'polyline',x:0,y:0,points:[[45,11],[124,99],[80,27]]}
]){
 assert(overflow(page,itemBounds(item))>0);
 keepOnPage(page,item);
 assert.equal(overflow(page,itemBounds(item)),0);
 const original=JSON.stringify(item);
 shiftItem(item,-5,10);shiftItem(item,5,-10);
 assert.equal(JSON.stringify(item),original);
}
for(const rot of [0,90,180,270]){
 for(const x of [0,60,120])for(const y of [0,45,90]){
  const box=placeBox({...page,rot},{x,y},36,20);
  const bounds=itemBounds(box);
  assert(overflow(page,bounds)<1e-8);
  assert(Math.abs(bounds.x1-bounds.x0-(rot%180?20:36))<1e-8);
 }
}
assert.equal(placeBox(page,{x:200,y:150},150,140).x,0);
assert.deepEqual({...displaySize(page)},{w:120,h:90});
assert.deepEqual({...displaySize({...page,rot:90})},{w:90,h:120});
assert.equal(cropOf({crop:{l:.6,r:.5}}),null);
assert.deepEqual({...cropOf({crop:{l:.2,r:-.1,t:.1,b:0}})},{l:.2,t:.1,r:0,b:0});
const nodeGeometry=require('../ui/pdf-editor/pdf-geometry.js');
for(const [input,expected] of [
 [{l:Infinity},null],
 [{l:'0.2',r:NaN,b:-1},{l:.2,t:0,r:0,b:0}],
 [{l:.7,r:.4},null],
 [{t:.2,b:.35},{l:0,t:.2,r:0,b:.35}]
]){
 const item={crop:input},preview=cropOf(item),saved=nodeGeometry.cropOf(item);
 assert.deepEqual(preview?Object.assign({},preview):null,expected);
 assert.deepEqual(saved,expected);
}
const picture={type:'image',x:50,y:40,w:20,h:10,angle:0};
for(const angle of [90,180,-90,0]){
 turnQuarter(picture,page);assert.equal(picture.angle,angle);
 const b=itemBounds(picture);
 assert(Math.abs((b.x0+b.x1)/2-60)<1e-8&&Math.abs((b.y0+b.y1)/2-45)<1e-8);
}
console.log('PASS PDF geometry: rotated placement, line endpoints, ink, polyline, round trip and page edges');
