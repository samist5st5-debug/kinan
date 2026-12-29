'use strict';
// The native Chromium view occupies the area below browser chrome; a visible
// sidebar reserves actual horizontal space instead of covering web content.
// topReserve is a strip of shell kept directly under the chrome (the recording bar), so the page starts
// below it instead of being drawn over by it.
function computeWebViewBounds({width,height,headerHeight=102,sidebarWidth=0,side='right',topReserve=0}={}){
 const cw=Number.isFinite(width)?Math.max(1,Math.floor(width)):1;
 const ch=Number.isFinite(height)?Math.max(1,Math.floor(height)):1;
 // Floor: the page starts on the chrome's last device pixel, never one below it (a 1px gap showed the wallpaper).
 const top=Number.isFinite(headerHeight)?Math.min(ch-1,Math.max(0,Math.floor(headerHeight))):Math.min(102,ch-1);
 const reserve=Number.isFinite(sidebarWidth)?Math.max(0,Math.min(cw-1,Math.round(sidebarWidth))):0;
 const strip=Number.isFinite(topReserve)?Math.max(0,Math.min(ch-top-1,Math.round(topReserve))):0;
 return{x:side==='left'?reserve:0,y:top+strip,width:Math.max(1,cw-reserve),
  height:Math.max(1,ch-top-strip)};
}
module.exports={computeWebViewBounds};
