'use strict';
// Synthetic 32×32 JPEG 2000 scan with dark and light halves; reused by the two ordinary QA paths.
const {PDFDocument,PDFName}=require('../vendor/pdf/pdf-lib.min.js');
async function makeJpxScan(pages=1){
  const doc=await PDFDocument.create(),ctx=doc.context;
  const data=Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAIAAAACAAAwcHAAAAAAAPY29scgEAAAAAABAAAAFSanAyY/9P/1EALwAAAAAAIAAAACAAAAAAAAAAAAAAACAAAAAgAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAywAB/5PPtAgHP8fUBAh7w+cEBX/PwAgBr8/ACAHzz8AIAtfH2goACBNwMz/H2goACBNuuTHH2goACCBtFw/H2hQAFyrhNmhU98dg6sfaFAAXKuE2Zyn14dZ/x9oQABcsc3YXFdlyz8BAIW4NIy4yFrJWhVE4SEULf8faFgAhbgftiC8i2AAAL8faFAAhbgegX2XZIljfx9oYADXyP6q7CnADCP0KkMfaEgA18j+qsIjYSEvH2hYANfI/4uCNFgAAYR//2Q==','base64');
  const image=ctx.register(ctx.stream(data,{Type:'XObject',Subtype:'Image',Width:32,Height:32,ColorSpace:'DeviceRGB',BitsPerComponent:8,Filter:'JPXDecode'}));
  for(let i=0;i<pages;i++){
   const page=doc.addPage([256,256]);
   page.node.set(PDFName.of('Resources'),ctx.obj({XObject:{Scan:image}}));
   const content=ctx.register(ctx.flateStream('q 256 0 0 256 0 0 cm /Scan Do Q'));
   page.node.set(PDFName.of('Contents'),content);
  }
  return doc.save();
}
module.exports={makeJpxScan};
