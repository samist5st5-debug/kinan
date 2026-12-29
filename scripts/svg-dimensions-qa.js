'use strict';
const assert=require('node:assert/strict');
const {fixedSvgDimensions:hint}=require('../electron/capture/svg-dimensions.js');
const {createImageDecoder}=require('../electron/image-decoder.js');
const dims='width="12px" height="7"';
const svg=(attrs=dims,body='<rect width="100%" height="100%" fill="green"/>')=>
 Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" '+attrs+'>'+body+'</svg>');
const good=svg();
assert.deepEqual(hint(good),{width:12,height:7});
assert.deepEqual(hint(svg("height='7px' width='12'",'<circle r="2"/>')),{width:12,height:7});
for(let i=0;i<good.length;i++)assert.equal(hint(good.subarray(0,i)),null);
const deferred=[
 svg('width="100%" height="100%" viewBox="0 0 12000 7000"'),
 svg('viewBox="0 0 12 7"'),svg(dims+' viewBox="0 0 12 7"'),
 svg('width="12em" height="7"'),svg('height="7"'),svg('height="0" width="12"'),
 svg(dims+' style="width:1px"'),svg(dims,'<style>svg{width:1px}</style>'),
 svg(dims,'<animate attributeName="width"/>'),svg(dims,'<use href="#a"/>'),
 svg(dims+' width="1"'),svg(dims,'<rect fill="url(#a)"/>'),
 svg(dims,'<rect>'),good.subarray(0,-1),Buffer.concat([good,good]),
 Buffer.concat([good,Buffer.alloc(32768,32)])
];
let opened=0,draws=0;
class Stub{
 constructor(){opened++}
 webContents={setWindowOpenHandler(){},on(){},session:{setPermissionRequestHandler(){}},
  executeJavaScript(){draws++;return null}};
 async loadURL(){}
 isDestroyed(){return false}
 destroy(){}
}
(async()=>{
 const decode=createImageDecoder(Stub);
 const full=(bytes,maxPixels=83)=>decode(bytes,{mode:'full',maxPixels});
 assert.deepEqual(await full(good),{tooLarge:true,width:12,height:7});
 assert.deepEqual(await full(svg('width="6001" height="4000"'),24000000),
  {tooLarge:true,width:6001,height:4000});
 assert.equal(opened,0);
 await full(good,84);
 await full(svg('width="6000" height="4000"'),24000000);
 await decode(good,{mode:'thumb',maxPixels:83});
 assert.equal(draws,3);
 for(const bytes of deferred){
  assert.equal(hint(bytes),null);
  const before=draws;
  await full(bytes);
  assert.equal(draws,before+1);
 }
 console.log('PASS SVG full preview limits, thumbnail and '+deferred.length+' unresolved cases');
})().catch(error=>{console.error(error);process.exitCode=1});
