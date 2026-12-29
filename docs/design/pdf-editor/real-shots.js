'use strict';
// Screenshots of the REAL PDF editor (not the mock): KINAN itself with a throwaway profile and no network, the editor
// fixtures (scripts/pdf-editor-fixtures.js) opened through the editor's own open button (the dialog is stubbed), filled
// with real key and pointer input. Saves 1440×900 captures at scale 1 to ../shots/real-*.png, the two saved PDFs to
// $KPDF_SAVED_DIR (if set), and writes text samples for contrast.py to $MEASURE (if set). Not part of npm run check.
//   ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node_modules/.bin/electron docs/design/pdf-editor/real-shots.js
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const ROOT=path.join(__dirname,'..','..','..'),OUT=path.join(__dirname,'shots');
const {app,BrowserWindow,dialog,webContents}=require('electron');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-real-'));
const profile=path.join(temp,'profile'),files=path.join(temp,'files');fs.mkdirSync(profile,{recursive:true});fs.mkdirSync(files,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',files);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('force-device-scale-factor','1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require(path.join(ROOT,'electron/service-fetch.js')).createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null,nextSave=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showSaveDialog=async()=>{const f=nextSave;nextSave=null;return f?{canceled:false,filePath:f}:{canceled:true}};
dialog.showMessageBoxSync=()=>1;
require(path.join(ROOT,'electron/main.js'));
const {makeFixtures}=require(path.join(ROOT,'scripts/pdf-editor-fixtures.js'));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=c=>win.webContents.executeJavaScript(c,true);
async function until(fn,ms=60000){const e=Date.now()+ms;let last;while(Date.now()<e){try{const v=await fn();if(v)return v}catch(err){last=err}await pause(80)}throw Error('timeout '+(last?.message||''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const mouse=(wc,type,x,y,extra={})=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(140)}
async function rectOf(wc,sel){return until(()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();return r.width?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function click(wc,sel){const r=await rectOf(wc,sel);await clickAt(wc,r.x+r.w/2,r.y+r.h/2)}
const key=(wc,keyCode,modifiers=[])=>{wc.sendInputEvent({type:'keyDown',keyCode,modifiers});wc.sendInputEvent({type:'keyUp',keyCode,modifiers})};
async function type(wc,text){wc.focus();await wc.insertText(text);await pause(80)}
// A page point (PDF points from the page's top-left) on screen, without scrolling.
const at=(wc,i,x,y)=>wc.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="${i}"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect(),py=r.top+${y}*z;if(py<m.top+40||py>m.bottom-40)main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true);
async function openEditor(file){
 const before=new Set(editors().map(w=>w.id));
 await js('kinan.pdfEditorOpen({})');
 const wc=await until(()=>editors().find(w=>!before.has(w.id)&&!w.isLoading()));
 nextOpen=file;await click(wc,'[data-act="open-file"]');
 await until(async()=>{const s=await state(wc);return s&&s.name===path.basename(file)&&await wc.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)});
 await pause(600);return wc;
}
// The editor of the tab in front: the one whose view is in the window and visible.
async function activeEditor(){const views=win.contentView.children.filter(v=>editors().includes(v.webContents)&&v.getVisible?.()!==false);return views.at(-1)?.webContents||editors().at(-1)}
async function shot(name){
 await js("document.getElementById('notice')&&(document.getElementById('notice').hidden=true);document.querySelectorAll('.capture-toast,.kx-toast').forEach(n=>n.hidden=true);1");
 for(const wc of editors())await wc.executeJavaScript("document.querySelectorAll('.kpdf-toast').forEach(n=>n.remove());1",true).catch(()=>{});
 await pause(400);
 const img=await win.webContents.capturePage();
 // The editor is its own view above the shell: the window picture is the shell; the page area is the editor's.
 const ed=await activeEditor();
 let page=null;try{page=await ed.capturePage()}catch{}
 const out=path.join(OUT,'real-'+name+'.png');
 fs.writeFileSync(out,await composite(img,page,ed));
 console.log('saved',out);
}
// Shell picture with the editor's view drawn into its place (the window capture does not include child views).
async function composite(shellImg,pageImg,ed){
 if(!pageImg)return shellImg.toPNG();
 const view=win.contentView.children.find(v=>v.webContents===ed);
 const b=view?view.getBounds():{x:0,y:0};
 const helper=new BrowserWindow({show:false,width:1440,height:900,webPreferences:{sandbox:true,contextIsolation:true,offscreen:false}});
 await helper.loadURL('about:blank');
 const data=await helper.webContents.executeJavaScript(`(async()=>{const c=document.createElement('canvas');c.width=1440;c.height=900;const g=c.getContext('2d');
  const load=src=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=src});
  g.drawImage(await load(${JSON.stringify(shellImg.toDataURL())}),0,0);g.drawImage(await load(${JSON.stringify(pageImg.toDataURL())}),${b.x},${b.y});return c.toDataURL('image/png')})()`,true);
 helper.destroy();
 return Buffer.from(data.split(',')[1],'base64');
}
async function setLook(lang,theme){await js(`setLanguage('${lang}');setTheme('${theme}');1`);await pause(1500)}
async function fillForm(ed){
 const fill=async(name,text)=>{await click(ed,'.kpdf-field[data-field="'+name+'"]');await type(ed,text);key(ed,'Tab');await pause(120)};
 await fill('full_name','سامي محفوظ سالم 047585758');await fill('phone','047585758');await fill('company','اسم الشركة Kinan Tech للتقنية');
 await click(ed,'.kpdf-field[data-field="savings"]');await click(ed,'.kpdf-field[data-field="kind"][data-export="business"]');
 await ed.executeJavaScript(`(()=>{const el=document.querySelector('.kpdf-field[data-field="city"]');el.value='جدة';el.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`,true);
 await ed.executeJavaScript('document.querySelector("#kpdfMain").scrollTop=0;1',true);await pause(200);
 for(const [tool,x,y] of [['check',505,520],['cross',505,560]]){await click(ed,'.kpdf-toolbar [data-tool="'+tool+'"]');const p=await at(ed,0,x,y);await clickAt(ed,p.x,p.y)}
 await click(ed,'.kpdf-toolbar [data-act="more"]');await click(ed,'.kpdf-menu [data-tool="rect"]');
 {const a=await at(ed,0,60,500),b={x:a.x+240*a.z,y:a.y+90*a.z};mouse(ed,'mouseMove',a.x,a.y);mouse(ed,'mouseDown',a.x,a.y);for(let i=1;i<=6;i++){mouse(ed,'mouseMove',a.x+(b.x-a.x)*i/6,a.y+(b.y-a.y)*i/6,{modifiers:['leftbuttondown']});await pause(25)}mouse(ed,'mouseUp',b.x,b.y);await pause(150)}
 await click(ed,'.kpdf-toolbar [data-tool="text"]');{const p=await at(ed,0,70,625);await clickAt(ed,p.x,p.y)}
 await type(ed,'الاسم: سامي محفوظ سالم 047585758');key(ed,'Escape');await pause(200);
 await click(ed,'.kpdf-toolbar [data-tool="select"]');
}
app.whenReady().then(async()=>{
 try{
  fs.mkdirSync(OUT,{recursive:true});
  const fx=await makeFixtures(path.join(temp,'fixtures'));
  const FORM=path.join(files,'نموذج فتح حساب.pdf');fs.copyFileSync(fx.form,FORM);
  const PLAIN=path.join(files,'plain.pdf');fs.copyFileSync(fx.plain,PLAIN);
  win=await until(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
  win.setBounds({x:0,y:0,width:1440,height:900});win.setContentSize(1440,900);
  await until(()=>js("typeof browser!=='undefined'&&!!browser.activeId"));
  await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());1");
  await setLook('ar','soft');
  let ed=await openEditor(FORM);
  await fillForm(ed);
  // AR light: fields panel, a text box selected with its format bar.
  {const r=await rectOf(ed,'.kpdf-item-text');await clickAt(ed,r.x+r.w/2,r.y+r.h/2)}
  await shot('ar-light');
  // The filled form with the marks, nothing selected.
  key(ed,'Escape');await ed.executeJavaScript('document.activeElement?.blur?.();1',true);await pause(200);
  await shot('form-filled');
  if(process.env.KPDF_SAVED_DIR){
   fs.mkdirSync(process.env.KPDF_SAVED_DIR,{recursive:true});
   const copy=path.join(process.env.KPDF_SAVED_DIR,'saved-copy.pdf');nextSave=copy;await click(ed,'.kpdf-toolbar [data-act="copy"]');await until(()=>fs.existsSync(copy));
   ed.focus();key(ed,'S',['control']);await until(async()=>!(await state(ed)).dirty);
   fs.copyFileSync(FORM,path.join(process.env.KPDF_SAVED_DIR,'saved-over.pdf'));
  }
  // AR dark: the text panel.
  await setLook('ar','midnight');
  await click(ed,'.kpdf-seg [data-panel="text"]');await pause(500);
  await shot('ar-dark');
  // EN light: the pages panel of the plain file.
  await setLook('en','soft');
  ed=await openEditor(PLAIN);
  await click(ed,'.kpdf-seg [data-panel="pages"]');await pause(800);
  await shot('en-light');
  // Settings › Add-ons card, Arabic light.
  await setLook('ar','soft');
  await js("kex.openSettings('extensions');1");await pause(1200);
  // The card opened (its switches, Downloads and viewer rows, shortcut and privacy line), the language toast gone.
  await js("(()=>{const c=document.querySelector('[data-kx-addon=\"pdfEditor\"]');const b=c&&c.querySelector('.kx-group-toggle');if(b&&b.getAttribute('aria-expanded')!=='true')b.click();return 1})()");await pause(800);
  await js("document.querySelector('[data-kx-addon=\"pdfEditor\"]')?.scrollIntoView({block:'center'});document.querySelectorAll('.kx-toast,.toast,#notice').forEach(n=>n.hidden=true);1");await pause(2500);
  {const img=await win.webContents.capturePage();fs.writeFileSync(path.join(OUT,'real-settings-ar-light.png'),img.toPNG());console.log('saved real-settings-ar-light')}
  app.exit(0);
 }catch(e){console.error(e);app.exit(1)}
});
