'use strict';
// Owner 2026-12-13: «clicking any icon zooms the page in, clicking again zooms more and more, from the first click».
// The picture editor's view must stay where it is when a tool, a filter, a colour, a size or a section is pressed:
// the picture's size on screen (the zoom label and the canvas), and the editor panel's own size, do not change,
// however many times each icon is pressed. A rotation that comes back to the picture's own shape and a frame taken
// back by undo come back to the same size too.
// Before: draw() measured the room for the picture as the stage's width less 24px, but the stage has 80px of padding
// across (the rail at the reading start) and 76px down (the options pill above), so every redraw drew the picture 56px
// wider than its room; the panel is as wide as its content (width:max-content), so it grew by that much, the stage
// with it, and the next redraw fitted the picture to the grown stage: 73% → 79% → 85% → … on each press.
// Real Electron, real mouse, Arabic and English, a screenshot-sized and a photo-sized picture.
// Run: npm run check:editor-zoom-steady (KINAN_ZOOM_DSF=1.25 or 1.5 for Windows scaling; xvfb-run -a on Linux).
const {app,BrowserWindow,dialog,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const DSF=process.env.KINAN_ZOOM_DSF||'1';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-editor-zoom-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');app.commandLine.appendSwitch('force-device-scale-factor',DSF);
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});dialog.showSaveDialog=async()=>({canceled:true});dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,400)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const deadline=setTimeout(()=>{console.error('FAIL editor zoom steady: deadline');app.exit(1)},420000);
const m=(t,x,y)=>win.webContents.sendInputEvent({type:t,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1});
async function press(x,y){m('mouseMove',x,y);m('mouseDown',x,y);await pause(30);m('mouseUp',x,y);await pause(160)}
const SHOTS=process.env.KINAN_ZOOM_SHOTS||'';
async function shot(name){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});const i=await win.webContents.capturePage();fs.writeFileSync(path.join(SHOTS,name+'.png'),i.toPNG())}
// What the user sees of the zoom: the label, the canvas on screen, the panel's size.
const view=()=>js(`(()=>{const c=document.querySelector('#captureEditorCanvas'),p=document.querySelector('#captureEditor .capture-editor-panel'),r=c.getBoundingClientRect(),q=p.getBoundingClientRect();
 return {scale:+c.dataset.scale,label:document.querySelector('#captureEditorZoomLabel')?.textContent||'',cw:Math.round(r.width),ch:Math.round(r.height),pw:Math.round(q.width),ph:Math.round(q.height),iw:c.width,ih:c.height}})()`);
const same=(a,b)=>Math.abs(a.scale-b.scale)<.002&&a.label===b.label&&Math.abs(a.cw-b.cw)<=1&&Math.abs(a.ch-b.ch)<=1&&Math.abs(a.pw-b.pw)<=1&&Math.abs(a.ph-b.ph)<=1;
const fmt=v=>v.label+' canvas '+v.cw+'x'+v.ch+' panel '+v.pw+'x'+v.ph;
async function openPicture(W,H){
 await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
 const b=Buffer.alloc(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;b[i]=(x*3)&255;b[i+1]=(y*2)&255;b[i+2]=140;b[i+3]=255}
 win.webContents.send('kinan:open-image-editor',{dataUrl:nativeImage.createFromBitmap(b,{width:W,height:H}).toDataURL(),name:'zoom.png'});
 await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(500);
 // Every folded section open, so its icons can be pressed (the fold is kept per section in localStorage).
 await js(`for(const b of document.querySelectorAll('#captureEditor [data-acc-toggle][aria-expanded="false"]'))b.click()`);await pause(250);
}
// The icons a user presses that do not change the picture's own size. Close, save and the PDF tab leave the picture
// editor; the zoom buttons zoom; «insert picture» opens the file chooser; the grips move the floating bars; the
// tools that change the picture's size are checked on their own below.
const SKIP=/^(captureEditorClose|captureEditorSave|captureEditorModePdf|captureEditorZoom(In|Out|Fit)|captureEditorInsertImage|captureEditorRotate(Left|Right)|captureEditorFrame|captureEditorResize|captureEditorResizeApply|captureEditorRailGrip|captureEditorOptionsGrip|captureEditorPin)$/;
async function icons(){
 return js(`[...document.querySelectorAll('#captureEditor button')].filter(b=>!b.closest('[hidden]')&&b.getClientRects().length&&!b.disabled).map((b,i)=>{b.dataset.kzoom=String(i);return {i,id:b.id||'',act:b.dataset.editorAction||'',name:b.getAttribute('aria-label')||b.dataset.kTip||b.textContent.trim()||b.className}})`);
}
async function pressIcon(i){
 const r=await js(`(()=>{const e=document.querySelector('[data-kzoom="${i}"]');if(!e||e.closest('[hidden]')||e.disabled)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`);
 if(!r)return false;await press(r.x,r.y);return true;
}
// Shut anything an icon opened (the shape menu, the colour chooser, the size fields) without leaving the editor.
const settle=()=>js(`(()=>{document.querySelector('body>.kpdf-color')?.remove();const menu=document.querySelector('#captureEditorShapeMenu');if(menu&&!menu.hidden)document.querySelector('#captureEditorShapes')?.click();
 if(KinanEditor.state().tool!=='select')document.querySelector('#captureEditorSelect')?.click();return true})()`);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setContentSize(1440,900);await pause(400);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  for(const [W,H] of [[1920,1080],[900,600]]){
   const L=lang+' '+W+'x'+H+' @'+DSF+': ';
   await openPicture(W,H);
   const start=await view();
   await shot(lang+'-'+W+'-before');
   await row(L+'pressing each icon three times leaves the zoom and the panel as they were',async()=>{
    const list=await icons();let pressed=0;const moved=[];
    for(const it of list){
     if(SKIP.test(it.id))continue;
     for(let k=0;k<3;k++){
      if(!await pressIcon(it.i))break;pressed++;
      const now=await view();
      if(!same(now,start)){moved.push((it.id||it.act||it.name)+' press '+(k+1)+': '+fmt(start)+' → '+fmt(now));break}
     }
     await settle();
     // A filter, an adjustment or a removed background is an edit: it is taken back so the next icon starts clean.
     await js('(()=>{let n=40;while(KinanEditor.state().ops>0&&n--)document.querySelector("#captureEditorUndo")?.click();return true})()');
     if(moved.length>=3)break;
    }
    must(pressed>=20,'only '+pressed+' presses reached an icon');
    must(!moved.length,moved.join(' | '));
    return pressed+' presses, '+fmt(start);
   });
   await shot(lang+'-'+W+'-after');
   await row(L+'four quarter turns and an undone frame come back to the same zoom',async()=>{
    await js(`for(const b of document.querySelectorAll('#captureEditor [data-acc-toggle][aria-expanded="false"]'))b.click()`);await pause(250);
    for(let k=0;k<4;k++){await pressIcon((await icons()).find(x=>x.id==='captureEditorRotateRight').i)}
    let now=await view();must(same(now,start),'after four turns: '+fmt(start)+' → '+fmt(now));
    await pressIcon((await icons()).find(x=>x.id==='captureEditorFrame').i);
    await js('(()=>{let n=40;while(KinanEditor.state().ops>0&&n--)document.querySelector("#captureEditorUndo")?.click();return true})()');await pause(200);
    now=await view();must(same(now,start),'after a frame and undo: '+fmt(start)+' → '+fmt(now));
    return fmt(now);
   });
   await row(L+'the fitted picture is inside the stage (no scrollbar, nothing under the rail or the pill)',async()=>{
    const r=await js(`(()=>{const s=document.querySelector('#captureEditor .capture-editor-stage');return {sw:s.scrollWidth,cw:s.clientWidth,sh:s.scrollHeight,ch:s.clientHeight}})()`);
    must(r.sw<=r.cw+1&&r.sh<=r.ch+1,'the stage scrolls at the fitted size: '+JSON.stringify(r));
    return start.label;
   });
  }
 }
 await js('KinanEditor.close()');
 const bad=rows.filter(r=>!r.ok);
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name+(r.note?' — '+r.note:''));
 console.log((bad.length?'FAIL':'PASS')+' editor zoom steady @'+DSF+': '+(rows.length-bad.length)+'/'+rows.length);
 clearTimeout(deadline);app.exit(bad.length?1:0);
}catch(error){console.error('FAIL editor zoom steady: '+(error&&error.stack||error));app.exit(1)}})();
