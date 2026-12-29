(function(root){
'use strict';

// Header-only dimensions for image entries. No bitmap is decoded here.
const DEFAULT_LIMITS=Object.freeze({edge:16384,maxPixels:64000000});
const pngMagic=[137,80,78,71,13,10,26,10];
const SOF=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
function pictureFits(size,limits=DEFAULT_LIMITS){
 if(!size||typeof size.width!=='number'||typeof size.height!=='number')return false;
 if(!Number.isFinite(size.width)||!Number.isFinite(size.height)||size.width<=0||size.height<=0)return false;
 const edge=Number.isFinite(limits?.edge)&&limits.edge>0?limits.edge:DEFAULT_LIMITS.edge;
 const maxPixels=Number.isFinite(limits?.maxPixels)&&limits.maxPixels>0?limits.maxPixels:DEFAULT_LIMITS.maxPixels;
 return size.width<=edge&&size.height<=edge&&size.width*size.height<=maxPixels;
}
function imageDimensions(bytes){
 if(!ArrayBuffer.isView(bytes)||bytes.BYTES_PER_ELEMENT!==1)return null;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const ascii=(start,end)=>String.fromCharCode(...bytes.subarray(start,end));
 if(bytes.length>=24&&pngMagic.every((byte,i)=>bytes[i]===byte)&&ascii(12,16)==='IHDR')
  return {kind:'png',width:view.getUint32(16,false),height:view.getUint32(20,false)};
 if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216){
  let at=2;
  while(at+3<bytes.length){
   if(bytes[at++]!==255)return null;
   while(bytes[at]===255)at++;
   const marker=bytes[at++];
   if(marker===0xda||marker===0xd9||at+2>bytes.length)return null;
   if(marker===1||(marker>=0xd0&&marker<=0xd7))continue;
   const size=view.getUint16(at,false);
   if(size<2||size>bytes.length-at)return null;
   if(SOF.has(marker))return size>=8?{kind:'jpeg',width:view.getUint16(at+5,false),height:view.getUint16(at+3,false)}:null;
   at+=size;
  }
  return null;
 }
 if(bytes.length>=20&&ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP'){
  const kind=ascii(12,16),size=view.getUint32(16,true),limit=view.getUint32(4,true)+8;
  if(limit>bytes.length||limit<20||size>limit-20)return null;
  if(kind==='VP8X'&&size>=10)return {kind:'webp',width:(bytes[24]+256*bytes[25]+65536*bytes[26])+1,height:(bytes[27]+256*bytes[28]+65536*bytes[29])+1};
  if(kind==='VP8L'&&size>=5&&bytes[20]===0x2f){
   const packed=view.getUint32(21,true);
   return {kind:'webp',width:(packed&0x3fff)+1,height:((packed>>>14)&0x3fff)+1};
  }
  if(kind==='VP8 '&&size>=10&&bytes[23]===0x9d&&bytes[24]===0x01&&bytes[25]===0x2a)
   return {kind:'webp',width:view.getUint16(26,true)&0x3fff,height:view.getUint16(28,true)&0x3fff};
  return null;
 }
 if(bytes.length>=10&&/^GIF8[79]a$/.test(ascii(0,6)))
  return {kind:'gif',width:view.getUint16(6,true),height:view.getUint16(8,true)};
 if(bytes.length>=26&&ascii(0,2)==='BM'){
  const size=view.getUint32(14,true);
  if(size===12)return {kind:'bmp',width:view.getUint16(18,true),height:view.getUint16(20,true)};
  if(size>=40){const width=view.getInt32(18,true),height=Math.abs(view.getInt32(22,true));if(width>0&&height>0)return {kind:'bmp',width,height}}
  return null;
 }
 if(bytes.length>=6&&view.getUint16(0,true)===0&&view.getUint16(2,true)===1){
  const count=view.getUint16(4,true),entries=Math.min(count,256);
  if(!count||bytes.length<6+entries*16)return null;
  let width=0,height=0;
  for(let i=0;i<entries;i++){
   const at=6+i*16,w=bytes[at]||256,h=bytes[at+1]||256;
   if(w>width)width=w;if(h>height)height=h;
  }
  return width&&height?{kind:'ico',width,height}:null;
 }
 return null;
}
function svgDimensions(bytes,fixedOnly=false){
 if(!ArrayBuffer.isView(bytes)||bytes.BYTES_PER_ELEMENT!==1||typeof TextDecoder!=='function')return null;
 let text='';try{text=new TextDecoder().decode(bytes.subarray(0,Math.min(bytes.length,8192)))}catch{return null}
 const m=/<svg\b([^>]*)>/i.exec(text);if(!m)return null;
 const attrs=m[1];
 const attr=name=>{const a=new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))','i').exec(attrs);return a?(a[1]??a[2]??a[3]??''):''};
 const length=raw=>{const v=/^\s*([0-9]*\.?[0-9]+)\s*(?:px)?\s*$/i.exec(String(raw||''));return v?Number(v[1]):0};
 const vb=String(attr('viewBox')||'').trim().split(/[\s,]+/).map(Number);
 const vbw=vb.length===4&&vb[2]>0&&vb[3]>0?vb[2]:0,vbh=vbw?vb[3]:0;
 let width=length(attr('width')),height=length(attr('height'));
 if(fixedOnly&&(!width||!height||/\bstyle\s*=|<(?:style|animate|set)\b/i.test(text)))return null;
 if(!width&&vbw)width=vbw;if(!height&&vbh)height=vbh;
 return width>0&&height>0?{kind:'svg',width,height}:null;
}
// A size hint only, never proof of decodability. Support one av01 item with
// one file extent, v0 associations and ordinary 32-bit boxes. Otherwise defer.
function avifStillDimensions(bytes){
 if(!(bytes instanceof Uint8Array))return null;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const offset=(b,i)=>b.byteOffset-bytes.byteOffset+i;
 const u32=(b,i)=>view.getUint32(offset(b,i)),u16=(b,i)=>view.getUint16(offset(b,i));
 const ascii=(b,start,end)=>String.fromCharCode(...b.subarray(start,end));
 function boxes(data){
  const out=[];
  for(let at=0;at<data.length;){
   if(out.length>=128||data.length-at<8)return null;
   const n=u32(data,at);
   if(n<8||n>data.length-at)return null;
   out.push({type:ascii(data,at+4,at+8),body:data.subarray(at+8,at+n)});
   at+=n;
  }
  return out;
 }
 function one(list,type){
  const matches=list?.filter(b=>b.type===type);
  return matches?.length===1?matches[0].body:null;
 }
 const top=boxes(bytes),brand=one(top,'ftyp'),meta=one(top,'meta'),data=one(top,'mdat');
 if(top?.length!==3||top[0].type!=='ftyp'||!brand||brand.length<12||brand.length>256||
    brand.length%4||ascii(brand,0,4)!=='avif'||ascii(brand,0,brand.length).includes('avis')||
    !meta||meta.length<4||u32(meta,0)!==0||!data?.length)return null;
 const children=boxes(meta.subarray(4)),pitm=one(children,'pitm'),info=one(children,'iinf');
 if(!pitm||pitm.length!==6||u32(pitm,0)!==0||!info||info.length<6||
    u32(info,0)!==0||u16(info,4)!==1)return null;
 const id=u16(pitm,4),entries=boxes(info.subarray(6)),item=one(entries,'infe');
 if(!id||entries?.length!==1||!item||item.length<13||u32(item,0)!==0x02000000||
    u16(item,4)!==id||u16(item,6)!==0||ascii(item,8,12)!=='av01')return null;
 const loc=one(children,'iloc');
 if(!loc||loc.length!==22||u32(loc,0)!==0||u16(loc,4)!==0x4400||
    u16(loc,6)!==1||u16(loc,8)!==id||u16(loc,10)!==0||
    u16(loc,12)!==1||u32(loc,14)!==data.byteOffset-bytes.byteOffset||
    u32(loc,18)!==data.length)return null;
 const iprp=one(children,'iprp'),parts=iprp&&boxes(iprp);
 if(parts?.length!==2||parts[0].type!=='ipco'||parts[1].type!=='ipma')return null;
 const props=boxes(parts[0].body),map=parts[1].body;
 if(!props||map.length<11||u32(map,0)!==0||u32(map,4)!==1||
    u16(map,8)!==id||map.length!==11+map[10])return null;
 let size=null;
 for(const association of map.subarray(11)){
  // Property indices are one-based, including unknown boxes. Bit 7 is essential.
  const prop=props[(association&127)-1];
  if(!prop||!['ispe','pixi','av1C','colr'].includes(prop.type))return null;
  if(prop.type!=='ispe')continue;
  const b=prop.body;
  if(size||b.length!==12||u32(b,0)!==0)return null;
  const width=u32(b,4),height=u32(b,8);
  if(!width||!height)return null;
  size={width,height};
 }
 return size;
}
const api={imageDimensions,avifStillDimensions,pictureFits,svgDimensions,DEFAULT_LIMITS};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.KinanImageDimensions=api;
})(typeof globalThis==='object'?globalThis:this);
