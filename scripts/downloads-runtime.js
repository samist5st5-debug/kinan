'use strict';
// Real Electron check of downloads: a slow transfer from a local server shows a progress ring on the toolbar
// button, the pause / resume / cancel buttons (in the popover and in the manager) really control it, and the
// finished file is complete. Files go to a temporary folder.
const {app,BrowserWindow,webContents}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dl-qa-')),downloads=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dl-files-'));
app.setPath('userData',profile);app.setPath('downloads',downloads);app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// KINAN's message boxes are drawn in the shell: answered here with the first button (Download), and recorded.
const asked=[];require('../electron/kinan-dialog.js').showMessageBox=(...a)=>{asked.push(a.find(x=>x&&x.buttons)||{});return Promise.resolve({response:0})};
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const CHUNK=20*1024,CHUNKS=50;
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 const until=async(label,test,limit=240)=>{for(let i=0;i<limit;i++){if(await test())return;await wait(50)}throw Error('Timed out: '+label)};
 const server=http.createServer((req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><meta charset=utf-8><body style="font:16px sans-serif">'+[['dl1','/slow1.bin'],['dl2','/slow2.bin'],['dl3','/slow3.bin'],['dl4','/fast4.bin'],['dl5','/broken5.bin']].map(([id,href])=>'<p><a id='+id+' href="'+href+'" download style="display:block;padding:12px">'+id+'</a></p>').join(''))}
  if(req.url==='/fast4.bin'){res.writeHead(200,{'content-type':'application/octet-stream','content-length':2048});return res.end(Buffer.alloc(2048,7))}
  if(req.url==='/broken5.bin'){res.writeHead(200,{'content-type':'application/octet-stream','content-length':200000});res.write(Buffer.alloc(30000,1));setTimeout(()=>res.destroy(),300);return}
  const m=/^\/slow(\d)\.bin/.exec(req.url);if(!m){res.writeHead(404);return res.end()}
  res.writeHead(200,{'content-type':'application/octet-stream','content-length':CHUNK*CHUNKS});
  let sent=0;const timer=setInterval(()=>{if(sent>=CHUNKS){clearInterval(timer);return res.end()}sent++;res.write(Buffer.alloc(CHUNK,sent))},110);
  res.on('close',()=>clearInterval(timer));
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 win.setBounds({x:0,y:0,width:1400,height:800});
 const id=await js('kinan.newTab('+JSON.stringify(base+'/')+')');await wait(1500);
 const tab=webContents.getAllWebContents().find(w=>w.getURL()===base+'/');
 const clickLink=async key=>{
  await js('kinan.activate('+id+')');await wait(250);
  const at=await tab.executeJavaScript(`(()=>{const r=document.getElementById(${JSON.stringify(key)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  tab.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);
  tab.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});tab.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
 };
 const list=()=>js('kinan.state()').then(s=>s.downloads);
 const byName=async name=>(await list()).find(d=>d.filename.startsWith(name));
 const ring=()=>js('(()=>{const b=document.getElementById("downloadsToolbar");return{ring:b.classList.contains("has-ring"),paused:b.classList.contains("is-paused"),active:b.classList.contains("has-active"),spin:b.classList.contains("is-indeterminate"),percent:Number(b.style.getPropertyValue("--download-percent")||0),visible:getComputedStyle(b.querySelector(".download-line")).display,badge:document.getElementById("downloadCount").textContent}})()');
 const pressPopover=async action=>{
  await js('(()=>{const p=document.getElementById("downloadsPopover"),b=document.getElementById("downloadsToolbar");if(!p.hidden&&p.classList.contains("is-single"))b.click();if(p.hidden)b.click()})()'); // the full list (the one opened by itself shows one file)
  await until('popover '+action,()=>js('!!document.querySelector("#downloadsPopover [data-recent-download=\\"'+action+'\\"]")'));
  await js('document.querySelector("#downloadsPopover [data-recent-download=\\"'+action+'\\"]").click()');
 };
 // 1. A running download: the ring shows its progress.
 assert.deepEqual(await ring(),{ring:false,paused:false,active:false,spin:false,percent:0,visible:'none',badge:''},'No ring while nothing downloads');
 await clickLink('dl1');
 await until('download starts',async()=>{const d=await byName('slow1');return d?.status==='progressing'&&d.received>0});
 await until('ring shows',async()=>{const r=await ring();return r.ring&&r.visible==='block'&&r.percent>0&&r.active&&r.badge==='1'});
 let r=await ring();assert(!r.paused&&!r.spin&&r.percent<100,'The ring is a progress ring, not a spinner ('+JSON.stringify(r)+')');
 const first=await ring();await wait(900);const later=await ring();assert(later.percent>=first.percent,'The ring only grows');
 // 2. Pause from the popover: the transfer stops and the ring stands still.
 await pressPopover('pause');
 await until('paused',async()=>(await byName('slow1'))?.status==='paused');
 const frozen=(await byName('slow1')).received;await wait(1000);
 assert.equal((await byName('slow1')).received,frozen,'A paused download receives nothing more');
 await until('ring paused',async()=>{const x=await ring();return x.paused&&x.ring&&x.badge===''});
 // 3. Resume: it continues from where it stopped and finishes with every byte.
 await pressPopover('resume');
 await until('progressing again',async()=>(await byName('slow1'))?.status==='progressing');
 await until('received more',async()=>(await byName('slow1')).received>frozen);
 await until('completed',async()=>(await byName('slow1'))?.status==='completed',360);
 const done=await byName('slow1');assert(done.path&&fs.existsSync(done.path),'The file exists');
 assert.equal(fs.statSync(done.path).size,CHUNK*CHUNKS,'The file is complete after pause and resume');
 await until('ring gone',async()=>!(await ring()).ring);
 // 3b. A finished download can be dragged out of the list: the list starts a real file drag of that very file.
 let dragged=null;win.webContents.startDrag=item=>{dragged=item};
 await js('(()=>{const p=document.getElementById("downloadsPopover"),b=document.getElementById("downloadsToolbar");if(!p.hidden&&p.classList.contains("is-single"))b.click();if(p.hidden)b.click()})()'); // the full list (the one opened by itself shows one file)
 await until('draggable row',()=>js('!!document.querySelector("#downloadsPopover .recent-download-row[data-drag-download]")'));
 const prevented=await js('(()=>{const n=document.querySelector("#downloadsPopover .recent-download-row[data-drag-download]");const e=new DragEvent("dragstart",{bubbles:true,cancelable:true});n.dispatchEvent(e);return e.defaultPrevented})()');
 await until('drag started',()=>!!dragged);
 assert(prevented,'The browser takes over the drag');assert.equal(dragged.file,done.path,'The dragged file is the downloaded file');assert(dragged.icon&&!dragged.icon.isEmpty(),'The drag has an icon');
 dragged=null;await js('kinan.downloadDragStart("nope")');await js('kinan.downloadDragStart("../../x")');await wait(300);
 assert.equal(dragged,null,'An unknown download cannot be dragged');
 // 4. Cancel from the popover.
 await clickLink('dl2');
 await until('second starts',async()=>(await byName('slow2'))?.status==='progressing');
 {const running=(await byName('slow2')).id,draggable=await js('[...new Set([...document.querySelectorAll("[data-drag-download]")].map(x=>x.dataset.dragDownload))]'); // the list now opens on the new download by itself
 assert(!draggable.includes(running)&&draggable.every(x=>x===done.id),'Only the finished download is draggable, not the one still running');}
 await pressPopover('cancel');
 await until('cancelled',async()=>{const d=await byName('slow2');return !d||d.status==='cancelled'||d.status==='interrupted'});
 await until('ring gone after cancel',async()=>!(await ring()).ring);
 assert(!fs.readdirSync(downloads).some(f=>f.startsWith('slow2')&&!f.endsWith('.crdownload')&&fs.statSync(path.join(downloads,f)).size===CHUNK*CHUNKS),'A cancelled download is not left as a finished file');
 // 5. The manager's buttons control a download the same way.
 await clickLink('dl3');
 await until('third starts',async()=>(await byName('slow3'))?.status==='progressing');
 await js('(()=>{const p=document.getElementById("downloadsPopover"),b=document.getElementById("downloadsToolbar");if(!p.hidden&&p.classList.contains("is-single"))b.click();if(p.hidden)b.click()})()'); // the full list (the one opened by itself shows one file)
 await until('history link',()=>js('!!document.querySelector("[data-download-history]")'));
 await js('document.querySelector("[data-download-history]").click()');
 await until('manager',()=>js('!!document.querySelector("#downloadManagerList [data-download-action=\\"pause\\"]")'));
 await js('document.querySelector("#downloadManagerList [data-download-action=\\"pause\\"]").click()');
 await until('paused in manager',async()=>(await byName('slow3'))?.status==='paused');
 await until('resume button in manager',()=>js('!!document.querySelector("#downloadManagerList [data-download-action=\\"resume\\"]")'));
 await js('document.querySelector("#downloadManagerList [data-download-action=\\"resume\\"]").click()');
 await until('resumed in manager',async()=>(await byName('slow3'))?.status==='progressing');
 await js('document.querySelector("#downloadManagerList [data-download-action=\\"cancel\\"]").click()');
 await until('cancelled in manager',async()=>{const d=await byName('slow3');return !d||['cancelled','interrupted'].includes(d.status)});
 // 6. What finished or failed while the list was closed stays on the button until the list is opened.
 const closePanels=async()=>{await js('closeDownloadsPopover();if(activeModal==="download-manager")closeDialog()');await wait(200)};
 const button=()=>js('(()=>{const b=document.getElementById("downloadsToolbar"),c=document.getElementById("downloadCount");return{done:b.classList.contains("has-done"),failed:b.classList.contains("has-failed"),ring:getComputedStyle(b.querySelector(".download-line")).display,badge:c.hidden?"":c.textContent,title:b.title,notice:document.getElementById("notice").hidden?"":document.getElementById("notice").textContent}})()');
 await closePanels();
 await clickLink('dl4');
 await until('fast download done',async()=>(await byName('fast4'))?.status==='completed');
 // Since 0.9.110 a finished download opens the recent list by itself (as in Chrome), so no marker is needed: the list is on screen.
 await until('list opens by itself when the file finishes',()=>js('!document.getElementById("downloadsPopover").hidden'));
 await until('no marker while the list is open',async()=>{const b=await button();return!b.done&&b.badge===''&&b.ring==='none'});
 await closePanels();
 await clickLink('dl5');
 await until('broken download interrupted',async()=>(await byName('broken5'))?.status==='interrupted');
 // A failed download opens the list by itself too (its notice alone is drawn under the page), so it needs no marker either.
 await until('list opens by itself when the download fails',()=>js('!document.getElementById("downloadsPopover").hidden'));
 await until('no red count while the list is open',async()=>{const b=await button();return!b.failed&&b.badge===''});
 {const failedId=(await byName('broken5')).id;assert(await js('!!document.querySelector("#downloadsPopover [data-dl-row=\\"'+failedId+'\\"]")'),'The open list shows the file that failed');}
 // A click on the page while the list is open closes the list and still starts the download (as in Chrome).
 await clickLink('dl4');
 await until('list closed by the page click',()=>js('document.getElementById("downloadsPopover").hidden'),240);
 // A download that finishes while the list is open needs no marker: it is on screen (the new download may already have opened it).
 await js('(()=>{const p=document.getElementById("downloadsPopover"),b=document.getElementById("downloadsToolbar");if(!p.hidden&&p.classList.contains("is-single"))b.click();if(p.hidden)b.click()})()'); // the full list (the one opened by itself shows one file)
 await until('fast download repeated',async()=>(await list()).filter(d=>d.filename.startsWith('fast4')).length>=2&&(await list()).filter(d=>d.filename.startsWith('fast4')).every(d=>d.status==='completed'));
 await wait(600);assert.equal((await button()).done,false,'Nothing is marked while the list is open');
 // Clicked downloads never raise the "multiple downloads" question (Chrome asks only for ones with no new click); only the "download again" one.
 assert(!asked.some(o=>/multiple files|عدة ملفات/.test(o.title||'')),'Clicked downloads are not asked about multiple downloads ('+asked.map(o=>o.title).join(' | ')+')');
 server.close();
 console.log('PASS downloads runtime: progress ring, pause stops the transfer, resume completes the file, cancel stops it, popover and manager buttons.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
