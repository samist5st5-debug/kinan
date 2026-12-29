'use strict';
// Synthetic 32x32 bilevel scan. The generic region uses the MMR strip of a
// two-tone TIFF generated locally (Pillow, Group 4); no external document.
const {PDFDocument,PDFName}=require('../vendor/pdf/pdf-lib.min.js');
const size=32;
function segment(id,type,body){
 const header=Buffer.alloc(11);
 header.writeUInt32BE(id,0);header[4]=type;header[6]=1; // page association; no references
 header.writeUInt32BE(body.length,7);
 return Buffer.concat([header,body]);
}
async function makeJbig2Scan(pages=1){
 const info=Buffer.alloc(19),region=Buffer.alloc(18);
 for(const data of [info,region]){
  data.writeUInt32BE(size,0);data.writeUInt32BE(size,4);
 }
 region[17]=1; // MMR generic-region data, at (0, 0)
 const mmr=Buffer.from('3502ffffffffffffffff80080080','hex');
 const bytes=Buffer.concat([
  segment(1,48,info),segment(2,38,Buffer.concat([region,mmr])),segment(3,49,Buffer.alloc(0))
 ]);
 const doc=await PDFDocument.create(),ctx=doc.context;
 const image=ctx.register(ctx.stream(bytes,{Type:'XObject',Subtype:'Image',Width:size,Height:size,ColorSpace:'DeviceGray',BitsPerComponent:1,Filter:'JBIG2Decode'}));
 for(let i=0;i<pages;i++){
  const page=doc.addPage([256,256]);
  page.node.set(PDFName.of('Resources'),ctx.obj({XObject:{Scan:image}}));
  page.node.set(PDFName.of('Contents'),ctx.register(ctx.flateStream('q 256 0 0 256 0 0 cm /Scan Do Q')));
 }
 return doc.save();
}
module.exports={makeJbig2Scan};
