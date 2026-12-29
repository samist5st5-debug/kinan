// Page coordinates in PDF points, with a downward y axis. No document or UI state.
(function(root){
'use strict';
const LINE_TOOLS=['line','arrow','arrow2','carrow'];
function itemBounds(item,W=item.w||0,H=item.h||0){
 const pts=LINE_TOOLS.includes(item.type)?[[item.x,item.y],[item.x2,item.y2]]:item.type==='ink'?item.strokes.flat():item.type==='polyline'?item.points||[]:null;
 if(pts&&pts.length)return {x0:Math.min(...pts.map(q=>q[0])),y0:Math.min(...pts.map(q=>q[1])),x1:Math.max(...pts.map(q=>q[0])),y1:Math.max(...pts.map(q=>q[1]))};
 const a=(Number(item.angle)||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
 const xs=[0,W*c,-H*s,W*c-H*s].map(v=>item.x+v),ys=[0,W*s,H*c,W*s+H*c].map(v=>item.y+v);
 return {x0:Math.min(...xs),y0:Math.min(...ys),x1:Math.max(...xs),y1:Math.max(...ys)};
}
// How far an item reaches past its page's edges (0 = wholly on the page).
function overflow(entry,b){return Math.max(0,-b.x0)+Math.max(0,b.x1-entry.w)+Math.max(0,-b.y0)+Math.max(0,b.y1-entry.h)}
function shiftItem(item,dx,dy){
 if(!dx&&!dy)return;item.x+=dx;item.y+=dy;
 if(LINE_TOOLS.includes(item.type)){item.x2+=dx;item.y2+=dy}
 if(item.type==='ink')item.strokes=item.strokes.map(st=>st.map(q=>[q[0]+dx,q[1]+dy]));
 if(item.type==='polyline')item.points=item.points.map(q=>[q[0]+dx,q[1]+dy]);
}
// Moves an item back onto its page (owner 2026-12-08: a picture went under the page above); one bigger than the
// page keeps its top start corner on it.
function keepOnPage(entry,item,W,H){
 const b=itemBounds(item,W,H);
 const dx=b.x0<0?-b.x0:b.x1>entry.w?Math.max(entry.w-b.x1,-b.x0):0,dy=b.y0<0?-b.y0:b.y1>entry.h?Math.max(entry.h-b.y1,-b.y0):0;
 shiftItem(item,dx,dy);
}
// A new box of w×h (as it stands upright on the screen) with its middle at p, turned with the page and kept on it.
function placeBox(entry,p,w,h){
 const angle=-entry.rot%360||0,a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
 const item={x:p.x-(w/2*c-h/2*s),y:p.y-(w/2*s+h/2*c),w,h,angle};
 keepOnPage(entry,item,w,h);return item;
}
// A quarter turn clockwise about the item's middle (batch 2 item 3b, pictures): the item turns about its top left as
// drawn here and written by pdf-compose.js, so its origin moves to keep the middle in place; then it is kept on its page.
// A picture's crop (batch 2 item 3c): the parts hidden at each edge as fractions of the whole picture; null for none.
// The item's box (x, y, w, h) is the part that shows; the whole picture is w/(1-l-r) by h/(1-t-b).
function cropOf(item){const c=item&&item.crop;if(!c||typeof c!=='object')return null;const f=v=>{const n=Number(v);return Number.isFinite(n)?Math.max(0,Math.min(.95,n)):0},o={l:f(c.l),t:f(c.t),r:f(c.r),b:f(c.b)};return o.l+o.r<.96&&o.t+o.b<.96&&(o.l||o.t||o.r||o.b)?o:null}
function turnQuarter(item,entry){
 const W=item.w,H=item.h,mid=a=>{const r=a*Math.PI/180;return [W/2*Math.cos(r)-H/2*Math.sin(r),W/2*Math.sin(r)+H/2*Math.cos(r)]};
 const a0=Number(item.angle)||0,m0=mid(a0),cx=item.x+m0[0],cy=item.y+m0[1];
 let a1=(((a0+90+180)%360)+360)%360-180;if(a1===-180)a1=180;
 const m1=mid(a1);item.angle=a1;item.x=cx-m1[0];item.y=cy-m1[1];
 keepOnPage(entry,item,W,H);
}
function displaySize(entry){const turned=entry.rot%180!==0;return {w:turned?entry.h:entry.w,h:turned?entry.w:entry.h}}
const geometry=Object.freeze({LINE_TOOLS,itemBounds,overflow,shiftItem,keepOnPage,placeBox,cropOf,turnQuarter,displaySize});
if(typeof module==='object'&&module.exports)module.exports=geometry;
else root.KinanPdfGeometry=geometry;
})(typeof window!=='undefined'?window:globalThis);
