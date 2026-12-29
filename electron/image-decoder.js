'use strict';
// Pictures nativeImage cannot read (owner 2026-12-12, media panel: «image.webp» rows and a 20×20 icon had no preview).
// Electron's nativeImage decodes PNG and JPEG only (ICO too on Windows), so a WebP, AVIF, GIF, SVG, BMP or (on Linux and
// macOS) ICO picture came back empty and the panel showed no preview, though the page itself showed the picture.
// Chromium reads every format a page can show: the bytes are drawn in a hidden, sandboxed window that has no site, no
// cookies of the profile, no preload and no Node (its own in-memory partition; its page allows data: pictures only and
// nothing else), and come back as a PNG. One window serves a run of pictures and closes when idle.
const {avifStillDimensions}=require('./capture/image-dimensions.js');
const {fixedSvgDimensions}=require('./capture/svg-dimensions.js');
const MAX_BYTES=25*1024*1024;
// What the bytes are, read from the bytes (a server's Content-Type is often wrong or missing for pictures).
function sniffImage(bytes,declared=''){
 if(!Buffer.isBuffer(bytes)||bytes.length<4)return '';
 const head=bytes.subarray(0,64),ascii=head.toString('latin1');
 if(head[0]===0x89&&ascii.startsWith('PNG',1))return 'image/png';
 if(head[0]===0xff&&head[1]===0xd8&&head[2]===0xff)return 'image/jpeg';
 if(ascii.startsWith('GIF8'))return 'image/gif';
 if(ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP')return 'image/webp';
 if(ascii.slice(4,8)==='ftyp'&&/^(avif|avis|mif1|msf1)/.test(ascii.slice(8,12)))return 'image/avif';
 if(head[0]===0&&head[1]===0&&(head[2]===1||head[2]===2)&&head[3]===0)return 'image/x-icon';
 if(ascii.startsWith('BM'))return 'image/bmp';
 const text=bytes.subarray(0,1024).toString('utf8').replace(/^\uFEFF/,'').trimStart();
 if(/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(text))return 'image/svg+xml';
 const type=String(declared||'').split(';')[0].trim().toLowerCase();
 return /^image\/(png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(type)?type:'';
}
// A preview fills a 52×40 box (drawn at up to twice that): the picture is scaled so its shorter side still covers the box,
// at most 480 px on its long side; a picture smaller than that keeps its own size.
function thumbScale(width,height){
 if(!(width>0&&height>0))return 1;
 return Math.min(1,Math.max(104/width,80/height),480/Math.max(width,height));
}
const PAGE='data:text/html,'+encodeURIComponent('<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'none\'"><title>decoder</title>');
// Runs in the decoder window: decode, scale, draw, answer a PNG. An SVG with no size of its own is drawn at 300×150, as a page draws it.
const DRAW=`(async(src,mode,maxPixels)=>{const image=new Image();image.src=src;try{await image.decode()}catch{return null}
 let w=image.naturalWidth,h=image.naturalHeight;if(!w||!h){w=300;h=150}
 if(mode!=='thumb'&&w*h>maxPixels)return{tooLarge:true,width:w,height:h};
 const s=mode==='thumb'?Math.min(1,Math.max(104/w,80/h),480/Math.max(w,h)):1;
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
 const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(image,0,0,c.width,c.height);
 return{dataUrl:c.toDataURL('image/png'),width:w,height:h}})`;
function createImageDecoder(BrowserWindow,{idleMs=15000,timeoutMs=8000}={}){
 let win=null,ready=null,idle=null,busy=0;
 const close=()=>{clearTimeout(idle);idle=null;const w=win;win=null;ready=null;if(w&&!w.isDestroyed())w.destroy()};
 function open(){
  if(win&&!win.isDestroyed()&&ready)return ready;
  win=new BrowserWindow({show:false,width:64,height:64,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,offscreen:true,
   partition:'kinan-passive-image-decoder',javascript:true,images:true,webgl:false,spellcheck:false}});
  const w=win;
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  w.webContents.on('will-navigate',event=>event.preventDefault());
  w.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  w.webContents.on('render-process-gone',()=>{if(win===w)close()});
  ready=w.loadURL(PAGE).then(()=>w);
  ready.catch(()=>{if(win===w)close()});
  return ready;
 }
 // bytes: the picture as fetched; mode 'thumb' (a small preview) or 'full' (its own size, up to maxPixels).
 // Answers {dataUrl (PNG), width, height} with the picture's own size, {tooLarge,width,height}, or null.
 return async function decode(bytes,{mode='thumb',type='',maxPixels=24000000}={}){
  const mime=sniffImage(bytes,type);
  if(!mime||bytes.length>MAX_BYTES)return null;
  if(mode==='full'&&mime==='image/avif'){
   const size=avifStillDimensions(bytes);
   if(size&&size.width*size.height>maxPixels)return {tooLarge:true,...size};
  }
  if(mode==='full'&&mime==='image/svg+xml'){
   const size=fixedSvgDimensions(bytes);
   if(size&&size.width*size.height>maxPixels)return {tooLarge:true,...size};
  }
  busy++;clearTimeout(idle);
  let timer;
  try{
   const work=(async()=>{
    const w=await open();
    const src='data:'+mime+';base64,'+bytes.toString('base64');
    return w.webContents.executeJavaScript(DRAW+'('+JSON.stringify(src)+','+JSON.stringify(mode)+','+Number(maxPixels)+')',true);
   })();
   const answer=await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),timeoutMs)})]);
   if(!answer||typeof answer!=='object')return null;
   if(answer.tooLarge)return{tooLarge:true,width:answer.width,height:answer.height};
   return typeof answer.dataUrl==='string'&&answer.dataUrl.startsWith('data:image/png;base64,')?{dataUrl:answer.dataUrl,width:answer.width,height:answer.height}:null;
  }catch{return null}
  finally{clearTimeout(timer);busy--;if(!busy){clearTimeout(idle);idle=setTimeout(close,idleMs);idle.unref?.()}}
 };
}
module.exports={createImageDecoder,sniffImage,thumbScale};
