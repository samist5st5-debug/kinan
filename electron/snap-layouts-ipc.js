'use strict';
// Snap layouts for KINAN's own window controls (the Windows 11 flyout over the maximize button). The geometry is
// electron/snap-layouts.js; this module owns the per-window snapped state and the two channels:
//   window-snap-layouts {rtl}        the layouts the window's current display offers (its work area and the window's
//                                    minimum size), or {ok:false} in fullscreen
//   window-snap         {layout,zone} snaps the window to that zone of the display it is on
// The pre-snap bounds are remembered per window: the maximize button's restore (window-toggle-maximize calls
// restoreSnapped) puts them back, and a move or resize by hand clears the snapped state.
const SNAP=require('./snap-layouts.js');
// Windows sends move/resize for KINAN's own unmaximize + setBounds a little later; those are not a hand move.
const SETTLE_MS=700;
// handle(name,fn)  main's channel wrapper (rejects any sender that is not a KINAN window)
// screen           Electron's screen module (getDisplayMatching, getDisplayNearestPoint)
// now()            clock, replaceable in checks
// nativeSnap(p,steps) resolves true when Windows itself snapped the window (KINAN Snap.exe), false to place it here
function registerSnapLayoutsIpc({handle,screen,now=()=>Date.now(),nativeSnap=null}){
 // Only a main browser window (normal or private) has the flyout: never the floating browser or another surface.
 const browserWindow=p=>!!p&&!p.floating&&!!p.ui&&!!p.win&&!p.win.isDestroyed()&&p.win.webContents===p.ui.webContents;
 const fullscreen=p=>!!(p.win.isFullScreen()||p.websiteFullscreen||p.fullscreenTransition);
 const workArea=p=>screen.getDisplayMatching(p.win.getBounds()).workArea;
 const tell=(p,channel,value)=>{if(!p.win.isDestroyed()&&!p.win.webContents.isDestroyed())p.win.webContents.send(channel,value)};
 function clear(p){
  if(!p.snap)return;
  p.snap=null;tell(p,'kinan:window-snapped',false);
 }
 function placed(p){
  if(!p.snap||now()<(p.snapSettleUntil||0)||p.win.isDestroyed())return;
  if(!SNAP.sameBounds(p.win.getBounds(),p.snap.bounds))clear(p);
 }
 // Listeners are added once per window, the first time it asks for layouts or snaps.
 function watch(p){
  if(p.snapWatched)return;
  p.snapWatched=true;
  const close=()=>tell(p,'kinan:snap-layouts-close',true);
  for(const name of ['blur','minimize','enter-full-screen','enter-html-full-screen'])p.win.on(name,close);
  p.win.on('move',()=>{close();placed(p)});
  p.win.on('resize',()=>{close();placed(p)});
  p.win.on('maximize',()=>clear(p));
  p.win.on('enter-full-screen',()=>clear(p));
 }
 function snap(p,raw){
  if(!browserWindow(p))return{ok:false,error:'window'};
  const request=SNAP.parseRequest(raw);
  if(!request)return{ok:false,error:'invalid'};
  if(fullscreen(p))return{ok:false,error:'fullscreen'};
  const bounds=SNAP.resolve(workArea(p),request.layout,request.zone,{minSize:p.win.getMinimumSize()});
  if(!bounds)return{ok:false,error:'unavailable'};
  watch(p);
  const restore=p.snap?.restore||(p.win.isMaximized()?p.win.getNormalBounds():p.win.getBounds());
  p.snapSettleUntil=now()+SETTLE_MS;
  if(p.win.isMaximized())p.win.unmaximize();
  p.win.setBounds(bounds);
  p.snap={layout:request.layout,zone:request.zone,bounds,restore};
  tell(p,'kinan:window-snapped',true);
  return{ok:true,bounds};
 }
 // The maximize button's restore on a snapped window: back to the size and place it had before the first snap.
 // A remembered place that is no longer on any display (a monitor was unplugged) keeps its size on the current one.
 function restoreSnapped(p){
  if(!browserWindow(p)||!p.snap||p.win.isMaximized()||fullscreen(p))return false;
  let target={...p.snap.restore};
  const area=screen.getDisplayMatching(target).workArea;
  const overlaps=target.x<area.x+area.width&&target.x+target.width>area.x&&target.y<area.y+area.height&&target.y+target.height>area.y;
  if(!overlaps){
   const here=workArea(p);
   target={x:here.x+Math.max(0,Math.round((here.width-target.width)/2)),y:here.y+Math.max(0,Math.round((here.height-target.height)/2)),width:target.width,height:target.height};
  }
  clear(p);
  p.snapSettleUntil=now()+SETTLE_MS;
  p.win.setBounds(target);
  return true;
 }
 handle('window-snap-layouts',(p,options)=>{
  if(!browserWindow(p))return{ok:false,error:'window'};
  if(fullscreen(p))return{ok:false,error:'fullscreen'};
  // A hover over an inactive window opens nothing: showing the flyout focuses the shell, which would bring KINAN forward.
  if(options?.hover===true&&!p.win.isFocused())return{ok:false,error:'inactive'};
  watch(p);
  const area=workArea(p);
  return{ok:true,aspect:area.width/area.height,
   layouts:SNAP.layoutsFor(area,{rtl:options?.rtl===true,minSize:p.win.getMinimumSize()}),
   snapped:p.snap?{layout:p.snap.layout,zone:p.snap.zone}:null};
 });
 // A half or a quarter goes to Windows first (0.9.84), so Snap Assist offers the other apps for the rest of the
 // screen; the window is then Windows' own snapped window (its restore is Windows' too). Any failure places it here.
 function windowsSteps(p,raw){
  const request=typeof nativeSnap==='function'&&browserWindow(p)&&!fullscreen(p)?SNAP.parseRequest(raw):null;
  const steps=request?SNAP.nativeSteps(request.layout,request.zone):null;
  return steps&&SNAP.resolve(workArea(p),request.layout,request.zone,{minSize:p.win.getMinimumSize()})?steps:null;
 }
 async function snapWithWindows(p,raw,steps){
  let done=false;try{done=await nativeSnap(p,steps)===true}catch{done=false}
  if(done&&!p.win.isDestroyed()){clear(p);return{ok:true,native:true,bounds:p.win.getBounds()}}
  return snap(p,raw);
 }
 handle('window-snap',(p,request)=>{const steps=windowsSteps(p,request);return steps?snapWithWindows(p,request,steps):snap(p,request)});
 return{restoreSnapped,snap,clear};
}
module.exports={registerSnapLayoutsIpc};
