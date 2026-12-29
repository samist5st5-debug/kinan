'use strict';
// «محرر كنان» picture tools, one by one, in a real KINAN (owner 2026-12-12: «some image-editing tools don't work»).
// KINAN itself starts (electron/main.js) with a throwaway profile; a real PNG (a capture in the screenshots folder) and
// a real JPG (a photo elsewhere on the computer, opened the way the editor's «picture» mode and the media panel open
// one) are loaded, and every tool is used with real mouse and key input (webContents.sendInputEvent). Each row checks
// the result, not the click: the picture's pixels changed where the tool was used, the file written is a real picture
// with those changes, undo puts the pixels back. The table is printed (PASS/FAIL per tool) and the check fails when any
// row fails. KINAN_AUDIT_SHOTS=<folder> writes a screenshot per tool; KINAN_AUDIT_LIST=1 prints the table only and
// never fails (the «before» audit).
// Run: electron scripts/kinan-editor-audit-runtime.js   (Linux without a screen: xvfb-run -a …)
const {app,BrowserWindow,nativeImage}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-editor-audit-'));
const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads'),photos=path.join(temp,'photos');
for(const d of [profile,downloads,photos])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
const LANG=process.env.KPDF_LANG==='en'?'en':'ar';
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:LANG,startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const SHOTS=process.env.KINAN_AUDIT_SHOTS||'';
const LIST_ONLY=process.env.KINAN_AUDIT_LIST==='1';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let w;
const js=code=>w.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(60)}throw Error('timeout: '+label+(last?' ('+last.message+')':''))}
const rows=[];
async function row(name,fn){
 try{const note=await fn();rows.push({name,ok:true,note:note||''})}
 catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,220)})}
 try{await js('KinanEditor.state().open&&document.activeElement?.id==="captureEditorType"?(document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})),1):0')}catch{}
 if(SHOTS){try{fs.mkdirSync(SHOTS,{recursive:true});const img=await w.webContents.capturePage();fs.writeFileSync(path.join(SHOTS,'editor-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png'),img.toPNG())}catch{}}
}
const must=(cond,msg)=>{if(!cond)throw Error(msg)};
// A picture with a plain white frame around four coloured quarters: tools land on known colours, and «remove
// background» has a solid edge to take away.
function sample(width=480,height=320){
 const b=Buffer.alloc(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4,edge=x<24||y<24||x>=width-24||y>=height-24;
  const q=(x<width/2?0:1)+(y<height/2?0:2),c=edge?[255,255,255]:[[40,110,220],[230,190,60],[60,170,90],[200,70,120]][q];
  // BGRA for createFromBitmap
  b[i]=c[2];b[i+1]=c[1];b[i+2]=c[0];b[i+3]=255;
 }
 return nativeImage.createFromBitmap(b,{width,height});
}
// ---- input on the picture: a point given as a fraction of the picture
async function canvasRect(){return js('(()=>{const r=document.querySelector("#captureEditorCanvas").getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()')}
async function at(fx,fy){const r=await canvasRect();return {x:Math.round(r.x+r.w*fx),y:Math.round(r.y+r.h*fy)}}
function mouse(type,p,extra={}){w.webContents.sendInputEvent({type,x:p.x,y:p.y,button:'left',clickCount:1,...extra})}
async function clickAt(p){mouse('mouseMove',p);mouse('mouseDown',p);await pause(30);mouse('mouseUp',p);await pause(120)}
async function drag(a,b,steps=8){
 mouse('mouseMove',a);mouse('mouseDown',a);await pause(30);
 for(let i=1;i<=steps;i++){mouse('mouseMove',{x:Math.round(a.x+(b.x-a.x)*i/steps),y:Math.round(a.y+(b.y-a.y)*i/steps)},{modifiers:['leftbuttondown']});await pause(18)}
 mouse('mouseUp',b);await pause(160);
}
function key(keyCode,modifiers=[]){w.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});w.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers})}
async function press(selector){
 const r=await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||el.hidden||el.closest('[hidden]'))return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`);
 must(r,'no button on screen: '+selector);
 await clickAt({x:Math.round(r.x),y:Math.round(r.y)});
}
// The picture as the editor would write it (every operation applied), as RGBA, and how much of it differs.
// (The «before» audit of 2026-12-12 ran on an editor without _qa.picture and read the canvas on screen, which also
// holds the selection frame: its select+move failure was that frame, not the move.)
const SNAP=`(()=>{const c=KinanEditor._qa.picture?KinanEditor._qa.picture():document.querySelector('#captureEditorCanvas');const g=c.getContext('2d');return {w:c.width,h:c.height,d:Array.from(g.getImageData(0,0,c.width,c.height).data)}})()`;
async function snap(){return js(SNAP)}
function diff(a,b){if(a.w!==b.w||a.h!==b.h)return Infinity;let n=0;for(let i=0;i<a.d.length;i+=4)if(Math.abs(a.d[i]-b.d[i])+Math.abs(a.d[i+1]-b.d[i+1])+Math.abs(a.d[i+2]-b.d[i+2])+Math.abs(a.d[i+3]-b.d[i+3])>24)n++;return n}
const state=()=>js('KinanEditor.state()');
async function tool(name){
 const has=await js(`!!document.querySelector('[data-editor-tool="${name}"]')`);must(has,'no «'+name+'» tool in the editor');
 const pressed=await js(`document.querySelector('[data-editor-tool="${name}"]').getAttribute('aria-pressed')`);
 if(pressed!=='true')await press(`[data-editor-tool="${name}"]`);
 must((await state()).tool===name,'the «'+name+'» tool did not arm');
}
async function openPicture(payload){
 await js('KinanEditor.state().open?KinanEditor.close():0');
 w.webContents.send('kinan:open-image-editor',payload);
 await until('the editor opens on '+payload.name,async()=>{const s=await state();return s.open&&s.width>0});
 await pause(250);
}
async function withUndoCheck(label,before){
 // undo returns to the picture before the tool, redo brings the change back
 const after=await snap();
 await press('#captureEditorUndo');await pause(120);
 const back=await snap();must(diff(back,before)===0,label+': undo did not restore the picture ('+diff(back,before)+' px differ)');
 await press('#captureEditorRedo');await pause(120);
 const again=await snap();must(diff(again,after)===0,label+': redo did not bring it back');
}
async function drawTool(name,from,to,minChanged=40){
 await tool(name);const before=await snap();
 await drag(await at(...from),await at(...to));
 const after=await snap(),n=diff(after,before);must(n>=minChanged,'«'+name+'» changed only '+n+' px');
 await withUndoCheck(name,before);
 return n+' px changed';
}
(async()=>{let code=0;try{
 await app.whenReady();
 for(let n=0;n<300&&!w;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(!w)await pause(50)}
 if(!w)throw Error('the shell window did not appear');
 w.setBounds({x:0,y:0,width:1360,height:900});
 await until('the shell and the editor',()=>js('typeof KinanEditor!=="undefined"&&typeof api==="object"'),20000);
 await pause(800);
 const shots=path.join(downloads,'KINAN Screenshots');fs.mkdirSync(shots,{recursive:true});
 const capture='KINAN-audit.png';fs.writeFileSync(path.join(shots,capture),sample().toPNG());
 const photo=path.join(photos,'صورة الرحلة.jpg');fs.writeFileSync(photo,sample(400,300).toJPEG(92));
 const pngLoad=await js('api.captureEditLoad('+JSON.stringify(capture)+')');
 must(pngLoad?.ok,'capture-edit-load');
 // A photo elsewhere on the computer reaches the editor the way main hands it any file (editor-files.js): its bytes,
 // its name and a token for the file itself, never its path.
 const EDITOR_FILES=require('../electron/editor-files.js');
 const photoPayload=async()=>{const r=await EDITOR_FILES.readPicture(photo);must(r.ok,'read the photo: '+r.error);return r};

 await row('open PNG (a capture)',async()=>{await openPicture({dataUrl:pngLoad.dataUrl,name:pngLoad.name});const s=await state();must(s.width===480&&s.height===320,'size '+s.width+'x'+s.height);return '480x320'});
 await snap();
 await row('pen',()=>drawTool('pen',[.3,.3],[.6,.45]));
 await row('arrow',()=>drawTool('arrow',[.3,.6],[.7,.6]));
 for(const s of ['rect','ellipse','line','arrow','triangle','diamond','hexagon','star','callout'])await row('shape: '+s,async()=>{
  await press('#captureEditorShapes');await pause(80);await press(`[data-editor-shape="${s}"]`);
  must((await state()).shape===s,'shape not chosen');
  const before=await snap();await drag(await at(.35,.3),await at(.65,.6));
  const n=diff(await snap(),before);must(n>=40,'drew '+n+' px');await withUndoCheck(s,before);return n+' px';
 });
 await row('text (Arabic, typed)',async()=>{
  await tool('text');const before=await snap();await clickAt(await at(.5,.5));
  await until('a field to type in',()=>js('!!document.querySelector("#captureEditorType")'));
  w.webContents.focus();await w.webContents.insertText('مرحبا كنان 2026');await pause(80);key('Return');await pause(200);
  const n=diff(await snap(),before);must(n>=40,'text drew '+n+' px');await withUndoCheck('text',before);return n+' px';
 });
 await row('text: font and size lists',async()=>{
  await tool('text');const ok=await js('(()=>{const f=document.querySelector("#captureEditorFontWrap");return !!f&&!f.hasAttribute("data-off")})()');must(ok,'the font list is hidden with the text tool');
  return 'shown with the text tool';
 });
 await row('pixelate',()=>drawTool('pixelate',[.3,.3],[.7,.7],400));
 await row('crop',async()=>{
  await tool('crop');const before=await snap();await drag(await at(.25,.25),await at(.75,.75));
  const s=await snap();must(s.w<480&&s.h<320,'picture still '+s.w+'x'+s.h);
  await withUndoCheck('crop',before);await press('#captureEditorUndo');return 'to '+s.w+'x'+s.h;
 });
 // select, move, colour, width, order, delete: on a rectangle
 await row('select + move',async()=>{
  await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="rect"]');
  await drag(await at(.3,.3),await at(.45,.45));
  await tool('select');await clickAt(await at(.3,.375));
  must((await state()).selected,'click on the rectangle\'s edge did not select it');
  const before=await snap();await drag(await at(.3,.375),await at(.5,.6));
  const n=diff(await snap(),before);must(n>=40,'moved '+n+' px');
  await press('#captureEditorUndo');await pause(100);must(diff(await snap(),before)===0,'undo did not move it back');
  return 'moved, undo moves it back';
 });
 await row('colour on the selection',async()=>{
  await tool('select');await clickAt(await at(.3,.375));must((await state()).selected,'not selected');
  const before=await snap();await press('[data-editor-color="#2563eb"]');
  const n=diff(await snap(),before);must(n>=20,'recoloured '+n+' px');
  await press('#captureEditorUndo');await pause(100);must(diff(await snap(),before)===0,'undo did not bring the colour back ('+diff(await snap(),before)+' px)');
  return n+' px, undo restores';
 });
 await row('thickness on the selection',async()=>{
  await tool('select');await clickAt(await at(.3,.375));must((await state()).selected,'not selected');
  const before=await snap();await press('[data-editor-width="thick"]');
  const n=diff(await snap(),before);must(n>=20,'thicker by '+n+' px');
  await press('#captureEditorUndo');await pause(100);must(diff(await snap(),before)===0,'undo did not bring the thickness back');
  return n+' px, undo restores';
 });
 await row('delete + undo',async()=>{
  await tool('select');await clickAt(await at(.3,.375));must((await state()).selected,'not selected');
  const opsBefore=(await state()).ops,before=await snap();
  await press('#captureEditorDelete');must((await state()).ops===opsBefore-1,'not deleted');
  await press('#captureEditorUndo');await pause(100);
  const s=await state(),n=diff(await snap(),before);must(s.ops===opsBefore&&n===0,'undo after delete: '+s.ops+'/'+opsBefore+' operations, '+n+' px differ');
  return 'undo brings the deleted item back';
 });
 await row('bring forward / send backward + undo',async()=>{
  await tool('select');await clickAt(await at(.3,.375));must((await state()).selected,'not selected');
  const order=()=>js('KinanEditor._qa.ops().map(o=>o.id).join()');const before=await order();
  await press('#captureEditorSendBackward');const moved=await order();must(moved!==before,'the order did not change');
  await press('#captureEditorUndo');await pause(100);must(await order()===before,'undo did not put it back in its place');
  return 'undo restores the stack';
 });
 await row('eraser stroke over two items, one undo',async()=>{
  await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="rect"]');await drag(await at(.6,.15),await at(.7,.25));
  await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="rect"]');await drag(await at(.75,.15),await at(.85,.25));
  const ops=(await state()).ops,before=await snap();
  await tool('eraser');await drag(await at(.6,.2),await at(.85,.2),14);
  must((await state()).ops===ops-2,'erased '+(ops-(await state()).ops)+' of 2');
  await press('#captureEditorUndo');await pause(100);must((await state()).ops===ops&&diff(await snap(),before)===0,'one undo did not bring both back');
  return 'both erased, one undo brings both back';
 });
 await row('Ctrl+Z / Ctrl+Y',async()=>{
  const s0=(await state()).ops;w.webContents.focus();key('z',['control']);await pause(120);const s1=(await state()).ops;key('y',['control']);await pause(120);const s2=(await state()).ops;
  must(s1===s0-1&&s2===s0,'ops '+s0+'→'+s1+'→'+s2);return s0+'→'+s1+'→'+s2;
 });
 await row('custom colour chooser',async()=>{
  await press('#captureEditorCustomColor');await until('the colour chooser',()=>js('!!document.querySelector(".kpdf-colour,.kpdf-color,[class*=colour-pop],[class*=color-pop],.kcp")||[...document.querySelectorAll("[role=dialog]")].some(d=>!d.hidden&&d.id!=="captureEditor"&&d.offsetParent)'),3000);
  key('Escape');await pause(200);
  const after=await js('({chooser:!!document.querySelector("body>.kpdf-color"),open:KinanEditor.state().open,confirm:typeof confirmOpen==="function"&&confirmOpen()})');
  must(!after.chooser,'Escape did not close the colour chooser');must(after.open&&!after.confirm,'Escape in the colour chooser asked to leave the editor');
  return 'opens; Escape closes it alone';
 });
 for(const name of ['rotate','flip','resize','blur','highlight','eraser','filters','zoom'])await row(name,async()=>{
  const found=await js(`!!document.querySelector('[data-editor-tool="${name}"],[data-editor-action^="${name}"],#captureEditor${name[0].toUpperCase()+name.slice(1)}')`);
  must(found,'no «'+name+'» in the picture editor');
  if(name==='rotate'){const b=await state();await press('[data-editor-action="rotate-right"]');const a=await state();must(a.width===b.height&&a.height===b.width,'size after a quarter turn '+a.width+'x'+a.height);await press('#captureEditorUndo');return b.width+'x'+b.height+' → '+a.width+'x'+a.height}
  if(name==='flip'){const before=await snap();await press('[data-editor-action="flip-h"]');const n=diff(await snap(),before);must(n>1000,'flipped '+n+' px');await press('#captureEditorUndo');must(diff(await snap(),before)===0,'undo');return n+' px'}
  if(name==='resize'){await press('[data-editor-action="resize"]');await until('the size fields',()=>js('!!document.querySelector("#captureEditorResizeW")'));
   await js('(()=>{const f=document.querySelector("#captureEditorResizeW");f.value="240";f.dispatchEvent(new Event("input",{bubbles:true}))})()');
   await press('#captureEditorResizeApply');const s=await state();must(s.width===240&&s.height===160,'resized to '+s.width+'x'+s.height);await press('#captureEditorUndo');return '480x320 → 240x160 (ratio kept)'}
  if(name==='blur')return drawTool('blur',[.3,.3],[.7,.7],400);
  if(name==='highlight')return drawTool('highlight',[.3,.4],[.7,.5],400);
  if(name==='eraser'){
   await press('#captureEditorShapes');await pause(80);await press('[data-editor-shape="rect"]');await drag(await at(.6,.2),await at(.8,.35));
   const ops=(await state()).ops;await tool('eraser');await clickAt(await at(.6,.275));must((await state()).ops===ops-1,'the eraser did not remove the rectangle');await press('#captureEditorUndo');must((await state()).ops===ops,'undo');return 'removes the item under it'}
  if(name==='filters'){const before=await snap();await press('[data-editor-action="filter-gray"]');const s=await snap();const n=diff(s,before);must(n>1000,'grey changed '+n+' px');
   // The picture's own colours turn grey (a point inside each coloured quarter, away from the drawings); the drawings
   // on it keep their colours (the filter is the picture's look, not a paint over everything).
   const px=(img,fx,fy)=>{const i=(Math.floor(img.h*fy)*img.w+Math.floor(img.w*fx))*4;return img.d.slice(i,i+3)};
   for(const [fx,fy] of [[.1,.1],[.92,.1],[.1,.9],[.92,.9]]){const [r,g,b]=px(s,fx,fy),[r0,g0,b0]=px(before,fx,fy);
    must(Math.max(r0,g0,b0)-Math.min(r0,g0,b0)>40,'the test point was not in colour');must(Math.max(r,g,b)-Math.min(r,g,b)<=6,'still in colour at '+fx+','+fy+': '+[r,g,b])}
   await press('#captureEditorUndo');must(diff(await snap(),before)===0,'undo');return 'grey, undo restores'}
  if(name==='zoom'){const z0=await js('document.querySelector("#captureEditorCanvas").getBoundingClientRect().width');await press('[data-editor-action="zoom-in"]');await pause(120);const z1=await js('document.querySelector("#captureEditorCanvas").getBoundingClientRect().width');must(z1>z0*1.1,'zoom in '+z0+'→'+z1);await press('[data-editor-action="zoom-fit"]');return Math.round(z0)+' → '+Math.round(z1)+' px'}
 });
 await row('background removal',async()=>{
  // the solid-colour method, the only one since the AI method was removed (owner 2026-12-14): no method chooser
  must(!(await js('!!document.querySelector("#captureEditorBgMethod")')),'the method chooser is still there');
  const before=await snap();await press('#captureEditorBgRemove');await pause(150);const s=await snap();
  let clear=0;for(let i=3;i<s.d.length;i+=4)if(s.d[i]<10)clear++;must(clear>1000,'only '+clear+' clear px');
  await press('#captureEditorUndo');must(diff(await snap(),before)===0,'undo');return clear+' px made clear';
 });
 // ---- tools added 2026-12-12 (owner: «add every useful tool»)
 const px=(img,fx,fy)=>{const i=(Math.floor(img.h*fy)*img.w+Math.floor(img.w*fx))*4;return img.d.slice(i,i+4)};
 const lum=c=>0.299*c[0]+0.587*c[1]+0.114*c[2];
 await row('numbered steps (place, renumber on delete, undo)',async()=>{
  await press('[data-editor-color="#e5484d"]');await tool('step');const before=await snap(),ops0=(await state()).ops;
  await clickAt(await at(.2,.3));await clickAt(await at(.4,.3));
  must((await state()).ops===ops0+2,'placed '+((await state()).ops-ops0)+' of 2');
  const s=await snap(),n=diff(s,before);must(n>=200,'the discs drew '+n+' px');
  const c=px(s,.2,.27);must(c[0]>180&&c[1]<120,'the first disc is not in the chosen colour: '+c.slice(0,3));
  // Deleting step 1 renumbers step 2 to 1: the second disc's pixels change.
  const second=await snap();await tool('select');await clickAt(await at(.2,.3));must((await state()).selected,'the first step did not select');
  await press('#captureEditorDelete');const after=await snap();
  const box=img=>{const r=[];for(let y=Math.floor(img.h*.24);y<img.h*.36;y++)for(let x=Math.floor(img.w*.36);x<img.w*.44;x++){const i=(y*img.w+x)*4;r.push(img.d[i],img.d[i+1],img.d[i+2])}return r};
  const a=box(second),b=box(after);let changed=0;for(let i=0;i<a.length;i+=3)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>60)changed++;
  must(changed>8,'the second step was not renumbered ('+changed+' px)');
  await press('#captureEditorUndo');await pause(80);must(diff(await snap(),second)===0,'undo did not bring step 1 back');
  await press('#captureEditorUndo');await press('#captureEditorUndo');await pause(80);must(diff(await snap(),before)===0,'undo did not remove the steps');
  return n+' px, renumbers, undo restores';
 });
 await row('spotlight (dims around, opening stays, move by its edge, undo)',async()=>{
  await tool('spotlight');const before=await snap();await drag(await at(.35,.35),await at(.65,.65));
  const s=await snap();const out0=px(before,.15,.15),out1=px(s,.15,.15),in0=px(before,.5,.5),in1=px(s,.5,.5);
  must(lum(out1)<lum(out0)*.6,'outside not dimmed: '+out0.slice(0,3)+' → '+out1.slice(0,3));
  must(Math.abs(lum(in1)-lum(in0))<2,'inside changed: '+in0.slice(0,3)+' → '+in1.slice(0,3));
  await tool('select');await clickAt(await at(.35,.5));must((await state()).selected,'its edge did not select it');
  const placed=await snap();await drag(await at(.35,.5),await at(.25,.45));must(diff(await snap(),placed)>200,'it did not move');
  await press('#captureEditorUndo');await pause(80);must(diff(await snap(),placed)===0,'undo did not move it back');
  await press('#captureEditorUndo');await pause(80);must(diff(await snap(),before)===0,'undo did not remove it');
  return 'outside '+Math.round(lum(out0))+'→'+Math.round(lum(out1))+', inside kept';
 });
 await row('colour dropper',async()=>{
  await tool('pen');await tool('pick');await clickAt(await at(.15,.15));
  const st=await state();must(st.color==='#286edc','took '+st.color+' instead of #286edc');
  must(st.tool==='pen','the pen did not come back after taking the colour (tool: '+st.tool+')');
  await press('[data-editor-color="#e5484d"]');return 'took #286edc, back to the pen';
 });
 await row('adjust: brightness slider (real drag), undo, reset',async()=>{
  const before=await snap(),ops0=(await state()).ops;
  const r=await js('(()=>{const e=document.querySelector("#captureEditorBrightness");e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()');
  const y=Math.round(r.y+r.h/2),ltr=await js('getComputedStyle(document.querySelector("#captureEditorBrightness")).direction==="ltr"');
  const from={x:Math.round(r.x+r.w/2),y},to={x:Math.round(r.x+r.w*(ltr?.85:.15)),y};
  await drag(from,to,10);await pause(150);
  const v=Number(await js('document.querySelector("#captureEditorBrightness").value'));must(v>=120,'the slider reads '+v);
  const s=await snap();must(lum(px(s,.15,.15))>lum(px(before,.15,.15))+8,'the picture is not brighter');
  must((await state()).ops===ops0+1,'one drag should be one step ('+((await state()).ops-ops0)+')');
  await press('#captureEditorUndo');await pause(80);must(diff(await snap(),before)===0,'undo did not restore');
  await press('#captureEditorRedo');await pause(80);await press('#captureEditorAdjustReset');await pause(80);must(diff(await snap(),before)===0,'reset did not restore');
  await press('#captureEditorUndo');await press('#captureEditorUndo');await pause(80);must(diff(await snap(),before)===0,'undo after reset');
  return 'brightness '+v+'%, undo and reset restore';
 });
 await row('presentation frame',async()=>{
  const b=await state(),before=await snap();await press('[data-editor-color="#2563eb"]');await press('[data-editor-action="frame"]');
  const a=await state();must(a.width>b.width&&a.height>b.height,'size '+a.width+'x'+a.height);
  const s=await snap(),corner=px(s,.003,.003);must(corner[2]>200&&corner[0]<80,'margin not in the chosen colour: '+corner.slice(0,3));
  await press('#captureEditorUndo');await pause(80);must(diff(await snap(),before)===0,'undo');await press('[data-editor-color="#e5484d"]');
  return b.width+'x'+b.height+' → '+a.width+'x'+a.height;
 });
 await row('place a picture (paste), resize from its corner, undo',async()=>{
  const before=await snap(),ops0=(await state()).ops;
  await js(`(async()=>{const c=document.createElement('canvas');c.width=200;c.height=100;const g=c.getContext('2d');g.fillStyle='#7a2cc4';g.fillRect(0,0,200,100);
   const blob=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'p.png',{type:'image/png'}));
   document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))})()`);
  await until('the pasted picture',async()=>(await state()).ops===ops0+1);await pause(120);
  const st=await state();must(st.selected&&st.tool==='select','the placed picture is not selected');
  const op=await js('(()=>{const o=KinanEditor._qa.ops().pop();return {x:o.x,y:o.y,w:o.x2-o.x,h:o.y2-o.y}})()');
  must(Math.abs(op.w/op.h-2)<.01,'ratio '+op.w/op.h);must(diff(await snap(),before)>1000,'nothing drawn');
  const r=await canvasRect(),k=r.w/st.width;
  const corner={x:Math.round(r.x+(op.x+op.w+4)*k),y:Math.round(r.y+(op.y+op.h+4)*k)};
  await drag(corner,{x:corner.x+40,y:corner.y+5},8);
  const op2=await js('(()=>{const o=KinanEditor._qa.ops().pop();return {w:o.x2-o.x,h:o.y2-o.y}})()');
  must(op2.w>op.w+20,'not resized: '+Math.round(op.w)+' → '+Math.round(op2.w));must(Math.abs(op2.w/op2.h-2)<.02,'ratio not kept: '+(op2.w/op2.h).toFixed(3));
  await press('#captureEditorUndo');await pause(80);const op3=await js('(()=>{const o=KinanEditor._qa.ops().pop();return {w:o.x2-o.x}})()');must(Math.abs(op3.w-op.w)<.5,'undo did not restore the size');
  await press('#captureEditorUndo');await pause(80);must(diff(await snap(),before)===0,'undo did not remove it');
  return Math.round(op.w)+'x'+Math.round(op.h)+' → '+Math.round(op2.w)+'x'+Math.round(op2.h)+', ratio kept';
 });
 await row('export JPG copy',async()=>{
  await js('(()=>{const f=document.querySelector("#captureEditorFormat");f.value="jpeg";f.dispatchEvent(new Event("change",{bubbles:true}))})()');
  const before=fs.readdirSync(shots).length;
  const {dialog}=require('electron'),original=dialog.showSaveDialog;
  let file;
  try{
   dialog.showSaveDialog=async()=>({filePath:path.join(shots,'test-export.jpg'),canceled:false});
   await press('#captureEditorExport');
   file=await until('an exported file',()=>fs.readdirSync(shots).find(f=>/-export\.jpg$/.test(f)));
  }finally{dialog.showSaveDialog=original}
  const img=nativeImage.createFromPath(path.join(shots,file));must(!img.isEmpty(),'not a picture');must(fs.readdirSync(shots).length===before+1,'files');
  return file+' '+img.getSize().width+'x'+img.getSize().height;
 });
 await row('save (capture): new PNG with the edits, copied',async()=>{
  await tool('pen');await drag(await at(.3,.7),await at(.7,.72));
  const expect=await snap();
  await press('#captureEditorSave');
  const file=await until('the saved file',()=>fs.readdirSync(shots).find(f=>/-edit\.png$/.test(f)),6000);
  const img=nativeImage.createFromPath(path.join(shots,file)),sz=img.getSize();must(sz.width===expect.w&&sz.height===expect.h,'size '+sz.width+'x'+sz.height);
  const bmp=img.toBitmap();let n=0;for(let i=0;i<bmp.length;i+=4)if(Math.abs(bmp[i+2]-expect.d[i])+Math.abs(bmp[i+1]-expect.d[i+1])+Math.abs(bmp[i]-expect.d[i+2])>30)n++;
  must(n<expect.d.length/4*0.002,n+' px differ from the editor');
  must(fs.existsSync(path.join(shots,capture)),'the original is gone');
  return file;
 });
 await row('open JPG (a photo elsewhere)',async()=>{
  await openPicture(await photoPayload());const s=await state();must(s.width===400&&s.height===300,'size '+s.width+'x'+s.height);
  const title=await js('document.querySelector("#captureEditorTitle").textContent');return '400x300, «'+title+'»';
 });
 await row('save (photo): next to the original, not in the screenshots folder',async()=>{
  await tool('pen');await drag(await at(.2,.2),await at(.6,.3));
  await press('#captureEditorSave');await pause(1200);
  const near=fs.readdirSync(photos).filter(f=>f!==path.basename(photo));
  const status=await js('document.querySelector("#captureEditorStatus").textContent');
  must(near.length===1,'nothing written next to «'+path.basename(photo)+'» (status: «'+status+'»; screenshots folder: '+fs.readdirSync(shots).join(', ')+')');
  must(/-edit\.jpg$/.test(near[0]),'written as '+near[0]+' (a JPEG should stay a JPEG)');
  const img=nativeImage.createFromPath(path.join(photos,near[0]));must(!img.isEmpty()&&img.getSize().width===400,'not the edited picture');
  must(fs.readFileSync(photo).length>0,'the original changed');
  return near[0]+' — «'+status+'»';
 });
 await row('pin (photo)',async()=>{
  await openPicture(await photoPayload());
  const wins=BrowserWindow.getAllWindows().length;await press('#captureEditorPin');await pause(900);
  const status=await js('document.querySelector("#captureEditorStatus").textContent');
  must(BrowserWindow.getAllWindows().length===wins+1,'no pinned window (status: «'+status+'»)');
  for(const x of BrowserWindow.getAllWindows())if(x!==w&&x.getTitle()===path.basename(photo))x.close();
  return 'pinned';
 });

 // ── Smooth drawing and zoom on a large picture, and «what is shown while drawing is what stays» (owner 2026-12-12) ──
 // Measured as work done, not as milliseconds (the screen of this machine is not the person's): how much of the
 // picture each frame repaints, and how many canvases a move composes.
 const meter=`(()=>{if(window.__meter)return 1;const v=document.querySelector('#captureEditorCanvas'),P=CanvasRenderingContext2D.prototype,draw=P.drawImage,mk=document.createElement.bind(document);
  window.__meter={area:[],frame:0,canvases:0};
  P.drawImage=function(...a){if(this.canvas===v){const m=window.__meter;const w=a.length>=9?a[7]:a.length>=5?a[3]:(a[0].width||0),h=a.length>=9?a[8]:a.length>=5?a[4]:(a[0].height||0);m.frame+=Math.abs(w*h)}return draw.apply(this,a)};
  const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=cb=>raf(t=>{const m=window.__meter;m.frame=0;cb(t);if(m.frame)m.area.push(m.frame)});
  document.createElement=function(tag,...r){if(String(tag).toLowerCase()==='canvas')window.__meter.canvases++;return mk(tag,...r)};return 1})()`;
 const bigLoad=async()=>{await openPicture({dataUrl:sample(4000,3000).toDataURL(),name:'big.png'});await js(meter);await js('window.__meter.area=[];window.__meter.canvases=0')};
 const sweep=async(a,b,n=40,keep=false)=>{mouse('mouseMove',a);mouse('mouseDown',a);await pause(20);for(let i=1;i<=n;i++){mouse('mouseMove',{x:Math.round(a.x+(b.x-a.x)*i/n),y:Math.round(a.y+(b.y-a.y)*i/n)},{modifiers:['leftbuttondown']});await pause(5)}await pause(120);if(!keep){mouse('mouseUp',b);await pause(200)}};
 await row('smooth: a pen stroke on a 4000×3000 picture repaints only what the stroke covers',async()=>{
  await bigLoad();await tool('pen');await js('window.__meter.area=[]');
  await sweep(await at(.3,.3),await at(.45,.4));
  const a=(await js('window.__meter.area.slice()')).slice(1).sort((x,y)=>x-y),full=4000*3000,mid=a[Math.floor(a.length/2)]||0;
  must(a.length>=3,'too few frames ('+a.length+')');must(mid<full*.25,'each frame repaints '+Math.round(mid/full*100)+'% of the picture');
  return a.length+' frames, median '+Math.round(mid/full*100)+'% of the picture per frame';
 });
 await row('smooth: moving an item over 25 strokes composes what is under it once, not on every move',async()=>{
  await tool('pen');for(let k=0;k<25;k++){const a=await at(.1+k*.03,.2),b=await at(.12+k*.03,.8);mouse('mouseMove',a);mouse('mouseDown',a);mouse('mouseMove',b,{modifiers:['leftbuttondown']});mouse('mouseUp',b);await pause(20)}
  await tool('arrow');{const a=await at(.4,.45),b=await at(.62,.45);mouse('mouseMove',a);mouse('mouseDown',a);mouse('mouseMove',b,{modifiers:['leftbuttondown']});mouse('mouseUp',b);await pause(200)}
  await tool('select');await js('window.__meter.canvases=0;window.__meter.area=[]');
  await sweep(await at(.5,.45),await at(.6,.7));
  const c=await js('window.__meter.canvases'),frames=(await js('window.__meter.area.length'));
  must(frames>=3,'too few frames ('+frames+')');must(c<=4,c+' canvases composed during the move ('+frames+' frames)');
  return frames+' frames, '+c+' canvases composed';
 });
 for(const [name,setup,from,to] of [['pen','pen',[.2,.2],[.35,.3]],['arrow','arrow',[.2,.5],[.4,.55]],['rectangle','rect',[.5,.2],[.7,.35]],['pixelate','pixelate',[.5,.5],[.7,.7]],['blur','blur',[.2,.6],[.4,.8]],['spotlight','spotlight',[.45,.45],[.6,.6]]])
  await row('same shape: '+name+' looks the same while drawing and after letting go',async()=>{
   await openPicture({dataUrl:sample(1200,800).toDataURL(),name:'same.png'});
   if(setup==='rect'){await press('#captureEditorShapes');await pause(60);await press('[data-editor-shape="rect"]')}else await tool(setup);
   const b=await at(...to);await sweep(await at(...from),b,30,true);
   const grab=`(()=>{const c=document.querySelector('#captureEditorCanvas');return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data.filter((_,i)=>i%(4*7)<3))})()`;
   const during=await js(grab);mouse('mouseUp',b);await pause(250);
   // after letting go: the picture exactly as «حفظ» writes it (no selection frame around a just-drawn spotlight)
   const after=await js(`(()=>{const c=KinanEditor._qa.picture();return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data.filter((_,i)=>i%(4*7)<3))})()`);
   must(after.length===during.length,'sizes differ');let diff=0;for(let i=0;i<during.length;i+=3)if(Math.abs(during[i]-after[i])+Math.abs(during[i+1]-after[i+1])+Math.abs(during[i+2]-after[i+2])>24)diff++;
   const share=diff/(during.length/3);
   must(share<.0005,Math.round(share*10000)/100+'% of the picture changed on letting go ('+diff+' samples)');
   return diff+' samples differ';
  });
 await row('smooth zoom: Ctrl+wheel steps apply once per frame and keep the point under the pointer',async()=>{
  await bigLoad();await tool('select');
  const r=await canvasRect(),p={x:Math.round(r.x+r.w*.3),y:Math.round(r.y+r.h*.4)};
  const before=await js('Number(document.querySelector("#captureEditorCanvas").dataset.scale)');
  // first bring the picture larger than the view (while it is smaller it stays centred, as in every editor)
  for(let i=0;i<8;i++)w.webContents.sendInputEvent({type:'mouseWheel',x:p.x,y:p.y,deltaX:0,deltaY:60,wheelTicksY:-1,canScroll:true,modifiers:['control']});
  await pause(400);
  const pic=await js(`(()=>{const c=document.querySelector('#captureEditorCanvas').getBoundingClientRect();return {x:(${p.x}-c.left)/c.width,y:(${p.y}-c.top)/c.height}})()`);
  await js('window.__meter.area=[]');
  for(let i=0;i<8;i++)w.webContents.sendInputEvent({type:'mouseWheel',x:p.x,y:p.y,deltaX:0,deltaY:60,wheelTicksY:-1,canScroll:true,modifiers:['control']});
  await pause(400);
  const after=await js('Number(document.querySelector("#captureEditorCanvas").dataset.scale)');
  must(after>before*1.6,'zoom '+before.toFixed(3)+' → '+after.toFixed(3));
  const now=await js(`(()=>{const c=document.querySelector('#captureEditorCanvas').getBoundingClientRect();return {x:(${p.x}-c.left)/c.width,y:(${p.y}-c.top)/c.height}})()`);
  must(Math.abs(now.x-pic.x)<.01&&Math.abs(now.y-pic.y)<.01,'the point moved: '+JSON.stringify(pic)+' → '+JSON.stringify(now));
  const repaint=await js('window.__meter.area.reduce((a,b)=>a+b,0)');
  must(repaint===0,'zooming repainted '+repaint+' pixels (the pixels are already on the canvas)');
  return Math.round(before*100)+'% → '+Math.round(after*100)+'%, point held, no repaint';
 });
}catch(error){console.error('audit stopped:',error&&error.stack||error);code=1}
 const width=Math.max(...rows.map(r=>r.name.length));
 console.log('\nKINAN editor (picture) — tool by tool');
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name.padEnd(width)+'  '+r.note);
 const failed=rows.filter(r=>!r.ok).length;
 console.log(`\n${rows.length-failed} pass, ${failed} fail`);
 if(process.env.KINAN_AUDIT_JSON)fs.writeFileSync(process.env.KINAN_AUDIT_JSON,JSON.stringify(rows,null,1));
 app.exit(LIST_ONLY?code:(failed||code?1:0));
})();
