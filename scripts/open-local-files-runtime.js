'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Opening a file on the computer with KINAN, as Chrome does it (owner 2026-12-09: saved HTML pages, PDF files and every file
// Chrome opens, chosen with «Open with», a double-click when KINAN is the default, a file dropped on the exe or a path on the
// command line). Real Electron, an isolated profile, files in a folder whose name has Arabic letters, spaces and «#».
//  first run:     a cold start with a saved page in argv opens it as a file:// tab: relative stylesheet and picture load,
//                 a link to the next saved page opens it in the same tab; then a second launch (KINAN already running) with
//                 several files (a PDF, a relative path against the launch folder, a file:// address, a picture, text, JSON,
//                 SVG, MHTML) opens each in a tab of the window in front, the PDF in Chromium's viewer (not a download, not
//                 the editor); a flag and a missing file open nothing; the session saved on disk keeps the file tabs.
//  --restore run: a saved session with a file tab is restored with that tab (it used to be dropped).
const {app,BrowserWindow,webContents}=require('electron'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const RESTORE=process.argv.includes('--restore');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-open-files-'));
const profile=path.join(dir,'profile');fs.mkdirSync(profile);
app.setPath('userData',profile);app.setPath('downloads',path.join(dir,'downloads'));
app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const files=path.join(dir,'مجلد محفوظ #1');fs.mkdirSync(files);
const at=name=>path.join(files,name),url=name=>pathToFileURL(at(name)).href;
// 2×2 red PNG.
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==','base64');
fs.writeFileSync(at('style.css'),'body{color:rgb(1, 2, 3)}');
fs.writeFileSync(at('صورة.png'),PNG);
fs.writeFileSync(at('صفحة محفوظة.html'),'<!doctype html><meta charset="utf-8"><title>صفحة محفوظة</title><link rel="stylesheet" href="style.css">'+
 '<img id="pic" src="%D8%B5%D9%88%D8%B1%D8%A9.png"><a id="next" href="الصفحة التالية.htm">التالية</a>');
fs.writeFileSync(at('الصفحة التالية.htm'),'<!doctype html><meta charset="utf-8"><title>التالية</title><p>2</p>');
fs.writeFileSync(at('ملف.txt'),'نص عادي');
fs.writeFileSync(at('data.json'),'{"ok":true}');
fs.writeFileSync(at('رسم.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>رسم</title><rect width="10" height="10"/></svg>');
fs.writeFileSync(at('archive.mhtml'),['From: <Saved by Blink>','Subject: MHTML page','MIME-Version: 1.0',
 'Content-Type: multipart/related; type="text/html"; boundary="----B"','','------B','Content-Type: text/html','Content-Location: https://example.test/',
 '','<html><head><title>MHTML page</title></head><body><p id="m">mhtml</p></body></html>','------B--',''].join('\r\n'));
{ // A one-page PDF with correct xref offsets.
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'];
 let body='%PDF-1.4\n';const offsets=[];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(body));body+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});
 const xref=Buffer.byteLength(body);
 body+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
  'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 fs.writeFileSync(at('مستند مهم.pdf'),body);
}
const dataFile=path.join(profile,'kinan-data.json');
if(RESTORE)fs.writeFileSync(dataFile,JSON.stringify({startupMode:'restore',sessionWindows:[{activeIndex:1,groups:[],tabs:[
 {url:'https://example.test/',title:'web'},{url:url('صفحة محفوظة.html'),title:'صفحة محفوظة'}]}]}));
else{
 fs.writeFileSync(dataFile,JSON.stringify({startupMode:'home'}));
 process.argv.push(at('صفحة محفوظة.html'));
}
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){const end=Date.now()+ms;let last;while(Date.now()<end){try{if(await fn())return}catch(e){last=e}await pause(50)}throw Error('Timeout '+label+(last?' ('+last.message+')':''))}
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL open local files deadline\n');app.exit(1)},110000);
const shells=()=>BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.webContents.getURL().endsWith('/ui/index.html'));
const tabsOf=w=>w.webContents.executeJavaScript('window.kinan.state().then(s=>JSON.stringify(s.tabs.map(t=>({id:t.id,url:t.url,active:t.id===s.activeId}))))').then(JSON.parse);
const pageAt=href=>webContents.getAllWebContents().find(wc=>!wc.isDestroyed()&&wc.getURL()===href);
// An MHTML archive runs no script (Chromium sandboxes it), so it is judged by its title.
const loaded=async href=>{const wc=pageAt(href);if(!wc||wc.isLoading())return false;return /\.mhtml$/.test(href)?wc.getTitle()==='MHTML page':await wc.executeJavaScript('document.readyState')==='complete'};
const done=(ok,message)=>{clearTimeout(deadline);fs.writeSync(ok?1:2,message+'\n');try{fs.rmSync(dir,{recursive:true,force:true})}catch{}app.exit(ok?0:1)};
(async()=>{try{
 await app.whenReady();
 await until('main window',()=>shells().length===1);
 const win=shells()[0];
 await until('shell ready',()=>win.webContents.executeJavaScript('typeof window.kinan!=="undefined"&&window.kinan.state().then(s=>s.tabs.length>0)'));
 if(RESTORE){
  await until('restored file tab',async()=>(await tabsOf(win)).some(t=>t.url===url('صفحة محفوظة.html')&&t.active));
  await until('restored file page loads',()=>loaded(url('صفحة محفوظة.html')));
  done(true,'PASS open local files (restore): a saved session keeps its file:// tab and reopens it.');return;
 }
 const first=url('صفحة محفوظة.html');
 await until('cold launch opens the saved page as a file tab',async()=>(await tabsOf(win)).some(t=>t.url===first&&t.active),25000);
 await until('saved page loads',()=>loaded(first));
 const page=pageAt(first);
 assert.equal(page.getTitle(),'صفحة محفوظة');
 assert.equal(await page.executeJavaScript('getComputedStyle(document.body).color'),'rgb(1, 2, 3)','relative stylesheet next to the saved page loads');
 await until('relative picture loads',()=>page.executeJavaScript('document.getElementById("pic").complete&&document.getElementById("pic").naturalWidth===2'));
 await page.executeJavaScript('document.getElementById("next").click()',true);
 await until('a link to the next saved page opens it in the same tab',async()=>(await tabsOf(win)).some(t=>t.url===url('الصفحة التالية.htm')&&t.active));
 await until('next saved page loads',()=>loaded(url('الصفحة التالية.htm')));
 const before=(await tabsOf(win)).length;
 const downloads=[];for(const wc of webContents.getAllWebContents())try{wc.session.on('will-download',(_e,item)=>downloads.push(item.getFilename()))}catch{}
 const devArgv=[process.execPath,path.join(__dirname,'open-local-files-runtime.js')];
 app.emit('second-instance',{},[...devArgv,'--kinan-unknown-flag',at('مستند مهم.pdf'),'صورة.png',url('رسم.svg'),at('ملف.txt'),at('data.json'),at('archive.mhtml'),at('غير موجود.html')],files,{});
 const wanted=['مستند مهم.pdf','صورة.png','رسم.svg','ملف.txt','data.json','archive.mhtml'].map(url);
 await until('second launch opens every file in a tab of the window in front',async()=>{const tabs=await tabsOf(win);return wanted.every(u=>tabs.some(t=>t.url===u))},25000);
 const tabs=await tabsOf(win);
 assert.equal(tabs.length,before+wanted.length,'one tab per existing file; the flag and the missing file open nothing: '+JSON.stringify(tabs.map(t=>t.url)));
 assert.equal(shells().length,1,'no second window while one is open');
 // Background tabs load when selected (kinan.activate, as a click on the tab).
 for(const u of wanted){const t=tabs.find(x=>x.url===u);await win.webContents.executeJavaScript('window.kinan.activate('+t.id+')');await until('loads '+decodeURIComponent(u),()=>loaded(u))}
 const pdf=pageAt(url('مستند مهم.pdf'));
 assert.equal(await pdf.executeJavaScript('document.contentType'),'application/pdf','the PDF opens in Chromium\'s viewer');
 assert.equal(await pageAt(url('صورة.png')).executeJavaScript('document.images[0]?.naturalWidth'),2,'a picture opens as itself');
 assert.match(await pageAt(url('ملف.txt')).executeJavaScript('document.body.innerText'),/نص عادي/,'text opens as text (UTF-8)');
 assert.match(await pageAt(url('data.json')).executeJavaScript('document.body.innerText'),/"ok"/);
 assert.equal(await pageAt(url('رسم.svg')).executeJavaScript('document.documentElement.localName'),'svg');
 assert.equal(pageAt(url('archive.mhtml')).getTitle(),'MHTML page','a saved MHTML page opens as the page, not as text or a download');
 assert.deepEqual(downloads,[],'nothing was downloaded');
 await until('saved session keeps the file tabs',async()=>{try{const s=(await readFixtureProfile(profile)).sessionWindows||[];return s.some(w=>w.tabs.some(t=>t.url===url('مستند مهم.pdf')))}catch{return false}},15000);
 done(true,'PASS open local files: cold start with a saved page (Arabic/space/# path, relative CSS and picture, local link), second launch with PDF (viewer), relative path, file:// address, PNG, TXT, JSON, SVG, MHTML; flags and missing files ignored; no download; session keeps file tabs.');
}catch(e){done(false,'FAIL open local files '+(e.stack||e))}})();
