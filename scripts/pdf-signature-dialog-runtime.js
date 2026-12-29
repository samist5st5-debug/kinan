'use strict';
// The PDF editor's signature dialog as PDF24 has it (owner 2026-12-13, PDF24 references image-c6e66de90619,
// image-81207b0e2a5b, image-876f91ca3559): the rail's signature tool opens «اختيار توقيع» with the saved signatures
// (kept on this device only) or «لا توجد توقيعات محفوظة بعد.» and «+ توقيع جديد»; a new signature is made on the tabs
// كتابة (the name in handwriting fonts bundled offline, Arabic-capable ones for an Arabic name), رسم, رفع صورة and
// كاميرا (a fake camera here: the editor may use the camera, video only, never the microphone) in a colour from
// swatches (no colour input); «تطبيق» keeps it in the list and the next press on the page places it; «رجوع» goes back.
// Real Electron, real mouse, Arabic then English. Run: npm run check:pdf-signature-dialog (Linux: xvfb-run -a …).
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-sigdlg-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('use-fake-device-for-media-stream');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf signature dialog: deadline');app.exit(1)},300000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
let ed;
const state=()=>ed.executeJavaScript('window.__kpdfState()',true);
const mouse=(type,x,y,extra={})=>ed.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
const kb=(keyCode,mods=[])=>{for(const t of ['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function rectOf(sel,scroll=true){return until('element '+sel,()=>ed.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;${scroll?"el.scrollIntoView({block:'nearest',inline:'nearest'});":''}const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(x,y){mouse('mouseMove',x,y);mouse('mouseDown',x,y);await pause(30);mouse('mouseUp',x,y);await pause(150)}
async function click(sel){const r=await rectOf(sel);await clickAt(r.x+r.w/2,r.y+r.h/2)}
// page points of page p → window pixels; scroll=true brings the point to the middle of the view first
async function pt(x,y,p=0,scroll=true){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${p}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(${scroll}&&(py<m.top+80||py>m.bottom-80))main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
async function drag(a,b,mods=[],steps=10,mid){mouse('mouseMove',a.x,a.y,{modifiers:mods});mouse('mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse('mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(30)}
 if(mid)await mid();
 mouse('mouseUp',b.x,b.y,{modifiers:mods});await pause(220)}
const LATIN=/[A-Za-z]/;
const {nativeImage}=require('electron');
const sigPicture=file=>{const W=360,H=120,px=Buffer.alloc(W*H*4,255);
 for(let x=20;x<340;x++){const y=Math.round(60+35*Math.sin(x/22));for(let d=-3;d<=3;d++){const yy=y+d;if(yy<0||yy>=H)continue;const i=(yy*W+x)*4;px[i]=140;px[i+1]=40;px[i+2]=30}}
 fs.writeFileSync(file,nativeImage.createFromBitmap(px,{width:W,height:H}).toPNG());return file};
async function openEditor(fx){for(const e of editors())try{e.close()}catch{}await pause(400);
 await js('kinan.pdfEditorOpen({})');ed=await until('editor',()=>editors().find(e=>!e.isLoading()));await pause(400);
 nextOpen=fx.plain;await click('[data-act="open-file"]');
 await until('plain.pdf',async()=>{const s=await state();return s&&s.pages.length===3&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);await pause(400)}
const D='.kpdf-dialog[data-dialog="signature"]';
const q=code=>ed.executeJavaScript(code,true);
async function closeDialog(){if(await q(`!!document.querySelector('${D}')`)){await click(D+' .kpdf-dialog-close');await until('closed',()=>q(`!document.querySelector('${D}')`),3000)}}
async function openDialog(){await closeDialog();kb('Escape');await pause(100);await click('.kpdf-rail [data-tool="signature"]');await until('signature dialog',()=>q(`!!document.querySelector('${D}')`),5000);await pause(150)}
async function newSig(tab){await click(D+' [data-act="sig-new"]');await until('tabs',()=>q(`document.querySelectorAll('${D} [role="tab"]').length===4`),3000);if(tab&&tab!=='type'){await click(D+' [data-sig-tab="'+tab+'"]');await pause(150)}}
const store=()=>{const f=path.join(profile,'pdf-signatures.json');try{return JSON.parse(fs.readFileSync(f,'utf8')).list.length}catch{return 0}};
const sigItems=async()=>(await state()).pages[0].list.filter(x=>x.sig);
async function placeAt(x,y){const p=await pt(x,y);await clickAt(p.x,p.y);await pause(300)}
// the placed signature's picture: its ink colour (average of opaque pixels)
async function inkOf(k){return q(`(async()=>{const img=document.querySelector('.kpdf-item[data-page="0"][data-item="${k}"] img');await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d');g.drawImage(img,0,0);
 const d=g.getImageData(0,0,c.width,c.height).data;let n=0,r=0,gg=0,b=0;for(let i=0;i<d.length;i+=4)if(d[i+3]>200){n++;r+=d[i];gg+=d[i+1];b+=d[i+2]}return n?{n,r:r/n,g:gg/n,b:b/n,w:c.width,h:c.height}:{n:0}})()`)}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));const PIC=sigPicture(path.join(temp,'sig.png'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,950);await pause(300);
 for(const lang of (process.env.KPDF_LANGS||'ar en').split(' ')){
  const L=lang+': ';
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
  await openEditor(fx);
  const want=lang==='ar'?{title:'اختيار توقيع',none:'لا توجد توقيعات محفوظة بعد.',nw:'+ توقيع جديد',tabs:'كتابة|رسم|رفع صورة|كاميرا',apply:'تطبيق',back:'رجوع',tip:'إدراج توقيع'}
   :{title:'Choose signature',none:'No signatures saved yet.',nw:'+ New signature',tabs:'Type|Draw|Upload image|Camera',apply:'Apply',back:'Back',tip:'Insert signature'};
  const before=store(),TB=want.tabs.split('|');
  await row(L+'the rail\'s signature tool «'+want.tip+'» opens «'+want.title+'»: no saved signatures yet and «'+want.nw+'»',async()=>{
   const tip=await q(`document.querySelector('.kpdf-rail [data-tool="signature"]').dataset.kTip`);must(tip.startsWith(want.tip),'tip '+tip);
   await openDialog();
   const v=await q(`(()=>{const d=document.querySelector('${D}');return {title:d.querySelector('h2')?.textContent||'',none:d.querySelector('[data-field="sig-none"]')?.textContent||'',nw:d.querySelector('[data-act="sig-new"]')?.textContent.trim()||'',cards:d.querySelectorAll('.kpdf-sig-use').length}})()`);
   must(v.title===want.title,'title '+v.title);must(!v.cards&&v.none===want.none,'list '+JSON.stringify(v));must(v.nw===want.nw,'new '+v.nw);return v.title+' | '+v.none+' | '+v.nw});
  await row(L+'«'+want.nw+'» shows the tabs '+want.tabs.replace(/\|/g,', ')+', colour swatches (no colour input), «'+want.apply+'» waiting and «'+want.back+'»',async()=>{
   await newSig();
   const v=await q(`(()=>{const d=document.querySelector('${D}');return {tabs:[...d.querySelectorAll('[role="tab"]')].map(b=>b.textContent.trim()).join('|'),sel:d.querySelector('[role="tab"][aria-selected="true"]')?.dataset.sigTab,sw:d.querySelectorAll('[data-field="sig-colours"] [data-swatch]').length,colourInput:!!d.querySelector('input[type="color"]'),apply:d.querySelector('[data-act="sig-apply"]'),back:d.querySelector('[data-act="sig-back"]')?.textContent.trim()}})()`);
   must(v.tabs===want.tabs,'tabs '+v.tabs);must(v.sel==='type','first tab '+v.sel);must(v.sw>=3&&!v.colourInput,'colours '+JSON.stringify(v));must(v.back===want.back,'back '+v.back);
   const ap=await q(`(()=>{const b=document.querySelector('${D} [data-act="sig-apply"]');return b?{t:b.textContent.trim(),d:b.disabled}:null})()`);must(ap&&ap.t===want.apply&&ap.d,'apply '+JSON.stringify(ap));
   await click(D+' [data-act="sig-back"]');await until('list again',()=>q(`!!document.querySelector('${D} [data-act="sig-new"]')&&!document.querySelector('${D} [role="tab"]')`),3000);
   return v.tabs+'; '+v.sw+' swatches; back to the list'});
  await row(L+TB[0]+': an Arabic name is drawn only in the bundled Arabic-capable handwriting fonts (loaded offline), a Latin one in all of them',async()=>{
   await newSig('type');await click(D+' [data-field="sig-name"]');ed.insertText('سامي محفوظ');await pause(300);
   const ar=await until('fonts',()=>q(`(async()=>{const d=document.querySelector('${D}');const f=[...d.querySelectorAll('[data-font]')].map(b=>b.dataset.font);if(!f.length)return null;await document.fonts.ready;const got=await Promise.all(f.map(x=>document.fonts.load('32px "'+x+'"','سامي').then(l=>l.length).catch(()=>0)));const shown=[...d.querySelectorAll('[data-font]')].every(b=>getComputedStyle(b.querySelector('span')).fontFamily.includes(b.dataset.font));return {f,got,shown,loaded:got.every(n=>n>0)&&shown,text:d.querySelector('[data-font] span').textContent}})()`),5000);
   must(ar.f.length>=3&&ar.loaded&&ar.text==='سامي محفوظ','arabic '+JSON.stringify(ar));
   await q(`(()=>{const i=document.querySelector('${D} [data-field="sig-name"]');i.select();return 1})()`);ed.insertText('Sami Mahfouz');await pause(300);
   const la=await q(`[...document.querySelectorAll('${D} [data-font]')].map(b=>b.dataset.font)`);must(la.length>ar.f.length,'latin fonts '+la.length);
   const files=fs.readdirSync(path.join(__dirname,'..','vendor','pdf','signature-fonts'));must(files.filter(f=>/\.ttf$/.test(f)).length>=la.length&&files.some(f=>/OFL/i.test(f)),'bundled fonts '+files.join(','));
   await closeDialog();return ar.f.length+' Arabic-capable, '+la.length+' for a Latin name'});
  await row(L+TB[0]+' + blue + «'+want.apply+'»: kept in the list on this device, placed where the page is pressed in blue, then Select',async()=>{
   await openDialog();await newSig('type');await click(D+' [data-field="sig-name"]');ed.insertText(lang==='ar'?'سامي محفوظ':'Sami Mahfouz');
   await click(D+' [data-field="sig-colours"] [data-swatch="blue"]');
   await until('apply ready',()=>q(`!document.querySelector('${D} [data-act="sig-apply"]').disabled`),5000);
   await click(D+' [data-act="sig-apply"]');await until('closed',()=>q(`!document.querySelector('${D}')`),3000);
   must((await state()).tool==='signature','tool '+(await state()).tool);await until('kept',()=>store()===before+1,4000);
   await placeAt(300,300);const s=await sigItems();must(s.length===1,'placed '+s.length);must((await state()).tool==='select','then '+(await state()).tool);
   const k=(await state()).pages[0].list.findIndex(x=>x.sig);const ink=await inkOf(k);must(ink.n>50&&ink.b>ink.r+40&&ink.b>ink.g+20,'not blue '+JSON.stringify(ink));
   return 'kept '+store()+'; '+s[0].w+'×'+s[0].h+' pt, ink rgb '+[ink.r,ink.g,ink.b].map(Math.round)});
  await row(L+TB[1]+': a signature drawn with the mouse is applied and placed',async()=>{
   await openDialog();await newSig('draw');const r=await rectOf(D+' [data-field="sig-pad"]');
   await drag({x:r.x+40,y:r.y+r.h*.6},{x:r.x+r.w-40,y:r.y+r.h*.4},[],14);
   await until('apply ready',()=>q(`!document.querySelector('${D} [data-act="sig-apply"]').disabled`),5000);
   await click(D+' [data-act="sig-apply"]');await placeAt(300,450);const s=await sigItems();must(s.length===2,'placed '+s.length);must(s[1].w>s[1].h*1.5,'not the drawn line '+s[1].w+'×'+s[1].h);return s[1].w+'×'+s[1].h+' pt'});
  await row(L+TB[2]+': a picture of a signature, its white cleared, is applied and placed',async()=>{
   await openDialog();await newSig('upload');nextOpen=PIC;await click(D+' [data-act="sig-attach"]');
   await until('preview',()=>q(`(()=>{const i=document.querySelector('${D} .kpdf-sig-preview img');return !!i&&i.complete&&i.naturalWidth>0&&!document.querySelector('${D} [data-act="sig-apply"]').disabled})()`),6000);
   await click(D+' [data-act="sig-apply"]');await placeAt(300,560);const s=await sigItems();must(s.length===3,'placed '+s.length);
   const k=(await state()).pages[0].list.map((x,i)=>x.sig?i:-1).filter(i=>i>=0)[2];const ink=await inkOf(k);must(ink.n>100,'no ink');return 'placed; '+ink.n+' ink px'});
  await row(L+TB[3]+': the editor may use the camera (video only, never the microphone); a photo is taken, applied and placed',async()=>{
   const perm=await q(`(async()=>{const a=await navigator.permissions.query({name:'camera'}).then(x=>x.state).catch(e=>'err');const m=await navigator.mediaDevices.getUserMedia({audio:true}).then(s=>{s.getTracks().forEach(t=>t.stop());return 'granted'}).catch(e=>e.name);return {camera:a,mic:m}})()`);
   must(perm.mic!=='granted','the microphone was granted');
   await openDialog();await newSig('camera');await click(D+' [data-act="sig-camera"]');
   await until('video',()=>q(`(()=>{const v=document.querySelector('${D} [data-field="sig-video"]');return v&&!v.hidden&&v.videoWidth>0})()`),8000);
   await click(D+' [data-act="sig-shoot"]');
   await until('photo',()=>q(`!!document.querySelector('${D} .kpdf-sig-preview img')&&!document.querySelector('${D} [data-act="sig-apply"]').disabled`),8000);
   await click(D+' [data-act="sig-apply"]');await placeAt(300,680);const s=await sigItems();must(s.length===4,'placed '+s.length);
   const live=await q(`(()=>{const v=document.querySelector('video');return v&&v.srcObject?v.srcObject.getTracks().filter(t=>t.readyState==='live').length:0})()`);must(!live,'the camera is still on');
   return 'camera '+perm.camera+', microphone '+perm.mic+'; photo placed, camera off'});
  await row(L+'the list: the saved signatures are offered, one is picked and placed, one is deleted',async()=>{
   const n=store();await openDialog();const cards=await q(`document.querySelectorAll('${D} .kpdf-sig-use').length`);must(cards===n&&n>=4,'cards '+cards+' saved '+n);
   await click(D+' .kpdf-sig-card:first-child .kpdf-sig-use');await placeAt(150,780);must((await sigItems()).length===5,'not placed');
   await openDialog();await click(D+' .kpdf-sig-card:last-child .kpdf-sig-del');await until('deleted',()=>store()===n-1,4000);
   const c2=await q(`document.querySelectorAll('${D} .kpdf-sig-use').length`);must(c2===n-1,'cards after delete '+c2);await closeDialog();
   must((await state()).tool==='select','closing without a choice goes back to Select: '+(await state()).tool);return n+' listed, one placed, one deleted'});
  if(lang==='ar')await row(L+'no Latin words in the Arabic dialog',async()=>{
   await openDialog();await newSig('type');const txt=await q(`[...document.querySelectorAll('${D} h2, ${D} [role="tab"], ${D} button, ${D} label, ${D} p')].map(e=>e.textContent+' '+(e.getAttribute('aria-label')||'')).join(' | ')`);
   await closeDialog();must(!LATIN.test(txt),'Latin: '+txt.match(/.{0,30}[A-Za-z]+.{0,30}/)?.[0]);return 'ok'});
  for(let i=0;i<20&&(await state()).pages[0].list.length;i++){ed.focus();kb('Z',['control']);await pause(60)}
  try{fs.rmSync(path.join(profile,'pdf-signatures.json'))}catch{}
 }
}catch(error){console.error('check stopped:',error&&error.stack||error);rows.push({name:'run',ok:false,note:String(error&&error.message||error)})}
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'  PASS ':'  FAIL ')+r.name+(r.note?' — '+r.note:''));
 const failed=rows.filter(r=>!r.ok);
 console.log((failed.length?'FAIL':'PASS')+' pdf signature dialog: '+(rows.length-failed.length)+' of '+rows.length);
 app.exit(failed.length?1:0);
})();
