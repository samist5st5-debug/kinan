'use strict';
// Floating material and shape belong to these surfaces, independently of the main theme.
function roundedShape(width,height,radius=24){
 const r=Math.min(radius,width/2,height/2),rows=[];
 for(let y=0;y<height;y++){
  const d=y<r?r-y-.5:y>=height-r?y-(height-r)+.5:0;
  // floor, not ceil: a pixel the CSS corner only partly covers stays in the window, so the 18px edge keeps its
  // antialiasing instead of being cut to a stair (the region only decides where clicks fall through).
  const inset=d?Math.floor(r-Math.sqrt(Math.max(0,r*r-d*d))):0;
  rows.push({x:inset,y,width:width-2*inset,height:1});
 }
 return rows;
}
// Glassline without a system backdrop (owner report 2026-12-16, Windows 11): Acrylic (setBackgroundMaterial) is drawn
// by DWM over the window's whole rectangle, ignoring both the CSS corners and the setShape region, so a light square
// showed behind the rounded bar, the downloads/history panels and the «…» menu. These windows stay fully transparent
// and the rounded sheet is drawn in CSS only, in the opaque Glassline grey (floating-surface.css), with no blur.
// materialFor is kept for callers and always answers 'none'; setBackgroundMaterial is never called.
function materialFor(){return 'none'}
// radius: the corner in px, or a function answering it (the corner setting, floating-corners.js); the returned dispose
// carries reshape() for when the setting changes.
function applyFloatingMaterial(win,{platform=process.platform,onChange=()=>{},radius=null}={}){
 if(win.isDestroyed()){const none=()=>{};none.reshape=()=>{};return none}
 // The region only makes the transparent corners click-through on Windows; nothing is painted outside the CSS sheet.
 const shape=()=>{if(platform!=='win32'||win.isDestroyed())return;try{const b=win.getBounds(),r=typeof radius==='function'?radius():radius;win.setShape?.(roundedShape(b.width,b.height,r??b.height/2))}catch{}};
 const material=materialFor();
 // The page learns the material (html[data-material]) on every load.
 const mark=()=>{if(win.isDestroyed()||win.webContents?.isDestroyed?.())return;try{void win.webContents.executeJavaScript?.('document.documentElement.dataset.material='+JSON.stringify(material),true)?.catch(()=>{})}catch{}};
 win.webContents?.on?.('dom-ready',mark);
 shape();win.on?.('resize',shape);
 win.setBackgroundColor?.('#00000000');win.contentView.setBackgroundColor('#00000000');
 onChange();const dispose=()=>{win.removeListener?.('resize',shape);if(!win.isDestroyed()&&!win.webContents?.isDestroyed?.())win.webContents?.removeListener?.('dom-ready',mark)};
 dispose.reshape=shape;return dispose;
}
module.exports={applyFloatingMaterial,roundedShape,materialFor};
