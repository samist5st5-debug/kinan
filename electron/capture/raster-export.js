'use strict';
// Electron on Windows supplies premultiplied BGRA. Encode in bands so the
// main loop can service window events without holding another full canvas.
async function encodeRaster(format,image){
 const {width:w,height:h}=image.getSize();
 const pixels=image.toBitmap();
 if(pixels.length!==w*h*4||w>65535||h>65535)throw Error('invalid raster');
 const gif=format==='gif',bmp=format==='bmp';
 const stride=bmp?Math.ceil(w*3/4)*4:w*3;
 const offset=bmp?54:128;
 const out=Buffer.alloc(gif?810+Math.ceil(w*h*1.15):offset+stride*h);
 const u16=(p,v)=>out.writeUInt16LE(v,p),u32=(p,v)=>out.writeUInt32LE(v,p);
 let pos=0,block=0,bits=0,used=0,count=0;
 function byte(v){
  if(!block||out[block]===255)block=pos++;
  out[block]++;out[pos++]=v;
 }
 function code(v){
  bits|=v<<used;used+=9;
  while(used>=8){byte(bits&255);bits>>>=8;used-=8}
 }
 if(gif){
  out.write('GIF89a');u16(6,w);u16(8,h);out[10]=247;
  for(let i=0;i<256;i++){
   out[13+3*i]=Math.round((i>>5)*255/7);
   out[14+3*i]=Math.round(((i>>2)&7)*255/7);out[15+3*i]=(i&3)*85;
  }
  out[781]=44;u16(786,w);u16(788,h);out[791]=8;pos=792;
 }else if(bmp){
  out.write('BM');u32(2,out.length);u32(10,54);u32(14,40);u32(18,w);u32(22,h);u16(26,1);u16(28,24);
 }else if(format==='tiff'){
  out.write('II');u16(2,42);u32(4,8);
  const tags=[[256,4,w],[257,4,h],[258,3,122],[259,3,1],[262,3,2],[273,4,offset],[277,3,3],[278,4,h],[279,4,stride*h]];
  u16(8,tags.length);
  tags.forEach(([tag,type,value],i)=>{const p=10+i*12;u16(p,tag);u16(p+2,type);u32(p+4,tag===258?3:1);u32(p+8,value)});
  u16(122,8);u16(124,8);u16(126,8);
 }else throw Error('unknown format');
 for(let y=0;y<h;y++){
  let j=offset+(bmp?h-1-y:y)*stride;
  for(let i=y*w*4,end=i+w*4;i<end;i+=4){
   const white=255-pixels[i+3],b=pixels[i]+white,g=pixels[i+1]+white,r=pixels[i+2]+white;
   if(gif){
    // Clear before dictionary growth changes the nine-bit code width.
    if(count++%250===0)code(256);
    code((r&224)|((g&224)>>3)|(b>>6));
   }else{out[j++]=bmp?b:r;out[j++]=g;out[j++]=bmp?r:b}
  }
  if(y%64===63)await new Promise(resolve=>setImmediate(resolve));
 }
 if(!gif)return out;
 code(257);if(used)byte(bits);out[pos++]=0;out[pos++]=59;
 return out.subarray(0,pos);
}
module.exports={encodeRaster};
