'use strict';
// The shared budget applies to decoded picture dimensions. On paths where a
// reliable hint is available, make the same check before handing bytes to the UI.
const {imageDimensions,avifStillDimensions}=require('../capture/image-dimensions.js');
const {fixedSvgDimensions}=require('../capture/svg-dimensions.js');
const MAX_PICTURE_EDGE=16384,MAX_PICTURE_PIXELS=64000000;
const pictureFits=size=>Number.isInteger(size?.width)&&Number.isInteger(size?.height)&&size.width>0&&size.height>0&&size.width<=MAX_PICTURE_EDGE&&size.height<=MAX_PICTURE_EDGE&&size.width*size.height<=MAX_PICTURE_PIXELS;
function pictureHeaderFits(kind,bytes,fits=pictureFits){
 if(/^(png|jpeg|webp|gif|bmp|ico)$/.test(kind))return fits(imageDimensions(bytes));
 const isSvg=kind==='svg'||kind==='svg+xml';
 if(kind!=='avif'&&!isSvg)return true;
 // Only complete fixed-size SVG and the supported AVIF still layout provide a reliable hint.
 // Other ratios, styling, or layouts retain the existing renderer path.
 const b=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const size=isSvg?fixedSvgDimensions(b):avifStillDimensions(b);return !size||fits(size);
}
module.exports={MAX_PICTURE_EDGE,MAX_PICTURE_PIXELS,pictureFits,pictureHeaderFits};
