/* KINAN PDF editor: writes the person's edits into a copy of the file (pdf-lib, fontkit, bidi-js), on this device.
 * The original bytes are never changed: build() loads them, applies the edit list in order and answers new bytes.
 *   fields   AcroForm values (text, check box, radio, list). Text appearances are drawn here with the chosen system
 *            font (shaped and in bidi order, ui/pdf-editor/pdf-text-layout.js), never by pdf-lib's Helvetica
 *            writer, so Arabic and mixed text show the same in every reader. «Flatten» fixes them into the page.
 *   items    real page content, drawn in the page's own coordinates: text boxes, marks (✓ ✗ ● ○ ☐ ☑), shapes
 *            (rectangle, circle, line, arrow, triangle, diamond, hexagon, star, callout), the date stamp,
 *            highlight, freehand ink and the white cover.
 *   pages    order, deleted pages, inserted blank pages and rotation.
 * «Save» on the same version keeps the file editable (options.editable): each item is drawn in its own form XObject
 * (/KI_<id> Do, inside one /KinanItems marked-content stream per page), so every reader shows it as page content, and
 * the item list is kept as JSON in a private catalog key (/KinanEditor, a stream of /Type /KinanEditorData that
 * readers ignore). restore() checks that each page still holds exactly that stream and those XObjects, then answers
 * the file without them plus the items, so KINAN shows them as items again with no second copy under them. When the
 * file was changed elsewhere and anything does not match, restore() answers {fallback:true}: the file opens as it is.
 * Coordinates in the edit list are points on the page as it is shown at its own rotation (y down, origin top
 * left of the crop box); an item made while the person had turned the page carries the opposite angle, so it stays
 * upright where it was written. Nothing here reads the network or the disk: fonts come from loadFont(). */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./pdf-text-layout.js'),require('./pdf-shapes.js'),require('./pdf-geometry.js'));
 else root.KinanPdfCompose=factory(root.KinanPdfTextLayout,root.KinanShapes,root.KinanPdfGeometry);
}(typeof globalThis!=='undefined'?globalThis:this,function(TextLayout,Shapes,Geometry){
'use strict';
const MARKS=['check','cross','dot','ring','box','boxcheck'];
// More marks (owner 2026-12-08 «pro»), each a few lines (strokes) and filled shapes in the item's own unit box, so
// the editor (SVG) and the file (PDF paths) draw exactly the same figure. lw: line width as a share of the smaller side.
const star=(cx,cy,R,r)=>Array.from({length:10},(_,k)=>{const a=(-90+36*k)*Math.PI/180,q=k%2?r:R;return [cx+Math.cos(a)*q,cy+Math.sin(a)*q]});
const turn=(pts,f)=>pts.map(([x,y])=>f(x,y));
const RIGHT=[[[.08,.5],[.9,.5]],[[.58,.18],[.9,.5],[.58,.82]]];
const GEOM={
 checkbold:{strokes:[[[.12,.55],[.4,.82],[.9,.18]]],lw:.2},
 boxcross:{box:true,strokes:[[[.27,.27],[.73,.73]],[[.73,.27],[.27,.73]]],lw:.1},
 star:{fills:[star(.5,.53,.5,.2)]},
 triangle:{strokes:[[[.5,.04],[.98,.96],[.02,.96],[.5,.04]]],fills:[[[.5,.04],[.98,.96],[.02,.96]]],lw:.1,fill:true},
 diamond:{strokes:[[[.5,.02],[.98,.5],[.5,.98],[.02,.5],[.5,.02]]],fills:[[[.5,.02],[.98,.5],[.5,.98],[.02,.5]]],lw:.1,fill:true},
 hexagon:{strokes:[[[.28,.02],[.72,.02],[.98,.5],[.72,.98],[.28,.98],[.02,.5],[.28,.02]]],fills:[[[.28,.02],[.72,.02],[.98,.5],[.72,.98],[.28,.98],[.02,.5]]],lw:.1,fill:true},
 starshape:{strokes:[[...star(.5,.5,.5,.22),star(.5,.5,.5,.22)[0]]],fills:[star(.5,.5,.5,.22)],lw:.1,fill:true},
 // The speech bubble is the screenshot editor's (owner 2026-12-11 item 3): one outline with a curved open tail, drawn
 // from pdf-shapes.js (calloutInBox) here and in pdf-editor.js, filled only with the item's fill colour.
 callout:{outline:'callout',lw:.1,fill:true},
 dash:{strokes:[[[.08,.5],[.92,.5]]],lw:.16},
 aright:{strokes:RIGHT,lw:.1},
 aleft:{strokes:RIGHT.map(s=>turn(s,(x,y)=>[1-x,y])),lw:.1},
 aup:{strokes:RIGHT.map(s=>turn(s,(x,y)=>[y,1-x])),lw:.1},
 adown:{strokes:RIGHT.map(s=>turn(s,(x,y)=>[y,x])),lw:.1},
};
const MORE_MARKS=Object.keys(GEOM);
// Lines across text, drawn by dragging over it: through its middle, or under it.
const TEXT_LINES=['strike','underline'];
// A line item's geometry from its start (0,0) to (dx,dy), shared with the editor (pdf-editor.js lineGeom): the curve's
// control point (curved arrow: a bow of a quarter of its length to the left of its direction) and each arrowhead as a
// triangle (tip first), plus the same as SVG paths for the editor.
function lineGeom(type,dx,dy,lw,minHead=6){
 const len=Math.hypot(dx,dy)||1,head=Math.max(minHead,lw*4);
 const ctrl=type==='carrow'?[dx/2+dy/len*len*0.25,dy/2-dx/len*len*0.25]:null;
 const tri=(tx,ty,fx,fy)=>{const l=Math.hypot(tx-fx,ty-fy)||1,ux=(tx-fx)/l,uy=(ty-fy)/l,bx=tx-ux*head,by=ty-uy*head,px=-uy*head*0.55,py=ux*head*0.55;return [[tx,ty],[bx+px,by+py],[bx-px,by-py]]};
 const tris=[];
 if(type==='arrow'||type==='arrow2')tris.push(tri(dx,dy,0,0));
 if(type==='arrow2')tris.push(tri(0,0,dx,dy));
 if(type==='carrow')tris.push(tri(dx,dy,ctrl[0],ctrl[1]));
 const f=v=>+Number(v).toFixed(2);
 const path=ctrl?`M0 0Q${f(ctrl[0])} ${f(ctrl[1])} ${f(dx)} ${f(dy)}`:`M0 0L${f(dx)} ${f(dy)}`;
 return {ctrl,tris,path,heads:tris.map(t=>`M${f(t[0][0])} ${f(t[0][1])}L${f(t[1][0])} ${f(t[1][1])}L${f(t[2][0])} ${f(t[2][1])}Z`)};
}
const SHAPES=['rect','ellipse','line','arrow','arrow2','carrow','polyline','triangle','diamond','hexagon','starshape','callout'];
const TYPES=new Set(['text','stamp','highlight','whiteout','ink','image',...MARKS,...MORE_MARKS,...TEXT_LINES,...SHAPES]);
// Pictures (images and signatures) are kept once per file as {mime:'image/png'|'image/jpeg', data:base64} under an id;
// an image item names its picture (item.asset).
const b64bytes=s=>{s=String(s||'');if(typeof atob==='function'){const bin=atob(s),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}return new Uint8Array(Buffer.from(s,'base64'))};
const okAsset=a=>a&&(a.mime==='image/png'||a.mime==='image/jpeg')&&typeof a.data==='string'&&a.data.length>8;
const num=(v,min=-1e5,max=1e5)=>Number.isFinite(Number(v))?Math.min(max,Math.max(min,Number(v))):0;
const colour=c=>Array.isArray(c)&&c.length===3?c.map(v=>num(v,0,1)):[0.1,0.1,0.1];
// The display frame of a page (y down, at its own rotation) mapped to its PDF user space.
function displayMatrix(box,rotation){
 const {x,y,width:W,height:H}=box,r=((rotation%360)+360)%360;
 if(r===90)return [0,1,1,0,x,y];
 if(r===180)return [-1,0,0,1,x+W,y];
 if(r===270)return [0,-1,-1,0,x+W,y+H];
 return [1,0,0,-1,x,y+H];
}
// Affine matrices as PDF writes them ([a b c d e f], a point (x,y) goes to (ax+cy+e, bx+dy+f)).
const mul=(m,n)=>[m[0]*n[0]+m[1]*n[2],m[0]*n[1]+m[1]*n[3],m[2]*n[0]+m[3]*n[2],m[2]*n[1]+m[3]*n[3],m[4]*n[0]+m[5]*n[2]+n[4],m[4]*n[1]+m[5]*n[3]+n[5]];
const inv=m=>{const d=m[0]*m[3]-m[1]*m[2];return [m[3]/d,-m[1]/d,-m[2]/d,m[0]/d,(m[2]*m[5]-m[3]*m[4])/d,(m[1]*m[4]-m[0]*m[5])/d]};
function displaySize(box,rotation){const r=((rotation%360)+360)%360;return r===90||r===270?{width:box.height,height:box.width}:{width:box.width,height:box.height}}
function createComposer({PDFLib,fontkit,bidi}){
 const {PDFDocument,PDFName,PDFNumber,PDFHexString,PDFString,PDFOperator,PDFDict,PDFArray,PDFRef,PDFRawStream,decodePDFRawStream,degrees}=PDFLib;
 const layout=TextLayout.createTextLayout(bidi);
 const op=(name,...args)=>PDFOperator.of(name,args.map(a=>typeof a==='number'?PDFNumber.of(Math.round(a*1000)/1000):a));
 // A fontkit subset made by @pdf-lib/fontkit is written through its stream encoder (pdf-lib's fork expects another).
 function fixSubset(pdfFont){
  const e=pdfFont.embedder;
  if(e&&e.subset&&!e.kinanFixed&&typeof e.subset.encodeStream==='function'){
   e.kinanFixed=true;
   e.serializeFont=()=>new Promise((resolve,reject)=>{const parts=[];e.subset.encodeStream().on('data',b=>parts.push(b)).on('error',reject)
    .on('end',()=>{const out=new Uint8Array(parts.reduce((n,b)=>n+b.length,0));let o=0;for(const b of parts){out.set(b,o);o+=b.length}resolve(out)})});
  }
  return pdfFont;
 }
 // A glyph that stands for several letters (the lam-alef ligature «لأ») in a right-to-left run: readers (poppler,
 // pdf.js) take a line's glyphs in page order and reverse the whole line, letters of a ligature included, so its
 // ToUnicode is written reversed and reads back in typed order («الأول», not «األول»).
 function glyphCode(pdfFont,glyph,rtl=false){
  const e=pdfFont.embedder;
  const cps=glyph.codePoints||[];
  const mapped=rtl&&cps.length>1?Object.create(glyph,{codePoints:{value:[...cps].reverse()}}):glyph;
  if(e.subset){const id=e.subset.includeGlyph(glyph);e.glyphs[id-1]=mapped;e.glyphIdMap.set(glyph.id,id);e.glyphCache.invalidate();return id}
  if(e.glyphCache)e.glyphCache.invalidate();
  return glyph.id;
 }
 // Fonts of one save: fontkit faces for layout (read once), PDF fonts made only for faces a glyph was taken from.
 function fontBank(doc,loadFont){
  const faces=new Map(),pdf=new Map();
  async function face(id){
   if(!id)return null;
   if(!faces.has(id))faces.set(id,(async()=>{const got=await loadFont(id);if(!got||!got.bytes)return null;
    let f=fontkit.create(got.bytes instanceof Uint8Array?got.bytes:new Uint8Array(got.bytes),got.postscriptName||undefined);
    if(f&&f.fonts&&!f.layout)f=f.fonts[0]; // a collection without a name: its first face
    return {id,font:f,bytes:got.bytes,postscriptName:got.postscriptName||undefined}})().catch(()=>null));
   return faces.get(id);
  }
  async function faces_(ids){const out=[];for(const id of ids){const f=await face(id);if(f&&!out.some(x=>x.id===f.id))out.push(f)}return out}
  // A subset is named with a six-letter tag (ISO 32000 9.6.4), «ABCDEF+NotoNaskhArabic-Regular», so readers know it
  // carries only the glyphs used; pdf-lib's own name (a number after it) does not say so.
  const subsetTag=()=>{let s='';for(let i=0;i<6;i++)s+=String.fromCharCode(65+Math.floor(Math.random()*26));return s};
  async function pdfFont(f){
   const base=String(f.font?.postscriptName||f.postscriptName||'Font').replace(/[^\x21-\x7e]|[()<>\[\]{}\/%#]/g,'');
   if(!pdf.has(f.id))pdf.set(f.id,doc.embedFont(f.bytes,{subset:true,customName:subsetTag()+'+'+(base||'Font'),...(f.postscriptName?{postscriptName:f.postscriptName}:{})}).then(fixSubset));
   return pdf.get(f.id);
  }
  return {faces:faces_,pdfFont};
 }
 // Lines of text as operators in a y-down frame: one BT/ET, a text matrix per glyph (marks keep their offsets).
 async function textOps(bank,faces,text,size,{width=null,align='start',color=[0,0,0],bold=false,italic=false,underline=false,strike=false,lineHeight=1.25,dx=0,dy=0,dir='auto'},keyOf){
  const fonts=faces.map(f=>f.font);
  const box=layout.layoutBox(text,fonts,size,{align:'left',lineHeight,dir});
  const W=width==null?box.width:width;
  const ops=[op('BT'),op('rg',...color)],rules=[];
  if(bold)ops.push(op('Tr',2),op('w',size*0.035),op('RG',...color));
  for(const line of box.lines){
   const a=align==='start'?(line.rtl?'right':'left'):align;
   const x0=a==='right'?W-line.width:a==='center'?(W-line.width)/2:0;
   // underline just under the baseline, strikethrough through the middle of the small letters (y down)
   if(underline)rules.push([dx+x0,dy+line.baseline+size*0.1,line.width]);if(strike)rules.push([dx+x0,dy+line.baseline-size*0.3,line.width]);
   let current=-1;
   for(const g of line.glyphs){
    // A space is only an advance: readers find word gaps from positions, and a drawn space glyph in a right-to-left
    // line makes some of them (poppler) put it on the wrong side of an English word.
    const cps=g.glyph.codePoints||[];
    if(cps.length&&cps.every(cp=>cp===32||cp===0xa0||cp===9))continue;
    const face=faces[g.fi]||faces[0],font=await bank.pdfFont(face);
    if(g.fi!==current){ops.push(op('Tf',PDFName.of(await keyOf(font)),size));current=g.fi}
    // italic: a slant of 12 degrees (tan 0.2126), the text tops leaning to the right as the editor's oblique
    ops.push(op('Tm',1,0,italic?0.2126:0,-1,dx+x0+g.x,dy+line.baseline-g.y));
    ops.push(op('Tj',PDFHexString.of(glyphCode(font,g.glyph,g.rtl).toString(16).padStart(4,'0'))));
   }
  }
  ops.push(op('ET'));
  if(rules.length){ops.push(op('rg',...color));for(const [x,y,w] of rules)ops.push(op('re',x,y-size*0.035,w,size*0.07));ops.push(op('f'))}
  return {ops,width:box.width,height:box.height};
 }
 const K=0.5523;
 function ellipsePath(x,y,w,h){
  const rx=w/2,ry=h/2,cx=x+rx,cy=y+ry;
  return [op('m',cx+rx,cy),op('c',cx+rx,cy+ry*K,cx+rx*K,cy+ry,cx,cy+ry),op('c',cx-rx*K,cy+ry,cx-rx,cy+ry*K,cx-rx,cy),
   op('c',cx-rx,cy-ry*K,cx-rx*K,cy-ry,cx,cy-ry),op('c',cx+rx*K,cy-ry,cx+rx,cy-ry*K,cx+rx,cy),op('h')];
 }
 function roundRect(x,y,w,h,r){
  r=Math.min(r,w/2,h/2);const k=r*(1-K);
  return [op('m',x+r,y),op('l',x+w-r,y),op('c',x+w-k,y,x+w,y+k,x+w,y+r),op('l',x+w,y+h-r),op('c',x+w,y+h-k,x+w-k,y+h,x+w-r,y+h),
   op('l',x+r,y+h),op('c',x+k,y+h,x,y+h-k,x,y+h-r),op('l',x,y+r),op('c',x,y+k,x+k,y,x+r,y),op('h')];
 }
 const checkPath=(x,y,w,h)=>[op('m',x+w*.12,y+h*.55),op('l',x+w*.4,y+h*.82),op('l',x+w*.9,y+h*.18)];
 // One item as operators in its own frame (origin at the item's top left, y down, already turned by its angle).
 // Opacity (0.05..1) and the highlighter pen's multiply: the item's operators inside one graphics state.
 async function itemOps(item,ctx){
  const body=await shapeOps(item,ctx);
  const a=item.opacity==null?1:num(item.opacity,0.05,1),multiply=item.blend==='multiply';
  if(!body.length||(a>=1&&!multiply))return body;
  return [op('q'),op('gs',PDFName.of(ctx.gs('a'+Math.round(a*100)+(multiply?'m':''),a,multiply?'Multiply':'Normal'))),...body,op('Q')];
 }
 async function shapeOps(item,ctx){
  const c=colour(item.color),w=num(item.w,0,20000),h=num(item.h,0,20000);
  const lw=Math.max(0.5,num(item.width||0,0,100)||Math.max(1,Math.min(w,h)*0.1));
  // a dashed or dotted line (batch 2 item 3a): dashes three widths long, dots of the line's width (round caps)
  const dash=['rect','ellipse','line','arrow','arrow2','carrow','polyline','triangle','diamond','hexagon','starshape','callout'].includes(item.type)&&(item.dash==='dashed'||item.dash==='dotted')?item.dash:null,u=Math.max(lw,0.5);
  const stroke=[op('RG',...c),op('w',lw),op('J',1),op('j',1),...(dash?[op('d',ctx.doc.context.obj(dash==='dotted'?[0,u*2]:[u*3,u*3]),0)]:[])];
 const fill=Array.isArray(item.fill)&&item.fill.length===3?colour(item.fill):null;
 if(GEOM[item.type]){
  const g=GEOM[item.type],m=Math.min(w,h),gw=num(item.width||0,0,100)||Math.max(0.6,m*(g.lw||.1)),out=[];
  const P=([x,y])=>[x*w,y*h];
  if(g.outline==='callout'){
   const fc=fill&&g.fill?fill:null;
   out.push(op('RG',...c),op('w',gw),op('J',1),op('j',1),...(dash?[op('d',ctx.doc.context.obj(dash==='dotted'?[0,Math.max(gw,.5)*2]:[Math.max(gw,.5)*3,Math.max(gw,.5)*3]),0)]:[]),...(fc?[op('rg',...fc)]:[]));
   for(const k of Shapes.calloutInBox(w,h,gw))out.push(k[0]==='M'?op('m',k[1],k[2]):k[0]==='L'?op('l',k[1],k[2]):k[0]==='C'?op('c',...k.slice(1)):op('h'));
   out.push(op(fc?'B':'S'));
   return out;
  }
  if(g.box){const bw=Math.max(0.8,m*0.07);out.push(op('RG',...c),op('w',bw),op('j',0),op('re',bw/2,bw/2,w-bw,h-bw),op('S'))}
  if(g.strokes){out.push(op('RG',...c),op('w',gw),op('J',1),op('j',1));for(const s of g.strokes){out.push(op('m',...P(s[0])));for(const p of s.slice(1))out.push(op('l',...P(p)))}out.push(op('S'))}
  if(g.fills){const fc=fill&&g.fill?fill:c;out.push(op('rg',...fc));for(const f of g.fills){out.push(op('m',...P(f[0])));for(const p of f.slice(1))out.push(op('l',...P(p)));out.push(op('h'))}out.push(op('f'))}
  return out;
 }
  switch(item.type){
   case 'text':case 'stamp':{
    const size=num(item.size,4,400)||12,faces=await ctx.faces(item);
    const pad=item.type==='stamp'?size*0.35:0;
    const t=await textOps(ctx.bank,faces,String(item.text||''),size,{width:item.type==='stamp'?null:(w||null),align:item.align||'start',color:c,bold:!!item.bold&&!faces.boldFace,italic:item.type==='text'&&!!item.italic,underline:item.type==='text'&&!!item.underline,strike:item.type==='text'&&!!item.strike,dx:pad,dy:pad},ctx.key);
    if(item.type!=='stamp')return t.ops;
    return [...t.ops,op('RG',...c),op('w',Math.max(0.8,size*0.08)),...roundRect(0,0,t.width+pad*2,t.height+pad*2,size*0.3),op('S')];
   }
   case 'highlight':return [op('gs',PDFName.of(ctx.gs('highlight'))),op('rg',...c),op('re',0,0,w,h),op('f')];
   case 'image':{const name=await ctx.image(String(item.asset||''));if(!name||!(w>0)||!(h>0))return [];
    // cropped (batch 2 item 3c): the item's box is the part that shows; the whole picture is drawn past it and clipped
    const cr=Geometry.cropOf(item);
    if(cr){const FW=w/(1-cr.l-cr.r),FH=h/(1-cr.t-cr.b);
     return [op('q'),op('re',0,0,w,h),op('W'),op('n'),op('cm',FW,0,0,-FH,-cr.l*FW,FH-cr.t*FH),PDFOperator.of('Do',[PDFName.of(name)]),op('Q')]}
    return [op('q'),op('cm',w,0,0,-h,0,h),PDFOperator.of('Do',[PDFName.of(name)]),op('Q')]}
   case 'whiteout':return [op('rg',1,1,1),op('re',0,0,w,h),op('f')];
   case 'check':return [...stroke,...checkPath(0,0,w,h),op('S')];
   case 'cross':return [...stroke,op('m',w*.18,h*.18),op('l',w*.82,h*.82),op('m',w*.82,h*.18),op('l',w*.18,h*.82),op('S')];
   case 'dot':return [op('rg',...c),...ellipsePath(0,0,w,h),op('f')];
   case 'ring':return [...stroke.slice(0,2),op('w',Math.max(0.8,Math.min(w,h)*0.08)),...ellipsePath(lw/2,lw/2,w-lw,h-lw),op('S')];
   case 'box':case 'boxcheck':{
    const bw=Math.max(0.8,Math.min(w,h)*0.07),out=[op('RG',...c),op('w',bw),op('j',0),op('re',bw/2,bw/2,w-bw,h-bw),op('S')];
    if(item.type==='boxcheck')out.push(...stroke,op('w',Math.max(1,Math.min(w,h)*0.1)),...checkPath(w*.12,h*.12,w*.76,h*.76),op('S'));
    return out;
   }
   case 'rect':return [...stroke,op('j',0),...(fill?[op('rg',...fill)]:[]),op('re',0,0,w,h),op(fill?'B':'S')];
   case 'ellipse':return [...stroke,...(fill?[op('rg',...fill)]:[]),...ellipsePath(0,0,w,h),op(fill?'B':'S')];
   case 'polyline':{
    const pts=(Array.isArray(item.points)?item.points:[]).slice(0,2000).map(p=>[num(p[0])-num(item.x),num(p[1])-num(item.y)]);if(pts.length<2)return [];
    const out=[...stroke,...(fill&&item.closed?[op('rg',...fill)]:[]),op('m',...pts[0]),...pts.slice(1).map(p=>op('l',...p))];
    if(item.closed)out.push(op('h'));out.push(op(item.closed?(fill?'B':'s'):'S'));return out;
   }
   case 'strike':case 'underline':{const lw2=num(item.width||0,0,100)||Math.max(0.8,h*0.08),y=item.type==='strike'?h*0.52:h-lw2/2;return [op('RG',...c),op('w',lw2),op('J',0),op('m',0,y),op('l',w,y),op('S')]}
   case 'line':case 'arrow':case 'arrow2':case 'carrow':{
    const x2=num(item.x2)-num(item.x),y2=num(item.y2)-num(item.y),g=lineGeom(item.type,x2,y2,lw,6);
    const out=[...stroke,op('m',0,0)];
    // the curve as the cubic equal to its quadratic (control points 2/3 of the way to the bow)
    if(g.ctrl)out.push(op('c',g.ctrl[0]*2/3,g.ctrl[1]*2/3,x2+(g.ctrl[0]-x2)*2/3,y2+(g.ctrl[1]-y2)*2/3,x2,y2));else out.push(op('l',x2,y2));
    out.push(op('S'));
    for(const tr of g.tris)out.push(op('rg',...c),op('m',...tr[0]),op('l',...tr[1]),op('l',...tr[2]),op('h'),op('f'));
    return out;
   }
   case 'ink':{
    const out=[...stroke];
    for(const strokeLine of (Array.isArray(item.strokes)?item.strokes:[]).slice(0,500)){
     const pts=(Array.isArray(strokeLine)?strokeLine:[]).slice(0,5000).map(p=>[num(p[0])-num(item.x),num(p[1])-num(item.y)]);
     if(!pts.length)continue;
     out.push(op('m',...pts[0]));
     if(pts.length===1)out.push(op('l',pts[0][0]+0.01,pts[0][1]));
     for(const p of pts.slice(1))out.push(op('l',...p));
    }
    out.push(op('S'));return out;
   }
  }
  return [];
 }
 // Faces for one text item: its font (the bold face when it has one) and the fallbacks for missing letters.
 function facesFor(bank,fallbacks){
  return async item=>{
   const bold=item.bold&&item.fontBold?await bank.faces([item.fontBold]):[];
   const list=await bank.faces([...(bold.length?[item.fontBold]:[item.font]),...fallbacks]);
   if(!list.length)throw new Error('no-font');
   if(bold.length)list.boldFace=true;
   return list;
  };
 }
 // Editable: each item in its own form XObject with its own resources, called from one marked-content stream.
 const BIG=30000;
 async function drawItemsEditable(doc,page,items,bank,fallbacks,token,used,pictures){
  page.node.normalize();
  const box=page.getCropBox(),m=displayMatrix(box,page.getRotation().angle);
  const xobjects=page.node.normalizedEntries().XObject;
  const ops=[PDFOperator.of('BDC',[PDFName.of('KinanItems'),doc.context.obj({S:PDFString.of(token)})]),op('q'),op('cm',...m)];
  const kept=[];
  for(const raw of items){
   if(!raw||!TYPES.has(raw.type))continue;
   let id=/^[A-Za-z0-9]{4,24}$/.test(String(raw.id||''))?String(raw.id):'';
   if(!id||used.has(id))do{id=newId()}while(used.has(id));
   used.add(id);
   const fonts={},states={},xobjs={};
   const ctx={doc,bank,faces:facesFor(bank,fallbacks),
    image:async id=>{const img=await pictures(id);if(!img)return '';xobjs.Im1=img.ref;return 'Im1'},
    key:async font=>{const k=Object.keys(fonts).find(n=>fonts[n]===font.ref)||'F'+(Object.keys(fonts).length+1);fonts[k]=font.ref;return k},
    gs:(kind,a=0.4,bm='Multiply')=>{const k='GS'+kind;if(!states[k])states[k]=doc.context.register(doc.context.obj({Type:'ExtGState',ca:a,CA:a,BM:bm}));return k}};
   const body=await itemOps(raw,ctx);
   const stream=doc.context.formXObject(body,{BBox:[-BIG,-BIG,BIG,BIG],Resources:{Font:fonts,ExtGState:states,XObject:xobjs}});
   stream.dict.set(PDFName.of('KinanItem'),PDFString.of(id));
   xobjects.set(PDFName.of('KI_'+id),doc.context.register(stream));
   const a=num(raw.angle,-360,360)*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
   ops.push(op('q'),op('cm',cos,sin,-sin,cos,num(raw.x),num(raw.y)),PDFOperator.of('Do',[PDFName.of('KI_'+id)]),op('Q'));
   kept.push({...raw,id});
  }
  ops.push(op('Q'),PDFOperator.of('EMC',[]));
  if(kept.length)page.node.addContentStream(doc.context.register(doc.context.contentStream(ops)));
  return kept;
 }
 // An item kept in the frame of the page as it was drawn, moved to the frame of the page after a turn: the same
 // place on paper, its own shape unchanged (lines, ink and the angle travel with the item's origin).
 function reframe(item,before,after){
  if(before===after)return item;
  const t=mul(mul([Math.cos(num(item.angle)*Math.PI/180),Math.sin(num(item.angle)*Math.PI/180),-Math.sin(num(item.angle)*Math.PI/180),Math.cos(num(item.angle)*Math.PI/180),num(item.x),num(item.y)],before),inv(after));
  const x=Math.round(t[4]*1000)/1000,y=Math.round(t[5]*1000)/1000,dx=x-num(item.x),dy=y-num(item.y);
  let angle=Math.round(Math.atan2(t[1],t[0])*180/Math.PI);if(angle<=-180)angle+=360;
  const out={...item,x,y,angle};
  if(item.x2!=null){out.x2=num(item.x2)+dx;out.y2=num(item.y2)+dy}
  if(Array.isArray(item.points))out.points=item.points.map(p=>[num(p[0])+dx,num(p[1])+dy]);
  if(Array.isArray(item.strokes))out.strokes=item.strokes.map(st=>(Array.isArray(st)?st:[]).map(p=>[num(p[0])+dx,num(p[1])+dy]));
  return out;
 }
 const newId=()=>{let s='';for(let i=0;i<10;i++)s+='abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random()*36)];return s};
 async function drawItems(doc,page,items,bank,fallbacks,pictures){
  if(!items.length)return;
  page.node.normalize();
  const fontKeys=new Map(),states=new Map();
  const imageKeys=new Map();
  const ctx={doc,bank,faces:facesFor(bank,fallbacks),
   image:async id=>{const img=await pictures(id);if(!img)return '';if(!imageKeys.has(id))imageKeys.set(id,page.node.newXObject('Im',img.ref).asString().slice(1));return imageKeys.get(id)},
   key:async font=>{if(!fontKeys.has(font))fontKeys.set(font,page.node.newFontDictionary(font.name,font.ref).asString().slice(1));return fontKeys.get(font)},
   gs:(kind,a=0.4,bm='Multiply')=>{if(!states.has(kind))states.set(kind,page.node.newExtGState('GS',doc.context.register(doc.context.obj({Type:'ExtGState',ca:a,CA:a,BM:bm}))).asString().slice(1));return states.get(kind)}};
  const box=page.getCropBox(),m=displayMatrix(box,page.getRotation().angle);
  const ops=[op('q'),op('cm',...m)];
  for(const item of items){
   if(!item||!TYPES.has(item.type))continue;
   const a=num(item.angle,-360,360)*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
   ops.push(op('q'),op('cm',cos,sin,-sin,cos,num(item.x),num(item.y)),...await itemOps(item,ctx),op('Q'));
  }
  ops.push(op('Q'));
  page.pushOperators(...ops);
  // a comment on an item (owner 2026-12-13, PDF24's bar) becomes a note at the item's corner that any reader shows
  for(const item of items){
   if(!item||!TYPES.has(item.type)||typeof item.comment!=='string'||!item.comment.trim())continue;
   const x=num(item.x),y=num(item.y),px=m[0]*x+m[2]*y+m[4],py=m[1]*x+m[3]*y+m[5];
   const note=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Text',Rect:[px,py-18,px+18,py],Contents:PDFHexString.fromText(item.comment.trim().slice(0,2000)),Name:'Comment',F:4,Open:false}));
   page.node.addAnnot(note);
  }
 }
 // The size a field's text is written at (the editor shows its inputs at the same size): the field's own size when it
 // is a plausible one, else 11 for a box of lines and about two thirds of the height for one line (at most 14).
 function fieldFontSize(daSize,h,multiline){
  if(multiline)return daSize>0&&daSize<=16?daSize:11;
  return daSize>0&&daSize<=h*0.8?daSize:Math.max(6,Math.min(14,h*0.62));
 }
 // A text or list field's look: the value in the chosen font, in bidi order, in each of its widgets.
 async function fieldAppearance(doc,field,value,bank,faceIds){
  const faces=await bank.faces(faceIds);if(!faces.length)throw new Error('no-font');
  const acro=field.acroField,widgets=acro.getWidgets();
  const multiline=typeof field.isMultiline==='function'&&field.isMultiline();
  let q=0;try{q=typeof field.getAlignment==='function'?Number(field.getAlignment())||0:0}catch{}
  const da=String(acro.getDefaultAppearance?.()||'');const daSize=Number((/(\d+(?:\.\d+)?)\s+Tf/.exec(da)||[])[1])||0;
  for(const widget of widgets){
   // A widget turned with its page (/MK /R, as on a field made on a turned page) is drawn upright in its own frame
   // (width and height swapped for a quarter turn) and turned onto its rectangle by the stream's /Matrix.
   let rot=0;try{rot=((Math.round(Number(widget.getAppearanceCharacteristics?.()?.getRotation?.())||0)%360)+360)%360}catch{}
   const r=widget.getRectangle(),turned=rot===90||rot===270,w=turned?r.height:r.width,h=turned?r.width:r.height;
   const matrix=rot===90?[0,1,-1,0,h,0]:rot===180?[-1,0,0,-1,w,h]:rot===270?[0,-1,1,0,0,w]:null;
   const keys=new Map(),dict={};
   const keyOf=async font=>{if(!keys.has(font)){const k='KF'+(keys.size+1);keys.set(font,k);dict[k]=font.ref}return keys.get(font)};
   const text=multiline?String(value):String(value).replace(/[\r\n]+/g,' ');
   let size=fieldFontSize(daSize,h,multiline);
   const align=q===1?'center':q===2?'right':'start';
   const pad=3;
   const fonts=faces.map(f=>f.font);
   if(!daSize&&!multiline){const width=layout.layoutBox(text,fonts,size).width;if(width>w-pad*2)size=Math.max(5,size*(w-pad*2)/width)}
   const laid=layout.layoutBox(text,fonts,size);
   const dy=multiline?pad:(h-laid.height)/2;
   const t=await textOps(bank,faces,text,size,{width:w-pad*2,align,color:[0,0,0],dx:pad,dy},keyOf);
   // The widget's own background and border (MK BG/BC, BS width) stay, as the reader would draw them.
   const frame=[];
   try{
    const mk=widget.getAppearanceCharacteristics?.(),bg=mk?.getBackgroundColor?.(),bc=mk?.getBorderColor?.();
    const bw=bc&&bc.length?(widget.getBorderStyle?.()?.getWidth?.()??1):0;
    const rgbOf=c=>c.length===1?[c[0],c[0],c[0]]:c.length===4?[1-Math.min(1,c[0]+c[3]),1-Math.min(1,c[1]+c[3]),1-Math.min(1,c[2]+c[3])]:c.slice(0,3);
    if(bg&&bg.length)frame.push(op('rg',...rgbOf(bg)),op('re',0,0,w,h),op('f'));
    if(bw>0)frame.push(op('RG',...rgbOf(bc)),op('w',bw),op('re',bw/2,bw/2,w-bw,h-bw),op('S'));
   }catch{}
   const ops=[...frame,PDFOperator.of('BMC',[PDFName.of('Tx')]),op('q'),op('re',1,1,w-2,h-2),op('W'),op('n'),op('cm',1,0,0,-1,0,h),...t.ops,op('Q'),PDFOperator.of('EMC',[])];
   const stream=doc.context.formXObject(ops,{BBox:[0,0,w,h],...(matrix?{Matrix:matrix}:{}),Resources:{Font:dict}});
   widget.setNormalAppearance(doc.context.register(stream));
  }
 }
 async function applyFields(doc,fields,bank,faceIds){
  const names=Object.keys(fields||{});if(!names.length)return;
  const {PDFCheckBox,PDFRadioGroup,PDFTextField,PDFDropdown,PDFOptionList}=PDFLib;
  const form=doc.getForm();
  for(const name of names){
   let field;try{field=form.getField(name)}catch{continue}
   const value=fields[name],text=value==null?'':String(value);
   if(field instanceof PDFCheckBox){if(value===true||value==='true'||value==='on')field.check();else field.uncheck()}
   else if(field instanceof PDFRadioGroup){if(text)field.select(text);else field.clear()}
   else if(field instanceof PDFTextField){
    field.setText(text);
    if(text)await fieldAppearance(doc,field,text,bank,faceIds);
   }
   else if(field instanceof PDFDropdown||field instanceof PDFOptionList){
    if(!text){field.clear();continue}
    field.select(text);
    if(field instanceof PDFDropdown)await fieldAppearance(doc,field,text,bank,faceIds);
   }
  }
  try{form.acroForm.dict.delete(PDFName.of('NeedAppearances'))}catch{}
 }
 // ---- The text read on a scanned page (owner 2026-12-12, «استخراج النص»): written into the page as invisible text
 // (render mode 3) over each line the OCR found, so other readers find, select and copy it as they do the editor. Each
 // line is laid out as a text box is (shaped, in bidi order, the font embedded, ToUnicode so it reads back as typed),
 // as tall as its box and stretched across its width, in the page's display frame (y down) as items are.
 async function drawOcrText(doc,page,lines,bank,fallbacks){
  const list=(Array.isArray(lines)?lines:[]).filter(l=>l&&typeof l.text==='string'&&l.text.trim()&&num(l.w)>0&&num(l.h)>0).slice(0,2000);
  if(!list.length)return;
  const faces=await bank.faces(fallbacks);if(!faces.length)return;
  page.node.normalize();
  const keys=new Map(),keyOf=async font=>{if(!keys.has(font))keys.set(font,page.node.newFontDictionary(font.name,font.ref).asString().slice(1));return keys.get(font)};
  const box=page.getCropBox(),m=displayMatrix(box,page.getRotation().angle);
  const ops=[op('q'),op('cm',...m)];
  for(const l of list){
   const text=l.text.replace(/[\r\n]+/g,' ').slice(0,4000),x=num(l.x),y=num(l.y),w=num(l.w,0.1,14400),h=num(l.h,0.1,14400);
   const size=Math.max(1,h/1.2),laid=layout.layoutBox(text,faces.map(f=>f.font),size,{align:'left',lineHeight:1.2});
   if(!laid.width)continue;
   const t=await textOps(bank,faces,text,size,{lineHeight:1.2,dy:(h-laid.height)/2},keyOf);
   t.ops.splice(1,0,op('Tr',3));
   ops.push(op('q'),op('cm',w/laid.width,0,0,1,x,y),...t.ops,op('Q'));
  }
  ops.push(op('Q'));
  page.pushOperators(...ops);
 }
 // ---- Real form fields made in the editor (owner 2026-12-12, «convert to real fields»): the places «اكتشاف الحقول»
 // found (a drawn box or line, ☐ or ____ in the text) become AcroForm fields that every reader fills: a text field, a
 // check box, or a date (a text field with Acrobat's date format, which Acrobat, Chrome and Edge run). Each field is
 // given in the page's display frame (as items are) and placed on its rectangle in user space; on a turned page its
 // widget is turned with it (/MK /R), so its text stays upright as the page is shown. A value is drawn here (shaped, in
 // bidi order, the chosen font embedded) as for the file's own fields; the field's own appearance is clear (no border
 // or background), so the printed box or line under it still shows.
 const FIELD_KINDS=new Set(['text','checkbox','date']);
 const DATE_FORM='dd/mm/yyyy';
 function fieldName(form,wanted){
  const base=String(wanted||'field').replace(/[.\u0000-\u001f()\\]/g,'_').slice(0,60)||'field';
  let name=base,k=2;
  while(form.getFieldMaybe?.(name)){name=base+'_'+k;k++}
  return name;
 }
 async function createFields(doc,page,list,bank,faceIds,shownAt){
  const form=doc.getForm(),box=page.getCropBox(),m=displayMatrix(box,page.getRotation().angle);
  const made=[];
  for(const f of list){
   if(!f||!FIELD_KINDS.has(f.type))continue;
   const x=num(f.x),y=num(f.y),w=num(f.w,1,14400),h=num(f.h,1,14400);
   const pts=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py])=>[m[0]*px+m[2]*py+m[4],m[1]*px+m[3]*py+m[5]]);
   const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
   const rect={x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
   // the rectangle is placed as it is (pdf-lib's own «rotate» would turn it about its corner), then the widget turned
   const look={...rect,borderWidth:0,borderColor:undefined,backgroundColor:undefined};
   const turnWidget=field=>{if(!shownAt)return;for(const w of field.acroField.getWidgets())w.getOrCreateAppearanceCharacteristics().setRotation(shownAt)};
   const name=fieldName(form,f.name);
   const label=String(f.label||'').slice(0,200);
   if(f.type==='checkbox'){
    const cb=form.createCheckBox(name);
    cb.addToPage(page,{...look,textColor:PDFLib.rgb(0,0,0)});
    if(shownAt){turnWidget(cb);cb.updateAppearances()}
    if(f.value===true)cb.check();
    if(label)cb.acroField.dict.set(PDFName.of('TU'),PDFHexString.fromText(label));
    made.push(name);continue;
   }
   const tf=form.createTextField(name);
   tf.addToPage(page,look);turnWidget(tf);
   const size=Math.round(num(f.size,4,72)||Math.max(6,Math.min(14,(shownAt%180?rect.width:rect.height)*0.62)));
   try{tf.setFontSize(size)}catch{}
   if(label)tf.acroField.dict.set(PDFName.of('TU'),PDFHexString.fromText(label));
   if(f.type==='date'){
    const js=s=>doc.context.obj({S:'JavaScript',JS:PDFString.of(s)});
    tf.acroField.dict.set(PDFName.of('AA'),doc.context.obj({F:js('AFDate_FormatEx("'+DATE_FORM+'");'),K:js('AFDate_KeystrokeEx("'+DATE_FORM+'");')}));
   }
   const text=f.value==null?'':String(f.value).replace(/[\r\n]+/g,' ');
   if(text){tf.setText(text);await fieldAppearance(doc,tf,text,bank,faceIds)}
   made.push(name);
  }
  return made;
 }
 // The page tree becomes one flat list in the new order (deleted pages simply leave it). What a page took from a
 // parent node (resources, boxes, rotation) is copied onto the page first, so it does not change when it moves.
 function setPageOrder(doc,pages){
  const context=doc.context,rootRef=doc.catalog.get(PDFName.of('Pages')),root=context.lookup(rootRef);
  const names=['Resources','MediaBox','CropBox','Rotate'];
  for(const page of pages){
   const leaf=page.node;
   for(const name of names){const key=PDFName.of(name);if(!leaf.get(key)){const v=leaf.getInheritableAttribute(key);if(v)leaf.set(key,v)}}
   leaf.set(PDFName.of('Parent'),rootRef);
  }
  root.set(PDFName.of('Kids'),context.obj(pages.map(p=>p.ref)));
  root.set(PDFName.of('Count'),PDFNumber.of(pages.length));
  if(doc.pageCache&&typeof doc.pageCache.invalidate==='function')doc.pageCache.invalidate();
 }
 // build(bytes, edits, {loadFont(id), fallbacks:[ids], fieldFont, flatten, pick:[page numbers to keep, for extract]})
 async function build(bytes,edits={},options={}){
  const doc=await PDFDocument.load(bytes,{updateMetadata:false});
  doc.registerFontkit(fontkit);
  const bank=fontBank(doc,options.loadFont||(async()=>null));
  const fallbacks=Array.isArray(options.fallbacks)?options.fallbacks:[];
  const original=doc.getPages();
  const entries=Array.isArray(edits.pages)&&edits.pages.length?edits.pages:original.map((_,i)=>({src:i}));
  // Fields first (their pages may move or go), then page content, then the order.
  const fieldFaces=[options.fieldFont||fallbacks[0],...fallbacks].filter(Boolean);
  await applyFields(doc,edits.fields,bank,fieldFaces);
  const used=new Set();
  const pages=[];
  const editable=!!options.editable&&!(options.flatten||edits.flatten)&&!(Array.isArray(options.pick)&&options.pick.length);
  const token=newId()+newId(),ids=new Set(),model=[];
  // Each picture embedded once per file, only when an item draws it.
  const assets=edits.assets&&typeof edits.assets==='object'?edits.assets:{},embedded=new Map(),usedAssets={};
  const pictures=id=>{
   const a=Object.prototype.hasOwnProperty.call(assets,id)?assets[id]:null;if(!okAsset(a))return Promise.resolve(null);
   usedAssets[id]={mime:a.mime,data:a.data};
   if(!embedded.has(id))embedded.set(id,(a.mime==='image/png'?doc.embedPng(b64bytes(a.data)):doc.embedJpg(b64bytes(a.data))).catch(()=>null));
   return embedded.get(id);
  };
  for(const entry of entries){
   let page;
   if(Number.isInteger(entry.src)&&original[entry.src]&&!used.has(entry.src)){page=original[entry.src];used.add(entry.src)}
   else{const size=[num(entry.w,10,14400)||595.28,num(entry.h,10,14400)||841.89];page=doc.addPage(size)}
   const items=Array.isArray(entry.items)?entry.items:[];
   const turn=((num(entry.rot)%360)+360)%360;
   if(editable){
    const box=page.getCropBox(),before=page.getRotation().angle;
    const kept=await drawItemsEditable(doc,page,items,bank,fallbacks,token,ids,pictures);
    const b=displayMatrix(box,before),a=displayMatrix(box,(before+turn)%360);
    model.push(kept.map(item=>reframe(item,b,a)));
   }else await drawItems(doc,page,items,bank,fallbacks,pictures);
   // The OCR text of a scanned page, under everything else's meaning but over its picture (invisible).
   if(Array.isArray(entry.ocr)&&entry.ocr.length)await drawOcrText(doc,page,entry.ocr,bank,fallbacks);
   // Fields made in the editor, turned with the page as it will be shown.
   if(Array.isArray(entry.fields)&&entry.fields.length)await createFields(doc,page,entry.fields,bank,fieldFaces,(page.getRotation().angle+turn)%360);
   if(turn)page.setRotation(degrees((page.getRotation().angle+turn)%360));
   pages.push(page);
  }
  // Fields whose every widget sat on a page that was deleted leave the form too.
  const gone=original.filter((_,i)=>!used.has(i));
  if(gone.length&&doc.catalog.getAcroForm?.()){
   const refs=new Set(gone.map(p=>p.ref.toString()));
   const form=doc.getForm();
   for(const field of form.getFields()){
    const widgets=field.acroField.getWidgets();
    const pageOf=w=>{const p=w.P();return p?p.toString():null};
    if(widgets.length&&widgets.every(w=>{const ref=pageOf(w);return ref?refs.has(ref):false})){try{form.removeField(field)}catch{}}
   }
  }
  setPageOrder(doc,pages);
  if(options.flatten||edits.flatten){try{doc.getForm().flatten({updateFieldAppearances:false})}catch{}}
  const KEY=PDFName.of('KinanEditor');
  if(editable){
   const data=doc.context.flateStream(new TextEncoder().encode(JSON.stringify({v:1,token,pages:model,assets:usedAssets})),{Type:'KinanEditorData',V:1});
   doc.catalog.set(KEY,doc.context.register(data));
  }else doc.catalog.delete(KEY);
  let out=doc;
  if(Array.isArray(options.pick)&&options.pick.length){
   out=await PDFDocument.create();
   out.registerFontkit(fontkit);
   const copied=await out.copyPages(doc,options.pick.filter(i=>Number.isInteger(i)&&i>=0&&i<pages.length));
   copied.forEach(p=>out.addPage(p));
  }
  return out.save({updateFieldAppearances:false,useObjectStreams:true});
 }
 // ------------------------------------------------------------------------------------------- restore
 const streamBytes=s=>s instanceof PDFRawStream?decodePDFRawStream(s).decode():typeof s.getContents==='function'?s.getContents():new Uint8Array(0);
 const latin1=b=>{let out='';for(let i=0;i<b.length;i+=0x8000)out+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return out};
 const strOf=v=>v&&typeof v.decodeText==='function'?v.decodeText():v&&typeof v.asString==='function'?v.asString():'';
 // Everything reachable from the trailer; what is not (the items' old fonts and XObjects) leaves the file.
 function collect(doc){
  const seen=new Set(),stack=[doc.context.trailerInfo.Root,doc.context.trailerInfo.Info].filter(Boolean);
  while(stack.length){
   const v=stack.pop();
   if(v instanceof PDFRef){const k=v.toString();if(seen.has(k))continue;seen.add(k);const o=doc.context.lookup(v);if(o)stack.push(o);continue}
   if(v instanceof PDFDict){for(const [,x] of v.entries())stack.push(x);continue}
   if(v instanceof PDFArray){stack.push(...v.asArray());continue}
   if(v&&v.dict instanceof PDFDict)stack.push(v.dict);
  }
  for(const [ref] of doc.context.enumerateIndirectObjects())if(!seen.has(ref.toString()))doc.context.delete(ref);
 }
 // restore(bytes) -> null (no editor data), {fallback:true,reason} (changed elsewhere: open the file as it is), or
 // {bytes (the file without the items' drawing or data), pages:[[items]] (in each page's frame as it is now)}.
 async function restore(bytes){
  const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(latin1(u8).indexOf('KinanEditorData')<0)return null;
  let doc;try{doc=await PDFDocument.load(u8,{updateMetadata:false})}catch{return null}
  const KEY=PDFName.of('KinanEditor'),fail=reason=>({fallback:true,reason});
  const dataRef=doc.catalog.get(KEY);if(!dataRef)return null;
  let data;
  try{const s=doc.context.lookup(dataRef);data=JSON.parse(new TextDecoder().decode(streamBytes(s)))}catch{return fail('data')}
  if(!data||data.v!==1||typeof data.token!=='string'||!Array.isArray(data.pages))return fail('data');
  const pages=doc.getPages();
  if(pages.length!==data.pages.length)return fail('pages');
  const plan=[];
  for(let i=0;i<pages.length;i++){
   const items=Array.isArray(data.pages[i])?data.pages[i].filter(x=>x&&TYPES.has(x.type)&&typeof x.id==='string'):[];
   if(items.some(x=>x.type==='image'&&!okAsset(data.assets?.[x.asset])))return fail('picture on page '+(i+1));
   const node=pages[i].node,contents=node.Contents();
   const refs=contents instanceof PDFArray?contents.asArray():[];
   const ours=[];
   for(const ref of refs){
    const s=ref instanceof PDFRef?doc.context.lookup(ref):null;if(!s)continue;
    let text;try{text=latin1(streamBytes(s))}catch{continue}
    if(text.indexOf('/KinanItems')<0)continue;
    ours.push({ref,text});
   }
   const mine=ours.filter(o=>o.text.indexOf('('+data.token+')')>=0);
   if(!items.length){if(mine.length)return fail('page '+(i+1));plan.push({node,mine:[],items});continue}
   if(mine.length!==1)return fail('page '+(i+1));
   const text=mine[0].text;
   const names=[...text.matchAll(/\/KI_([A-Za-z0-9]+)\s+Do\b/g)].map(x=>x[1]);
   if(names.join(',')!==items.map(x=>x.id).join(','))return fail('ids on page '+(i+1));
   // Only what this file wrote: the marked content, q/Q, cm and the Do of each item.
   const rest=text.replace(/\/KinanItems\s*<<[^>]*>>\s*BDC/,'').replace(/\/KI_[A-Za-z0-9]+\s+Do\b/g,'').replace(/-?\d*\.?\d+(?:e-?\d+)?/gi,'').replace(/\b(?:q|Q|cm|EMC)\b/g,'').trim();
   if(rest)return fail('content on page '+(i+1));
   const xo=node.Resources()?.lookup(PDFName.of('XObject'));
   if(!(xo instanceof PDFDict))return fail('resources on page '+(i+1));
   for(const id of names){
    const x=xo.lookup(PDFName.of('KI_'+id));
    if(!x||!x.dict||strOf(x.dict.get(PDFName.of('KinanItem')))!==id)return fail('item '+id);
   }
   plan.push({node,mine,items,xo,names});
  }
  for(const p of plan){
   if(!p.mine.length)continue;
   const arr=p.node.Contents(),drop=new Set(p.mine.map(o=>o.ref.toString()));
   for(let k=arr.size()-1;k>=0;k--){const r=arr.get(k);if(r instanceof PDFRef&&drop.has(r.toString()))arr.remove(k)}
   for(const id of p.names)p.xo.delete(PDFName.of('KI_'+id));
  }
  doc.catalog.delete(KEY);
  collect(doc);
  const out=await doc.save({updateFieldAppearances:false,useObjectStreams:true});
  const assets={};for(const p of plan)for(const x of p.items)if(x.type==='image')assets[x.asset]={mime:data.assets[x.asset].mime,data:data.assets[x.asset].data};
  return {bytes:out,pages:plan.map(p=>p.items),assets};
 }
 return {build,restore,layout,displayMatrix,displaySize,fieldFontSize};
}
return {createComposer,displayMatrix,displaySize,lineGeom,MARKS,SHAPES,GEOM,MORE_MARKS,TEXT_LINES};
}));
