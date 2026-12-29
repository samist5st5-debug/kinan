'use strict';
// Separate Windows HEIC smoke check: proves the committed 64x48 HEIC fixture is intact, probes WIC decode by
// itself, then (only when WIC decoded it) opens the same file through the PDF editor's «فتح ملف» picker in a temp
// KINAN profile. Exit 0 = PASS (WIC decoded and the app opened it); exit 2 = WIC_DECODE_FAILED (WIC could not
// decode the fixture, e.g. no HEIF codec; app open not judged); exit 1 = APP_OPEN_FAILED (WIC decoded the fixture
// but the app did not open or draw it) or fixture/test error.
// Run on Windows: node_modules/electron/dist/electron.exe scripts/pdf-heic-wic-runtime.js
// No installed KINAN build, user profile or Windows codec is changed.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const IMG=require('../electron/pdf/pdf-image-convert.js');

const FIXTURE=path.join(__dirname,'fixtures','heic','quadrants-64x48.heic');
const SHA256='879f899bc077ca0d047aa1722a754e1bc1c3ec1ade11adcb931c6a736bbe002d';
const W=64,H=48;
const pngSize=b=>b.length>=24&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47?{w:b.readUInt32BE(16),h:b.readUInt32BE(20)}:null;
const tempRoot=fs.realpathSync(os.tmpdir());
function isWithin(root,file){const rel=path.relative(root,file);return !!rel&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)}
function safeTempCleanup(dir){try{const resolved=fs.realpathSync(dir);if(isWithin(tempRoot,resolved)&&/^kinan-heic-(?:wic|app)-/.test(path.basename(resolved)))fs.rmSync(resolved,{recursive:true,force:true})}catch{}}
function probeWic(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-heic-wic-'));
 try{
  const input=path.join(dir,'input.heic');fs.copyFileSync(FIXTURE,input);
  const script=IMG.buildWicScript({input,dir});
  let stdout='';
  try{stdout=execFileSync('powershell.exe',IMG.powershellArgs(script),{windowsHide:true,timeout:120000,maxBuffer:4*1024*1024,encoding:'utf8',stdio:['ignore','pipe','pipe']})}
  catch(error){stdout=String(error&&error.stdout||'')}
  const line=String(stdout||'').trim().split(/\r?\n/).filter(Boolean).pop()||'';
  let r=null;try{r=JSON.parse(line)}catch{}
  if(!r||r.error)return {ok:false,error:r?.error||'decode',detail:line.slice(0,200)};
  const files=(Array.isArray(r.files)?r.files:[]).filter(f=>typeof f==='string');
  if(files.length!==1)return {ok:false,error:'decode',detail:'WIC returned '+files.length+' frames'};
  const output=fs.realpathSync(files[0]);
  if(!isWithin(fs.realpathSync(dir),output))return {ok:false,error:'decode',detail:'WIC output path outside temporary fixture directory'};
  const png=fs.readFileSync(output);
  const size=pngSize(png);
  if(!size||size.w!==W||size.h!==H)return {ok:false,error:'decode',detail:'WIC PNG is not '+W+'x'+H+' '+JSON.stringify(size)};
  return {ok:true,png:size,bytes:png.length};
 }finally{safeTempCleanup(dir)}
}
// 1. Fixture integrity and independent-decode metadata in the committed file.
let fixture;
try{fixture=fs.readFileSync(FIXTURE)}catch{console.error('FAIL: cannot read HEIC fixture: '+FIXTURE);app.exit(1)}
if(fixture){
 const sha=crypto.createHash('sha256').update(fixture).digest('hex');
 if(sha!==SHA256){console.error('FAIL: HEIC fixture hash changed: '+sha+' (expected '+SHA256+')');app.exit(1)}
 else if(IMG.kindOf(fixture,'x.heic')!=='heic'||!IMG.needsMain('heic')){console.error('FAIL: fixture is not recognised as HEIC');app.exit(1)}
 else{
  // 2. WIC probe before starting KINAN: distinguishes WIC failure from app failure.
  const wic=probeWic();
  if(!wic.ok){
   console.log('WIC_DECODE_FAILED: WIC could not decode scripts/fixtures/heic/quadrants-64x48.heic ('+(wic.error||'decode')+'; '+(wic.detail||'no output')+'). The app open path was not judged.');
   app.exit(2);
  }else{
   console.log('WIC probe: decoded '+W+'x'+H+' HEIC to PNG ('+wic.bytes+' bytes)');
   runApp();
  }
 }
}
async function runApp(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-heic-app-'));
 const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
 app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
 fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
 require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
 let nextOpen=null,lastOpen=null;
 dialog.showOpenDialog=async(_w,o)=>{lastOpen=o||_w;const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
 dialog.showMessageBoxSync=()=>2;
 require('../electron/main.js');
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 let win;
 const js=code=>win.webContents.executeJavaScript(code,true);
 async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
 const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
 let ed=null;
 const cleanup=()=>safeTempCleanup(temp);
 const finish=(code,label,msg)=>{cleanup();console.log(label+': '+msg);app.exit(code)};
 const deadline=setTimeout(()=>finish(1,'FAIL APP_OPEN_FAILED','deadline before the app opened the HEIC fixture'),120000);
 try{
  await app.whenReady();
  await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
  if(win.isMinimized()||win.isMaximized())win.restore();win.show();win.focus();win.setSize(1300,950);await pause(300);
  await js('kinan.pdfEditorOpen({})');
  ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
  await until('start page',()=>ed.executeJavaScript('typeof window.__kpdfState==="function"&&!!document.querySelector(\'[data-act="open-file"]\')',true),20000);
  nextOpen=FIXTURE;lastOpen=null;
  await ed.executeJavaScript('document.querySelector(\'[data-act="open-file"]\').click(),true',true);
  await until('open dialog',()=>lastOpen,4000);
  const filters=(lastOpen.filters||[]).map(f=>(f.extensions||[]).map(e=>String(e).toLowerCase()));
  if(!filters[0]?.includes('heic'))return finish(1,'FAIL APP_OPEN_FAILED','the open dialog first filter does not offer .heic: '+JSON.stringify(lastOpen.filters));
  // Wait for the one-page document; stop early if the start page shows an error.
  let found=null,shownError='';
  const end=Date.now()+20000;
  while(Date.now()<end&&!found&&!shownError){
   for(const e of editors().reverse()){
    try{const s=await e.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
     if(s&&s.pages.length===1&&await e.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)){ed=e;found=s;break}}catch{}
   }
   if(!found&&ed){try{shownError=await ed.executeJavaScript('document.querySelector(".kpdf-error")?.textContent||""',true)}catch{}}
   if(!found&&!shownError)await pause(100);
  }
  if(shownError)return finish(1,'FAIL APP_OPEN_FAILED','WIC decoded the fixture but the app showed an error: '+JSON.stringify(shownError.slice(0,200)));
  if(!found)return finish(1,'FAIL APP_OPEN_FAILED','WIC decoded the fixture but no one-page document appeared within 20s');
  if(found.name!=='quadrants-64x48.pdf')return finish(1,'FAIL APP_OPEN_FAILED','WIC decoded the fixture but the app named the page «'+found.name+'»');
  const ratio=found.pages[0].w/found.pages[0].h,want=W/H;
  if(Math.abs(ratio-want)/want>0.02)return finish(1,'FAIL APP_OPEN_FAILED','page '+found.pages[0].w+'x'+found.pages[0].h+' does not keep the '+W+'x'+H+' HEIC shape');
  await pause(700);
  const px=await ed.executeJavaScript(`(()=>{const c=document.querySelector('.kpdf-sheet[data-index="0"] canvas');if(!c)return null;const g=c.getContext('2d');
   return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([fx,fy])=>{const d=g.getImageData(Math.floor(c.width*fx),Math.floor(c.height*fy),1,1).data;return [d[0],d[1],d[2]]})})()`,true);
  const quadrants=[['red',p=>p[0]>150&&p[1]<120&&p[2]<120],['green',p=>p[1]>120&&p[0]<120&&p[2]<140],['blue',p=>p[2]>150&&p[0]<120&&p[1]<150],['yellow',p=>p[0]>170&&p[1]>140&&p[2]<120]];
  if(!Array.isArray(px)||px.length!==4)return finish(1,'FAIL APP_OPEN_FAILED','the HEIC page canvas is missing');
  for(let i=0;i<quadrants.length;i++){
   const [name,ok]=quadrants[i];
   if(!ok(px[i]))return finish(1,'FAIL APP_OPEN_FAILED','HEIC quadrant '+name+' is not drawn on the page: '+JSON.stringify(px));
  }
  clearTimeout(deadline);
  finish(0,'PASS pdf HEIC WIC','WIC decoded '+W+'x'+H+' HEIC -> PNG, and the app opened «'+found.name+'» ('+found.pages[0].w.toFixed(1)+'x'+found.pages[0].h.toFixed(1)+' pt, quadrants '+JSON.stringify(px)+')');
 }catch(error){
  clearTimeout(deadline);
  finish(1,'FAIL APP_OPEN_FAILED','WIC decoded the fixture but the app check failed: '+String(error&&error.message||error).slice(0,300));
 }
}
