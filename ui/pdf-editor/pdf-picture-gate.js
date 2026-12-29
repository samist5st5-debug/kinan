(function(root){
'use strict';
// Limits shared by the PDF editor page and its main process: bytes at the entry, then dimensions from the
// header before any decode. Limits are passed in so tests use a low budget with ordinary tiny pictures.
const DIM=root.KinanImageDimensions||(typeof require==='function'?require('../image-dimensions.js'):null);
const DEFAULTS=Object.freeze({edge:16384,maxPixels:64000000,maxBytes:40*1024*1024,remoteMaxBytes:25*1024*1024});
function limits(overrides){return {...DEFAULTS,...(overrides||{})}}
function formatOf(kind,label){return label||String(kind||'').toUpperCase()}
function checkBytes(size,lim=DEFAULTS,remote=false){
 const max=remote?lim.remoteMaxBytes:lim.maxBytes;
 return Number.isFinite(size)&&size>0&&size<=max?null:'pdfImageTooBig';
}
function checkHeader(bytes,kind,lim=DEFAULTS){
 if(!DIM)return null;
 const size=DIM.imageDimensions(bytes);
 return size&&!DIM.pictureFits(size,lim)?'pdfImageTooBig':null;
}
function checkBlob(blob,kind,lim=DEFAULTS,label=''){
 const bySize=checkBytes(blob?.size,lim);
 return bySize?{key:bySize,format:formatOf(kind,label)}:null;
}
function maxDataUrlLength(lim=DEFAULTS){
 return Math.ceil(lim.maxBytes/3)*4+1024;
}
const api={DEFAULTS,limits,checkBytes,checkHeader,checkBlob,maxDataUrlLength,formatOf};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.KinanPdfPictureGate=api;
})(typeof globalThis==='object'?globalThis:this);
