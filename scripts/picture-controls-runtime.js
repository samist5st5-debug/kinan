'use strict';
// The picture editor has no dead controls and no console errors (Sami 2026-12-13, item 5 step 4 of
// docs/HANDOFF-editor-redesign.md). There is always a tool, as in the PDF editor and PDF24: the editor opens on
// «تحديد», pressing the armed tool again goes back to it, and the colour dropper goes back to the tool before it (or
// «تحديد»). Before: it opened on no tool and a second press disarmed the tool, so a press on the picture only said
// «pick a tool», and the selection buttons, colours and sizes could not reach anything. Then every rail tool arms
// itself and draws, a drawn item is selected with a press and changed by the pill (colour, size, order, delete),
// zoom answers, and the whole run logs no error or warning in the shell's console.
// Real Electron, real mouse, Arabic and English. Run: npm run check:picture-controls (xvfb-run -a … on Linux).
const {app,BrowserWindow,dialog,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-picture-controls-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});dialog.showSaveDialog=async()=>({canceled:true});dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
const deadline=setTimeout(()=>{console.error('FAIL picture controls: deadline');app.exit(1)},240000);
const m=(t,x,y,mods)=>win.webContents.sendInputEvent({type:t,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...(mods?{modifiers:mods}:{})});
const rectOf=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.closest('[hidden]'))return null;e.scrollIntoView?.({block:'nearest'});const r=e.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,l:r.left,t:r.top,dis:!!e.disabled}:null})()`);
async function press(x,y){m('mouseMove',x,y);m('mouseDown',x,y);await pause(30);m('mouseUp',x,y);await pause(200)}
async function click(sel){const r=await until(sel,()=>rectOf(sel),5000);must(!r.dis,sel+' is disabled');await press(r.x,r.y)}
const at=async(fx,fy)=>{const r=await rectOf('#captureEditorCanvas');return {x:r.l+r.w*fx,y:r.t+r.h*fy}};
async function drag(a,c){m('mouseMove',a.x,a.y);m('mouseDown',a.x,a.y);await pause(30);for(let i=1;i<=10;i++){m('mouseMove',a.x+(c.x-a.x)*i/10,a.y+(c.y-a.y)*i/10,['leftbuttondown']);await pause(15)}m('mouseUp',c.x,c.y);await pause(250)}
const st=()=>js('KinanEditor.state()');
const consoleLines=[];
async function openPicture(){
 await js('KinanEditor.state().open?KinanEditor.close():0');await pause(200);
 const W=900,H=600,b=Buffer.alloc(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;b[i]=(x*7)&255;b[i+1]=(y*5)&255;b[i+2]=120;b[i+3]=255}
 win.webContents.send('kinan:open-image-editor',{dataUrl:nativeImage.createFromBitmap(b,{width:W,height:H}).toDataURL(),name:'controls.png'});
 await until('picture editor',()=>js('KinanEditor.state().open&&KinanEditor.state().width>0'),15000);await pause(400);
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.webContents.on('console-message',(e,level,message,line,source)=>{const lv=typeof e.level==='string'?e.level:level;const msg=String(e.message||message);const src=String(e.sourceId||source||'');
  if((lv==='error'||lv===3||lv==='warning'||lv===2)&&/editor|kinan-icons|i18n/.test(src+msg))consoleLines.push(String(lv)+': '+msg.slice(0,160)+' @'+src.split('/').pop())});
 win.setContentSize(1440,900);await pause(300);
 for(const lang of ['ar','en']){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openPicture();consoleLines.length=0;
  await row(L+'the editor opens on «'+(lang==='ar'?'تحديد':'Select')+'» (a tool is always armed)',async()=>{
   const s=await st(),pressed=await js(`document.querySelector('#captureEditorSelect').getAttribute('aria-pressed')`);
   must(s.tool==='select','the armed tool on open is «'+s.tool+'»');must(pressed==='true','the select button is not shown pressed');return 'tool '+s.tool;
  });
  await row(L+'every rail tool arms itself and draws on the picture',async()=>{
   const list=[['pen','captureEditorPen'],['highlight','captureEditorHighlight'],['arrow','captureEditorArrow'],['step','captureEditorStep'],['pixelate','captureEditorPixelate'],['blur','captureEditorBlur'],['spotlight','captureEditorSpotlight']];let k=0;
   for(const [name,id] of list){const before=(await st()).ops;await click('#'+id);
    must((await st()).tool===name,'«'+name+'» did not arm');
    const a=await at(.08+k*.11,.12),c=await at(.15+k*.11,.26);if(name==='step')await press(a.x,a.y);else await drag(a,c);k++;
    must((await st()).ops===before+1,'«'+name+'» drew nothing');}
   await click('#captureEditorShapes');await click('[data-editor-shape="rect"]');const before=(await st()).ops;await drag(await at(.2,.5),await at(.4,.7));
   must((await st()).ops===before+1,'the rectangle drew nothing');return (await st()).ops+' items';
  });
  await row(L+'pressing the armed tool again goes back to «'+(lang==='ar'?'تحديد':'Select')+'», and a press then selects the item under it',async()=>{
   await click('#captureEditorPen');await click('#captureEditorPen');
   const s=await st();must(s.tool==='select','a second press on the pen left the tool «'+s.tool+'»');
   const step=await at(.08+3*.11,.12);await press(step.x,step.y);
   must((await st()).selected,'a press on the numbered step did not select it (status «'+(await js('document.querySelector("#captureEditorStatus").textContent'))+'»)');
   return 'selected';
  });
  await row(L+'the pill changes the selected item: colour, size, bring forward, send backward, delete; undo and redo answer',async()=>{
   const sel=()=>js('(()=>{const o=KinanEditor._qa.selected();return o?{color:o.color,r:o.r,id:o.id}:null})()');
   const order=()=>js('KinanEditor._qa.ops().map(o=>o.id).join()');
   const s0=await sel();must(s0,'nothing selected');
   await click('[data-editor-color="#2563eb"]');must((await sel()).color==='#2563eb','the colour did not reach the selection ('+(await sel()).color+')');
   await click('[data-editor-width="thin"]');const rThin=(await sel()).r;await click('[data-editor-width="thick"]');must((await sel()).r>rThin,'the size did not reach the selection ('+rThin+' → '+(await sel()).r+')');
   const o0=await order();await click('#captureEditorBringForward');const o1=await order();must(o1!==o0,'bring forward changed nothing');
   await click('#captureEditorSendBackward');must((await order())!==o1,'send backward changed nothing');
   const n0=(await st()).ops;await click('#captureEditorDelete');must((await st()).ops===n0-1,'delete removed nothing');
   await click('#captureEditorUndo');must((await st()).ops===n0,'undo did not bring it back');
   await click('#captureEditorRedo');must((await st()).ops===n0-1,'redo did not remove it again');return 'ok';
  });
  await row(L+'the colour dropper takes a colour and goes back to the tool before it',async()=>{
   await click('#captureEditorArrow');const c0=(await st()).color;await click('#captureEditorPick');const p=await at(.5,.92);await press(p.x,p.y);
   const s=await st();must(s.color!==c0,'no colour taken');must(s.tool==='arrow','after the dropper the tool is «'+s.tool+'»');return s.color;
  });
  await row(L+'zoom in, zoom out and fit answer',async()=>{
   const z0=(await st()).zoom;await click('#captureEditorZoomIn');const z1=(await st()).zoom;must(z1>z0,'zoom in '+z0+'→'+z1);
   await click('#captureEditorZoomOut');const z2=(await st()).zoom;must(z2<z1,'zoom out '+z1+'→'+z2);
   await click('#captureEditorZoomIn');await click('#captureEditorZoomIn');await click('#captureEditorZoomFit');must(Math.abs((await st()).zoom-z0)<.01,'fit did not return to '+z0);return 'ok';
  });
  await row(L+'no error or warning from the editor in the console during all of the above',async()=>{
   must(!consoleLines.length,consoleLines.length+': '+consoleLines.slice(0,3).join(' | '));return 'clean';
  });
 }
 const width=Math.max(...rows.map(r=>r.name.length));
 for(const r of rows)console.log((r.ok?'PASS ':'FAIL ')+r.name.padEnd(width)+'  '+r.note);
 const failed=rows.filter(r=>!r.ok).length;
 console.log((failed?'FAIL':'PASS')+' picture controls '+(rows.length-failed)+'/'+rows.length+' (ar, en)');
 clearTimeout(deadline);app.exit(failed?1:0);
}catch(error){console.error('FAIL picture controls:',error&&error.stack||error);app.exit(1)}})();
