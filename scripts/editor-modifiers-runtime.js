'use strict';
// «محرر كنان», picture editor: the modifier keys as the owner set them for both editors (2026-12-12, shared rules in
// ui/editor-tools.js). Drawing: Shift makes a square and turns a line to 45° steps, Alt draws from the centre, a key
// pressed mid-drag applies at once. Moving: Shift keeps one axis, Ctrl snaps an edge or the middle to the picture's
// centre, Ctrl+drag moves a copy and leaves the item (one undo step). Corner handle: a picture keeps its ratio, Shift
// frees it. Arrow keys nudge 1px, Shift+arrow 10px, one undo step each. The tips name the keys, and so does the list.
// (Resizing with Shift/Alt for every kind of item: scripts/editor-resize-modifiers-runtime.js.)
// A real KINAN (electron/main.js) with a throwaway profile; real input (webContents.sendInputEvent) with the keys as
// the event's modifiers. Run: npm run check:editor-modifiers   (Linux without a screen: xvfb-run -a …)
const {app,BrowserWindow,nativeImage}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path');
require('./editor-runtime-startup.js').startEditorRuntime(app,'kinan-editor-mods-');
const SHOTS=process.env.KINAN_MODS_SHOTS||'';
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
 w.webContents.send('kinan:open-image-editor',{dataUrl,name:'mods.png'});
 await until('the editor opens',async()=>{const s=await state();return s.open&&s.width===600});
 await pause(300);


 const near1=(a,b,tol=1.2)=>Math.abs(a-b)<=tol;
 const key=(keyCode,mods=[],type)=>{for(const t of type?[type]:['keyDown','keyUp'])w.webContents.sendInputEvent({type:t,keyCode,modifiers:mods})};
 const count=async()=>(await state()).ops;
 await row('draw: Shift makes a square rectangle',async()=>{
  await clean();await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="rect"]');
  await drag(await screen(100,100),await screen(190,140),['shift']);
  const b=boxOf(await lastOp());must(near1(b.w,b.h),'not square: '+b.w.toFixed(1)+'×'+b.h.toFixed(1));must(b.w>80,'too small: '+b.w);
  return b.w.toFixed(0)+'×'+b.h.toFixed(0);
 });
 await row('draw: Alt draws an ellipse from its centre',async()=>{
  await clean();await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="ellipse"]');
  await drag(await screen(300,200),await screen(360,240),['alt']);
  const b=boxOf(await lastOp()),c=centre(b);must(near(c.x,300,2)&&near(c.y,200,2),'centre '+c.x.toFixed(1)+','+c.y.toFixed(1));must(near(b.w,120,4)&&near(b.h,80,4),'size '+b.w+'×'+b.h);
  return 'centre '+c.x.toFixed(0)+','+c.y.toFixed(0)+', '+b.w.toFixed(0)+'×'+b.h.toFixed(0);
 });
 await row('draw: Shift turns a line to 45° steps',async()=>{
  await clean();await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="line"]');
  await drag(await screen(100,300),await screen(200,250),['shift']);
  const o=await lastOp(),a=Math.atan2(o.y2-o.y,o.x2-o.x)*180/Math.PI;must(near(Math.abs(a)%45,0,.6)||near(Math.abs(a)%45,45,.6),'angle '+a.toFixed(2));
  return 'angle '+a.toFixed(1)+'°';
 });
 await row('draw: Shift pressed mid-drag applies at once (no pointer move after it)',async()=>{
  await clean();await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="rect"]');
  const a=await screen(100,100),b=await screen(200,140);
  mouse('mouseMove',a);mouse('mouseDown',a);await pause(30);
  for(let i=1;i<=8;i++){mouse('mouseMove',{x:Math.round(a.x+(b.x-a.x)*i/8),y:Math.round(a.y+(b.y-a.y)*i/8)},['leftbuttondown']);await pause(16)}
  key('Shift',['shift'],'keyDown');await pause(120);mouse('mouseUp',b,['shift']);key('Shift',[],'keyUp');await pause(160);
  const r=boxOf(await lastOp());must(near1(r.w,r.h),'the key did not apply live: '+r.w.toFixed(1)+'×'+r.h.toFixed(1));
  return r.w.toFixed(0)+'×'+r.h.toFixed(0);
 });
 await row('move: Shift keeps the move on one axis; one undo step',async()=>{
  await clean();await shape('rect',[100,100],[160,140]);const n=await count();await select(130,100);
  const before=boxOf(await lastOp());await drag(await screen(130,100),await screen(200,125),['shift']);
  const after=boxOf(await lastOp());must(near1(after.y,before.y),'moved up/down: '+before.y+' → '+after.y);must(after.x>before.x+50,'did not move across');
  await press('#captureEditorUndo');await pause(100);const back=boxOf(await lastOp());must(near1(back.x,before.x)&&near1(back.y,before.y),'one undo did not put it back');must(await count()===n,'undo took more than the move');
  return 'dx '+(after.x-before.x).toFixed(0)+', dy 0';
 });
 await row('move: Ctrl snaps the item\'s middle to the picture\'s centre',async()=>{
  await clean();await shape('rect',[100,100],[160,140]);await select(130,100);
  // Ctrl pressed once the move has started snaps (held at the press it would make a copy, the next row)
  const b0=boxOf(await lastOp()),n=await count(),a=await screen(130,100),z=await screen(130+168,100+78);
  mouse('mouseMove',a);mouse('mouseDown',a);await pause(30);mouse('mouseMove',{x:a.x+20,y:a.y+10},['leftbuttondown']);await pause(30);
  key('Control',['control'],'keyDown');for(let i=1;i<=6;i++){mouse('mouseMove',{x:Math.round(a.x+20+(z.x-a.x-20)*i/6),y:Math.round(a.y+10+(z.y-a.y-10)*i/6)},['leftbuttondown','control']);await pause(16)}
  mouse('mouseUp',z,['control']);key('Control',[],'keyUp');await pause(160);
  must(await count()===n,'a copy was made');
  const c=centre(boxOf(await lastOp()));must(near(c.x,300,.01)&&near(c.y,200,.01),'middle at '+c.x.toFixed(2)+','+c.y.toFixed(2)+' (picture centre 300,200; from '+JSON.stringify(centre(b0))+')');
  return 'middle '+c.x+','+c.y;
 });
 await row('move: Ctrl+drag leaves the item and moves a copy; one undo takes the copy back',async()=>{
  await clean();await shape('rect',[100,100],[160,140]);await select(130,100);const n=await count(),orig=boxOf(await lastOp());
  await drag(await screen(130,100),await screen(330,250),['control']);
  const all=await js('KinanEditor._qa.ops().filter(o=>o.type==="shape").map(o=>({x:Math.min(o.x,o.x2),y:Math.min(o.y,o.y2)}))');
  must(await count()===n+1,'no copy: '+n+' → '+(await count()));must(all.some(b=>near1(b.x,orig.x)&&near1(b.y,orig.y)),'the item moved: '+JSON.stringify(all));
  await press('#captureEditorUndo');await pause(100);must(await count()===n,'one undo did not take the copy: '+(await count()));
  return 'copy made, original at '+orig.x+','+orig.y;
 });
 await row('arrow keys: 1px, Shift+arrow 10px, each one undo step',async()=>{
  await clean();await shape('rect',[100,100],[160,140]);await select(130,100);const b0=boxOf(await lastOp());
  w.webContents.focus();key('Right');await pause(60);key('Down',['shift']);await pause(100);
  const b1=boxOf(await lastOp());must(near1(b1.x-b0.x,1,.01)&&near1(b1.y-b0.y,10,.01),'nudged by '+(b1.x-b0.x)+','+(b1.y-b0.y));
  await press('#captureEditorUndo');await pause(80);const b2=boxOf(await lastOp());must(near1(b2.y,b0.y,.01)&&near1(b2.x-b0.x,1,.01),'one undo should take back the 10px only');
  return '+1,+10; undo → +1,0';
 });
 await row('corner handle: a picture keeps its ratio, Shift frees it',async()=>{
  await clean();
  const small=nativeImage.createFromBitmap(Buffer.alloc(80*40*4,200),{width:80,height:40}).toDataURL();
  await js(`(async()=>{const b=await (await fetch(${JSON.stringify(small)})).blob();const dt=new DataTransfer();dt.items.add(new File([b],'p.png',{type:'image/png'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return 1})()`);
  await until('the picture is placed',async()=>{const o=await lastOp();return o&&o.type==='image'});await pause(150);
  const b0=boxOf(await lastOp());await dragHandle(40,0,[]);const b1=boxOf(await lastOp());must(near(b1.w/b1.h,b0.w/b0.h,.03),'no key changed the ratio: '+(b1.w/b1.h).toFixed(3));
  await dragHandle(40,0,['shift']);const b2=boxOf(await lastOp());must(Math.abs(b2.w/b2.h-b1.w/b1.h)>.1,'Shift did not free the ratio: '+(b2.w/b2.h).toFixed(3));
  return 'ratio '+(b0.w/b0.h).toFixed(2)+' kept, then '+(b2.w/b2.h).toFixed(2)+' with Shift';
 });
 await row('the tips name the keys (the shortcuts list: editor-modifiers-qa)',async()=>{
  const tips=await js('["#captureEditorShapes","#captureEditorSelect","#captureEditorArrow"].map(s=>document.querySelector(s)?.dataset.kTip||"")');
  const want=await js('window.KINAN_I18N.t(document.documentElement.lang==="en"?"en":"ar","editorModTip")');
  must(tips.every(x=>x.includes(want)),'tips: '+JSON.stringify(tips));
  return tips.length+' tips: «'+want+'»';
 });
}catch(error){console.error('check stopped:',error&&error.stack||error);code=1}
 const width=Math.max(...rows.map(r=>r.name.length),10);
 console.log('\nKINAN editor (picture) — modifier keys');
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name.padEnd(width)+'  '+r.note);
 const failed=rows.filter(r=>!r.ok).length;
 console.log(`\n${rows.length-failed} pass, ${failed} fail`);
 app.exit(failed||code?1:0);
})();
