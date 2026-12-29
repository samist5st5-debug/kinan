'use strict';

// Windows hides Chromium's root before WM_SIZE. Print only this HWND before
// the shell button or SC_MINIMIZE hides it, while its shell and page views are still composited together.
const WM_SYSCOMMAND=0x112,SC_MINIMIZE=0xf020;
const WM_THUMBNAIL=0x323,WM_LIVE_PREVIEW=0x326;
const FORCE_ICONIC=7,HAS_BITMAP=10;
let api;
function bindings(){
  const koffi=require('koffi');
  const user=koffi.load('user32.dll'),gdi=koffi.load('gdi32.dll'),dwm=koffi.load('dwmapi.dll');
  return {
    rect:user.func('int __stdcall GetWindowRect(uintptr_t, void *)'),
    print:user.func('int __stdcall PrintWindow(uintptr_t, uintptr_t, uint32_t)'),
    create:gdi.func('uintptr_t __stdcall CreateCompatibleDC(uintptr_t)'),
    bitmap:gdi.func('uintptr_t __stdcall CreateDIBSection(uintptr_t,const void *,uint32_t,void *,uintptr_t,uint32_t)'),
    select:gdi.func('uintptr_t __stdcall SelectObject(uintptr_t,uintptr_t)'),
    stretch:gdi.func('int __stdcall StretchBlt(uintptr_t,int,int,int,int,uintptr_t,int,int,int,int,uint32_t)'),
    mode:gdi.func('int __stdcall SetStretchBltMode(uintptr_t,int)'),
    free:gdi.func('int __stdcall DeleteObject(uintptr_t)'),
    close:gdi.func('int __stdcall DeleteDC(uintptr_t)'),
    attribute:dwm.func('int32_t __stdcall DwmSetWindowAttribute(uintptr_t,uint32_t,const void *,uint32_t)'),
    thumbnail:dwm.func('int32_t __stdcall DwmSetIconicThumbnail(uintptr_t,uintptr_t,uint32_t)'),
    preview:dwm.func('int32_t __stdcall DwmSetIconicLivePreviewBitmap(uintptr_t,uintptr_t,void *,uint32_t)')
  };
}

// A bitmap must be deselected before passing it to DWM or deleting it.
function draw(width,height,paint){
  if(width<=0||height<=0||width*height>16777216)return null;
  const dc=api.create(0);
  if(!dc)return null;
  let bitmap,ok=false;
  try{
    // DWM requires a 32-bit DIB. A device-dependent bitmap is rejected.
    const info=Buffer.alloc(40);
    info.writeUInt32LE(40);
    info.writeInt32LE(width,4);
    info.writeInt32LE(-height,8);
    info.writeUInt16LE(1,12);
    info.writeUInt16LE(32,14);
    bitmap=api.bitmap(dc,info,0,Buffer.alloc(8),0,0);
    if(bitmap&&api.select(dc,bitmap))ok=paint(dc);
    return ok?{bitmap,width,height}:null;
  }finally{
    api.close(dc);
    if(bitmap&&!ok)api.free(bitmap);
  }
}
function capture(hwnd){
  const rect=Buffer.alloc(16);
  if(!api.rect(hwnd,rect))return null;
  return draw(rect.readInt32LE(8)-rect.readInt32LE(),rect.readInt32LE(12)-rect.readInt32LE(4),
    dc=>api.print(hwnd,dc,2)); // PW_RENDERFULLCONTENT
}
function sendThumbnail(hwnd,{bitmap,width,height},size){
  const scale=Math.min((size>>>16)/width,(size&0xffff)/height,1);
  const w=Math.floor(width*scale),h=Math.floor(height*scale);
  const src=api.create(0);
  if(!src)return;
  try{
    if(!api.select(src,bitmap))return;
    const small=draw(w,h,dc=>{
      api.mode(dc,4); // HALFTONE
      return api.stretch(dc,0,0,w,h,src,0,0,width,height,0xcc0020); // SRCCOPY
    });
    if(small){
      try{api.thumbnail(hwnd,small.bitmap,0)}finally{api.free(small.bitmap)}
    }
  }finally{api.close(src)}
}

module.exports=function trackThumbnail(win){
  try{api??=bindings()}catch{return} // Optional native dependency.
  const handle=win.getNativeWindowHandle();
  const hwnd=handle.length===8?handle.readBigUInt64LE():handle.readUInt32LE();
  let frame=null;
  function iconic(enabled){
    const value=Buffer.from([Number(enabled),0,0,0]);
    const has=api.attribute(hwnd,HAS_BITMAP,value,4);
    const force=api.attribute(hwnd,FORCE_ICONIC,value,4);
    return !has&&!force;
  }
  function release(){
    if(!frame)return;
    const {bitmap}=frame;
    frame=null;
    api.free(bitmap);
    if(!win.isDestroyed())iconic(false);
  }
  function prepareThumbnail(){
    // Electron may send SC_MINIMIZE during the shell button's minimize().
    if(frame||win.isMinimized()||win.isContentProtected())return;
    frame=capture(hwnd);
    if(frame&&!iconic(true))release();
    // A cancelled system command must not leave a visible window frozen.
    setImmediate(()=>{if(!win.isDestroyed()&&!win.isMinimized())release()});
  }
  win.hookWindowMessage(WM_SYSCOMMAND,w=>{
    if((w.readUInt32LE()&0xfff0)===SC_MINIMIZE)prepareThumbnail();
  });
  win.hookWindowMessage(WM_THUMBNAIL,(_,size)=>{
    if(frame&&!win.isContentProtected())sendThumbnail(hwnd,frame,size.readUInt32LE());
  });
  win.hookWindowMessage(WM_LIVE_PREVIEW,()=>{
    if(frame&&!win.isContentProtected())api.preview(hwnd,frame.bitmap,null,0);
  });
  win.on('restore',release);
  win.once('closed',release);
  return prepareThumbnail;
};
