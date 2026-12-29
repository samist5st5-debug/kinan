'use strict';
// «اكتشاف الحقول» for boxes and lines DRAWN on the page (owner 2026-12-11, item 1: «it does not find the boxes and the
// lines»). Most PDFs made from a web page, Word or a form maker draw an empty box (☐) as a small stroked square or a
// filled ring, and a line to write on as a thin filled rectangle or a stroked horizontal segment: no letter is there for
// the text search in pdf-editor.js to find. This reads the page's drawing operations (pdf.js getOperatorList) and
// returns the empty squares and the fill lines in the page's viewport coordinates (scale 1, y down).
// A line with text sitting directly on it (a heading's rule, underlined words) is not a fill line and is skipped; so is
// anything already covered by a real form field.
(function(root){
 const DRAW={MOVE:0,LINE:1,CURVE:2,QUAD:3,CLOSE:4}; // pdf.js DrawOPS inside constructPath's path data
 const BOX_MIN=5,BOX_MAX=30,LINE_MIN=36,LINE_THICK=2.6;
 const mul=(m,n)=>[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];
 const apply=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
 // One path's subpaths as point lists (a curve marks its subpath curved: no box or line is round).
 function subpaths(data){
  const out=[];let cur=null;
  for(let i=0,n=data.length;i<n;){
   const op=data[i++];
   if(op===DRAW.MOVE){cur={pts:[[data[i++],data[i++]]],curved:false,closed:false};out.push(cur)}
   else if(op===DRAW.LINE){if(!cur){cur={pts:[],curved:false,closed:false};out.push(cur)}cur.pts.push([data[i++],data[i++]])}
   else if(op===DRAW.CURVE){if(cur)cur.curved=true;i+=6}
   else if(op===DRAW.QUAD){if(cur)cur.curved=true;i+=4}
   else if(op===DRAW.CLOSE){if(cur)cur.closed=true}
   else break; // an operator this reader does not know: stop rather than misread the rest
  }
  return out;
 }
 // An axis-aligned rectangle (4 corners, the 5th repeating the first) or a straight segment, in view coordinates.
 function shapeOf(points){
  const pts=points.filter((p,k)=>k===0||Math.hypot(p[0]-points[k-1][0],p[1]-points[k-1][1])>.01);
  if(pts.length>1&&Math.hypot(pts[0][0]-pts.at(-1)[0],pts[0][1]-pts.at(-1)[1])<.01)pts.pop();
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  const box={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
  if(pts.length===2)return {kind:'seg',box};
  if(pts.length===4){
   const near=(a,b)=>Math.abs(a-b)<.6;
   const corners=pts.every(p=>(near(p[0],box.x)||near(p[0],box.x+box.w))&&(near(p[1],box.y)||near(p[1],box.y+box.h)));
   if(corners)return {kind:'rect',box};
  }
  return null;
 }
 // The drawn shapes of one page: [{kind:'rect'|'seg',box,stroke,fill,id}] in view coordinates.
 function drawnShapes(ops,OPS,toView){
  const strokeOps=new Set([OPS.stroke,OPS.closeStroke,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke]);
  const fillOps=new Set([OPS.fill,OPS.eoFill,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke]);
  let ctm=[1,0,0,1,0,0];const stack=[],shapes=[];
  const fns=ops?.fnArray||[],args=ops?.argsArray||[];
  for(let i=0;i<fns.length;i++){
   const fn=fns[i],a=args[i];
   if(fn===OPS.save)stack.push(ctm);
   else if(fn===OPS.restore)ctm=stack.pop()||ctm;
   else if(fn===OPS.transform&&Array.isArray(a)&&a.length===6)ctm=mul(ctm,a);
   else if(fn===OPS.paintFormXObjectBegin){stack.push(ctm);const m=a?.[0];if(m&&m.length===6)ctm=mul(ctm,Array.from(m))}
   else if(fn===OPS.paintFormXObjectEnd)ctm=stack.pop()||ctm;
   else if(fn===OPS.constructPath&&Array.isArray(a)){
    const paint=a[0],data=a[1]?.[0];
    if(!data||typeof data.length!=='number')continue;
    const stroke=strokeOps.has(paint),fill=fillOps.has(paint);
    if(!stroke&&!fill)continue; // a clip or an unpainted path
    const parts=[];
    for(const sp of subpaths(data)){
     if(sp.curved||sp.pts.length<2)continue;
     const s=shapeOf(sp.pts.map(([x,y])=>{const p=apply(ctm,x,y);return toView(p[0],p[1])}));
     if(s)parts.push(s);
    }
    for(const s of parts)shapes.push({...s,stroke,fill,id:i,siblings:parts.length});
    // A filled ring (outer and inner square in one path) is how a bordered box is often filled.
    if(fill&&!stroke&&parts.length===2&&parts.every(p=>p.kind==='rect')){
     const [o,n]=parts[0].box.w>=parts[1].box.w?[parts[0].box,parts[1].box]:[parts[1].box,parts[0].box];
     if(n.x>=o.x-.1&&n.y>=o.y-.1&&n.x+n.w<=o.x+o.w+.1&&n.y+n.h<=o.y+o.h+.1&&o.w-n.w<6)shapes.push({kind:'ring',box:o,stroke:false,fill:true,id:i,siblings:1});
    }
   }
  }
  return shapes;
 }
 const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
 // texts: [{x,y,w,h,baseline,size}] in view coordinates; fields: boxes of real form fields.
 function findDrawnFields(shapes,{texts=[],fields=[]}={}){
  const out=[];
  const covered=b=>fields.some(f=>overlap(f,b)>.4*Math.min(b.w*b.h||1,f.w*f.h||1)||(b.h<3&&f.x<=b.x+b.w/2&&b.x+b.w/2<=f.x+f.w&&f.y-2<=b.y&&b.y<=f.y+f.h+2));
  for(const s of shapes){
   const b=s.box;
   // Boxes: a small square, stroked, or a filled ring.
   if((s.kind==='rect'&&s.stroke)||s.kind==='ring'){
    if(b.w<BOX_MIN||b.h<BOX_MIN||b.w>BOX_MAX||b.h>BOX_MAX||b.w/b.h<.7||b.h/b.w<.7)continue;
    // Something written inside it: not empty (a tick, a letter, a digit in a table cell).
    if(texts.some(t=>overlap(t,b)>.25*Math.min(t.w*t.h||1,b.w*b.h)))continue;
    if(covered(b)||out.some(o=>o.kind==='check'&&Math.abs(o.x+o.w/2-(b.x+b.w/2))<2&&Math.abs(o.y+o.h/2-(b.y+b.h/2))<2))continue;
    out.push({kind:'check',x:b.x,y:b.y,w:b.w,h:b.h,size:b.h});
    continue;
   }
   // Lines: a horizontal stroke, or a thin filled (or stroked) bar.
   const flat=s.kind==='seg'?b.h<.8:(b.h<=LINE_THICK&&b.w/Math.max(b.h,.1)>=12);
   if(!flat||b.w<LINE_MIN||(s.kind==='seg'&&!s.stroke))continue;
   if(s.kind==='rect'&&s.siblings>2)continue; // one side of a drawn table or frame, not a line to write on
   const ly=b.y+b.h/2;
   // Text sitting right on it: a heading's rule, an underline, a table row's border under its words.
   const onIt=texts.some(t=>{const gap=ly-t.baseline,over=Math.min(t.x+t.w,b.x+b.w)-Math.max(t.x,b.x);
    return gap>=-1&&gap<=Math.max(4,.75*t.size)&&over>Math.min(10,.2*t.w)});
   if(onIt||covered(b))continue;
   if(out.some(o=>o.kind==='line'&&Math.abs(o.ly-ly)<1.5&&overlap({x:o.x,y:0,w:o.w,h:1},{x:b.x,y:0,w:b.w,h:1})>.5*Math.min(o.w,b.w)))continue;
   // The text written on it takes the size of the words beside it on the same row, else a common 11pt.
   const beside=texts.filter(t=>Math.abs(t.baseline-ly)<Math.max(6,.6*t.size)).map(t=>t.size);
   const size=Math.max(8,Math.min(16,beside.length?beside.sort((x,y)=>x-y)[beside.length>>1]:11));
   const h=size*1.35;
   out.push({kind:'line',x:b.x,y:ly-h,w:b.w,h,size,ly});
  }
  return out;
 }
 const api={drawnShapes,findDrawnFields,subpaths,shapeOf,DRAW};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.KPDF_FIELDS=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
