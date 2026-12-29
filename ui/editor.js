(function(root){
'use strict';
// The screenshot editor (phase 3): the picture is drawn on a canvas and every tool is an operation in a list, so
// undo and redo are just that list. Nothing is written until «حفظ»: the operations are replayed onto a fresh canvas
// and the PNG goes to the main process, which saves it next to the original and copies it to the clipboard.
// Everything is done on the picture itself: text is typed where it was clicked, the pen and the arrow draw under the
// pointer. A picture larger than the editor's own limit is refused instead of freezing the window.
const MAX_PIXELS=24000000;
const MIN_SIDE=8;
// The three thicknesses, in screen pixels: a line and a letter look the same size however large the picture is.
// Thickness is only a line weight now: the size of a letter is its own setting (textSize), and the font follows
// the shell's own font (getComputedStyle(document.body).fontFamily, the same source shell-look.js reads).
const WIDTHS={thin:{line:2},medium:{line:4},thick:{line:8}};
// The old sizes the thickness buttons used to give a letter (thin/medium/thick), kept so a width button still
// resizes a selected line of text to a familiar size.
const WIDTH_TEXT={thin:16,medium:24,thick:36};
const TEXT_SIZES=[12,14,16,18,20,24,28,32,36,40,48];
const FONT_FALLBACK='system-ui,-apple-system,"Segoe UI",sans-serif';
// KINAN's seven fonts, in the order of LOOK.font (ui/theme-preferences.js): the family each choice draws with.
// The names shown in the list are the English family names only, one per row, so the list never crowds.
const KINAN_FONTS=[
 {key:'plex',name:'IBM Plex Sans Arabic',family:'"IBM Plex Sans Arabic",sans-serif'},
 {key:'cairo',name:'Cairo',family:'"Cairo",sans-serif'},
 {key:'rubik',name:'Rubik',family:'"Rubik",sans-serif'},
 {key:'almarai',name:'Almarai',family:'"Almarai",sans-serif'},
 {key:'tahoma',name:'Tahoma',family:'"Tahoma",sans-serif'},
 {key:'system',name:'System',family:FONT_FALLBACK},
 {key:'local',name:'Local',family:''}];
// The nine shapes, in menu order: the icon each one shows and the label key for its menu row.
const SHAPES=[
 {key:'rect',icon:'shape-rect',label:'screenshotEditShapeRect'},
 {key:'ellipse',icon:'shape-ellipse',label:'screenshotEditShapeEllipse'},
 {key:'line',icon:'shape-line',label:'screenshotEditShapeLine'},
 {key:'arrow',icon:'shape-arrow',label:'screenshotEditShapeArrow'},
 {key:'triangle',icon:'shape-triangle',label:'screenshotEditShapeTriangle'},
 {key:'diamond',icon:'shape-diamond',label:'screenshotEditShapeDiamond'},
 {key:'hexagon',icon:'shape-hexagon',label:'screenshotEditShapeHexagon'},
 {key:'star',icon:'star',label:'screenshotEditShapeStar'},
 {key:'callout',icon:'shape-callout',label:'screenshotEditShapeCallout'}];
let doc=null,ops=[],redo=[],tool='select',dragging=null,status='',color='#e5484d',thickness='medium';
let selected=null,shape='rect',fontKey='plex',textSize=24,opsVersion=0,shapeMenuOpen=false;
// The view's zoom: 0 fits the picture in the editor; any other value is the picture's size on screen (1 = 100%).
let zoom=0;
// Operations that rewrite the whole picture (its size, its orientation): nothing drawn before one keeps its place, so
// only what was drawn after the last of them can be picked up, moved or erased.
const BARRIERS=new Set(['crop','rotate','flip','resize','frame']);
// Brightness, contrast and saturation (owner 2026-12-12: «tools that add to the editor's value»): one setting for the
// whole picture like a filter, the newest one wins, 100 is unchanged. While a slider is dragged the picture shows the
// value live (previewAdjust); letting go commits it as one undo step.
const ADJUST_NONE={b:100,c:100,s:100};
let previewAdjust=null;
function adjustCss(a){
  if(!a)return '';
  const parts=[];
  if(a.b!==100)parts.push('brightness('+(a.b/100)+')');
  if(a.c!==100)parts.push('contrast('+(a.c/100)+')');
  if(a.s!==100)parts.push('saturate('+(a.s/100)+')');
  return parts.join(' ');
}
const currentAdjust=list=>{const op=[...list].reverse().find(o=>o.type==='adjust');return op?{b:op.b,c:op.c,s:op.s}:{...ADJUST_NONE}};
// The picture filters (applied to the picture itself, never to what is drawn on it), as CSS filters on the canvas.
const FILTERS=[
 {key:'none',css:'none',label:'editorFilterNone'},
 {key:'gray',css:'grayscale(1)',label:'editorFilterGray'},
 {key:'sepia',css:'sepia(.85)',label:'editorFilterSepia'},
 {key:'bright',css:'brightness(1.18) contrast(1.04)',label:'editorFilterBright'},
 {key:'contrast',css:'contrast(1.35)',label:'editorFilterContrast'},
 {key:'vivid',css:'saturate(1.6) contrast(1.06)',label:'editorFilterVivid'},
 {key:'cool',css:'hue-rotate(-12deg) saturate(1.1) brightness(1.03)',label:'editorFilterCool'}];
const filterCss=key=>(FILTERS.find(f=>f.key===key)||FILTERS[0]).css;
// Unified editor picture tools (ui/editor-tools.js): export format/quality and background removal.
const tools=()=>root.KinanEditorTools||null;
let exportFormat='png',exportQuality=.85,bgTolerance=40,estimateTimer=0,exporting=false;
// «إزالة الخلفية»: the solid-colour pass in editor-tools.js (the AI method was removed on 2026-12-14 at the owner's request).
const BG_OPS=new Set(['bgremove']);
// The picture with every committed operation, rebuilt only when the list changes (not on every pointer move).
let composed=null,composedKey=null,typing=null;const $=id=>document.getElementById(id);
function tr(key){
  try{if(typeof t==='function')return t(key)}catch{}
  const i18n=root.KINAN_I18N;
  try{if(i18n&&typeof locale==='string')return i18n.t(locale,key)}catch{}
  return i18n?i18n.t('ar',key):key;
}
// The shell's own font, read exactly as shell-look.js reads it: the computed family of the shell body, which is
// the user's look.font choice from customization. Nothing is guessed from the choice itself.
function shellFont(){try{const f=getComputedStyle(document.body).fontFamily;return f&&f.trim()?f.trim():''}catch{return ''}}
function shellFontScale(){const s=Number(document.body?.dataset?.fontScale);return s>0?s/100:1}
function shellFontWeight(){return document.body?.dataset?.fontWeight==='medium'?'700':'600'}
// The local font the user picked from this computer (theme-preferences.js writes it to --kx-local-font).
function localFontName(){try{const v=getComputedStyle(document.body).getPropertyValue('--kx-local-font').trim();return v?JSON.parse(v):''}catch{return ''}}
function kinanFont(key){
  const found=KINAN_FONTS.find(f=>f.key===key);if(!found)return shellFont()||FONT_FALLBACK;
  if(found.key==='local'){const name=localFontName();return name?'"'+name.replace(/"/g,'')+'",sans-serif':shellFont()||FONT_FALLBACK}
  return found.family;
}
// The family an operation draws with: its own choice, or the shell font for operations written before fonts.
function fontOf(op){return kinanFont(op&&op.font?op.font:'')}
// The choice the user made in customization (body[data-look-font]), or 'plex' when the shell does not say.
function lookFontKey(){const k=document.body?.dataset?.lookFont;return KINAN_FONTS.some(f=>f.key===k)?k:'plex'}
// A change to the list (add, move, edit, undo) makes the composed picture stale: the version is part of its key.
function touchOps(){opsVersion++;composed=null}
// The bridge is the shell's own `api` (a global in ui/app.js); `window.api` is only a fallback for other hosts.
function bridgeApi(){try{if(typeof api==='object'&&api)return api}catch{}return root.api||null}
function canvasOf(width,height){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(width));c.height=Math.max(1,Math.round(height));return c}
function arrow(ctx,op){
  const size=Math.max(2,Math.round(op.width||3));
  const dx=op.x2-op.x,dy=op.y2-op.y,length=Math.hypot(dx,dy);
  if(length<4)return;
  const angle=Math.atan2(dy,dx),head=Math.max(10,size*4);
  ctx.strokeStyle=op.color;ctx.fillStyle=op.color;ctx.lineWidth=size;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(op.x,op.y);ctx.lineTo(op.x2-Math.cos(angle)*head*0.7,op.y2-Math.sin(angle)*head*0.7);ctx.stroke();
  ctx.beginPath();ctx.moveTo(op.x2,op.y2);
  ctx.lineTo(op.x2-Math.cos(angle-0.42)*head,op.y2-Math.sin(angle-0.42)*head);
  ctx.lineTo(op.x2-Math.cos(angle+0.42)*head,op.y2-Math.sin(angle+0.42)*head);
  ctx.closePath();ctx.fill();
}
// The region is scaled down and drawn back without smoothing, so the pixels of the picture itself are replaced.
function pixelate(ctx,source,op){
  const x=Math.round(op.x),y=Math.round(op.y),w=Math.round(op.w),h=Math.round(op.h);
  if(w<2||h<2)return;
  const block=Math.max(2,Math.min(w,h,Math.round(op.block||14)));
  const small=canvasOf(Math.max(1,Math.round(w/block)),Math.max(1,Math.round(h/block)));
  const sctx=small.getContext('2d');
  // The default (low) quality samples single pixels when shrinking this far, which leaves them readable: average them.
  sctx.imageSmoothingEnabled=true;sctx.imageSmoothingQuality='high';
  sctx.drawImage(source,x,y,w,h,0,0,small.width,small.height);
  ctx.save();ctx.imageSmoothingEnabled=false;
  ctx.drawImage(small,0,0,small.width,small.height,x,y,w,h);
  ctx.restore();
}
// Blur: the area is drawn back through the canvas's own blur filter; a margin around it is blurred with it so its
// edge does not fade to the empty canvas outside the area.
function blurArea(ctx,source,op){
  const x=Math.round(op.x),y=Math.round(op.y),w=Math.round(op.w),h=Math.round(op.h);
  if(w<2||h<2)return;
  const radius=Math.max(4,Math.min(40,Math.round(op.radius||8))),pad=radius*2;
  const part=canvasOf(w+pad*2,h+pad*2),pctx=part.getContext('2d');
  pctx.drawImage(source,x-pad,y-pad,w+pad*2,h+pad*2,0,0,w+pad*2,h+pad*2);
  const soft=canvasOf(part.width,part.height),sctx=soft.getContext('2d');
  sctx.filter='blur('+radius+'px)';sctx.drawImage(part,0,0);
  ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.clearRect(x,y,w,h);ctx.drawImage(soft,pad,pad,w,h,x,y,w,h);ctx.restore();
}
const blurRadius=box=>Math.max(6,Math.min(40,Math.round(Math.min(box.w,box.h)/9)));
// Rotating, flipping and resizing make a new canvas from the picture as it is at that point.
function transformed(current,op){
  if(op.type==='rotate'){
    const next=canvasOf(current.height,current.width),ctx=next.getContext('2d');
    ctx.translate(next.width/2,next.height/2);ctx.rotate(op.turn<0?-Math.PI/2:Math.PI/2);ctx.drawImage(current,-current.width/2,-current.height/2);
    return next;
  }
  if(op.type==='flip'){
    const next=canvasOf(current.width,current.height),ctx=next.getContext('2d');
    if(op.axis==='v'){ctx.translate(0,next.height);ctx.scale(1,-1)}else{ctx.translate(next.width,0);ctx.scale(-1,1)}
    ctx.drawImage(current,0,0);return next;
  }
  if(op.type==='frame'){
    // A presentation frame for a screenshot: a margin in the chosen colour, the picture's corners rounded, a soft shadow.
    const pad=op.pad,next=canvasOf(current.width+pad*2,current.height+pad*2),ctx=next.getContext('2d');
    ctx.fillStyle=op.color;ctx.fillRect(0,0,next.width,next.height);
    ctx.save();ctx.shadowColor='rgba(0,0,0,.32)';ctx.shadowBlur=Math.round(pad*.55);ctx.shadowOffsetY=Math.round(pad*.14);
    ctx.beginPath();ctx.roundRect(pad,pad,current.width,current.height,op.radius);ctx.fillStyle='#fff';ctx.fill();ctx.restore();
    ctx.save();ctx.beginPath();ctx.roundRect(pad,pad,current.width,current.height,op.radius);ctx.clip();ctx.clearRect(pad,pad,current.width,current.height);ctx.drawImage(current,pad,pad);ctx.restore();
    return next;
  }
  if(op.type==='resize'){
    const next=canvasOf(op.w,op.h),ctx=next.getContext('2d');
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(current,0,0,next.width,next.height);
    return next;
  }
  return current;
}
function stroke(ctx,op){
  ctx.save();ctx.strokeStyle=op.color;ctx.lineWidth=op.width;ctx.lineCap='round';ctx.lineJoin='round';
  // The highlighter is a wide, see-through stroke that tints what is under it instead of covering it.
  if(op.marker){ctx.globalAlpha=.42;ctx.globalCompositeOperation='multiply';ctx.lineCap='square'}
  ctx.beginPath();ctx.moveTo(op.points[0][0],op.points[0][1]);
  for(const [x,y] of op.points)ctx.lineTo(x,y);
  ctx.stroke();ctx.restore();
}
function words(ctx,op){
  ctx.save();ctx.fillStyle=op.color;ctx.textBaseline='middle';
  // The right edge anchors Arabic, so it grows toward the left exactly as it did while it was typed.
  ctx.direction=op.rtl?'rtl':'ltr';ctx.textAlign=op.rtl?'right':'left';
  ctx.font=shellFontWeight()+' '+op.size+'px '+fontOf(op);
  ctx.fillText(op.text,op.x,op.y);ctx.restore();
}
// A shape is stroked in its own box, normalised so x<=x2 and y<=y2. The callout tail hangs below the box.
function shapePath(ctx,op){
  const x=Math.min(op.x,op.x2),y=Math.min(op.y,op.y2),w=Math.abs(op.x2-op.x),h=Math.abs(op.y2-op.y),cx=x+w/2,cy=y+h/2;
  ctx.beginPath();
  if(op.shape==='rect')ctx.rect(x,y,w,h);
  else if(op.shape==='ellipse')ctx.ellipse(cx,cy,w/2,h/2,0,0,Math.PI*2);
  else if(op.shape==='line'){ctx.moveTo(op.x,op.y);ctx.lineTo(op.x2,op.y2)}
  else if(op.shape==='triangle'){ctx.moveTo(cx,y);ctx.lineTo(x+w,y+h);ctx.lineTo(x,y+h);ctx.closePath()}
  else if(op.shape==='diamond'){ctx.moveTo(cx,y);ctx.lineTo(x+w,cy);ctx.lineTo(cx,y+h);ctx.lineTo(x,cy);ctx.closePath()}
  else if(op.shape==='hexagon'){ctx.moveTo(x+w*.25,y);ctx.lineTo(x+w*.75,y);ctx.lineTo(x+w,cy);ctx.lineTo(x+w*.75,y+h);ctx.lineTo(x+w*.25,y+h);ctx.lineTo(x,cy);ctx.closePath()}
  else if(op.shape==='star'){
    const r=Math.min(w,h)/2,inner=r*.45;
    for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rad=i%2?inner:r,px=cx+Math.cos(a)*rad,py=cy+Math.sin(a)*rad;i?ctx.lineTo(px,py):ctx.moveTo(px,py)}
    ctx.closePath();
  }
  else if(op.shape==='callout'){
    // One outline (owner 2026-12-11: the tail was a second triangle drawn over the box, with the box's bottom line
    // running across its mouth): rounded corners, and the bottom edge turns down into the tail and back up. The PDF
    // editor draws the very same bubble (ui/pdf-editor/pdf-shapes.js, shared).
    KinanShapes.trace(ctx,KinanShapes.calloutPath(x,y,w,h));
  }
}
function drawShape(ctx,op){
  if(op.shape==='arrow'){arrow(ctx,op);return}
  ctx.save();ctx.strokeStyle=op.color;ctx.lineWidth=op.width;ctx.lineCap='round';ctx.lineJoin='round';
  shapePath(ctx,op);ctx.stroke();ctx.restore();
}
// A numbered step: a filled disc in the colour with its number, white or dark for contrast, and a thin white ring so
// it reads on any picture.
function inkOn(hex){
  const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||''));if(!m)return '#fff';
  const n=parseInt(m[1],16),r=(n>>16)&255,g=(n>>8)&255,b=n&255;
  return (0.299*r+0.587*g+0.114*b)>170?'#111':'#fff';
}
function drawStep(ctx,op,number){
  const r=op.r;
  ctx.save();
  ctx.beginPath();ctx.arc(op.x,op.y,r,0,Math.PI*2);ctx.fillStyle=op.color;ctx.fill();
  ctx.lineWidth=Math.max(1.5,r*.14);ctx.strokeStyle='rgba(255,255,255,.95)';ctx.stroke();
  ctx.fillStyle=inkOn(op.color);ctx.textAlign='center';ctx.textBaseline='middle';ctx.direction='ltr';
  ctx.font='700 '+Math.round(r*(number>9?0.95:1.15))+'px '+(shellFont()||FONT_FALLBACK);
  ctx.fillText(String(number),op.x,op.y+r*.06);
  ctx.restore();
}
function drawPlaced(ctx,op){
  if(!op.img||!op.img.complete)return;
  ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(op.img,Math.min(op.x,op.x2),Math.min(op.y,op.y2),Math.abs(op.x2-op.x),Math.abs(op.y2-op.y));ctx.restore();
}
// The shade is its own layer with the openings cut out of it, so openings that overlap stay open.
function spotlightShade(ctx,width,height,holes){
  const round=h=>Math.max(0,Math.min(14,h.w/4,h.h/4));
  // One opening needs no layer of its own: the shade is the whole picture less that rounded box (even-odd fill).
  if(holes.length===1){const h=holes[0];ctx.save();ctx.fillStyle='rgba(0,0,0,.58)';ctx.beginPath();ctx.rect(0,0,width,height);ctx.roundRect(h.x,h.y,h.w,h.h,round(h));ctx.fill('evenodd');ctx.restore();return}
  const shade=canvasOf(width,height),sctx=shade.getContext('2d');
  sctx.fillStyle='rgba(0,0,0,.58)';sctx.fillRect(0,0,width,height);
  sctx.globalCompositeOperation='destination-out';sctx.fillStyle='#000';
  for(const h of holes){const r=Math.max(0,Math.min(14,h.w/4,h.h/4));sctx.beginPath();sctx.roundRect(h.x,h.y,h.w,h.h,r);sctx.fill()}
  ctx.drawImage(shade,0,0);
}
// The picture with its look (the newest filter and adjustment of `whole`, the full list) and the operations of `list`
// drawn on it. A part of the list can be composed with the look of the whole: moving an item composes what lies under
// it once, not the whole picture on every pointer move.
function compose(list,whole=list){
  if(!doc)return null;
  let current=canvasOf(doc.width,doc.height);
  // The newest filter is the picture's look: it applies to the picture itself, under everything drawn on it.
  const look=[...whole].reverse().find(op=>op.type==='filter');
  {const ctx=current.getContext('2d');
   const css=[look&&look.filter!=='none'?filterCss(look.filter):'',adjustCss(previewAdjust&&whole===ops?previewAdjust:currentAdjust(whole))].filter(Boolean).join(' ');
   if(css)ctx.filter=css;ctx.drawImage(doc.image,0,0);ctx.filter='none'}
  return replay(current,list,0);
}
// The operations of `list` drawn onto `current` in order (a crop, a turn or a size change makes a new canvas, which is
// returned). Numbered steps count on from `stepStart`, in the order they were placed, so deleting step 2 renumbers
// the rest.
function replay(current,list,stepStart){
  let stepNo=stepStart;const spotDone=new Set();
  for(let index=0;index<list.length;index++){
    const op=list[index];
    if(op.type==='rotate'||op.type==='flip'||op.type==='resize'||op.type==='frame'){current=transformed(current,op);continue}
    if(op.type==='crop'){
      const next=canvasOf(op.w,op.h);
      next.getContext('2d').drawImage(current,op.x,op.y,op.w,op.h,0,0,op.w,op.h);
      current=next;continue;
    }
    const ctx=current.getContext('2d');
    if(op.type==='arrow')arrow(ctx,op);
    else if(op.type==='shape')drawShape(ctx,op);
    else if(op.type==='pen')stroke(ctx,op);
    else if(op.type==='pixelate')pixelate(ctx,current,op);
    else if(op.type==='blur')blurArea(ctx,current,op);
    else if(op.type==='text')words(ctx,op);
    else if(op.type==='step')drawStep(ctx,op,++stepNo);
    else if(op.type==='image')drawPlaced(ctx,op);
    else if(op.type==='spotlight'&&!spotDone.has(op)){
      // Every spotlight until the next crop/rotate/size change is one shade with several openings, so two spotlights
      // never darken each other.
      const holes=[];
      for(let j=index;j<list.length&&!BARRIERS.has(list[j].type);j++)if(list[j].type==='spotlight'){holes.push(list[j]);spotDone.add(list[j])}
      spotlightShade(ctx,current.width,current.height,holes);
    }
    else if(op.type==='bgremove'&&tools()){
      const img=ctx.getImageData(0,0,current.width,current.height);
      // The signature's cut (editor-tools.js clearBackdrop) with the backdrop colour read from the border (owner 2026-12-14).
      tools().removeSolidBackground(img.data,current.width,current.height,op.tolerance);
      ctx.putImageData(img,0,0);
    }
  }
  return current;
}
function picture(){
  const key=opsVersion+':'+ops.length+':'+ops.map(op=>op.id).join();
  if(!composed||composedKey!==key){composed=compose(ops);composedKey=key}
  return composed;
}
// The room the fitted picture has (owner 2026-12-13: «clicking any icon zooms the page in, more and more»). The panel
// is as wide and as tall as its content (width:max-content) up to its largest size, so the stage it holds follows the
// picture: measuring the stage as it is now and fitting the picture to it fed each redraw's picture size into the next
// (and the old «less 24px» left out the 80px and 76px of padding that keep the rail and the pill off the picture, so
// every redraw drew it 56px wider). The room is the stage's content box at the panel's largest size instead: what the
// stage is now, plus however much more the panel may still grow, less the stage's own padding. It does not depend on
// the picture already drawn, so a redraw lands on the same size every time.
// Derive the maximum stage from the layer and fixed chrome, not from the current canvas or the opening animation.
// getBoundingClientRect on the animated panel gives a transformed size; using it in the fit made tool changes
// shrink/grow the picture at fractional Windows scaling. Offset dimensions are untransformed layout measurements.
function pictureRoom(){
  const layer=$('captureEditor'),panel=layer?.querySelector('.capture-editor-panel'),stage=layer?.querySelector('.capture-editor-stage');
  const bar=layer?.querySelector('.capture-editor-bar'),foot=layer?.querySelector('.capture-editor-foot'),props=$('captureEditorProps');
  if(!layer||!panel||!stage)return {w:0,h:0};
  const cs=getComputedStyle(stage),pcs=getComputedStyle(panel),num=(style,key)=>parseFloat(style[key])||0;
  const px=(v,fallback)=>{const n=parseFloat(v);return /px$/.test(v)&&Number.isFinite(n)?n:fallback};
  const maxW=Math.min(layer.clientWidth-24,px(pcs.maxWidth,layer.clientWidth-24)),maxH=Math.min(layer.clientHeight-24,px(pcs.maxHeight,layer.clientHeight-24));
  const panelX=num(pcs,'borderLeftWidth')+num(pcs,'borderRightWidth')+num(pcs,'paddingLeft')+num(pcs,'paddingRight');
  const panelY=num(pcs,'borderTopWidth')+num(pcs,'borderBottomWidth')+num(pcs,'paddingTop')+num(pcs,'paddingBottom');
  const stageX=num(cs,'paddingLeft')+num(cs,'paddingRight')+num(cs,'borderLeftWidth')+num(cs,'borderRightWidth');
  const stageY=num(cs,'paddingTop')+num(cs,'paddingBottom')+num(cs,'borderTopWidth')+num(cs,'borderBottomWidth');
  // Reserve the same scrollbar gutter before and during text editing; it must not grow the panel on focus.
  const gutter=Math.max(0,stage.offsetWidth-stage.clientWidth-num(cs,'borderLeftWidth')-num(cs,'borderRightWidth'));
  return {w:Math.floor(maxW-panelX-(props?.offsetWidth||0)-stageX-gutter)-1,h:Math.floor(maxH-panelY-(bar?.offsetHeight||0)-(foot?.offsetHeight||0)-stageY)-1};
}
function draw(){
  const view=$('captureEditorCanvas');if(!view||!doc)return;
  if(selected!=null&&!ops.some(op=>op.id===selected))selected=null;
  const image=picture();
  const room=pictureRoom();
  const limit=Math.min(1,room.w/image.width,room.h/image.height);
  const fit=limit>0?limit:1,scale=zoom>0?zoom:fit;
  view.dataset.fit=String(fit);
  if(view.width!==image.width||view.height!==image.height){view.width=image.width;view.height=image.height}
  view.style.width=Math.round(image.width*scale)+'px';
  view.style.height=Math.round(image.height*scale)+'px';
  const ctx=view.getContext('2d');
  ctx.clearRect(0,0,view.width,view.height);ctx.drawImage(image,0,0);
  view.dataset.scale=String(scale);
  const zoomLabel=$('captureEditorZoomLabel');if(zoomLabel)zoomLabel.textContent=Math.round(scale*100)+'%';
  drawSelection();
  $('captureEditorSheet')?.classList.toggle('is-transparent',ops.some(op=>BG_OPS.has(op.type)));
  placeText();
  // While the pointer is down only the picture changes: the buttons and the size estimate follow on letting go.
  if(!dragging){updateButtons();scheduleEstimate()}
}
// The selection: a dashed frame and four corner handles, in picture pixels so they stay the same size on screen.
function drawSelection(){
  const op=selectedOp();if(!op)return;
  const view=$('captureEditorCanvas');if(!view)return;
  const box=opBounds(op);if(!box)return;
  const s=scaleOf(),line=2/s,hs=9/s,ctx=view.getContext('2d');
  ctx.save();
  ctx.lineWidth=line;ctx.setLineDash([5/s,3/s]);
  ctx.strokeStyle='#fff';ctx.strokeRect(box.x,box.y,box.w,box.h);
  ctx.strokeStyle='#111';ctx.lineDashOffset=4/s;ctx.strokeRect(box.x,box.y,box.w,box.h);
  ctx.setLineDash([]);
  ctx.fillStyle='#fff';ctx.strokeStyle='#111';ctx.lineWidth=1/s;
  for(const [hx,hy] of [[box.x,box.y],[box.x+box.w,box.y],[box.x,box.y+box.h],[box.x+box.w,box.y+box.h]]){
    ctx.fillRect(hx-hs/2,hy-hs/2,hs,hs);ctx.strokeRect(hx-hs/2,hy-hs/2,hs,hs);
  }
  ctx.restore();
}
// Each drawing tool's cursor is its own icon from the icon library (owner 2026-12-11: «not the plus»), drawn dark on a
// light edge so it shows on any picture; the pen marks at its point, the others at the icon's top corner where a drag
// starts. Select and Text keep the system arrow and I-beam (editor.css).
const cursorCache=new Map();
function iconCursor(name,x,y){
  const key=name+x+','+y;if(cursorCache.has(key))return cursorCache.get(key);
  const ds=[...String(root.KinanIcons?.svg?.(name,{size:24})||'').matchAll(/\sd="([^"]+)"/g)].map(m=>m[1]);
  if(!ds.length)return '';
  const line=(c,w)=>ds.map(d=>'<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>').join('');
  const value='url("data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">'+line('#fff',4.2)+line('#1d2330',1.9)+'</svg>')+'") '+x+' '+y+', crosshair';
  cursorCache.set(key,value);return value;
}
function toolCursor(name){
  if(name==='pen')return iconCursor('pen',4,20);
  if(name==='shape')return iconCursor((SHAPES.find(s=>s.key===shape)||SHAPES[0]).icon,3,4);
  if(name==='arrow')return iconCursor('shape-arrow',5,19);
  if(name==='crop')return iconCursor('crop',3,4);
  if(name==='pixelate')return iconCursor('pixelate',3,4);
  if(name==='blur')return iconCursor('blur',3,4);
  if(name==='highlight')return iconCursor('marker',4,20);
  if(name==='eraser')return iconCursor('eraser',6,18);
  if(name==='step')return iconCursor('step-number',12,12);
  if(name==='spotlight')return iconCursor('spotlight',3,4);
  if(name==='pick')return iconCursor('eyedropper',5,19);
  return '';
}
// The items that carry a colour of their own.
const COLOURED=new Set(['pen','arrow','text','shape','step']);
const PRESET_COLORS=()=>[...document.querySelectorAll('[data-editor-color]')].map(b=>b.dataset.editorColor);
function setColor(value){
  color=value;
  changeSelected(op=>{if(COLOURED.has(op.type))op.color=color});
  placeText();updateButtons();draw();
}
// Any colour: the app's own colour chooser (ui/pdf-editor/pdf-color.js, the PDF editor's, unchanged), never
// <input type=color> (owner rule). Colours there are 0..1 RGB.
let colourChooser=null;
function openCustomColor(button){
  const lib=root.KinanPdfColor;if(!lib)return;
  if(!colourChooser){
    const h=(tag,attrs={},...kids)=>{const el=document.createElement(tag);
      for(const [k,v] of Object.entries(attrs||{})){if(v==null||v===false)continue;
        if(k==='class')el.className=v;else if(k==='text')el.textContent=v;else if(k.startsWith('on')&&typeof v==='function')el.addEventListener(k.slice(2),v);
        else if(k==='style'&&typeof v==='object')for(const [p,val] of Object.entries(v))el.style.setProperty(p,val);else el.setAttribute(k,v===true?'':String(v))}
      for(const kid of kids.flat())if(kid!=null&&kid!==false)el.append(kid);return el};
    colourChooser=lib.create({h,t:(key,vars)=>{try{return typeof t==='function'?t(key,vars):tr(key)}catch{return tr(key)}},icon:(name,size=20)=>root.KinanIcons?.svg?.(name,{size})||''});
  }
  colourChooser.open(button,{value:lib.fromHex(color)||[0,0,0],title:tr('screenshotEditColorCustom'),onPick:rgb=>setColor(lib.toHex(rgb))});
}
// Owner 2026-12-11: the panel widened when Text showed its lists. An unused group keeps its room, invisible and out of
// reach (inert), so the panel is the same size with every tool and selection (editor.css [data-off]).
function keepRoom(wrap,off){if(off)wrap.setAttribute('data-off','');else wrap.removeAttribute?.('data-off');wrap.inert=off}
// The rail and the options pill (Sami 2026-12-13, item 5 step 3): the PDF editor's floating cards, moved only by their
// own grips and kept where they were put (KinanEditorTools.floatKit, kedit.railPos and kedit.propsPos). By default the
// rail sits at the reading start of the picture area and the pill at its reading end, 12px in.
let floatTools=null;
function floats(){
  if(floatTools)return floatTools;const kit=KT()?.floatKit;if(!kit)return null;
  floatTools=kit({area:()=>document.querySelector('#captureEditor .capture-editor-body'),prefix:'kedit.',keyOf:el=>el.id==='captureEditorRail'?'railPos':'propsPos'});
  return floatTools;
}
function placeFloats(){
  const f=floats(),layer=$('captureEditor');if(!f||!layer||layer.hidden)return;
  const stage=typeof document.querySelector==='function'?document.querySelector('#captureEditor .capture-editor-stage'):null;if(!stage)return;
  const rtl=document.documentElement.dir==='rtl'||getComputedStyle(stage).direction==='rtl',x0=stage.offsetLeft,x1=x0+stage.offsetWidth;
  const rail=$('captureEditorRail'),pill=$('captureEditorOptions');
  if(rail)f.place(rail,()=>({x:rtl?x1-rail.offsetWidth-12:x0+12,y:12}));
  if(pill)f.place(pill,()=>({x:rtl?x0+12:x1-pill.offsetWidth-12,y:12}));
}
function updateButtons(){
  const undo=$('captureEditorUndo'),again=$('captureEditorRedo');
  if(undo)undo.disabled=!ops.length;
  if(again)again.disabled=!redo.length;
  for(const button of document.querySelectorAll('[data-editor-tool]'))button.setAttribute('aria-pressed',String(button.getAttribute('data-editor-tool')===tool));
  const shapes=$('captureEditorShapes');if(shapes)shapes.setAttribute('aria-pressed',String(tool==='shape'));
  for(const button of document.querySelectorAll('[data-editor-color]'))button.setAttribute('aria-pressed',String(button.dataset.editorColor===color));
  for(const button of document.querySelectorAll('[data-editor-width]'))button.setAttribute('aria-pressed',String(button.dataset.editorWidth===thickness));
  const view=$('captureEditorCanvas');if(view){view.dataset.tool=tool;view.style.cursor=toolCursor(tool)}
  const custom=$('captureEditorCustomColor');
  if(custom){const own=!PRESET_COLORS().includes(color);custom.setAttribute('aria-pressed',String(own));custom.querySelector('.capture-editor-custom-bar')?.style.setProperty('--sw',own?color:'transparent')}
  // The font and size lists belong to text: they show with the text tool, with a selected line of text, or
  // while words are being typed, and stay out of the way for every other tool.
  const textOp=selectedOp()?.type==='text'?selectedOp():null;
  const fontWrap=$('captureEditorFontWrap');if(fontWrap)keepRoom(fontWrap,!(tool==='text'||textOp||!!typing));
  const fontSel=$('captureEditorFont');
  if(fontSel)fontSel.value=textOp?(textOp.font||lookFontKey()):fontKey;
  const sizeSel=$('captureEditorFontSize');
  if(sizeSel){
    const v=textOp?Math.round(textOp.size*inkScale()):textSize;
    if(!TEXT_SIZES.includes(v)){const opt=document.createElement('option');opt.value=String(v);opt.textContent=String(v);sizeSel.appendChild(opt)}
    sizeSel.value=String(v);
  }
  // Bring forward, send backward and delete only exist while something is selected.
  const selWrap=$('captureEditorSelWrap');if(selWrap)keepRoom(selWrap,!selectedOp());
  const at=selectedOp()?ops.indexOf(selectedOp()):-1;
  const bring=$('captureEditorBringForward');if(bring)bring.disabled=at<0||at>=ops.length-1;
  const send=$('captureEditorSendBackward');if(send)send.disabled=at<=0;
  const del=$('captureEditorDelete');if(del)del.disabled=at<0;
  const look=[...ops].reverse().find(op=>op.type==='filter'),current=look?look.filter:'none';
  for(const button of document.querySelectorAll('[data-editor-action^="filter-"]'))button.setAttribute('aria-pressed',String(button.dataset.editorAction==='filter-'+current));
  syncAdjust();
  const out=$('captureEditorZoomOut');if(out)out.disabled=scaleOf()<=.06;
  const inn=$('captureEditorZoomIn');if(inn)inn.disabled=scaleOf()>=8;
  const dot=$('captureEditorRailColour');if(dot)dot.style?.setProperty?.('--sw',color);
  placeFloats();
}
function say(key,error){
  status=key;
  const node=$('captureEditorStatus');if(!node)return;
  node.textContent=key?tr(key):'';
  node.classList.toggle('is-error',!!error);
}
// Pointer position in picture pixels: the canvas is shown smaller than the picture it holds.
function point(event){
  const view=$('captureEditorCanvas'),rect=view.getBoundingClientRect();
  return{x:Math.max(0,Math.min(view.width,(event.clientX-rect.left)*(view.width/rect.width))),
    y:Math.max(0,Math.min(view.height,(event.clientY-rect.top)*(view.height/rect.height)))};
}
const scaleOf=()=>Number($('captureEditorCanvas')?.dataset.scale)||1;
// Line weights and letter sizes are chosen on screen at the fitted view, so zooming in to work on a detail does not
// make the next line thinner or the next word smaller on the picture.
const inkScale=()=>Number($('captureEditorCanvas')?.dataset.fit)||scaleOf();
let nextId=0;
function commit(op){op.id=++nextId;ops.push(op);steps.push({add:op});redo=[];selected=null;touchOps();say('');draw()}
// Every change is a step that undo takes back and redo does again (owner 2026-12-12: deleting, recolouring, a new
// thickness and bringing forward could not be undone): {add}, {move}, {remove} (an item taken out, and where it was),
// {set} (its colour, thickness, letters, font or size before and after), {order} (its place in the stack) and {batch}
// (one eraser stroke that took several items).
const STYLE_KEYS=['color','width','size','font','text','x','y','x2','y2','rtl','r','w','h'];
function styleOf(op){const out={};for(const k of STYLE_KEYS)if(op[k]!==undefined)out[k]=op[k];return out}
function changeSelected(change){
  const op=selectedOp();if(!op)return false;
  const before=styleOf(op);change(op);const after=styleOf(op);
  if(JSON.stringify(before)===JSON.stringify(after))return false;
  steps.push({set:op,before,after});redo=[];touchOps();return true;
}
const stepOp=step=>step.add||step.move||step.set||step.order||step.remove;
// Whether a step still applies to the list as it is (an item that left the list takes its later steps with it).
function stepLive(step){
  if(step.batch)return step.batch.every(part=>!ops.includes(part.remove));
  if(step.remove)return !ops.includes(step.remove);
  return ops.includes(stepOp(step));
}
function applyStep(step,back){
  if(step.batch){for(const part of back?[...step.batch].reverse():step.batch)applyStep(part,back);return}
  if(step.add){if(back)ops.splice(ops.indexOf(step.add),1);else ops.push(step.add);return}
  if(step.move){putAt(step.move,back?step.before:step.after);return}
  if(step.set){Object.assign(step.set,back?step.before:step.after);return}
  if(step.order){const i=ops.indexOf(step.order);ops.splice(i,1);ops.splice(back?step.from:step.to,0,step.order);return}
  if(step.remove){if(back)ops.splice(Math.min(step.index,ops.length),0,step.remove);else{const i=ops.indexOf(step.remove);if(i>=0)ops.splice(i,1)}}
}
// Undo steps (owner checklist 2026-12-11: undo after moving an item removed the whole item). An added item undoes by
// leaving the list; a move undoes by putting the item back where it was, and redo moves it again.
let steps=[];
const placeOf=op=>({x:op.x,y:op.y,x2:op.x2,y2:op.y2,w:op.w,h:op.h,r:op.r,size:op.size,points:op.points?op.points.map(pt=>pt.slice()):null});
function putAt(op,at){if(at.points&&op.points)op.points=at.points.map(pt=>pt.slice());for(const k of ['x','y','x2','y2','w','h','r','size'])if(at[k]!==undefined)op[k]=at[k]}
// Every item can be resized from the selection's corner handles (owner 2026-12-12, batch B item 7): shapes, lines and
// arrows, pen and marker strokes, text, numbered steps, placed pictures and the blur/mosaic/spotlight areas. Held
// keys while dragging a handle: Ctrl scales evenly AND around the item's centre (it stays where it was and grows or
// shrinks the same on every side); Shift scales evenly from the opposite corner; no key is the free resize from the
// opposite corner. A placed picture, text and a numbered step always keep their proportions.
const RESIZABLE=op=>!!(op&&!BARRIERS.has(op.type)&&op.type!=='filter'&&!BG_OPS.has(op.type)&&op.type!=='adjust'&&coreBox(op));
// Modifier keys (owner 2026-12-12; the same rules as the PDF editor, shared in ui/editor-tools.js): Shift makes a
// square or circle, turns a line or arrow to 45° steps, keeps a shape's ratio on a corner handle (a picture keeps its
// ratio unless Shift is held; text and steps always do) and keeps a move to one axis; Alt draws and resizes from the
// centre; Ctrl snaps to the picture's edges and centre, the other items and a 10px grid, and Ctrl+drag moves a copy
// and leaves the item where it was. A key pressed or let go mid-drag applies at once. Each gesture is one undo step.
const KT=()=>window.KinanEditorTools;
const evenOn=(op,m)=>op.type==='image'?!m.shift:(op.type==='text'||op.type==='step')?true:!!m.shift;
function guidesFor(skip){const boxes=[];for(const o of ops){if(o===skip)continue;const b=coreBox(o);if(b&&b.w>=1&&b.h>=1)boxes.push(b)}const pic=picture();return KT().guidesOf(pic.width,pic.height,boxes)}
const snapTol=()=>6/scaleOf();
function snapPoint(p,g){const tol=snapTol();return {x:KT().snapTo(p.x,g.xs,{tol}),y:KT().snapTo(p.y,g.ys,{tol})}}
// How far a box at v (size wide) moves so one of its edges or its middle meets a guide; else onto the 10px grid.
function snapShift(v,size,guides){const tol=snapTol();let best=null;for(const off of [0,size/2,size]){const e=KT().snapTo(v+off,guides,{grid:1e9,tol})-(v+off);if(Math.abs(e)<=tol&&(best==null||Math.abs(e)<Math.abs(best)))best=e}return best??Math.round(v/10)*10-v}
// The item's own box, without the grab margin opBounds adds: what a resize maps from and to.
function coreBox(op){
  if(!op)return null;
  if(op.type==='pen'){
    if(!op.points||!op.points.length)return null;
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const [x,y] of op.points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}
    return{x:x0,y:y0,w:x1-x0,h:y1-y0};
  }
  if(op.type==='arrow'||op.type==='shape'||op.type==='image')return{x:Math.min(op.x,op.x2),y:Math.min(op.y,op.y2),w:Math.abs(op.x2-op.x),h:Math.abs(op.y2-op.y)};
  if(op.type==='pixelate'||op.type==='blur'||op.type==='spotlight')return{x:op.x,y:op.y,w:op.w,h:op.h};
  if(op.type==='step')return{x:op.x-op.r,y:op.y-op.r,w:op.r*2,h:op.r*2};
  if(op.type==='text'){const b=opBounds(op);return b?{x:b.x+4,y:b.y+4,w:Math.max(1,b.w-8),h:Math.max(1,b.h-8)}:null}
  return null;
}
// The new box while a handle is dragged. `from` is the box when the drag began, `corner` the handle (0 top-left,
// 1 top-right, 2 bottom-left, 3 bottom-right) and (dx,dy) how far the pointer moved from where it was pressed, so the
// item never jumps by the grab margin on the first move.
function resizedBox(from,corner,dx,dy,even,centred){
  const left=corner===0||corner===2,top=corner<2;
  // the dragged corner, moved with the pointer
  const hx=(left?from.x:from.x+from.w)+dx,hy=(top?from.y:from.y+from.h)+dy;
  const cx=from.x+from.w/2,cy=from.y+from.h/2;
  const ax=centred?cx:(left?from.x+from.w:from.x),ay=centred?cy:(top?from.y+from.h:from.y);
  const m=centred?2:1;
  // the side keeps the direction it had: a corner dragged past the anchor makes the item small, never mirrored
  let w=Math.max(0,(left?ax-hx:hx-ax)*m),h=Math.max(0,(top?ay-hy:hy-ay)*m);
  const flatW=from.w<1,flatH=from.h<1;
  if(flatW)w=from.w;if(flatH)h=from.h;
  if(even&&!(flatW&&flatH)){
    // the side the pointer changed more leads, growing or shrinking alike
    const kx=w/from.w,ky=h/from.h;
    const k0=flatW?ky:flatH?kx:(Math.abs(kx-1)>=Math.abs(ky-1)?kx:ky);
    const k=Math.max(k0,MIN_SIDE/Math.max(1,Math.min(...[from.w,from.h].filter(v=>v>=1))));
    w=from.w*k;h=from.h*k;
  }else{if(!flatW)w=Math.max(MIN_SIDE,w);if(!flatH)h=Math.max(MIN_SIDE,h)}
  const x=centred?cx-w/2:(left?ax-w:ax),y=centred?cy-h/2:(top?ay-h:ay);
  return{x,y,w,h};
}
// Puts an item into a new box, from the copy taken when the drag began: every point keeps its place inside the box.
function scaleInto(op,orig,from,to){
  const sx=from.w>=1?to.w/from.w:1,sy=from.h>=1?to.h/from.h:1;
  const mx=x=>to.x+(x-from.x)*sx,my=y=>to.y+(y-from.y)*sy;
  if(op.type==='pen'){op.points=orig.points.map(([x,y])=>[mx(x),my(y)]);return}
  if(op.type==='arrow'||op.type==='shape'||op.type==='image'){op.x=mx(orig.x);op.y=my(orig.y);op.x2=mx(orig.x2);op.y2=my(orig.y2);return}
  if(op.type==='pixelate'||op.type==='blur'||op.type==='spotlight'){op.x=to.x;op.y=to.y;op.w=to.w;op.h=to.h;return}
  if(op.type==='step'){op.r=Math.max(2,orig.r*sx);op.x=to.x+to.w/2;op.y=to.y+to.h/2;return}
  if(op.type==='text'){op.size=Math.max(4,orig.size*sx);op.y=to.y+to.h/2;op.x=op.rtl?to.x+to.w:to.x}
}
function resizeTo(p,m={}){
  const d=dragging,op=d.op;
  let dx=p.x-d.start.x,dy=p.y-d.start.y;
  if(m.ctrl){const left=d.resize===0||d.resize===2,top=d.resize<2,hx=(left?d.box.x:d.box.x+d.box.w)+dx,hy=(top?d.box.y:d.box.y+d.box.h)+dy;
    const s=snapPoint({x:hx,y:hy},d.guides||(d.guides=guidesFor(op)));dx+=s.x-hx;dy+=s.y-hy}
  const box=resizedBox(d.box,d.resize,dx,dy,evenOn(op,m),!!m.alt);
  if(!d.moved){d.moved=true;redo=[]}
  scaleInto(op,d.orig,d.box,box);touchOps();requestFrame();
}
// Which corner handle of the selected item is under the pointer: 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right.
function handleAt(op,p){
  if(!RESIZABLE(op))return -1;
  const box=opBounds(op);if(!box)return -1;
  const reach=10/scaleOf();
  const corners=[[box.x,box.y],[box.x+box.w,box.y],[box.x,box.y+box.h],[box.x+box.w,box.y+box.h]];
  return corners.findIndex(([hx,hy])=>Math.abs(p.x-hx)<=reach&&Math.abs(p.y-hy)<=reach);
}
// A shared 1px canvas for measuring text without touching the picture.
let measureCtx=null;
// The box an operation covers, in picture pixels, with a small grab margin. A crop rewrites the picture, so
// nothing before it keeps its coordinates and no crop itself can be picked up.
function opBounds(op){
  if(!op||BARRIERS.has(op.type)||op.type==='filter'||BG_OPS.has(op.type))return null;
  const pad=4;
  if(op.type==='pen'){
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const [x,y] of op.points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}
    const p=Math.max(pad,(op.width||2)/2+3);
    return{x:x0-p,y:y0-p,w:x1-x0+p*2,h:y1-y0+p*2};
  }
  if(op.type==='arrow'){
    const p=Math.max(pad,(op.width||2)/2+3);
    return{x:Math.min(op.x,op.x2)-p,y:Math.min(op.y,op.y2)-p,w:Math.abs(op.x2-op.x)+p*2,h:Math.abs(op.y2-op.y)+p*2};
  }
  if(op.type==='shape'){
    const x=Math.min(op.x,op.x2),y=Math.min(op.y,op.y2),w=Math.abs(op.x2-op.x),h=Math.abs(op.y2-op.y);
    return{x:x-pad,y:y-pad,w:w+pad*2,h:h+pad*2+(op.shape==='callout'?h*.28:0)};
  }
  if(op.type==='pixelate'||op.type==='blur'||op.type==='spotlight')return{x:op.x-pad,y:op.y-pad,w:op.w+pad*2,h:op.h+pad*2};
  if(op.type==='step')return{x:op.x-op.r-pad,y:op.y-op.r-pad,w:op.r*2+pad*2,h:op.r*2+pad*2};
  if(op.type==='image'){const x=Math.min(op.x,op.x2),y=Math.min(op.y,op.y2);return{x:x-pad,y:y-pad,w:Math.abs(op.x2-op.x)+pad*2,h:Math.abs(op.y2-op.y)+pad*2}}
  if(op.type==='text'){
    const ctx=measureCtx||(measureCtx=canvasOf(1,1).getContext('2d'));
    ctx.save();ctx.font=shellFontWeight()+' '+op.size+'px '+fontOf(op);
    const w=ctx.measureText(op.text).width;ctx.restore();
    return{x:(op.rtl?op.x-w:op.x)-pad,y:op.y-op.size/2-pad,w:w+pad*2,h:op.size+pad*2};
  }
  return null;
}
function distToSeg(px,py,x1,y1,x2,y2){
  const dx=x2-x1,dy=y2-y1,len=dx*dx+dy*dy;
  let t=len?((px-x1)*dx+(py-y1)*dy)/len:0;t=Math.max(0,Math.min(1,t));
  return Math.hypot(px-(x1+t*dx),py-(y1+t*dy));
}
// Newest first: the topmost operation wins. Operations before the last crop keep stale coordinates, so only
// the operations after it can be picked up. A line is hit by its stroke, an ellipse by its area.
function hitTest(p){
  let start=0;
  for(let i=ops.length-1;i>=0;i--)if(BARRIERS.has(ops[i].type)){start=i+1;break}
  const tol=6/scaleOf();
  for(let i=ops.length-1;i>=start;i--){
    const op=ops[i],box=opBounds(op);
    if(!box)continue;
    if(p.x<box.x||p.x>box.x+box.w||p.y<box.y||p.y>box.y+box.h)continue;
    if(op.type==='pen'){
      let hit=false;
      for(let k=1;k<op.points.length;k++)if(distToSeg(p.x,p.y,op.points[k-1][0],op.points[k-1][1],op.points[k][0],op.points[k][1])<=Math.max(tol,(op.width||2)/2+2)){hit=true;break}
      if(!hit)continue;
    }
    if(op.type==='arrow'||(op.type==='shape'&&op.shape==='line')){
      if(distToSeg(p.x,p.y,op.x,op.y,op.x2,op.y2)>Math.max(tol,(op.width||2)/2+2))continue;
    }
    // A spotlight is picked up by its edge: its opening shows the picture, and a click there reaches what is under it.
    if(op.type==='spotlight'){
      const edge=Math.max(tol*1.5,8/scaleOf());
      if(p.x>op.x+edge&&p.x<op.x+op.w-edge&&p.y>op.y+edge&&p.y<op.y+op.h-edge)continue;
    }
    if(op.type==='shape'&&op.shape==='ellipse'){
      const cx=(Math.min(op.x,op.x2)+Math.max(op.x,op.x2))/2,cy=(Math.min(op.y,op.y2)+Math.max(op.y,op.y2))/2;
      const rx=Math.abs(op.x2-op.x)/2+tol,ry=Math.abs(op.y2-op.y)/2+tol;
      if(!rx||!ry||Math.pow((p.x-cx)/rx,2)+Math.pow((p.y-cy)/ry,2)>1)continue;
    }
    return op;
  }
  return null;
}
function selectedOp(){return selected==null?null:ops.find(op=>op.id===selected)||null}
function select(op){selected=op?op.id:null;updateButtons();draw()}
function clearSelection(){if(selected!=null){selected=null;updateButtons();draw()}}
function deleteSelected(){
  const op=selectedOp();if(!op)return;
  const index=ops.indexOf(op);ops.splice(index,1);steps.push({remove:op,index});
  selected=null;redo=[];touchOps();say('');draw();
}
// The eraser takes whatever it touches (the newest item under it first); one stroke is one undo step.
function eraseAt(p){
  const op=hitTest(p);if(!op||!dragging)return;
  const index=ops.indexOf(op);ops.splice(index,1);dragging.removed.push({remove:op,index});
  if(selected===op.id)selected=null;touchOps();draw();
}
// Forward is later in the list (drawn on top); backward is earlier. The move itself clears the redo list.
function reorderSelected(dir){
  const op=selectedOp();if(!op)return;
  const i=ops.indexOf(op),j=i+dir;
  if(i<0||j<0||j>=ops.length)return;
  ops.splice(i,1);ops.splice(j,0,op);steps.push({order:op,from:i,to:j});redo=[];touchOps();draw();
}
// The first letter with a direction decides; an empty line follows the interface.
function isRtl(text){
  const strong=/[A-Za-z\u00C0-\u024F]|[\u0590-\u08FF\uFB1D-\uFDFD\uFE70-\uFEFC]/.exec(text);
  return strong?strong[0].charCodeAt(0)>=0x590:document.documentElement.dir==='rtl';
}
// Where the line sits on the picture: the click is its start (right for Arabic), pushed inward if it would leave it.
// The size is the text size on screen (textSize), turned into picture pixels by the view scale.
function textGeometry(){
  const view=$('captureEditorCanvas'),ctx=view.getContext('2d'),value=typing.input.value;
  const size=textSize/inkScale(),rtl=isRtl(value);
  ctx.save();ctx.font=shellFontWeight()+' '+size+'px '+kinanFont(fontKey);const width=ctx.measureText(value).width;ctx.restore();
  const x=rtl?Math.max(typing.x,Math.min(width,view.width)):Math.min(typing.x,Math.max(0,view.width-width));
  return{x,y:typing.y,size,rtl,width};
}
// The caret is a real field laid exactly over the picture, with the picture's own font: what is typed is what is drawn.
function placeText(){
  if(!typing)return;
  const g=textGeometry(),scale=scaleOf(),style=typing.input.style;
  const width=Math.ceil(g.width*scale)+4,height=Math.ceil(g.size*scale*1.4);
  typing.input.dir=g.rtl?'rtl':'ltr';
  style.width=width+'px';style.height=height+'px';style.lineHeight=height+'px';style.fontSize=(g.size*scale)+'px';
  style.fontFamily=kinanFont(fontKey);style.fontWeight=shellFontWeight();
  style.color=color;style.caretColor=color;
  style.left=(g.rtl?g.x*scale-width:g.x*scale)+'px';style.top=(g.y*scale-height/2)+'px';
}
function startText(p,edit){
  const input=document.createElement('input');
  input.type='text';input.id='captureEditorType';input.className='capture-editor-type';input.maxLength=200;
  input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label',tr('screenshotEditText'));
  typing={input,x:p.x,y:p.y,edit:edit||null};
  if(edit)input.value=edit.op.text;
  input.addEventListener('input',placeText);
  $('captureEditorSheet').appendChild(input);
  placeText();input.focus({preventScroll:true});
}
// Double-clicking a line of text reopens it for editing: the operation leaves the list while it is typed, so
// the picture underneath shows no stale copy. Committing writes a new operation; Escape puts the old one back.
function startTextEdit(op){
  const index=ops.indexOf(op);if(index<0)return;
  fontKey=op.font||lookFontKey();textSize=Math.max(8,Math.round(op.size*inkScale()));
  ops.splice(index,1);touchOps();draw();
  selected=null;
  startText({x:op.x,y:op.y},{op,index});
}
// keep=false (Escape) drops only the words being typed, and restores the line that was being re-edited.
function endText(keep){
  if(!typing)return;
  const g=textGeometry(),value=typing.input.value.trim(),input=typing.input,edit=typing.edit;
  typing=null;input.remove();
  if(edit){
    // A line that was re-opened goes back to its place: changed words are one undo step, cleared words a removal.
    const op=edit.op,before=styleOf(op);
    if(keep&&!value){steps.push({remove:op,index:edit.index});redo=[];touchOps();draw()}
    else{
      ops.splice(Math.min(edit.index,ops.length),0,op);
      if(keep){Object.assign(op,{x:g.x,y:g.y,text:value,size:g.size,rtl:g.rtl,color,font:fontKey});
        const after=styleOf(op);if(JSON.stringify(before)!==JSON.stringify(after)){steps.push({set:op,before,after});redo=[]}}
      touchOps();draw();
    }
  }
  else if(keep&&value)commit({type:'text',x:g.x,y:g.y,text:value,size:g.size,rtl:g.rtl,color,font:fontKey});
  $('captureEditorCanvas')?.focus?.({preventScroll:true});
}
function marquee(ctx,box,dim){
  const view=ctx.canvas,line=2/scaleOf();
  ctx.save();
  if(dim){ctx.fillStyle='rgba(0,0,0,.45)';ctx.beginPath();ctx.rect(0,0,view.width,view.height);ctx.rect(box.x,box.y,box.w,box.h);ctx.fill('evenodd')}
  ctx.lineWidth=line;ctx.setLineDash([line*3,line*2]);ctx.strokeStyle='#fff';ctx.strokeRect(box.x,box.y,box.w,box.h);
  ctx.strokeStyle='#111';ctx.lineDashOffset=line*2.5;ctx.strokeRect(box.x,box.y,box.w,box.h);
  ctx.restore();
}
const mosaic=box=>Math.max(8,Math.round(Math.max(box.w,box.h)/28));
// Smooth drawing (owner 2026-12-12: «drawing and zooming must be smooth»). Pointer moves only update the item being
// drawn; the screen is painted once per display frame (requestAnimationFrame), so a burst of moves costs one paint.
// Each frame repaints only the part of the picture the item covers now or covered in the frame before (from the
// composed picture, which does not change while the pointer is down), then draws the item there: a pen stroke on a
// 24 MP picture no longer redraws 24 MP per move. What is shown while drawing is what is kept on letting go: the same
// drawing functions, no frame or marker around blur, pixelate or spotlight (only the crop keeps its frame, since what
// it shows is what will remain).
let frameQueued=0;
// Where there is no display frame to wait for (a page without one), the item is painted at once.
const hasFrames=typeof requestAnimationFrame==='function';
function requestFrame(){if(!hasFrames){if(dragging)paintDrag();return}if(!frameQueued)frameQueued=requestAnimationFrame(()=>{frameQueued=0;if(dragging)paintDrag()})}
function cancelFrame(){if(frameQueued&&hasFrames){cancelAnimationFrame(frameQueued);frameQueued=0}}
function pad(box,n){return{x:box.x-n,y:box.y-n,w:box.w+n*2,h:box.h+n*2}}
function union(a,b){if(!a)return b;if(!b)return a;const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);return{x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y}}
// The part of the picture the item being drawn covers, with room for its line, arrow head and callout tail.
function previewBounds(){
  const op=dragging.op;
  if(op){
    const w=(op.width||2);
    if(op.type==='pen'){let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const [x,y] of op.points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}return pad({x:x0,y:y0,w:x1-x0,h:y1-y0},w*2+4)}
    const x=Math.min(op.x,op.x2),y=Math.min(op.y,op.y2),bw=Math.abs(op.x2-op.x),bh=Math.abs(op.y2-op.y);
    const extra=op.type==='arrow'?Math.max(10,w*4)+w:op.shape==='callout'?w+bh*.4:w*2;
    return pad({x,y,w:bw,h:bh},extra+4);
  }
  if(dragging.tool==='spotlight'||dragging.tool==='crop')return null; // the shade and the crop's dimming cover everything
  return dragging.box?pad(dragging.box,radiusPad()):null;
}
const radiusPad=()=>dragging.tool==='blur'&&dragging.box?blurRadius(dragging.box)*2+4:4;
function clampRect(r,w,h){const x=Math.max(0,Math.floor(r.x)),y=Math.max(0,Math.floor(r.y));return{x,y,w:Math.max(0,Math.min(w,Math.ceil(r.x+r.w))-x),h:Math.max(0,Math.min(h,Math.ceil(r.y+r.h))-y)}}
function paintDrag(){
  if(!dragging)return;
  if(dragging.tool==='select'){paintMove();return}
  if(dragging.tool==='eraser'){draw();return}
  const view=$('captureEditorCanvas'),ctx=view.getContext('2d'),image=picture();
  // The first frame paints everything (sizes, the selection frame gone); later ones only what changed.
  const now=previewBounds();
  if(!dragging.painted||!now||!dragging.last){draw();dragging.painted=true}
  else{
    const r=clampRect(union(now,dragging.last),image.width,image.height);
    if(r.w>0&&r.h>0){ctx.save();ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();ctx.clearRect(r.x,r.y,r.w,r.h);ctx.drawImage(image,r.x,r.y,r.w,r.h,r.x,r.y,r.w,r.h);paintItem(ctx,view,image);ctx.restore()}
    dragging.last=now;return;
  }
  dragging.last=now;
  paintItem(ctx,view,image);
}
function paintItem(ctx,view,image){
  if(dragging.op){(dragging.op.type==='arrow'?arrow:dragging.op.type==='shape'?drawShape:stroke)(ctx,dragging.op);return}
  const box=dragging.box;if(!box)return;
  if(dragging.tool==='pixelate'){pixelate(ctx,image,{...box,block:mosaic(box)});return}
  if(dragging.tool==='blur'){blurArea(ctx,image,{...box,radius:blurRadius(box)});return}
  // drawn on whole pixels as letting go commits it (end() rounds the box), so its edge does not shift on release
  if(dragging.tool==='spotlight'){const r={x:Math.round(box.x),y:Math.round(box.y),w:Math.round(box.w),h:Math.round(box.h)};spotlightShade(ctx,view.width,view.height,[r]);return}
  marquee(ctx,box,dragging.tool==='crop');
}
// Moving or resizing an item: what lies under it is composed once when the move starts, then each frame is that layer,
// the item, and the items above it (lines, shapes, text: cheap to draw). An item whose look depends on the pixels
// under it (blur, pixelate, spotlight, background removal) is composed in full, still once per frame.
const UNDER_DEPENDENT=new Set(['pixelate','blur','spotlight','bgremove']);
function paintMove(){
  const op=dragging.op,i=ops.indexOf(op);
  if(i<0){draw();return}
  if(!dragging.layers){
    const tail=ops.slice(i+1);
    const slow=UNDER_DEPENDENT.has(op.type)||tail.some(o=>UNDER_DEPENDENT.has(o.type)||BARRIERS.has(o.type));
    dragging.layers=slow?{slow:true}:{lower:compose(ops.slice(0,i),ops),tail,steps:ops.slice(0,i).filter(o=>o.type==='step').length};
  }
  const L=dragging.layers;
  if(L.slow){draw();return}
  const view=$('captureEditorCanvas'),ctx=view.getContext('2d');
  if(view.width!==L.lower.width||view.height!==L.lower.height){draw();return}
  ctx.clearRect(0,0,view.width,view.height);ctx.drawImage(L.lower,0,0);
  replay(view,[op,...L.tail],L.steps);
  drawSelection();placeText();
}
// The step disc's radius on screen at the fitted view, by thickness.
const STEP_RADIUS={thin:11,medium:15,thick:21};
// The colour dropper takes the colour of the picture under the pointer (as it is now, with every edit), then hands
// the pointer back to the tool that was in use.
let toolBeforePick='';
function pickColor(p){
  const image=picture();if(!image)return;
  const x=Math.max(0,Math.min(image.width-1,Math.floor(p.x))),y=Math.max(0,Math.min(image.height-1,Math.floor(p.y)));
  const d=image.getContext('2d').getImageData(x,y,1,1).data;
  const hex='#'+[d[0],d[1],d[2]].map(v=>v.toString(16).padStart(2,'0')).join('');
  tool=toolBeforePick&&toolBeforePick!=='pick'?toolBeforePick:'select';toolBeforePick='';
  setColor(hex);say('editorColorPicked');
}
function begin(event){
  if(!doc)return;
  setShapeMenu(false);
  // A click away from the words being typed puts them on the picture; it does not start something else.
  if(typing){endText(true);return}
  const p=point(event);
  if(tool==='text'){startText(p);return}
  if(tool==='select'){
    const current=selectedOp(),corner=handleAt(current,p);
    if(corner>=0){
      dragging={tool:'select',op:current,resize:corner,moved:false,box:coreBox(current),start:p,orig:placeOf(current)};
      return;
    }
    let hit=hitTest(p);
    if(hit){
      // Ctrl+drag: a copy moves, the item stays (one undo step, the copy's «add»)
      const dup=!!(event.ctrlKey||event.metaKey);
      if(dup){const copy=JSON.parse(JSON.stringify({...hit,img:undefined}));if(hit.img)copy.img=hit.img;copy.id=++nextId;ops.push(copy);hit=copy;touchOps()}
      select(hit);
      dragging={tool:'select',op:hit,moved:false,dx:p.x,dy:p.y,dup,box0:coreBox(hit),
        orig:{x:hit.x,y:hit.y,x2:hit.x2,y2:hit.y2,points:hit.points?hit.points.map(pt=>pt.slice()):null}};
    }
    else clearSelection();
    return;
  }
  if(!tool){say('screenshotEditPickTool');return}
  if(tool==='pick'){pickColor(p);return}
  const width=WIDTHS[thickness].line/inkScale();
  if(tool==='step'){commit({type:'step',x:p.x,y:p.y,r:STEP_RADIUS[thickness]/inkScale(),color});return}
  dragging={start:p,tool};
  if(tool==='eraser'){dragging.removed=[];eraseAt(p);return}
  if(tool==='highlight'){dragging.op={type:'pen',marker:true,points:[[p.x,p.y]],width:width*4.5,color};requestFrame();return}
  if(tool==='arrow')dragging.op={type:'arrow',x:p.x,y:p.y,x2:p.x,y2:p.y,width,color};
  else if(tool==='pen'){dragging.op={type:'pen',points:[[p.x,p.y]],width,color};requestFrame()}
  else if(tool==='shape')dragging.op={type:'shape',shape,x:p.x,y:p.y,x2:p.x,y2:p.y,width,color};
}
function move(event){
  if(!dragging)return;
  // The pen takes every point the pointer passed through since the last event (a fast stroke stays a smooth line).
  const p=point(event);
  if((dragging.tool==='pen'||dragging.tool==='highlight')&&dragging.op&&typeof event.getCoalescedEvents==='function'){
    const all=event.getCoalescedEvents();if(all.length>1){for(const e of all.slice(0,-1)){const q=point(e);dragging.op.points.push([q.x,q.y])}}
  }
  const m=KT().modsOf(event);dragging.lastP=p;dragging.mods=m;
  if(dragging.tool==='select'&&dragging.resize!=null){resizeTo(p,m);return}
  if(dragging.tool==='select'){moveTo(p,m);return}
  if(dragging.tool==='eraser'){eraseAt(p);return}
  if((dragging.tool==='arrow'||dragging.tool==='shape')&&dragging.op){drawTo(p,m);return}
  if(dragging.tool==='pen'||dragging.tool==='highlight')dragging.op.points.push([p.x,p.y]);
  else dragging.box={x:Math.min(dragging.start.x,p.x),y:Math.min(dragging.start.y,p.y),w:Math.abs(p.x-dragging.start.x),h:Math.abs(p.y-dragging.start.y)};
  requestFrame();
}
// A shape or a line being drawn, its end at p with the keys held (see evenOn above for the rules).
function drawTo(p,m){
  const d=dragging,op=d.op,s=d.start;let q=m.ctrl?snapPoint(p,d.guides||(d.guides=guidesFor(null))):p;
  const line=op.type==='arrow'||op.shape==='line'||op.shape==='arrow';
  if(line){if(m.shift){const [x,y]=KT().snapLine(s.x,s.y,q.x,q.y,45);q={x,y}}
    if(m.alt){op.x=2*s.x-q.x;op.y=2*s.y-q.y}else{op.x=s.x;op.y=s.y}op.x2=q.x;op.y2=q.y}
  else{const b=KT().dragBox(s.x,s.y,q.x,q.y,{square:m.shift,center:m.alt});op.x=b.x;op.y=b.y;op.x2=b.x+b.w;op.y2=b.y+b.h}
  requestFrame();
}
// The selected item moved with the pointer: Shift keeps one axis, Ctrl snaps its edges or middle.
function moveTo(p,m){
  {
    const op=dragging.op;let dx=p.x-dragging.dx,dy=p.y-dragging.dy;
    if(!dragging.moved&&(Math.abs(dx)>0.5||Math.abs(dy)>0.5)){dragging.moved=true;redo=[]}
    if(!dragging.moved)return;
    if(m.shift)[dx,dy]=KT().lockAxis(dx,dy);
    if(m.ctrl&&dragging.box0){const b=dragging.box0,g=dragging.guides||(dragging.guides=guidesFor(op));dx+=snapShift(b.x+dx,b.w,g.xs);dy+=snapShift(b.y+dy,b.h,g.ys)}
    // Moving changes only the coordinates: the operation keeps its id, so undo still sees the same list.
    if(op.type==='pen'&&dragging.orig.points)op.points=dragging.orig.points.map(([x,y])=>[x+dx,y+dy]);
    else{
      if(op.x!==undefined){op.x=dragging.orig.x+dx;op.y=dragging.orig.y+dy}
      if(op.x2!==undefined){op.x2=dragging.orig.x2+dx;op.y2=dragging.orig.y2+dy}
    }
    touchOps();requestFrame();
  }
}
function end(){
  if(!dragging)return;
  cancelFrame();
  const {tool,op,box,moved,orig}=dragging,dragging0=dragging;
  dragging=null;
  if(tool==='select'){
    if(dragging0.dup){if(moved&&ops.includes(op)){steps.push({add:op});redo=[];updateButtons()}else{ops.splice(ops.indexOf(op),1);select(null);touchOps()}draw();return}
    if(moved&&op&&ops.includes(op)){steps.push({move:op,before:orig,after:placeOf(op)});redo=[];updateButtons()}draw();return}
  if(tool==='eraser'){const removed=dragging0.removed||[];if(removed.length){steps.push(removed.length===1?removed[0]:{batch:removed});redo=[]}draw();return}
  if(op){
    if(op.type==='shape'&&op.shape!=='line'&&op.shape!=='arrow'){
      const x=Math.min(op.x,op.x2),y=Math.min(op.y,op.y2);
      op.x2=Math.max(op.x,op.x2);op.y2=Math.max(op.y,op.y2);op.x=x;op.y=y;
    }
    if(tool==='pen'||tool==='highlight'||Math.hypot(op.x2-op.x,op.y2-op.y)>6/scaleOf())commit(op);else draw();
    return;
  }
  if(!box||box.w<MIN_SIDE||box.h<MIN_SIDE){draw();return}
  const rect={x:Math.round(box.x),y:Math.round(box.y),w:Math.round(box.w),h:Math.round(box.h)};
  // A crop never grows the picture: it is clamped to what the operations before it produced.
  const image=picture();
  rect.x=Math.max(0,Math.min(rect.x,image.width-MIN_SIDE));
  rect.y=Math.max(0,Math.min(rect.y,image.height-MIN_SIDE));
  rect.w=Math.max(MIN_SIDE,Math.min(rect.w,image.width-rect.x));
  rect.h=Math.max(MIN_SIDE,Math.min(rect.h,image.height-rect.y));
  if(tool==='spotlight'){commit({type:'spotlight',...rect});return}
  commit(tool==='crop'?{type:'crop',...rect}:tool==='blur'?{type:'blur',...rect,radius:blurRadius(rect)}:{type:'pixelate',...rect,block:mosaic(rect)});
}
function undo(){
  endText(true);
  // The newest step whose item is still in the list (a deleted item's steps are skipped).
  let step=steps.pop();
  while(step&&!stepLive(step))step=steps.pop();
  if(!step){if(!ops.length)return;step={add:ops[ops.length-1]}}
  applyStep(step,true);
  redo.push(step);selected=null;touchOps();say('');draw();
}
function again(){
  if(!redo.length)return;
  const step=redo.pop();
  applyStep(step,false);
  steps.push(step);selected=null;touchOps();draw();
}let saving=false,closeTimer=0;
// A refusal before the editor is open has nowhere to show inside it: it goes to the shell's own notice.
function refuse(key){try{notice(key)}catch{say(key,true)}}
function dirty(){return ops.length>0}
// Pinning and reading the text work on the saved file this editor opened.
async function pinPicture(){
  if(!doc)return;
  const result=await bridgeApi()?.capturePin?.(doc.token||doc.name)?.catch(()=>null);
  if(!result?.ok)say(result?.error==='too-many'?'screenshotPinTooMany':'screenshotActionFailed',true);
}
async function readPicture(){
  if(!doc)return;
  say('screenshotOcrWorking');
  const result=await bridgeApi()?.captureOcr?.(doc.token||doc.name)?.catch(()=>null);
  if(result?.ok&&result.copied)say('screenshotOcrCopied');
  else say(result?.error==='empty'?'screenshotOcrEmpty':'screenshotActionFailed',true);
}
// Closing with unsaved changes asks first.
async function leave(){
  endText(true);
  if(dirty()&&typeof kinanConfirm==='function'&&!await kinanConfirm(tr('screenshotEditDiscard')))return;
  close();
}
async function save(){
  if(!doc||saving){return}
  endText(true);
  const editing=doc;
  let picture,dataUrl;
  try{
   picture=compose(ops);
   if(!picture?.width||!picture.height)throw Error('empty');
   dataUrl=picture.toDataURL('image/png');
   if(!dataUrl.startsWith('data:image/png;base64,'))throw Error('encode');
  }catch{say('screenshotEditSaveFailed',true);return}
  const bridge=bridgeApi();
  if(!bridge||typeof bridge.captureEditSave!=='function'){say('screenshotFailed',true);return}
  say('screenshotEditSaving');
  const button=$('captureEditorSave');saving=true;if(button)button.disabled=true;
  // A removed background is kept: a JPEG opened from the computer is saved beside it as PNG, not as JPEG (no transparency).
  let result;
  try{result=await bridge.captureEditSave({dataUrl,name:doc.name,token:doc.token||undefined,transparent:ops.some(op=>BG_OPS.has(op.type))}).catch(()=>null);
  }catch{result=null}finally{saving=false;if(button)button.disabled=false}
  if(doc!==editing)return;
  if(!result||!result.ok){say(!result?'screenshotEditSaveFailed':result.error==='private'?'screenshotToastPrivate':result.error==='too-large'?'screenshotEditTooLarge':'screenshotEditSaveFailed',true);return}
  say(result.beside?(result.copied?'editorSavedBesideCopied':'editorSavedBeside'):result.copied?'screenshotToastCopiedSaved':'screenshotToastSaved');
  closeTimer=setTimeout(()=>{if(doc===editing)close()},700);
}
// The shapes live under one button: it shows the current shape, and its menu picks another. The menu is a
// plain list inside the toolbar, so it follows the theme and the radius like every other panel.
function setShapeMenu(open){
  shapeMenuOpen=open;
  const menu=$('captureEditorShapeMenu'),btn=$('captureEditorShapes');
  if(menu)menu.hidden=!open;
  if(btn)btn.setAttribute('aria-expanded',String(open));
  // The rail scrolls when the window is short (its last tools used to spill over the footer), so the menu is placed
  // on the screen beside the rail, toward the picture, rather than inside the rail's clipped box.
  const rail=typeof btn?.closest==='function'?btn.closest('#captureEditorRail'):null;
  if(open&&menu&&rail){
    const r=rail.getBoundingClientRect(),b=btn.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
    const rtl=getComputedStyle(rail).direction==='rtl';
    const x=Math.max(4,Math.min(innerWidth-w-4,rtl?r.left-8-w:r.right+8)),y=Math.max(4,Math.min(innerHeight-h-4,b.top));
    menu.style.left=Math.round(x)+'px';menu.style.top=Math.round(y)+'px';
  }
}
function setShapeIcon(key){
  const icon=$('captureEditorShapeIcon');
  const found=SHAPES.find(s=>s.key===key)||SHAPES[0];
  if(icon&&root.KinanIcons){icon.textContent='';icon.appendChild(root.KinanIcons.el(found.icon))}
}
function setShape(key){
  shape=SHAPES.some(s=>s.key===key)?key:'rect';
  tool='shape';setShapeMenu(false);setShapeIcon(shape);
  say('');updateButtons();
}
// The font and size lists, built once: the seven KINAN fonts by their English family name only, one per row,
// each row drawn in its own font; and the text sizes. A size the list does not have is added when it is needed.
function buildTextControls(){
  const fontSel=$('captureEditorFont');
  if(fontSel&&!fontSel.options.length){
    for(const f of KINAN_FONTS){
      const opt=document.createElement('option');
      opt.value=f.key;
      opt.textContent=f.key==='local'?(localFontName()||'Local'):f.name;
      opt.style.fontFamily=f.key==='local'?(localFontName()?'"'+localFontName().replace(/"/g,'')+'",sans-serif':FONT_FALLBACK):f.family;
      fontSel.appendChild(opt);
    }
    fontSel.addEventListener('change',()=>{
      fontKey=fontSel.value;
      changeSelected(op=>{if(op.type==='text')op.font=fontKey});
      placeText();draw();
    });
  }
  else if(fontSel){
    // The local font may have changed in customization since the list was built: refresh its row.
    const localOpt=[...fontSel.options].find(o=>o.value==='local');
    if(localOpt){
      localOpt.textContent=localFontName()||'Local';
      localOpt.style.fontFamily=localFontName()?'"'+localFontName().replace(/"/g,'')+'",sans-serif':FONT_FALLBACK;
    }
  }
  const sizeSel=$('captureEditorFontSize');
  if(sizeSel&&!sizeSel.options.length){
    for(const v of TEXT_SIZES){const opt=document.createElement('option');opt.value=String(v);opt.textContent=String(v);sizeSel.appendChild(opt)}
    sizeSel.addEventListener('change',()=>{
      textSize=Number(sizeSel.value)||24;
      changeSelected(op=>{if(op.type==='text')op.size=textSize/inkScale()});
      placeText();draw();
    });
  }
}
// The buttons are icons (ui/index.html): their words are the tip and the accessible label.
function labels(){
  const title=$('captureEditorTitle');if(title)title.textContent=tr(doc&&doc.token?'editorPictureTitle':'screenshotEditTitle');
  for(const [id,key] of [['Crop','Crop'],['Arrow','Arrow'],['TextTool','Text'],['Pen','Pen'],['Pixelate','Pixelate'],['Select','Select'],['Shapes','Shape'],['BringForward','BringForward'],['SendBackward','SendBackward'],['Delete','Delete'],['Undo','Undo'],['Step','Step'],['Spotlight','Spotlight'],['Pick','Pick'],['Redo','Redo'],['Save','Save'],['Close','Close'],['Blur','Blur'],['Highlight','Highlight'],['Eraser','Eraser']]){
    const node=$('captureEditor'+id);if(!node)continue;
    node.dataset.kTip=tr('screenshotEdit'+key);node.setAttribute('aria-label',tr('screenshotEdit'+key));
    // the drawing and moving keys under the name of the tools they change (the same line as the PDF editor's rail)
    if(['Arrow','Select','Shapes'].includes(id))node.dataset.kTip+='\n'+tr('editorModTip');
  }
  for(const node of document.querySelectorAll('[data-editor-shape]')){
    const found=SHAPES.find(s=>s.key===node.dataset.editorShape);
    if(!found)continue;
    node.dataset.kTip=tr(found.label);node.setAttribute('aria-label',tr(found.label));
  }
  const fontSel=$('captureEditorFont');if(fontSel)fontSel.setAttribute('aria-label',tr('screenshotEditFont'));
  const sizeSel=$('captureEditorFontSize');if(sizeSel)sizeSel.setAttribute('aria-label',tr('screenshotEditFontSize'));
  for(const [id,key] of [['captureEditorPin','screenshotPin'],['captureEditorRead','screenshotReadText']]){
    const node=$(id);if(node){node.dataset.kTip=tr(key);node.setAttribute('aria-label',tr(key))}
  }
  const customColor=$('captureEditorCustomColor');if(customColor){customColor.dataset.kTip=tr('screenshotEditColorCustom');customColor.setAttribute('aria-label',tr('screenshotEditColorCustom'))}
  for(const node of document.querySelectorAll('[data-editor-color],[data-editor-width]')){
    const key=node.dataset.editorKey;node.dataset.kTip=tr(key);node.setAttribute('aria-label',tr(key));
  }
  const setText=(id,key)=>{const node=$(id);if(node)node.textContent=tr(key)};
  // The mode switch, Export and Remove background are icon buttons like the rest of the editor: the name is the tip (owner rule: one button style).
  const setTip=(id,key)=>{const node=$(id);if(node){node.dataset.kTip=tr(key);node.setAttribute('aria-label',tr(key))}};
  setTip('captureEditorModeImage','editorModeImage');
  // The modes are the header's tab list and the panel is named by them (owner 2026-12-13, the approved layout: no
  // title in the header, no header row in the panel); the format is named by its own label, as it stands alone.
  $('captureEditorModes')?.setAttribute('aria-label',tr('editorModes'));$('captureEditorProps')?.setAttribute('aria-label',tr('editorImageTools'));
  $('captureEditorFormat')?.setAttribute('aria-label',tr('imageFormat'));
  setText('captureEditorQualityLabel','imageQuality');setText('captureEditorExportLabel','pdfSaveAs');
  setText('captureEditorModeImageLabel','editorModeImage');setText('captureEditorModePdfLabel','pdfEditorTitle');
  setText('captureEditorBgToleranceLabel','imageBgTolerance');
  // The named tiles and chips (owner 2026-12-13): each span's key gives its words, and the button around it takes the
  // same words as its tip and its accessible name; a tile whose full name is longer says it in the tip.
  for(const node of document.querySelectorAll('#captureEditorProps [data-k-label]')){
    const key=node.dataset.kLabel;node.textContent=tr(key);
    const host=node.closest('button');
    if(host){const tipKey=node.dataset.kTipLabel||key;host.dataset.kTip=tr(tipKey);host.setAttribute('aria-label',tr(tipKey))}
  }
  const bgHint=$('captureEditorBgHintShort');
  if(bgHint){bgHint.textContent=tr('imageBgHintShort');bgHint.dataset.kTip=tr('imageBgHint')}
  const more=$('captureEditorFilterMore');
  if(more){const open=$('captureEditorFilterExtra')?.hidden===false;more.textContent=tr(open?'editorLess':'editorMore');more.setAttribute('aria-label',more.textContent)}
  const exp=$('captureEditorExport');if(exp){exp.setAttribute('aria-label',tr('pdfSaveAs'));exp.title=tr('imageExport')}
  for(const [id,key] of [['captureEditorRotateLeft','editorRotateLeft'],['captureEditorRotateRight','editorRotateRight'],['captureEditorFlipH','editorFlipH'],['captureEditorFlipV','editorFlipV'],
    ['captureEditorResize','editorResize'],['captureEditorResizeKeep','editorResizeKeep'],['captureEditorResizeApply','editorResizeApply'],
    ['captureEditorZoomIn','editorZoomIn'],['captureEditorZoomOut','editorZoomOut'],['captureEditorZoomFit','editorZoomFit']])setTip(id,key);
  setText('captureEditorArrangeTitle','editorArrange');setText('captureEditorFiltersTitle','editorFilters');
  setText('captureEditorAdjustTitle','editorAdjust');setText('captureEditorBrightnessLabel','editorBrightness');
  setText('captureEditorContrastLabel','editorContrast');setText('captureEditorSaturationLabel','editorSaturation');
  setTip('captureEditorAdjustReset','editorAdjustReset');setTip('captureEditorInsertImage','editorInsertImage');
  setText('captureEditorResizeWLabel','editorResizeWidth');setText('captureEditorResizeHLabel','editorResizeHeight');
  setText('captureEditorBgTitle','imageBgRemove');
  for(const node of document.querySelectorAll('[data-editor-action^="filter-"]')){const f=FILTERS.find(x=>'filter-'+x.key===node.dataset.editorAction);if(f){node.dataset.kTip=tr(f.label);node.setAttribute('aria-label',tr(f.label))}}
  const modePdf=$('captureEditorModePdf');if(modePdf){modePdf.dataset.kTip=tr('editorOpenPdfMode');modePdf.setAttribute('aria-label',tr('editorOpenPdfMode'))}
  // the rail and the pill, named as the PDF editor names its own
  setTip('captureEditorRailGrip','pdfRailMove');setTip('captureEditorOptionsGrip','pdfPropsMove');setTip('captureEditorRailColour','pdfColorForTool');
  $('captureEditorRail')?.setAttribute('aria-label',tr('pdfRailTools'));$('captureEditorOptions')?.setAttribute('aria-label',tr('pdfPropsTitle'));
}
function open(options){
  const layer=$('captureEditor');
  if(!layer||!options||typeof options.dataUrl!=='string')return false;
  if(options.dataUrl.length>4*Math.ceil(60*1024*1024/3)+32){refuse('screenshotEditTooLarge');return false}
  const image=new Image();
  image.onload=async()=>{
    let width=image.naturalWidth,height=image.naturalHeight,base=image;
    if(!width||!height||width>16384||height>16384||width*height>64000000){refuse('screenshotEditTooLarge');return}
    const factor=Math.min(1,Math.sqrt(MAX_PIXELS/(width*height)),16384/Math.max(width,height));
    if(factor<1){
      width=Math.max(1,Math.floor(width*factor));height=Math.max(1,Math.floor(height*factor));
      const message=document.documentElement.lang==='ar'?
       'الصورة كبيرة. فتح نسخة مصغّرة للتحرير بعرض '+width+' وارتفاع '+height+' بكسل مع إبقاء الأصل؟':
       'Edit a resized copy at '+width+' by '+height+' pixels and keep the original?';
      if(typeof kinanConfirm!=='function'){refuse('screenshotEditTooLarge');return}
      if(!await kinanConfirm(message,{danger:false}))return;
      base=document.createElement('canvas');base.width=width;base.height=height;
      const ctx=base.getContext('2d');if(!ctx){refuse('screenshotEditTooLarge');return}
      ctx.drawImage(image,0,0,width,height);
    }
    clearTimeout(closeTimer);
    doc={image:base,width,height,name:String(options.name||''),token:typeof options.token==='string'?options.token:'',bytes:Math.floor(options.dataUrl.length*3/4)};
    ops=[];redo=[];steps=[];tool='select';dragging=null;composed=null;typing?.input.remove();typing=null;zoom=0;resizeOpen(false);previewAdjust=null;toolBeforePick='';
    selected=null;shape='rect';fontKey=lookFontKey();textSize=Math.max(8,Math.round(24*shellFontScale()));
    setShapeMenu(false);setShapeIcon(shape);buildTextControls();
    labels();syncExportControls();layer.hidden=false;shellInert(true);say('');
    draw();filterThumbs();placeFloats();
    // Pin works on a saved file: a capture, or a picture opened from the computer (token); a picture with neither
    // (pasted, from a page) has no file to pin.
    const pin=$('captureEditorPin');if(pin)pin.hidden=!(doc.token||/\.(png|jpe?g|webp)$/i.test(doc.name));
    // «قراءة النص» appears only where Windows can actually read text.
    void bridgeApi()?.captureOcr?.(null)?.then(answer=>{const read=$('captureEditorRead');if(read)read.hidden=answer?.available!==true}).catch(()=>{});
    if(typeof root.overlay==='function')root.overlay();
    // Opened for «إزالة الخلفية» from the editor's start page: the background tools are shown and focused first.
    const bg=options.focus==='bg'?$('captureEditorBgRemove'):null;
    // The picture takes the keys on opening without the keyboard focus ring: opened with the mouse, a 2px accent frame
    // round the whole picture read as a selection (Tab still shows the ring).
    if(bg){bg.scrollIntoView?.({block:'nearest'});bg.focus?.()}else $('captureEditorCanvas')?.focus?.({focusVisible:false});
  };
  image.onerror=()=>refuse('screenshotFailed');
  image.src=options.dataUrl;
  return true;
}
function close(){
  const layer=$('captureEditor');if(!layer)return;
  layer.hidden=true;shellInert(false);typing?.input.remove();typing=null;doc=null;ops=[];redo=[];steps=[];dragging=null;composed=null;selected=null;zoom=0;previewAdjust=null;say('');
  setShapeMenu(false);colourChooser?.close();
  if(typeof root.overlay==='function')root.overlay();
}
// The bars stay in view above the editor, and take no input while it is open (as under KINAN's dialogs).
function shellInert(on){for(const id of ['browserChrome','homeView','settingsView','bookmarkExplorerView','quickSidebar','verticalTabs']){const node=$(id);if(node)node.inert=on}}
// The exported size, measured on the composed picture exactly as it would be written (debounced: a slider
// drag must not re-encode a 24 MP picture on every step).
function scheduleEstimate(){
  clearTimeout(estimateTimer);
  estimateTimer=setTimeout(()=>{void estimateExport()},180);
}
async function estimateExport(){
  const out=$('captureEditorSize');if(!out||!doc||!tools())return;
  if(['bmp','gif','tiff'].includes(exportFormat)){
    out.textContent=document.documentElement.lang==='ar'?'خلفية بيضاء · صورة ثابتة':'White background · Still image';
    return;
  }
  const requested=exportFormat,source=doc;
  if(doc.width*doc.height>8000000){out.textContent='';return}
  const picture=compose(ops);if(!picture)return;
  const blob=await new Promise(resolve=>picture.toBlob(resolve,tools().formatOf(exportFormat).mime,tools().clampQuality(exportQuality)));
  if(!blob||doc!==source||requested!==exportFormat)return;
  const lang=typeof locale==='string'?locale:'ar',before=tools().formatBytes(doc.bytes,lang),after=tools().formatBytes(blob.size,lang);
  out.textContent=tr('imageSizeChange').replace('{قبل}',before).replace('{before}',before).replace('{بعد}',after).replace('{after}',after);
}
// The native Save As dialog chooses the destination. Additional encoders accept a PNG intermediate.
async function exportCopy(){
  if(!doc||exporting||!tools())return;
  const source=doc,format=exportFormat,button=$('captureEditorExport');
  exporting=true;if(button)button.disabled=true;
  try{
  endText(true);
  const picture=compose(ops);if(!picture)return;
  const bridge=bridgeApi();
  if(!bridge||typeof bridge.captureEditExport!=='function'){say('imageExportFailed',true);return}
  const mime=['bmp','gif','tiff'].includes(format)?'image/png':tools().formatOf(format).mime;
  const blob=await new Promise(resolve=>picture.toBlob(resolve,mime,tools().clampQuality(exportQuality)));
  if(!blob||blob.type!==mime){say('imageExportFailed',true);return}
  if(blob.size>60*1024*1024){say('screenshotEditTooLarge',true);return}
  const dataUrl=await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>resolve('');r.readAsDataURL(blob)});
  if(!dataUrl){say('imageExportFailed',true);return}
  if(source!==doc)return;
  const result=await bridge.captureEditExport({dataUrl,format,name:source.name,token:source.token||undefined});
  if(result?.error==='cancelled'||source!==doc)return;
  say(result?.ok?'imageExported':'imageExportFailed',!result?.ok);
  }catch{if(source===doc)say('imageExportFailed',true)}
  finally{exporting=false;if(button)button.disabled=false}
}
// Background removal is an operation like any other: undo brings the background back. Applying it again while it
// is the last operation only retunes its sensitivity instead of stacking a second removal.
function applyColourBg(){
  if(!doc||!tools())return;
  endText(true);
  const before=compose(ops);
  const probe=canvasOf(before.width,before.height),ctx=probe.getContext('2d');
  ctx.drawImage(before,0,0);
  const img=ctx.getImageData(0,0,probe.width,probe.height);
  // The PDF editor signature's cut, shared (owner 2026-12-14): the photo pass of 2026-12-12 (removeBackground) left a
  // 1-2px ring of the backdrop colour round the subject (its mask came from a copy at most 512px), so it was dropped.
  const changed=tools().removeSolidBackground(img.data,probe.width,probe.height,bgTolerance);
  if(!changed){say('imageBgNone',true);return}
  const last=ops[ops.length-1];
  if(last&&last.type==='bgremove'){last.tolerance=bgTolerance;composed=null;say('imageBgRemoved');draw();return}
  commit({type:'bgremove',tolerance:bgTolerance});
  say('imageBgRemoved');
}
// The PDF half of the unified editor is the existing PDF editor tab. PDF ↔ picture (Sami 2026-12-13, item 5 step 4):
// the picture goes along, as it looks now (every edit applied), as a one-page PDF in a new editor tab; before, the
// picture was dropped (after a «discard?» question) and the editor opened empty.
async function switchToPdf(){
  if(!doc)return;
  endText(true);
  const bridge=bridgeApi(),image=compose(ops);
  if(!image||!image.width||!image.height){say('screenshotEditSaveFailed',true);return}
  const r=await bridge?.pdfEditorOpen?.({picture:{dataUrl:image.toDataURL('image/png'),name:doc.name||''}}).catch(()=>null);
  if(!r||r.ok===false){say('screenshotFailed',true);return}
  close();
}
// Picture actions (owner 2026-12-12: the picture editor had no rotate, flip, resize, filters or zoom). Each is an
// operation like the rest, so undo takes it back.
function pictureAction(kind){
  if(!doc)return;
  endText(true);setShapeMenu(false);
  if(kind==='rotate-left'||kind==='rotate-right'){commit({type:'rotate',turn:kind==='rotate-left'?-1:1});resizeFill();return}
  if(kind==='flip-h'||kind==='flip-v'){commit({type:'flip',axis:kind==='flip-v'?'v':'h'});return}
  if(kind==='resize'){resizeOpen(!resizeShown);return}
  if(kind==='frame'){
    const image=picture(),side=Math.max(image.width,image.height);
    const pad=Math.max(16,Math.round(side*.06)),radius=Math.max(6,Math.round(Math.min(image.width,image.height)*.025));
    if((image.width+pad*2)*(image.height+pad*2)>MAX_PIXELS){say('screenshotEditTooLarge',true);return}
    commit({type:'frame',pad,radius,color});resizeFill();say('editorFramed');return;
  }
  if(kind==='insert-image'){const input=$('captureEditorInsertFile');if(input){input.value='';input.click()}return}
  if(kind.startsWith('filter-')){
    const key=kind.slice(7),last=[...ops].reverse().find(op=>op.type==='filter');
    if((last?last.filter:'none')===key)return;
    commit({type:'filter',filter:key});return;
  }
  if(kind==='zoom-in'||kind==='zoom-out'){setZoom(scaleOf()*(kind==='zoom-in'?1.25:.8));return}
  if(kind==='zoom-fit'){setZoom(0)}
}
function setZoom(value,anchor){
  const stage=document.querySelector('#captureEditor .capture-editor-stage'),before=scaleOf();
  // The point of the picture under the pointer (or the middle of the view), in picture pixels, before the size changes.
  const canvas=$('captureEditorCanvas'),sbox=stage?.getBoundingClientRect(),cbox=canvas?.getBoundingClientRect();
  const ax=anchor?anchor.x:(stage?stage.clientWidth/2:0),ay=anchor?anchor.y:(stage?stage.clientHeight/2:0);
  const held=sbox&&cbox&&before>0?{x:(sbox.left+ax-cbox.left)/before,y:(sbox.top+ay-cbox.top)/before}:null;
  const fit=Number($('captureEditorCanvas')?.dataset.fit)||1;
  zoom=value>0?Math.max(.05,Math.min(8,value)):0;
  // Close to the fitted size is the fitted size, so «fit» is one step away after zooming back.
  if(zoom&&Math.abs(zoom-fit)<.01)zoom=0;
  // Zooming changes only the size the picture is shown at: its pixels are already on the canvas. A full repaint is
  // needed only for the selection frame, whose handles keep their size on screen.
  const view=$('captureEditorCanvas'),image=picture();
  if(view&&image&&selected==null&&!dragging&&view.width===image.width&&view.height===image.height){
    const scale=zoom>0?zoom:fit;
    view.style.width=Math.round(image.width*scale)+'px';view.style.height=Math.round(image.height*scale)+'px';
    view.dataset.scale=String(scale);
    const zoomLabel=$('captureEditorZoomLabel');if(zoomLabel)zoomLabel.textContent=Math.round(scale*100)+'%';
    placeText();updateButtons();
  }else draw();
  // Zooming keeps that point under the pointer: the picture is laid out at its new size (centred while it is smaller
  // than the view), then the view scrolls by however far the point landed from the pointer.
  if(stage&&held){
    const after=scaleOf(),c=canvas.getBoundingClientRect(),st=stage.getBoundingClientRect();
    stage.scrollLeft+=c.left+held.x*after-(st.left+ax);stage.scrollTop+=c.top+held.y*after-(st.top+ay);
  }
}
// The size fields: the picture's size as it is now, the other side following when «keep proportions» is on.
let resizeShown=false,resizeKeep=true;
function resizeOpen(open){
  resizeShown=!!open;
  const box=$('captureEditorResizeBox');if(box)box.hidden=!resizeShown;
  $('captureEditorResize')?.setAttribute('aria-expanded',String(resizeShown));
  if(resizeShown)resizeFill();
}
function resizeFill(){
  if(!doc||!resizeShown)return;
  const image=picture();const w=$('captureEditorResizeW'),h=$('captureEditorResizeH');
  if(w)w.value=String(image.width);if(h)h.value=String(image.height);
}
function resizeFollow(changed){
  if(!resizeKeep||!doc)return;
  const image=picture(),w=$('captureEditorResizeW'),h=$('captureEditorResizeH');
  if(changed==='w'){const v=Number(w.value);if(v>0)h.value=String(Math.max(1,Math.round(v*image.height/image.width)))}
  else{const v=Number(h.value);if(v>0)w.value=String(Math.max(1,Math.round(v*image.width/image.height)))}
}
function resizeApply(){
  if(!doc)return;
  const image=picture(),w=Math.round(Number($('captureEditorResizeW')?.value)),h=Math.round(Number($('captureEditorResizeH')?.value));
  if(!(w>=MIN_SIDE&&h>=MIN_SIDE&&w<=12000&&h<=12000)||w*h>MAX_PIXELS){say('editorResizeBad',true);return}
  if(w===image.width&&h===image.height){resizeOpen(false);return}
  commit({type:'resize',w,h});resizeOpen(false);
}
// The filter buttons show the picture itself through each filter, small.
function filterThumbs(){
  if(!doc)return;
  for(const node of document.querySelectorAll('[data-editor-action^="filter-"]:not(.kx-filter-chip)')){
    const key=node.dataset.editorAction.slice(7);let c=node.querySelector('canvas');
    if(!c){c=document.createElement('canvas');c.setAttribute('aria-hidden','true');node.replaceChildren(c)}
    const scale=Math.min(56/doc.width,40/doc.height),w=Math.max(1,Math.round(doc.width*scale)),h=Math.max(1,Math.round(doc.height*scale));
    c.width=w*2;c.height=h*2;c.style.width=w+'px';c.style.height=h+'px';
    const ctx=c.getContext('2d');ctx.filter=filterCss(key);ctx.drawImage(doc.image,0,0,c.width,c.height);
  }
}
// The three sliders show the picture's current setting, or the value being dragged.
function syncAdjust(){
  const a=previewAdjust||currentAdjust(ops);
  for(const [id,k] of [['captureEditorBrightness','b'],['captureEditorContrast','c'],['captureEditorSaturation','s']]){
    const input=$(id),out=$(id+'Out');if(input&&document.activeElement!==input)input.value=String(a[k]);if(out)out.textContent=a[k]+'%';
  }
  const reset=$('captureEditorAdjustReset');if(reset)reset.disabled=a.b===100&&a.c===100&&a.s===100;
}
function adjustFromSliders(){
  const v=id=>Math.round(Number($(id)?.value)||100);
  return{b:v('captureEditorBrightness'),c:v('captureEditorContrast'),s:Number($('captureEditorSaturation')?.value)>=0?Math.round(Number($('captureEditorSaturation').value)):100};
}
function commitAdjust(next){
  previewAdjust=null;
  const now=currentAdjust(ops);
  if(now.b===next.b&&now.c===next.c&&now.s===next.s){touchOps();draw();return}
  commit({type:'adjust',...next});
}
// What of the picture is seen now (picture pixels): the stage's view of the canvas at this zoom and scroll.
function seenBox(){
  const canvas=$('captureEditorCanvas'),stage=document.querySelector('#captureEditor .capture-editor-stage');
  const full={x:0,y:0,w:canvas?.width||0,h:canvas?.height||0};if(!canvas||!stage)return full;
  const c=canvas.getBoundingClientRect(),s=stage.getBoundingClientRect();if(!c.width||!c.height)return full;
  const k=canvas.width/c.width,x0=Math.max(c.left,s.left),x1=Math.min(c.right,s.left+stage.clientWidth),y0=Math.max(c.top,s.top),y1=Math.min(c.bottom,s.top+stage.clientHeight);
  if(x1<=x0||y1<=y0)return full;
  return {x:(x0-c.left)*k,y:(y0-c.top)*k,w:(x1-x0)*k,h:(y1-y0)*k};
}
// The picture point under a pointer (a drop), clamped to the picture.
function pointAt(clientX,clientY){
  const canvas=$('captureEditorCanvas');if(!canvas)return null;const c=canvas.getBoundingClientRect();if(!c.width)return null;
  const k=canvas.width/c.width;return {x:Math.max(0,Math.min(canvas.width,(clientX-c.left)*k)),y:Math.max(0,Math.min(canvas.height,(clientY-c.top)*k))};
}
// A picture placed on the picture (pasted, dropped, or chosen from the computer): it lands right under the zoom and the
// scroll (Sami 2026-12-13, item 5 step 4), in the middle of what is seen (or under the pointer for a drop), at up to half
// of what is seen, kept on the picture, selected, and moves and resizes like any other item.
function placeImage(src,at){
  const source=doc;if(!source)return;
  const img=new Image(),objectUrl=URL.createObjectURL(src);
  const release=()=>URL.revokeObjectURL(objectUrl);
  img.onload=()=>{
    release();
    if(doc!==source)return;
    if(img.naturalWidth*img.naturalHeight>MAX_PIXELS){say('screenshotEditTooLarge',true);return}
    const base=picture(),seen=seenBox(),k=Math.min(1,seen.w*.5/img.naturalWidth,seen.h*.5/img.naturalHeight);
    const w=Math.max(MIN_SIDE,img.naturalWidth*k),h=Math.max(MIN_SIDE,img.naturalHeight*k);
    const mid=at||{x:seen.x+seen.w/2,y:seen.y+seen.h/2};
    const x=Math.max(0,Math.min(base.width-w,mid.x-w/2)),y=Math.max(0,Math.min(base.height-h,mid.y-h/2));
    const op={type:'image',img,x,y,x2:x+w,y2:y+h};
    commit(op);tool='select';select(op);say('editorImagePlaced');
  };
  img.onerror=()=>{release();if(doc===source)say('editorImageBad',true)};
  try{img.src=objectUrl}catch(error){release();throw error}
}
async function readImageFile(file,at){
  if(!file||!/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type)){say('editorImageBad',true);return}
  if(file.size>40*1024*1024){say('screenshotEditTooLarge',true);return}
  const source=doc;if(!source)return;
  try{
    const size=globalThis.KinanImageDimensions.imageDimensions(new Uint8Array(await file.arrayBuffer()));
    if(source!==doc)return;
    if(!size){say('editorImageBad',true);return}
    if(!size.width||!size.height||size.width>16384||size.height>16384||size.width*size.height>MAX_PIXELS){say('screenshotEditTooLarge',true);return}
    placeImage(file,at);
  }catch{if(doc===source)say('editorImageBad',true)}
}
function syncExportControls(){
  const format=$('captureEditorFormat');if(format)format.value=exportFormat;
  // PNG has no quality: the slider is there only for JPG and WebP (owner 2026-12-13, the compact export bar).
  const qualityRow=$('captureEditorQualityRow');if(qualityRow)qualityRow.hidden=exportFormat==='png'||['bmp','gif','tiff'].includes(exportFormat);
  const qualityOut=$('captureEditorQualityOut');if(qualityOut)qualityOut.textContent=Math.round(exportQuality*100)+'%';
  const tolOut=$('captureEditorBgToleranceOut');if(tolOut)tolOut.textContent=bgTolerance+'%';
}
// The properties panel folds in sections (owner 2026-12-13, the approved spec): every section keeps its own state in
// localStorage, so the user opens what they use and the panel remembers it (kedit.prop.<name>).
const sectionOpen=sec=>!sec.classList.contains('is-closed');
function setSection(sec,open,save){
  sec.classList.toggle('is-closed',!open);
  const button=sec.querySelector('[data-acc-toggle]');if(button)button.setAttribute('aria-expanded',String(open));
  if(save)try{localStorage.setItem('kedit.prop.'+sec.dataset.acc,open?'1':'0')}catch{}
}
function init(){
  const layer=$('captureEditor');if(!layer)return;
  if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(doc&&!layer.hidden){draw();placeFloats()}}).observe(layer);
  for(const id of ['captureEditorRailGrip','captureEditorOptionsGrip'])floats()?.wire($(id));
  // The folding sections of the picture tools panel, each kept where the user left it.
  for(const sec of document.querySelectorAll('#captureEditorProps .kx-acc[data-acc]')){
    let closed=false;try{closed=localStorage.getItem('kedit.prop.'+sec.dataset.acc)==='0'}catch{}
    setSection(sec,!closed,false);
    sec.querySelector('[data-acc-toggle]')?.addEventListener('click',()=>{
      const open=!sectionOpen(sec);setSection(sec,open,true);
      if(open)sec.scrollIntoView?.({block:'nearest'});
    });
  }
  // «المزيد» in the filters section shows the rest of them, and hides them again.
  $('captureEditorFilterMore')?.addEventListener('click',()=>{
    const extra=$('captureEditorFilterExtra'),more=$('captureEditorFilterMore');
    if(!extra)return;
    const open=extra.hidden;extra.hidden=!open;
    if(more){more.setAttribute('aria-expanded',String(open));more.textContent=tr(open?'editorLess':'editorMore');more.setAttribute('aria-label',more.textContent)}
  });
  $('captureEditorRailColour')?.addEventListener('click',event=>openCustomColor(event.currentTarget));
  for(const button of document.querySelectorAll('[data-editor-tool]'))button.addEventListener('click',()=>{
    endText(true);setShapeMenu(false);
    const next=button.getAttribute('data-editor-tool');
    if(next==='pick'&&tool!=='pick')toolBeforePick=tool;
    // Sami 2026-12-13 (item 5 step 4): there is always a tool, as in the PDF editor and PDF24. The editor opens on
    // «تحديد», and pressing the armed tool again goes back to it; before, it opened on no tool and a second press
    // disarmed the tool, so a press on the picture only said «pick a tool» and nothing could be selected or moved.
    tool=tool===next?'select':next;
    say(tool==='pick'?'editorPickHint':'');updateButtons();
  });
  $('captureEditorShapes').addEventListener('click',()=>{
    endText(true);
    setShapeMenu(!shapeMenuOpen);
  });
  for(const button of document.querySelectorAll('[data-editor-shape]'))button.addEventListener('click',()=>{
    endText(true);setShape(button.dataset.editorShape);
  });
  document.addEventListener('pointerdown',event=>{
    if(!shapeMenuOpen)return;
    if(event.target&&event.target.closest&&event.target.closest('#captureEditorShapeMenu,#captureEditorShapes'))return;
    setShapeMenu(false);
  });
  for(const button of document.querySelectorAll('[data-editor-color],[data-editor-width]')){
    if(button.dataset.editorColor)button.querySelector('.capture-editor-dot').style.background=button.dataset.editorColor;
    // Choosing a colour or a size while typing keeps the caret where it is.
    button.addEventListener('pointerdown',event=>event.preventDefault());
    button.addEventListener('click',()=>{
      if(button.dataset.editorColor)color=button.dataset.editorColor;else thickness=button.dataset.editorWidth;
      // A colour or a thickness also applies to the selected operation, so a finished line can be changed.
      changeSelected(op=>{
        if(button.dataset.editorColor&&COLOURED.has(op.type))op.color=color;
        else if(button.dataset.editorWidth){
          if(op.type==='text'){op.size=WIDTH_TEXT[thickness]/inkScale();textSize=WIDTH_TEXT[thickness]}
          else if(op.type==='step')op.r=STEP_RADIUS[thickness]/inkScale();
          else if(op.type==='pen'||op.type==='arrow'||op.type==='shape')op.width=WIDTHS[thickness].line/inkScale()*(op.marker?4.5:1);
        }
      });
      placeText();updateButtons();draw();
    });
  }
  const customColor=$('captureEditorCustomColor');
  if(customColor){customColor.addEventListener('pointerdown',event=>event.preventDefault());customColor.addEventListener('click',()=>openCustomColor(customColor))}
  for(const button of document.querySelectorAll('[data-editor-action]'))button.addEventListener('click',()=>pictureAction(button.dataset.editorAction));
  $('captureEditorResizeW')?.addEventListener('input',()=>resizeFollow('w'));
  $('captureEditorResizeH')?.addEventListener('input',()=>resizeFollow('h'));
  for(const id of ['captureEditorResizeW','captureEditorResizeH'])$(id)?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();resizeApply()}});
  $('captureEditorResizeApply')?.addEventListener('click',resizeApply);
  // Brightness, contrast, saturation: dragging previews, letting go is one undo step.
  for(const input of document.querySelectorAll('[data-editor-adjust]')){
    input.addEventListener('input',()=>{if(!doc)return;previewAdjust=adjustFromSliders();composed=null;draw()});
    input.addEventListener('change',()=>{if(!doc)return;commitAdjust(adjustFromSliders())});
  }
  $('captureEditorAdjustReset')?.addEventListener('click',()=>{if(doc)commitAdjust({...ADJUST_NONE})});
  $('captureEditorInsertFile')?.addEventListener('change',event=>{const file=event.target.files&&event.target.files[0];if(file)readImageFile(file)});
  // A picture pasted (Ctrl+V) or dropped on the editor is placed on the picture.
  document.addEventListener('paste',event=>{
    if(layer.hidden||!doc||typing)return;
    if(event.target&&event.target.closest&&event.target.closest('input,textarea,select,.kpdf-color'))return;
    const item=[...(event.clipboardData?.items||[])].find(i=>i.kind==='file'&&/^image\//.test(i.type));
    if(!item)return;
    event.preventDefault();readImageFile(item.getAsFile());
  });
  const stage=layer.querySelector('.capture-editor-stage');
  stage?.addEventListener('dragover',event=>{if(doc&&[...(event.dataTransfer?.types||[])].includes('Files')){event.preventDefault();event.dataTransfer.dropEffect='copy'}});
  stage?.addEventListener('drop',event=>{
    if(!doc)return;const file=[...(event.dataTransfer?.files||[])].find(f=>/^image\//.test(f.type));
    if(!file)return;event.preventDefault();readImageFile(file,pointAt(event.clientX,event.clientY));
  });
  const keep=$('captureEditorResizeKeep');
  if(keep){keep.setAttribute('aria-pressed','true');keep.addEventListener('click',()=>{resizeKeep=!resizeKeep;keep.setAttribute('aria-pressed',String(resizeKeep));if(resizeKeep)resizeFollow('w')})}
  // Ctrl + the wheel zooms around the pointer, as in every picture viewer.
  // Ctrl+wheel and a touchpad pinch: the zoom follows how far the wheel or the fingers moved (a pinch sends many small
  // steps, a mouse wheel a few large ones), and a burst of them is applied once per display frame.
  let wheelZoom=null;
  layer.querySelector('.capture-editor-stage')?.addEventListener('wheel',event=>{
    if(!doc||!(event.ctrlKey||event.metaKey))return;
    event.preventDefault();
    const box=event.currentTarget.getBoundingClientRect(),dy=event.deltaMode===1?event.deltaY*33:event.deltaY;
    const step=Math.exp(-Math.max(-120,Math.min(120,dy))*.0014);
    if(!hasFrames){setZoom(scaleOf()*step,{x:event.clientX-box.left,y:event.clientY-box.top});return}
    if(!wheelZoom){wheelZoom={factor:1};requestAnimationFrame(()=>{const z=wheelZoom;wheelZoom=null;if(z&&doc)setZoom(scaleOf()*z.factor,z.anchor)})}
    wheelZoom.factor*=step;wheelZoom.anchor={x:event.clientX-box.left,y:event.clientY-box.top};
  },{passive:false});
  $('captureEditorBringForward').addEventListener('click',()=>reorderSelected(1));
  $('captureEditorSendBackward').addEventListener('click',()=>reorderSelected(-1));
  $('captureEditorDelete').addEventListener('click',deleteSelected);
  $('captureEditorFormat')?.addEventListener('change',event=>{exportFormat=event.target.value;syncExportControls();scheduleEstimate()});
  $('captureEditorQuality')?.addEventListener('input',event=>{exportQuality=Number(event.target.value)/100;syncExportControls();scheduleEstimate()});
  $('captureEditorBgTolerance')?.addEventListener('input',event=>{bgTolerance=Number(event.target.value);syncExportControls()});
  $('captureEditorExport')?.addEventListener('click',()=>{void exportCopy()});
  $('captureEditorBgRemove')?.addEventListener('click',applyColourBg);
  $('captureEditorModePdf')?.addEventListener('click',()=>{void switchToPdf()});
  // The mode tabs walk like any tab list: the arrows move between them (mirrored in Arabic), Home and End jump, and
  // Enter or Space chooses (a tab that leaves the picture editor is never chosen by an arrow alone).
  $('captureEditorModes')?.addEventListener('keydown',event=>{
    const tabs=[...event.currentTarget.querySelectorAll('[role="tab"]')],at=tabs.indexOf(document.activeElement);
    if(at<0)return;
    const rtl=getComputedStyle(event.currentTarget).direction==='rtl';let to=-1;
    if(event.key==='ArrowRight')to=at+(rtl?-1:1);else if(event.key==='ArrowLeft')to=at+(rtl?1:-1);
    else if(event.key==='Home')to=0;else if(event.key==='End')to=tabs.length-1;else return;
    event.preventDefault();event.stopPropagation();tabs[(to+tabs.length)%tabs.length].focus();
  });
  syncExportControls();
  $('captureEditorPin').addEventListener('click',()=>{void pinPicture()});
  $('captureEditorRead').addEventListener('click',()=>{void readPicture()});
  $('captureEditorUndo').addEventListener('click',undo);
  $('captureEditorRedo').addEventListener('click',again);
  $('captureEditorSave').addEventListener('click',()=>{void save()});
  $('captureEditorClose').addEventListener('click',()=>{void leave()});
  const view=$('captureEditorCanvas');
  view.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();
   try{view.setPointerCapture?.(event.pointerId)}catch{}begin(event)});
  view.addEventListener('pointermove',move);
  view.addEventListener('pointerup',end);
  view.addEventListener('pointercancel',()=>{dragging=null;draw()});
  view.addEventListener('dblclick',event=>{
    if(!doc||typing||tool!=='select')return;
    const op=hitTest(point(event));
    if(op&&op.type==='text')startTextEdit(op);
  });
  // Shift, Alt or Ctrl pressed or let go mid-drag applies at once, without moving the pointer.
  const modKeys=event=>{
    if(!dragging||!dragging.lastP||!['Control','Shift','Alt','Meta'].includes(event.key))return;
    if(event.key==='Alt')event.preventDefault();
    const m=KT().modsOf(event),d=dragging;d.mods=m;
    if(d.tool==='select'&&d.resize!=null)resizeTo(d.lastP,m);else if(d.tool==='select')moveTo(d.lastP,m);else if((d.tool==='arrow'||d.tool==='shape')&&d.op)drawTo(d.lastP,m);
  };
  document.addEventListener('keydown',modKeys,true);document.addEventListener('keyup',modKeys,true);
  document.addEventListener('keydown',event=>{
    if(layer.hidden||(typeof confirmOpen==='function'&&confirmOpen()))return;
    // Escape in the colour chooser closes the chooser alone (owner 2026-12-12 audit: this listener runs first, and
    // Escape there asked to leave the editor).
    if(event.key==='Escape'&&colourChooser&&document.querySelector('body>.kpdf-color')){event.preventDefault();event.stopPropagation();colourChooser.close();return}
    // While typing, Enter puts the words on the picture, Escape drops them alone, and Ctrl+Z belongs to the field.
    if(typing){
      if(event.key==='Escape'||(event.key==='Enter'&&!event.isComposing)){event.preventDefault();event.stopPropagation();endText(event.key==='Enter')}
      return;
    }
    if(shapeMenuOpen){
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setShapeMenu(false)}
      return;
    }
    if(event.target&&event.target.closest&&event.target.closest('#captureEditorResizeBox')){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();resizeOpen(false)}return}
    if(event.key==='Delete'||event.key==='Backspace'){if(selectedOp()){event.preventDefault();deleteSelected()}return}
    // The arrow keys nudge the selected item 1px, with Shift 10px (as drawn on the screen, also in Arabic); one step each.
    const nudge=selectedOp()&&!event.ctrlKey&&!event.altKey&&KT().nudgeOf(event);
    if(nudge){event.preventDefault();const op=selectedOp(),before=placeOf(op),[dx,dy]=nudge;
      if(op.points)op.points=op.points.map(([x,y])=>[x+dx,y+dy]);else{if(op.x!==undefined){op.x+=dx;op.y+=dy}if(op.x2!==undefined){op.x2+=dx;op.y2+=dy}}
      steps.push({move:op,before,after:placeOf(op)});redo=[];touchOps();updateButtons();draw();return}
    if(event.key==='Escape'){event.stopPropagation();if(selectedOp())clearSelection();else void leave();return}
    if((event.ctrlKey||event.metaKey)&&(event.code==='KeyZ'||event.key.toLowerCase()==='z')){event.preventDefault();event.shiftKey?again():undo();return}
    if((event.ctrlKey||event.metaKey)&&(event.code==='KeyY'||event.key.toLowerCase()==='y')){event.preventDefault();again()}
  },true);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
root.KinanEditor=Object.freeze({open,close,state:()=>({open:!$('captureEditor')?.hidden,tool,shape,font:fontKey,textSize,selected:!!selectedOp(),typing:!!typing,color,thickness,ops:ops.length,redo:redo.length,status,
  width:doc?picture().width:0,height:doc?picture().height:0,zoom:scaleOf(),file:!!doc?.token,exportFormat,exportQuality,bgTolerance}),
 // Test-only reads for scripts/screenshot-editor-qa.js: the operations as committed, the selection, and the
 // pure helpers (hit test, bounds, font resolution). Nothing in the shell uses _qa.
 _qa:Object.freeze({ops:()=>ops.map(op=>({...op,points:op.points?op.points.map(p=>p.slice()):undefined})),
  selected:()=>selectedOp(),hitTest,opBounds,coreBox,resizedBox,fontOf,kinanFont,lookFontKey,
  // The picture exactly as «حفظ» would write it (every operation applied, no selection frame).
  picture:()=>doc?picture():null})});
})(typeof window==='object'?window:globalThis);
