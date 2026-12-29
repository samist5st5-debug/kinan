'use strict';
// «فتح باستخدام» KINAN (owner 2026-12-12): a picture opens in KINAN's picture editor, a PDF in KINAN's PDF editor, other
// files as tabs. Checked in a real KINAN: a cold start with a JPG, a PDF and a text file on its command line (as Windows
// starts it from «Open with»), then a second launch (app 'second-instance', as Windows hands it to the running KINAN)
// with a PNG and another PDF; then the PDF editor add-on switched off: a PDF opens as an ordinary tab. The picture
// editor shows the file's own pixels and its name; «حفظ» writes beside the original. Not a Windows test.
// Run: electron scripts/editor-open-with-runtime.js   (Linux without a screen: xvfb-run -a …)
const {app,BrowserWindow,webContents,nativeImage}=require('electron');
require('./capture-quiet-env.js');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-open-with-'));
const profile=path.join(temp,'profile'),downloads=path.join(temp,'downloads'),files=path.join(temp,'ملفاتي');
for(const d of [profile,downloads,files])fs.mkdirSync(d,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',captureAfter:'save'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const PDFLib=require('../vendor/pdf/pdf-lib.min.js');
function picture(w,h,rgb){const b=Buffer.alloc(w*h*4);for(let i=0;i<b.length;i+=4){b[i]=rgb[2];b[i+1]=rgb[1];b[i+2]=rgb[0];b[i+3]=255}return nativeImage.createFromBitmap(b,{width:w,height:h})}
const JPG=path.join(files,'رحلة جدة.jpg'),PNG=path.join(files,'لقطة #2.png'),TXT=path.join(files,'notes.txt'),PDF1=path.join(files,'عقد.pdf'),PDF2=path.join(files,'invoice 2026.pdf'),PDF3=path.join(files,'third.pdf');
fs.writeFileSync(JPG,picture(320,200,[30,120,220]).toJPEG(92));fs.writeFileSync(PNG,picture(200,120,[220,60,60]).toPNG());fs.writeFileSync(TXT,'hello');
// cold start: the files on the command line, as Windows passes them (electron <script> <files…> in development)
process.argv.push(JPG,PDF1,TXT);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const editorNames=()=>Promise.all(editors().map(w=>w.executeJavaScript('window.__kpdfState&&window.__kpdfState().name',true).catch(()=>null)));
let passed=0,failed=0;
async function step(name,fn){try{const note=await fn();passed++;console.log('  ok   '+name+(note?'  — '+note:''))}catch(e){failed++;console.log('  FAIL '+name+'  — '+String(e&&e.stack||e).slice(0,500))}}
(async()=>{
 const mk=async(file,label)=>{const d=await PDFLib.PDFDocument.create();d.addPage([300,200]).drawText(label,{x:40,y:100,size:20});fs.writeFileSync(file,await d.save())};
 await mk(PDF1,'one');await mk(PDF2,'two');await mk(PDF3,'three');
 require('../electron/main.js');
 await app.whenReady();
 let win;await until('the window',()=>{win=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));return win});
 const js=code=>win.webContents.executeJavaScript(code,true);
 await until('the shell',()=>js('typeof KinanEditor!=="undefined"&&typeof browser==="object"'),20000);
 const tabs=()=>js('browser.tabs.map(t=>({url:t.url||"",title:t.title||""}))');
 await step('cold start: the JPG opens in the picture editor, with its own pixels and name',async()=>{
  const s=await until('picture editor open',async()=>{const s=await js('KinanEditor.state()');return s.open&&s.width?s:null});
  assert.equal(s.width,320);assert.equal(s.height,200);assert.equal(s.file,true,'the editor has no file token (saving would not go beside the original)');
  const px=await js('(()=>{const c=KinanEditor._qa.picture();const d=c.getContext("2d").getImageData(160,100,1,1).data;return [d[0],d[1],d[2]]})()');
  assert.ok(Math.abs(px[0]-30)<12&&Math.abs(px[1]-120)<12&&Math.abs(px[2]-220)<12,'pixels '+px);
  return '320x200, '+px.join(',');
 });
 await step('cold start: the PDF opens in KINAN\'s PDF editor, the text file as a tab',async()=>{
  await until('PDF editor with عقد.pdf',async()=>(await editorNames()).includes(path.basename(PDF1)));
  const t=await tabs();assert.ok(t.some(x=>/notes\.txt$/.test(decodeURIComponent(x.url))),'the text file is not a tab: '+JSON.stringify(t));
  assert.ok(!t.some(x=>/^file:.*\.(pdf|jpg)$/i.test(decodeURIComponent(x.url))),'a PDF or the picture opened as a file tab: '+JSON.stringify(t));
  return 'editor: '+path.basename(PDF1);
 });
 await step('«حفظ» on the opened picture writes beside the original',async()=>{
  await js('(()=>{document.querySelector("[data-editor-tool=\\"pen\\"]").click();return 1})()');
  await js('KinanEditor.close()');
  // the edit itself is covered by check:kinan-editor-tools; here only the destination of a launched file
  const r=await require('../electron/editor-files.js').readPicture(JPG);assert.ok(r.ok);
  win.webContents.send('kinan:open-image-editor',{dataUrl:r.dataUrl,name:r.name,token:r.token});
  await until('editor',async()=>(await js('KinanEditor.state()')).open);
  await js('(async()=>{const b=document.querySelector("#captureEditorSave");b.click();return 1})()');
  await until('a file beside the original',()=>fs.readdirSync(files).some(f=>/^رحلة جدة-edit\.jpg$/.test(f)),8000);
  return fs.readdirSync(files).filter(f=>/-edit/.test(f)).join(', ');
 });
 await step('second launch: a PNG to the picture editor, a PDF to the PDF editor, in the running window',async()=>{
  await until('editor closed',async()=>!(await js('KinanEditor.state()')).open,4000).catch(()=>js('KinanEditor.close()'));
  const windows=BrowserWindow.getAllWindows().length;
  app.emit('second-instance',{},[process.execPath,process.argv[1],PNG,PDF2],files,{});
  const s=await until('picture editor with the PNG',async()=>{const s=await js('KinanEditor.state()');return s.open&&s.width===200?s:null});
  await until('PDF editor with invoice 2026.pdf',async()=>(await editorNames()).includes(path.basename(PDF2)));
  assert.equal(BrowserWindow.getAllWindows().length,windows,'a new window opened');
  return s.width+'x'+s.height+' and '+path.basename(PDF2);
 });
 await step('the PDF editor add-on switched off: a PDF opens as an ordinary tab',async()=>{
  await js('KinanEditor.close()');
  // The switch in Settings › Add-ons, as the person flips it (the same steps as pdf-editor-features-runtime.js).
  await js('kex.openSettings("extensions")');await until('card',()=>js('!!document.querySelector(\'[data-kx-pref="pdfEditorEnabled"]\')'),8000);
  await js(`(()=>{const x=document.querySelector('[data-kx-pref="pdfEditorEnabled"]');if(x.checked)x.click();return true})()`);
  assert.equal(await js('pref.pdfEditorEnabled'),false,'the switch did not turn the add-on off');
  const before=(await editorNames()).length;
  app.emit('second-instance',{},[process.execPath,process.argv[1],PDF3],files,{});
  await until('a tab for third.pdf',async()=>(await tabs()).some(x=>/third\.pdf$/.test(decodeURIComponent(x.url))));
  assert.equal((await editorNames()).length,before,'it went to the editor anyway');
  return 'tab';
 });
 console.log(`\n${passed} passed, ${failed} failed`);
 app.exit(failed?1:0);
})().catch(e=>{console.error('stopped:',e);app.exit(1)});
