'use strict';
// Real Electron check of downloads started from web pages (npm run check:downloads). A local server serves each kind
// of download a site uses; each is started by a real mouse click in a tab (sendInputEvent, so the page sees a user
// gesture) and must reach the downloads list as "completed" with every byte on disk:
//   plain link to a .zip / .exe, a PDF with Content-Disposition: attachment, Content-Disposition: attachment on text,
//   <a download>, a blob: made by script, a data: URL, a target=_blank link that downloads, a link inside an iframe,
//   a redirect to a file, window.open of a file, a large file (the fast multi-connection path, >= 4 MB),
//   and the same file clicked again (KINAN's "Download this file again?" box, answered in the shell).
// Then the list's buttons: open, show in folder, cancel, retry. Files go to a temporary folder.
// KINAN_DOWNLOAD_QA_JSON=<file> writes the per-case results there.
const {app,BrowserWindow,webContents,shell}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dlqa-')),downloads=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-dlqa-files-'));
app.setPath('userData',profile);app.setPath('downloads',downloads);app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('host-resolver-rules','MAP files.kinan-qa.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// Opening a file or its folder is recorded, not done.
const opened=[];shell.openPath=async p=>{opened.push(['open',p]);return ''};shell.showItemInFolder=p=>{opened.push(['folder',p])};
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const bytes=(n,fill)=>Buffer.alloc(n,fill);
const BIG=6*1048576;
// Click -> the download's row visible in the list above the page. Chrome shows its bubble at once; KINAN showed the
// list only when the file had finished (a slow or large file looked like the click did nothing).
const SHOW_MS=Number(process.env.KINAN_DOWNLOAD_QA_SHOW_MS)||300;
const results=[];
(async()=>{let code=1;try{
 await app.whenReady();let win;
 for(let i=0;i<300;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 const until=async(test,limit=160)=>{for(let i=0;i<limit;i++){try{if(await test())return true}catch{}await wait(50)}return false};
 // Native stacking follows the DOM update through asynchronous overlay IPC.
 const shellAbovePage=()=>until(()=>win.contentView.children.at(-1)?.webContents===win.webContents,7);
 let slowRelease=null;
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x'),p=u.pathname;if(process.env.KINAN_DOWNLOAD_QA_DEBUG)console.log('REQ',req.url);
  const page=(body)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<!doctype html><meta charset=utf-8><body style="font:16px sans-serif;margin:0">'+body)};
  if(p==='/')return page([
   ['zip','/files/archive.zip',''],['exe','/files/setup.exe',''],['pdfatt','/att/report.pdf?type=application/pdf',''],
   ['cd','/att/notes.txt?type=text/plain',''],['adl','/files/readme.txt','download'],['adlname','/files/readme2.txt','download="renamed.txt"'],
   ['blank','/att/blank.bin?type=application/octet-stream','target=_blank'],['redir','/redirect','' ],['big','/big.bin',''],
   ['again','/files/again.zip',''],['shownative','/show-native.bin',''],['showfast','/show-fast.bin',''],['ro1','/files/unwritable.zip',''],['ro2','/big2.bin',''],['slow','/slow.bin',''],['flaky','/flaky.bin','']
  ].map(([id,href,extra])=>'<a id='+id+' href="'+href+'" '+extra+' style="display:block;padding:6px 12px">'+id+'</a>').join('')+
   '<a id=data href="data:text/plain;base64,'+Buffer.from('data url file').toString('base64')+'" download="from-data.txt" style="display:block;padding:6px 12px">data</a>'+
   '<a id=insecure href="http://files.kinan-qa.test:'+server.address().port+'/files/plain-http.exe" style="display:block;padding:6px 12px">insecure</a>'+
   '<button id=burst style="display:block;margin:6px 12px">burst</button>'+
   '<button id=blob style="display:block;margin:6px 12px">blob</button><button id=winopen style="display:block;margin:6px 12px">open</button>'+
   '<iframe id=frame src="/frame" style="display:block;width:300px;height:80px;border:0"></iframe>'+
   '<script>blob.onclick=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["blob file body"],{type:"text/plain"}));a.download="from-blob.txt";document.body.append(a);a.click();a.remove()};'+
   'burst.onclick=()=>{for(const n of ["burst-1.txt","burst-2.txt"]){const a=document.createElement("a");a.href="/files/"+n;a.download=n;document.body.append(a);a.click();a.remove()}};'+
   'winopen.onclick=()=>{const w=window.open("/att/popup.bin?type=application/octet-stream","_blank");document.title="opened:"+!!w}</script>');
  if(p==='/frame')return page('<a id=inframe href="/att/framed.zip?type=application/zip" style="display:block;padding:6px 12px">in frame</a>');
  if(p==='/redirect'){res.writeHead(302,{location:'/files/redirected.zip'});return res.end()}
  if(p==='/big.bin'||p==='/big2.bin'){res.writeHead(200,{'content-type':'application/octet-stream','content-length':BIG,'accept-ranges':'bytes'});return res.end(bytes(BIG,3))}
  if(p==='/show-native.bin'||p==='/show-fast.bin'){
   // About 4-5 s to finish: the download must be seen at once, not when it is done.
   const total=p==='/show-fast.bin'?8*1048576:3*1048576,m=/bytes=(\d+)-(\d*)/.exec(req.headers.range||''),a=m?+m[1]:0,b=m&&m[2]?+m[2]:total-1;
   res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-length':b-a+1,'accept-ranges':'bytes',...(m?{'content-range':'bytes '+a+'-'+b+'/'+total}:{})});
   let at=0;const t=setInterval(()=>{if(at>b-a){clearInterval(t);return res.end()}const n=Math.min(65536,b-a+1-at);res.write(bytes(n,4));at+=n},p==='/show-fast.bin'?60:100);res.on('close',()=>clearInterval(t));return;
  }
  if(p==='/slow.bin'){res.writeHead(200,{'content-type':'application/octet-stream','content-length':400000});res.write(bytes(20000,1));slowRelease=()=>{try{res.end(bytes(380000,1))}catch{}};return}
  if(p==='/flaky.bin'){
   if(!server.flakyFixed){res.writeHead(200,{'content-type':'application/octet-stream','content-length':100000});res.write(bytes(10000,2));setTimeout(()=>res.destroy(),200);return}
   res.writeHead(200,{'content-type':'application/octet-stream','content-length':100000});return res.end(bytes(100000,2));
  }
  if(p.startsWith('/att/')){const name=p.slice(5);res.writeHead(200,{'content-type':u.searchParams.get('type')||'application/octet-stream','content-disposition':'attachment; filename="'+name+'"'});return res.end(name.endsWith('.pdf')?'%PDF-1.4\n%%EOF\n':bytes(1234,5))}
  if(p.startsWith('/files/')){
   const name=p.slice(7),type=name.endsWith('.zip')?'application/zip':name.endsWith('.exe')?'application/x-msdownload':name.endsWith('.txt')?'text/plain':'application/octet-stream';
   res.writeHead(200,{'content-type':type,'content-length':4321});return res.end(bytes(4321,9));
  }
  res.writeHead(404);res.end();
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 for(let i=0;i<200&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 win.setBounds({x:0,y:0,width:1400,height:900});
 const id=await js('kinan.newTab('+JSON.stringify(base+'/')+')');
 let tab=null;await until(()=>(tab=webContents.getAllWebContents().find(w=>w.getURL()===base+'/'))&&!tab.isLoading(),200);
 await wait(800);
 const list=()=>js('kinan.state()').then(s=>s.downloads||[]);
 const find=async name=>(await list()).find(d=>d.filename===name);
 const point=async(key,frame)=>tab.executeJavaScript(frame?
  `(()=>{const f=document.getElementById("frame").getBoundingClientRect(),r=document.getElementById("frame").contentDocument.getElementById(${JSON.stringify(key)}).getBoundingClientRect();return{x:Math.round(f.x+r.x+r.width/2),y:Math.round(f.y+r.y+r.height/2)}})()`:
  `(()=>{const r=document.getElementById(${JSON.stringify(key)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
 const click=async(key,frame)=>{
  await js('kinan.activate('+id+')');await wait(200);
  const at=await point(key,frame);
  tab.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(60);
  tab.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});tab.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
 };
 // A real mouse click on a control of the shell (the downloads list), after checking nothing covers it (elementFromPoint).
 // Electron input positions are DIP. The DOM rectangle already includes CSS zoom.
 const shellClick=async sel=>{
  await wait(200);
  const at=await js('(()=>{const n=document.querySelector('+JSON.stringify(sel)+');if(!n)return null;n.scrollIntoView({block:"nearest"});const r=n.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);const z='+win.webContents.getZoomFactor()+';return{x:Math.round(x*z),y:Math.round(y*z),covered:!(hit===n||n.contains(hit)),hit:hit?hit.tagName+"."+String(hit.className).slice(0,40):""}})()');
  if(!at)return {missing:true};
  win.webContents.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(40);
  win.webContents.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
  return at;
 };
 const openPopover=async()=>{if(await js('document.getElementById("downloadsPopover").hidden'))await shellClick('#downloadsToolbar');return until(()=>js('!document.getElementById("downloadsPopover").hidden'),60)};
 // KINAN's own box in the shell: wait for it, then press the button whose index main asked with.
 const answerBox=async index=>{
  const shown=await until(()=>js('(()=>{const m=document.querySelector("#dialogRoot .kx-box");if(!m)return false;const r=m.getBoundingClientRect();return r.width>0&&r.height>0})()'),120);
  const top=await shellAbovePage();
  const text=shown?await js('document.querySelector("#dialogRoot .kx-box h2")?.textContent||""'):'';
  if(shown)await shellClick('#dialogRoot [data-box-index="'+index+'"]');
  return {shown,top,text};
 };
 const onDisk=(d,size)=>!!d&&d.status==='completed'&&!!d.path&&fs.existsSync(d.path)&&(size==null||fs.statSync(d.path).size===size);
 async function runCase(name,key,file,size,{frame=false,limit=200}={}){
  const before=(await list()).length;
  await click(key,frame);
  const ok=await until(async()=>onDisk(await find(file),size),limit);
  const d=await find(file);
  if(!ok&&process.env.KINAN_DOWNLOAD_QA_DEBUG)console.log('DEBUG',name,JSON.stringify((await list()).map(x=>[x.filename,x.status,x.path&&path.basename(x.path)])),JSON.stringify((await js('kinan.state()')).tabs?.map(t=>[t.url,t.title])));
  results.push({case:name,ok,status:d?.status||'(not in list)',listed:(await list()).length>before,path:d?.path||'',size:d?.path&&fs.existsSync(d.path)?fs.statSync(d.path).size:null});
  return d;
 }
 await runCase('plain link .zip','zip','archive.zip',4321);
 await runCase('plain link .exe','exe','setup.exe',4321);
 await runCase('PDF with Content-Disposition: attachment','pdfatt','report.pdf',15);
 await runCase('Content-Disposition: attachment (text/plain)','cd','notes.txt',1234);
 await runCase('<a download> (text that would display)','adl','readme.txt',4321);
 await runCase('<a download="renamed.txt">','adlname','renamed.txt',4321);
 await runCase('blob: URL made by script','blob','from-blob.txt',14);
 await runCase('data: URL with download','data','from-data.txt',13);
 const tabsBefore=(await js('kinan.state()')).tabs?.length;
 await runCase('target=_blank link that downloads','blank','blank.bin',1234);
 await wait(800);const tabsAfter=(await js('kinan.state()')).tabs?.length;
 results.push({case:'target=_blank download leaves no empty tab',ok:tabsAfter===tabsBefore,status:'tabs '+tabsBefore+' -> '+tabsAfter});
 await runCase('link inside an iframe','inframe','framed.zip',1234,{frame:true});
 await runCase('redirect (302) to a file','redir','redirected.zip',4321);
 await runCase("window.open of a file","winopen",'popup.bin',1234);
 await runCase('large file (fast download path, 6 MB)','big','big.bin',BIG,{limit:400});
 // A program over plain http from another host: Chrome's insecure-download question (Keep / Discard), Keep saves it.
 await click('insecure');
 const insecureBox=await answerBox(0);
 const kept=await until(async()=>onDisk(await find('plain-http.exe'),4321),160);
 results.push({case:'insecure http program: box shows, Keep saves it',ok:insecureBox.shown&&insecureBox.top&&kept,status:'box '+(insecureBox.shown?'"'+insecureBox.text+'"':'not shown')+(insecureBox.top?'':' (shell below page)')+', '+(kept?'saved':'not saved')});
 // Two downloads from one click: the first saves, the second asks "multiple downloads"; Always allow saves it.
 await click('burst');
 const multiBox=await answerBox(1);
 const both=await until(async()=>onDisk(await find('burst-1.txt'),4321)&&onDisk(await find('burst-2.txt'),4321),160);
 results.push({case:'two downloads from one click: asks, Allow saves both',ok:multiBox.shown&&both,status:'box '+(multiBox.shown?'"'+multiBox.text+'"':'not shown')+', '+(both?'both saved':'not both')});
 // Timing: click -> will-download -> row shown above the page -> first bytes on disk, for a slow file on Chromium's
 // own path (3 MB) and on the fast path (8 MB, ranges).
 {let willAt=0;require('electron').session.defaultSession.on('will-download',()=>{willAt=Date.now()});
 for(const [key,file,label] of [['shownative','show-native.bin','Chromium path'],['showfast','show-fast.bin','fast path']]){
  await js('document.getElementById("downloadsPopover").hidden||document.querySelector("[data-download-popover-close]")?.click()');await wait(400);
  await js('kinan.activate('+id+')');await wait(200);
  const at=await point(key);tab.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(60);
  // Sampled in the shell itself every 5 ms, from the click on.
  await js(`window.__dlShow=null;window.__dlT0=performance.now();(function tick(){const d=(browser.downloads||[]).find(x=>x.filename===${JSON.stringify(file)}),p=document.getElementById("downloadsPopover");
   if(d&&!p.hidden&&p.querySelector('[data-dl-row="'+d.id+'"]')&&p.getBoundingClientRect().width>0){window.__dlShow=performance.now()-window.__dlT0;return}if(performance.now()-window.__dlT0<15000)setTimeout(tick,5)})();0`);
  willAt=0;const t0=Date.now();
  tab.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});tab.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
  let firstBytes=null;
  await until(()=>{if(firstBytes==null&&fs.readdirSync(downloads).some(f=>f.startsWith(file.replace('.bin',''))&&fs.statSync(path.join(downloads,f)).size>0))firstBytes=Date.now()-t0;return firstBytes!=null},200);
  await until(()=>js('window.__dlShow!=null'),200);
  const shown=await js('window.__dlShow==null?null:Math.round(window.__dlShow)');
  const top=win.contentView.children.at(-1)?.webContents===win.webContents;
  const done=await until(async()=>onDisk(await find(file),null),400);
  const will=willAt?willAt-t0:null;
  results.push({case:'slow download is shown at once ('+label+')',ok:shown!=null&&shown<=SHOW_MS&&top&&firstBytes!=null&&firstBytes<=1000&&done,
   status:'will-download '+will+' ms, shown '+shown+' ms (limit '+SHOW_MS+'), first bytes '+firstBytes+' ms, '+(done?'completed':'not completed')+(top?'':', shell below the page'),timing:{willDownload:will,shown,firstBytes}});
 }}
 // The same file again: KINAN asks "Download this file again?" in the shell; the box must be visible above the page
 // and its first button (Download) must save a second copy.
 await runCase('first copy of again.zip','again','again.zip',4321);
 await click('again');
 const shown=await until(()=>js('(()=>{const m=document.querySelector("#dialogRoot .modal");if(!m)return false;const r=m.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(m).visibility!=="hidden"})()'),120);
 const top=await shellAbovePage();
 results.push({case:'"Download again?" box shows above the page',ok:shown&&top,status:'box '+(shown?'shown':'not shown')+', shell '+(top?'on top':'below the page')});
 if(shown)await js('(()=>{const b=document.querySelector("#dialogRoot .modal button[data-dialog-button=\\"0\\"]")||[...document.querySelectorAll("#dialogRoot .modal button")].find(x=>/Download|تنزيل/.test(x.textContent));b?.click()})()');
 const copy=await until(async()=>(await list()).some(d=>/^again \(1\)\.zip$/.test(require('node:path').basename(d.path||''))&&onDisk(d,4321)),160);
 results.push({case:'answering Download saves a second copy',ok:copy,status:copy?'again (1).zip saved':'no second copy'});
 // A tab in an account (its own session) and a private window download the same way.
 const made=await js('kinan.accountCreate("QA")').catch(()=>null);
 const account=made?.accounts?.find?.(a=>a.name==='QA')||(await js('kinan.state()')).accounts?.find(a=>a.name==='QA');
 if(account){
  const accUrl=base+'/?account';
  await js('kinan.newTab('+JSON.stringify(accUrl)+','+JSON.stringify(account.id)+')');
  let accTab=null;await until(()=>(accTab=webContents.getAllWebContents().find(w=>w.getURL()===accUrl))&&!accTab.isLoading(),200);await wait(600);
  const at=await accTab.executeJavaScript('(()=>{const r=document.getElementById("cd").getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  accTab.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(60);accTab.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});accTab.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
  const box=await until(()=>js('!!document.querySelector("#dialogRoot .kx-box")'),40);if(box)await shellClick('#dialogRoot [data-box-index="0"]');
  const ok=await until(async()=>(await list()).some(d=>/^notes \(1\)\.txt$/.test(path.basename(d.path||''))&&onDisk(d,1234)),160);
  results.push({case:'download from a tab in an account',ok,status:(box?'asked again, ':'')+(ok?'saved':'not saved')});
  await js('kinan.activate('+id+')');await wait(300);
 }else results.push({case:'download from a tab in an account',ok:false,status:'account not created'});
 // The list's buttons (the manager's controls go through the same calls).
 await find('archive.zip');
 await openPopover();
 const popover=await until(()=>js('!!document.querySelector("#downloadsPopover [data-recent-download]")'),100);
 const actions=popover?await js('[...new Set([...document.querySelectorAll("#downloadsPopover [data-recent-download]")].map(b=>b.dataset.recentDownload))]'):[];
 results.push({case:'downloads popover lists the downloads with buttons',ok:popover,status:'actions: '+actions.join(',')});
 opened.length=0;const covered=[];
 for(const action of ['file','folder']){
  await openPopover();
  const sel='#downloadsPopover [data-recent-download="'+action+'"]:not([disabled])';
  const at=await shellClick(sel);if(at?.covered)covered.push(action+' covered by '+at.hit);if(at?.missing)covered.push(action+' missing');await wait(500);
 }
 results.push({case:'popover Open / Show in folder clicks reach the system',ok:opened.some(x=>x[0]==='open')&&opened.some(x=>x[0]==='folder')&&!covered.length,status:JSON.stringify(opened.map(x=>x[0]))+(covered.length?' '+covered.join('; '):'')});
 // Cancel a running download from the popover.
 await click('slow');
 const running=await until(async()=>(await find('slow.bin'))?.status==='progressing',160);
 await openPopover();
 const cancelBtn=await until(()=>js('!!document.querySelector("#downloadsPopover [data-recent-download=\\"cancel\\"]")'),100);
 if(cancelBtn)await shellClick('#downloadsPopover [data-recent-download="cancel"]');
 const cancelled=await until(async()=>(await find('slow.bin'))?.status==='cancelled',160);
 slowRelease?.();
 results.push({case:'cancel button stops a running download',ok:running&&cancelled,status:(await find('slow.bin'))?.status||'(not in list)'});
 // A broken transfer, then Retry (popover or manager) downloads it again.
 await click('flaky');
 const broken=await until(async()=>(await find('flaky.bin'))?.status==='interrupted',200);
 const flaky=await find('flaky.bin');server.flakyFixed=true;
 await openPopover();
 // Chromium keeps a broken transfer resumable (Resume); one that cannot resume shows Retry.
 let pressed='';
 for(const action of ['resume','retry']){const sel='#downloadsPopover [data-recent-download="'+action+'"][data-id="'+(flaky?.id||'')+'"]';
  if(await until(()=>js('!!document.querySelector('+JSON.stringify(sel)+')'),20)){await shellClick(sel);pressed=action;break}}
 const retried=await until(async()=>(await list()).some(d=>/^flaky/.test(d.filename)&&onDisk(d,100000)),200);
 if(!retried&&process.env.KINAN_DOWNLOAD_QA_DEBUG)console.log('DEBUG retry',JSON.stringify((await list()).filter(d=>/flaky/.test(d.filename))),await js('[...document.querySelectorAll("#downloadsPopover [data-recent-download]")].map(b=>b.dataset.recentDownload+":"+b.dataset.id).join(" ")'));
 results.push({case:'resume/retry after a broken transfer completes the file',ok:broken&&retried,status:(broken?'interrupted':'never interrupted')+' -> '+(pressed||'no button')+' -> '+(retried?'completed':'not completed')});
 // A download that fails at once (here: a folder it may not write to; on Windows also the antivirus or Windows'
 // attachment check refusing the file) must be seen: the popover opens above the page on the failed row. Before the
 // fix only a toast was drawn in the shell, under the page, so the click looked like it did nothing.
 for(const [key,file] of [['ro1','unwritable.zip'],['ro2','big2.bin']]){
  await js('document.getElementById("downloadsPopover").hidden||document.querySelector("[data-download-popover-close]")?.click()');await wait(300);
  fs.chmodSync(downloads,0o555);let writable=true;try{fs.writeFileSync(path.join(downloads,'.probe'),'x');fs.rmSync(path.join(downloads,'.probe'))}catch{writable=false}
  // Windows ignores directory write bits. Block only our private temporary path with a regular file.
  const saved=downloads+'.saved';
  if(writable){fs.chmodSync(downloads,0o755);fs.renameSync(downloads,saved)}
  let blocked=false;
  try{
   if(writable){fs.writeFileSync(downloads,'blocked',{flag:'wx'});blocked=true}
   await click(key);
   const failedRow=await until(async()=>(await find(file))?.status==='interrupted',160);
   const seen=await until(()=>js('(()=>{const p=document.getElementById("downloadsPopover");if(p.hidden)return false;const r=p.getBoundingClientRect();return r.width>0&&r.height>0&&!!p.querySelector(".recent-download-row")})()'),80);
   const top=await shellAbovePage();
   results.push({case:'failed download is shown above the page ('+file+(key==='ro2'?', fast path':'')+')',ok:failedRow&&seen&&top,status:(failedRow?'interrupted':'not interrupted')+', popover '+(seen?'open':'not open')+', shell '+(top?'on top':'below the page')});
  }finally{
   if(blocked)fs.unlinkSync(downloads);
   if(writable)fs.renameSync(saved,downloads);else fs.chmodSync(downloads,0o755);
  }
 }
 const failed=results.filter(r=>!r.ok);
 for(const r of results)console.log((r.ok?'ok   ':'FAIL ')+r.case+'  ['+r.status+']');
 if(process.env.KINAN_DOWNLOAD_QA_JSON)fs.writeFileSync(process.env.KINAN_DOWNLOAD_QA_JSON,JSON.stringify(results,null,1));
 if(failed.length){console.error('FAIL download-qa: '+failed.length+' of '+results.length+' cases failed');code=1}
 else{console.log('PASS download-qa: '+results.length+' download cases from web pages and the list buttons');code=0}
 server.close();
}catch(error){console.error(error?.stack||error);for(const r of results)console.log((r.ok?'ok   ':'FAIL ')+r.case+'  ['+r.status+']');code=1}
 finally{try{fs.rmSync(profile,{recursive:true,force:true});fs.rmSync(downloads,{recursive:true,force:true})}catch{}app.exit(code)}})();
