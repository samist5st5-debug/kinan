'use strict';
// «محرر كنان», picture editor: resizing an item from a corner handle with the keys held (owner 2026-12-12, batch B
// item 7: «a circle becomes an ellipse»), with the keys as the owner set them for both editors on 2026-12-12
// (ui/editor-tools.js): Shift keeps a shape's ratio, Alt resizes around the centre (the centre stays where it was),
// both together do both; no key is the free resize (opposite corner fixed); a picture keeps its ratio unless Shift is
// held. The other keys (drawing, moving, snapping, copies, nudges) are in scripts/editor-modifiers-runtime.js. Every kind of item: a shape (circle, rectangle), a line and an arrow, a pen
// stroke, text and a pasted picture. Undo puts the item back exactly.
// A real KINAN (electron/main.js) with a throwaway profile; the mouse is real input (webContents.sendInputEvent) with
// the keys as the event's modifiers, the way Windows sends them. Plain Electron, the same on Windows.
// Run: electron scripts/editor-resize-modifiers-runtime.js   (Linux without a screen: xvfb-run -a …)
const {app,BrowserWindow,nativeImage}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path');
require('./editor-runtime-startup.js').startEditorRuntime(app,'kinan-editor-resize-');
const SHOTS=process.env.KINAN_RESIZE_SHOTS||'';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w;
const js=code=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(60)}throw Error('timeout: '+label+(last?' ('+last.message+')':''))}
const rows=[];
const must=(cond,msg)=>{if(!cond)throw Error(msg)};
async function row(name,fn){
 try{const note=await fn();rows.push({name,ok:true,note:note||''})}
 catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,260)})}
 if(SHOTS){try{fs.mkdirSync(SHOTS,{recursive:true});const img=await w.webContents.capturePage();fs.writeFileSync(path.join(SHOTS,'resize-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png'),img.toPNG())}catch{}}
}
function sample(width=600,height=400){
 const b=Buffer.alloc(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,v=((x>>5)+(y>>5))%2?235:215;b[i]=v;b[i+1]=v;b[i+2]=v;b[i+3]=255}
 return nativeImage.createFromBitmap(b,{width,height});
}
const PROBE=`(()=>{const c=document.querySelector('#captureEditorCanvas').getBoundingClientRect();const s=KinanEditor.state();return {x:c.left,y:c.top,k:c.width/s.width}})()`;
// picture pixels → window pixels
async function screen(px,py){const r=await js(PROBE);return {x:Math.round(r.x+px*r.k),y:Math.round(r.y+py*r.k)}}
function mouse(type,p,mods=[]){w.webContents.sendInputEvent({type,x:p.x,y:p.y,button:'left',clickCount:1,modifiers:mods})}
async function drag(a,b,mods=[],steps=10){
 mouse('mouseMove',a,mods);mouse('mouseDown',a,mods);await pause(30);
 for(let i=1;i<=steps;i++){mouse('mouseMove',{x:Math.round(a.x+(b.x-a.x)*i/steps),y:Math.round(a.y+(b.y-a.y)*i/steps)},['leftbuttondown',...mods]);await pause(16)}
 mouse('mouseUp',b,mods);await pause(160);
}
async function press(selector){
 const r=await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||el.hidden||el.closest('[hidden]'))return null;const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`);
 must(r,'no button on screen: '+selector);
 const p={x:Math.round(r.x),y:Math.round(r.y)};mouse('mouseMove',p);mouse('mouseDown',p);await pause(30);mouse('mouseUp',p);await pause(120);
}
const state=()=>js('KinanEditor.state()');
async function tool(name){if((await state()).tool!==name)await press(`[data-editor-tool="${name}"]`);must((await state()).tool===name,'tool '+name+' did not arm')}
const lastOp=()=>js('(()=>{const o=KinanEditor._qa.ops();const x=o[o.length-1];if(x)delete x.img;return x})()');
// The item's own box (no grab margin) and its bottom-right handle, read from the editor's selection frame.
const BOX=`(()=>{const op=KinanEditor._qa.selected();if(!op)return null;const b=KinanEditor._qa.opBounds(op);const c=KinanEditor._qa.coreBox?KinanEditor._qa.coreBox(op):null;return {b,c}})()`;
async function select(px,py){await tool('select');const p=await screen(px,py);mouse('mouseMove',p);mouse('mouseDown',p);await pause(30);mouse('mouseUp',p);await pause(140);must((await state()).selected,'the item was not selected at '+px+','+py)}
// The item's box the way the test measures it, from the op itself (independent of the editor's helpers).
function boxOf(op){
 if(op.type==='pen'){const xs=op.points.map(p=>p[0]),ys=op.points.map(p=>p[1]);return {x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)}}
 if(op.type==='text')return {cx:op.x,cy:op.y,size:op.size};
 return {x:Math.min(op.x,op.x2),y:Math.min(op.y,op.y2),w:Math.abs(op.x2-op.x),h:Math.abs(op.y2-op.y)};
}
const centre=b=>({x:b.x+b.w/2,y:b.y+b.h/2});
const near=(a,b,tol=1.5)=>Math.abs(a-b)<=tol;
// Drag the selected item's bottom-right handle by (dx,dy) window pixels with the given keys.
async function dragHandle(dx,dy,mods){
 const r=await js(BOX);must(r&&r.b,'no selection frame');
 const from=await screen(r.b.x+r.b.w,r.b.y+r.b.h);
 await drag(from,{x:from.x+dx,y:from.y+dy},mods);
}
async function undoBack(before){
 await press('#captureEditorUndo');await pause(120);
 const now=await lastOp();must(JSON.stringify(now)===JSON.stringify(before),'undo did not put the item back: '+JSON.stringify(now).slice(0,160));
}
async function clean(){
 // start every row from the bare picture
 for(let i=0;i<40&&(await state()).ops>0;i++){await js('document.querySelector("#captureEditorUndo").click()');await pause(30)}
}
async function shape(kind,from,to){
 await press('#captureEditorShapes');await pause(80);await press(`[data-editor-shape="${kind}"]`);
 await drag(await screen(...from),await screen(...to));
}

(async()=>{let code=0;try{
 await app.whenReady();
 for(let n=0;n<300&&!w;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(!w)await pause(50)}
 if(!w)throw Error('the shell window did not appear');
 w.setBounds({x:0,y:0,width:1360,height:900});
 await until('the shell and the editor',()=>js('typeof KinanEditor!=="undefined"&&typeof api==="object"'),20000);
 await pause(800);
 const dataUrl=sample().toDataURL();
 w.webContents.send('kinan:open-image-editor',{dataUrl,name:'resize.png'});
 await until('the editor opens',async()=>{const s=await state();return s.open&&s.width===600});
 await pause(300);

 // A circle 100×100 centred at (300,200).
 const circle=async()=>{await clean();await shape('ellipse',[250,150],[350,250]);await select(300,250)};
 await row('circle + Shift+Alt: stays a circle, grows around its centre',async()=>{
  await circle();const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(40,12,['shift','alt']);
  const b1=boxOf(await lastOp()),c1=centre(b1);
  must(b1.w>b0.w+20,'did not grow: '+b0.w+' → '+b1.w);
  must(near(b1.w,b1.h),'not a circle any more: '+b1.w.toFixed(1)+'×'+b1.h.toFixed(1));
  must(near(c1.x,c0.x)&&near(c1.y,c0.y),'the centre moved: '+c0.x.toFixed(1)+','+c0.y.toFixed(1)+' → '+c1.x.toFixed(1)+','+c1.y.toFixed(1));
  await undoBack(before);
  return b0.w+'×'+b0.h+' → '+b1.w.toFixed(1)+'×'+b1.h.toFixed(1)+', centre held, undo restores';
 });
 await row('circle + Shift+Alt: shrinks evenly around its centre',async()=>{
  await circle();const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(-30,-8,['shift','alt']);
  const b1=boxOf(await lastOp()),c1=centre(b1);
  must(b1.w<b0.w-20,'did not shrink: '+b0.w+' → '+b1.w);
  must(near(b1.w,b1.h)&&near(c1.x,c0.x)&&near(c1.y,c0.y),'got '+JSON.stringify(b1));
  return b0.w+' → '+b1.w.toFixed(1);
 });
 await row('circle + Shift: stays a circle, opposite corner fixed',async()=>{
  await circle();const b0=boxOf(await lastOp());
  await dragHandle(40,10,['shift']);
  const b1=boxOf(await lastOp());
  must(near(b1.w,b1.h),'not a circle any more: '+b1.w.toFixed(1)+'×'+b1.h.toFixed(1));
  must(near(b1.x,b0.x)&&near(b1.y,b0.y),'the opposite corner moved: '+b0.x+','+b0.y+' → '+b1.x.toFixed(1)+','+b1.y.toFixed(1));
  must(b1.w>b0.w+20,'did not grow');
  return b0.w+' → '+b1.w.toFixed(1)+' even, corner held';
 });
 await row('circle, no key: free resize, opposite corner fixed',async()=>{
  await circle();const b0=boxOf(await lastOp());
  await dragHandle(40,0,[]);
  const b1=boxOf(await lastOp());
  must(near(b1.x,b0.x)&&near(b1.y,b0.y),'the opposite corner moved');
  must(b1.w>b0.w+20&&near(b1.h,b0.h,3),'free resize changed '+JSON.stringify(b1));
  return 'w '+b0.w+' → '+b1.w.toFixed(1)+', h '+b1.h.toFixed(1);
 });
 await row('rectangle + Shift+Alt: proportional around centre',async()=>{
  await clean();await shape('rect',[200,160],[360,240]);await select(200,200);
  const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(30,30,['shift','alt']);
  const b1=boxOf(await lastOp()),c1=centre(b1);
  must(near(b1.w/b1.h,b0.w/b0.h,.03),'ratio '+(b0.w/b0.h).toFixed(3)+' → '+(b1.w/b1.h).toFixed(3));
  must(near(c1.x,c0.x)&&near(c1.y,c0.y),'centre moved');must(b1.w>b0.w+20,'did not grow');
  await undoBack(before);
  return b0.w+'×'+b0.h+' → '+b1.w.toFixed(1)+'×'+b1.h.toFixed(1);
 });
 await row('line + Shift+Alt: longer, same direction, same middle',async()=>{
  await clean();await shape('line',[220,180],[340,240]);await select(280,210);
  const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(30,30,['shift','alt']);
  const op=await lastOp(),b1=boxOf(op),c1=centre(b1);
  must(b1.w>b0.w+20,'line not resized (handle did nothing): '+b0.w+' → '+b1.w);
  must(near(c1.x,c0.x)&&near(c1.y,c0.y),'middle moved');
  must(near((op.y2-op.y)/(op.x2-op.x),(before.y2-before.y)/(before.x2-before.x),.02),'direction changed');
  await undoBack(before);
  return 'length ×'+(b1.w/b0.w).toFixed(2);
 });
 await row('arrow + Shift+Alt: proportional around centre',async()=>{
  await clean();await tool('arrow');await drag(await screen(220,200),await screen(360,260));await select(290,230);
  const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(30,20,['shift','alt']);
  const b1=boxOf(await lastOp()),c1=centre(b1);
  must(b1.w>b0.w+15,'arrow not resized: '+b0.w+' → '+b1.w);
  must(near(c1.x,c0.x)&&near(c1.y,c0.y)&&near(b1.w/b1.h,b0.w/b0.h,.03),'got '+JSON.stringify(b1));
  await undoBack(before);
  return 'arrow ×'+(b1.w/b0.w).toFixed(2);
 });
 await row('pen stroke + Shift+Alt: scaled evenly around centre',async()=>{
  await clean();await tool('pen');
  const pts=[[220,180],[260,230],[300,190],[340,250]];
  const a=await screen(...pts[0]);mouse('mouseMove',a);mouse('mouseDown',a);await pause(20);
  for(const q of pts.slice(1)){const s=await screen(...q);mouse('mouseMove',s,['leftbuttondown']);await pause(20)}
  mouse('mouseUp',await screen(...pts[3]));await pause(160);
  await select(260,230);
  const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(30,10,['shift','alt']);
  const b1=boxOf(await lastOp()),c1=centre(b1);
  must(b1.w>b0.w+15,'drawing not resized: '+b0.w.toFixed(1)+' → '+b1.w.toFixed(1));
  must(near(c1.x,c0.x)&&near(c1.y,c0.y)&&near(b1.w/b1.h,b0.w/b0.h,.03),'got '+JSON.stringify(b1)+' from '+JSON.stringify(b0));
  await undoBack(before);
  return 'stroke ×'+(b1.w/b0.w).toFixed(2);
 });
 await row('text + Shift+Alt: larger letters, same centre',async()=>{
  await clean();await tool('text');const p=await screen(300,200);mouse('mouseMove',p);mouse('mouseDown',p);await pause(30);mouse('mouseUp',p);await pause(150);
  await until('the text field',()=>js('!!document.querySelector("#captureEditorType")'));
  w.webContents.focus();await w.webContents.insertText('كنان');await pause(80);
  w.webContents.sendInputEvent({type:'keyDown',keyCode:'Return'});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Return'});await pause(200);
  const before=await lastOp();must(before&&before.type==='text','no text item');
  await tool('select');
  const r0=await js(BOX);
  // select it by clicking its middle
  const mid=await screen(r0?.b?r0.b.x+r0.b.w/2:300,r0?.b?r0.b.y+r0.b.h/2:200);
  if(!(await state()).selected){mouse('mouseMove',mid);mouse('mouseDown',mid);await pause(30);mouse('mouseUp',mid);await pause(140)}
  const sel=await js(BOX);must(sel&&sel.b,'text not selected');
  const c0={x:sel.b.x+sel.b.w/2,y:sel.b.y+sel.b.h/2};
  await dragHandle(30,20,['shift','alt']);
  const after=await lastOp(),sel1=await js(BOX),c1={x:sel1.b.x+sel1.b.w/2,y:sel1.b.y+sel1.b.h/2};
  must(after.size>before.size*1.2,'letters not larger: '+before.size.toFixed(1)+' → '+after.size.toFixed(1));
  must(near(c1.x,c0.x,2.5)&&near(c1.y,c0.y,2.5),'centre moved: '+JSON.stringify(c0)+' → '+JSON.stringify(c1));
  await undoBack(before);
  return 'size '+before.size.toFixed(1)+' → '+after.size.toFixed(1);
 });
 await row('pasted picture + Alt: proportional around centre',async()=>{
  await clean();
  const small=nativeImage.createFromBitmap(Buffer.alloc(80*40*4,200),{width:80,height:40}).toDataURL();
  await js(`(async()=>{const b=await (await fetch(${JSON.stringify(small)})).blob();const dt=new DataTransfer();dt.items.add(new File([b],'p.png',{type:'image/png'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))})()`);
  await until('the picture is placed',async()=>{const o=await lastOp();return o&&o.type==='image'});await pause(150);
  must((await state()).selected,'the placed picture is not selected');
  const before=await lastOp(),b0=boxOf(before),c0=centre(b0);
  await dragHandle(30,30,['alt']);
  const b1=boxOf(await lastOp()),c1=centre(b1);
  must(b1.w>b0.w+15,'not resized');must(near(c1.x,c0.x)&&near(c1.y,c0.y),'centre moved: '+JSON.stringify(c0)+' → '+JSON.stringify(c1));
  must(near(b1.w/b1.h,b0.w/b0.h,.03),'ratio changed');
  await undoBack(before);
  return b0.w.toFixed(0)+'×'+b0.h.toFixed(0)+' → '+b1.w.toFixed(0)+'×'+b1.h.toFixed(0);
 });
}catch(error){console.error('check stopped:',error&&error.stack||error);code=1}
 const width=Math.max(...rows.map(r=>r.name.length),10);
 console.log('\nKINAN editor (picture) — resize with Shift / Alt');
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name.padEnd(width)+'  '+r.note);
 const failed=rows.filter(r=>!r.ok).length;
 console.log(`\n${rows.length-failed} pass, ${failed} fail`);
 app.exit(failed||code?1:0);
})();
