'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// «Save video as…» records the file where it was saved (owner 2026-12-06). A direct media save leaves the name to
// Chromium's own save dialog (DownloadItem.setSaveDialogOptions); the path given there is the answer. The list row
// used to keep the folder default (Downloads/three.webm, a file that never existed) or no path while the transfer ran,
// so Open and Show in folder pointed at the wrong file. Checked: the chosen path is the row's path while it runs and
// once completed, the row's name is the chosen file's name, Open / Show in folder open the chosen file, and nothing
// is written at Downloads/three.webm. The dialog is answered the way Chromium takes the answer: will-download, after
// KINAN's own handler, gives the item its path with setSavePath.
// Run: npm run check:save-video-path
const {app,BrowserWindow,Menu,shell}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-save-video-'));const downloads=path.join(profile,'Downloads'),chosenDir=path.join(profile,'Chosen folder');
fs.mkdirSync(downloads);fs.mkdirSync(chosenDir);app.setPath('userData',profile);app.setPath('downloads',downloads);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP kinan-fixture.test 127.0.0.1, MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let template=null;const nativeBuildMenu=Menu.buildFromTemplate;Menu.buildFromTemplate=items=>{const menu=nativeBuildMenu(items);menu.popup=()=>{template=items};return menu};
const opened=[];shell.openPath=async file=>{opened.push(['file',file]);return ''};shell.showItemInFolder=file=>{opened.push(['folder',file])};
const video=fs.readFileSync(path.join(__dirname,'fixtures/media/video.webm'));let held=null;
// The video is sent in two halves: the second only when the check says so, so the running row can be read.
const server=http.createServer((req,res)=>{const name=path.basename(new URL(req.url,'http://x').pathname);
 if(name==='three.webm'){res.writeHead(200,{'Content-Type':'video/webm','Content-Length':String(video.length)});
  if(req.method==='GET'&&req.headers.range===undefined&&!held){res.write(video.subarray(0,video.length>>1));held=res;return}
  return res.end(req.method==='HEAD'?undefined:video)}
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><style>video{display:block;width:320px;height:180px}</style><video controls src="/media/three.webm"></video>');
});
require('./native-page-menus.js');require('../electron/main.js');
const failures=[];let passed=0;const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(60)}throw Error('Timeout: '+label)}
app.whenReady().then(async()=>{try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://kinan-fixture.test:'+server.address().port;
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const js=c=>win.webContents.executeJavaScript(c,true);win.setBounds({x:0,y:0,width:1280,height:800});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kinan!=='undefined'"));
 const id=await js('kinan.newTab('+JSON.stringify(base+'/page')+')');let wc;
 await until('page',()=>{const v=win.contentView.children.find(v=>v.webContents&&v.webContents.getURL()===base+'/page'&&!v.webContents.isLoading());wc=v?.webContents;return !!wc});
 await until('video ready',()=>wc.executeJavaScript('document.querySelector("video").readyState>=1'));held=null;
 const chosen=path.join(chosenDir,'my clip.webm');let asked=null;
 wc.session.on('will-download',(_e,item)=>{if(!/three\.webm/.test(item.getURL()))return;asked=item.getSavePath();item.setSavePath(chosen)});
 const r=await wc.executeJavaScript('(()=>{const r=document.querySelector("video").getBoundingClientRect();return{x:Math.round(r.x+40),y:Math.round(r.y+40)}})()');
 wc.sendInputEvent({type:'mouseDown',button:'right',x:r.x,y:r.y,clickCount:1});wc.sendInputEvent({type:'mouseUp',button:'right',x:r.x,y:r.y,clickCount:1});
 await until('page menu',()=>!!template);
 const save=template.find(x=>/حفظ الفيديو|Save video/.test(x.label||''));check(!!save?.click,'the page menu has «Save video as…»');save.click();
 await until('download started',()=>asked!==null);
 check(asked==='','KINAN left the file name to the save dialog (no preset path, got '+JSON.stringify(asked)+')');
 const row=()=>js('kinan.state().then(s=>s.downloads.find(d=>/three\\.webm|my clip/.test(d.filename||"")||/three\\.webm/.test(d.url||"")))');
 await until('held half',()=>!!held);
 const running=await until('running row',async()=>{const d=await row();return d&&d.status==='progressing'&&d.received>0&&d});
 check(running.path===chosen,'while it runs the row shows the chosen path ('+running.path+')');
 check(running.filename==='my clip.webm','while it runs the row shows the chosen name ('+running.filename+')');
 held.end(video.subarray(video.length>>1));
 const done=await until('completed row',async()=>{const d=await row();return d&&d.status==='completed'&&d});
 check(done.path===chosen,'the completed row records the chosen path ('+done.path+')');
 check(done.filename==='my clip.webm','the completed row shows the chosen name ('+done.filename+')');
 check(fs.existsSync(chosen)&&fs.readFileSync(chosen).equals(video),'the video is saved at the chosen path, byte for byte');
 check(!fs.existsSync(path.join(downloads,'three.webm')),'nothing is written at Downloads/three.webm');
 check(fs.readdirSync(downloads).length===0,'the Downloads folder is left empty ('+fs.readdirSync(downloads).join(', ')+')');
 check(await js('kinan.downloadOpenFile('+JSON.stringify(done.id)+')')===true,'Open from the list succeeds');
 check(await js('kinan.downloadOpen('+JSON.stringify(done.id)+')')===true,'Show in folder from the list succeeds');
 check(opened.some(([k,f])=>k==='file'&&f===chosen),'Open opens the chosen file ('+JSON.stringify(opened)+')');
 check(opened.some(([k,f])=>k==='folder'&&f===chosen),'Show in folder shows the chosen file');
 check(!opened.some(([,f])=>f!==chosen),'nothing else is opened or shown');
 // persisted: the stored history row (what the list reads after a restart) has the chosen path too
 const stored=await until('persisted',async()=>{try{const s=(await readFixtureProfile(profile));return (s.downloads||[]).find(d=>d.id===done.id)}catch{return null}},8000).catch(()=>null);
 check(stored?.path===chosen,'the saved history keeps the chosen path ('+stored?.path+')');
 void id;console.log(`save video path: ${passed} passed, ${failures.length} failed`);server.close();app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
