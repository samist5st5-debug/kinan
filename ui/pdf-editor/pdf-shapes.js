/* The speech bubble (callout) drawn the same way by the screenshot editor (ui/editor.js, on a canvas) and the PDF editor
 * (ui/pdf-editor/pdf-editor.js as SVG on the page, pdf-compose.js as PDF path operators in the saved file), owner
 * 2026-12-11: one outline with rounded corners whose bottom edge turns down into a curved tail and back up, so no line
 * crosses the tail's mouth. The path is answered as commands in absolute coordinates, y down, cubic curves only (PDF
 * has no quadratic curve or arc): ['M',x,y] ['L',x,y] ['C',x1,y1,x2,y2,x,y] ['Z']. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory();
 else root.KinanShapes=factory();
}(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const K=0.5522847498; // a quarter circle as one cubic
// The body is the box (x,y,w,h); the tail hangs `tail` below it, opening between 22% and 42% of the width, its tip at 17%.
function calloutPath(x,y,w,h,{tail=Math.max(6,h*.28),radius=Math.min(18,Math.min(w,h)*.22)}={}){
 const r=Math.max(0,Math.min(radius,w/2,h/2)),a=x+w*.22,b=x+w*.42,tip=x+w*.17,out=[];let cx=0,cy=0;
 const M=(px,py)=>{out.push(['M',px,py]);cx=px;cy=py},L=(px,py)=>{out.push(['L',px,py]);cx=px;cy=py};
 const C=(x1,y1,x2,y2,px,py)=>{out.push(['C',x1,y1,x2,y2,px,py]);cx=px;cy=py};
 const Q=(qx,qy,px,py)=>C(cx+2/3*(qx-cx),cy+2/3*(qy-cy),px+2/3*(qx-px),py+2/3*(qy-py),px,py);
 const corner=(kx,ky,px,py)=>C(cx+K*(kx-cx),cy+K*(ky-cy),px+K*(kx-px),py+K*(ky-py),px,py);
 M(x+r,y);L(x+w-r,y);corner(x+w,y,x+w,y+r);L(x+w,y+h-r);corner(x+w,y+h,x+w-r,y+h);
 L(b,y+h);Q(b-(b-a)*.35,y+h+tail*.45,tip,y+h+tail);Q(a+(b-a)*.05,y+h+tail*.4,a,y+h);
 L(x+r,y+h);corner(x,y+h,x,y+h-r);L(x,y+r);corner(x,y,x+r,y);out.push(['Z']);
 return out;
}
// The bubble filling an item's box (w by h, its tail inside the box), the outline's width kept inside it too: the PDF
// editor's shape, on the page and in the file alike.
function calloutInBox(w,h,lineWidth=0){
 const i=Math.max(0,lineWidth/2),W=Math.max(1,w-2*i),H=Math.max(1,h-2*i),body=H/1.28;
 return calloutPath(i,i,W,body,{tail:H-body,radius:Math.min(18,Math.min(W,body)*.22)});
}
function trace(ctx,cmds){
 for(const c of cmds){
  if(c[0]==='M')ctx.moveTo(c[1],c[2]);else if(c[0]==='L')ctx.lineTo(c[1],c[2]);
  else if(c[0]==='C')ctx.bezierCurveTo(c[1],c[2],c[3],c[4],c[5],c[6]);else if(c[0]==='Z')ctx.closePath();
 }
}
const svgPath=cmds=>cmds.map(c=>c[0]+c.slice(1).map(v=>+v.toFixed(2)).join(' ')).join('');
return {calloutPath,calloutInBox,trace,svgPath};
}));
