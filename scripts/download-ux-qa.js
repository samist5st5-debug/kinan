'use strict';
const {appSource}=require('./ui-source.js');
// Regressions for the 0.9.1-rc.3 download fixes: readable names for nameless
// Blob downloads, HLS pause that survives the request timeout, live controls
// that report immediately, removable history, quit confirmation and session
// saves that progress ticks cannot postpone forever.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {describedDownloadFilename}=require('../electron/download-state.js');
const {HLSDownload}=require('../electron/media-download.js');
const source=['main.js','download-ipc.js','downloads-controller.js','window-controller.js'].map(file=>fs.readFileSync(path.join(__dirname,'../electron/'+file),'utf8')).join('\n'); // the download channels live in their own module
const slice=(from,to)=>{const a=source.indexOf(from);assert(a>=0,from);const b=source.indexOf(to,a+from.length);assert(b>a,to);return source.slice(a,b)};

// 1. Names
const guid='754e2854-b29d-4a38-b1b2-6cc7907af5fd';
assert.equal(describedDownloadFilename(guid,'video/mp4','Match highlights'),'Match highlights.mp4');
assert.equal(describedDownloadFilename(guid,'application/pdf',''),guid+'.pdf');
assert.equal(describedDownloadFilename('report','application/pdf; charset=binary',''),'report.pdf');
assert.equal(describedDownloadFilename('photo.png','image/jpeg','x'),'photo.png','A real extension is kept');
assert.equal(describedDownloadFilename('a/b\\..\\evil.exe','',''),'evil.exe','Paths are still stripped');

(async()=>{
 // 2. HLS pause aborts the in-flight segment and resume refetches it whole.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hls-pause-'));
 const segment=Buffer.alloc(64*1024,7);let segmentRequests=0;
 const playlist='#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts\n#EXT-X-ENDLIST\n';
 const slowBody=(signal)=>new ReadableStream({async pull(controller){
  await new Promise((resolve,reject)=>{const t=setTimeout(resolve,15);signal?.addEventListener('abort',()=>{clearTimeout(t);reject(signal.reason||Error('aborted'))},{once:true})});
  if(this.sent>=segment.length){controller.close();return}
  const part=segment.subarray(this.sent||0,(this.sent||0)+8192);this.sent=(this.sent||0)+part.length;controller.enqueue(part);
 }});
 const fetchImpl=async(url,{signal}={})=>{
  if(url.endsWith('.m3u8'))return new Response(playlist,{headers:{'content-type':'application/vnd.apple.mpegurl'}});
  segmentRequests++;const r=new Response(slowBody(signal));Object.defineProperty(r,'url',{value:url});return r;
 };
 const hls=new HLSDownload({url:'https://video.example/index.m3u8',fetchImpl});
 await hls.prepare();hls.setSavePath(path.join(dir,'out.ts'));
 const done=new Promise(resolve=>hls.once('done',(_e,state)=>resolve(state)));
 void hls.start();
 await new Promise(r=>setTimeout(r,60));
 const beforePause=hls.getReceivedBytes();hls.pause();
 await new Promise(r=>setTimeout(r,30));const pausedAt=hls.getReceivedBytes();
 assert(pausedAt<=beforePause,'The unfinished segment is discarded, not counted twice');
 await new Promise(r=>setTimeout(r,120));
 assert.equal(hls.getReceivedBytes(),pausedAt,'Nothing is received while paused');
 assert.equal(hls.canResume(),true);
 hls.resume();
 assert.equal(await done,'completed','Pausing mid-segment does not fail the download');
 assert.equal(fs.statSync(path.join(dir,'out.ts')).size,segment.length*2,'Each segment is written exactly once');
 assert(segmentRequests>=3,'The paused segment was fetched again from its start');
 fs.rmSync(dir,{recursive:true,force:true});

 // 3. Live controls notify at once; finished rows are removable; clear keeps live rows.
 const handlers=new Map(),notified=[];let persisted=0;
 const ctx=vm.createContext({console,Date,Math,String,Number,setTimeout,clearTimeout,
  handle:(name,fn)=>handlers.set(name,require('./contracts/enforced.js')(name,fn)),activeDownloads:new Map(),profiles:new Map([[1,{id:1}]]),
  notify:p=>notified.push(p),persist:()=>{persisted++;return true},resumeAvailable:()=>true,
  notifyAll:()=>{for(const profile of ctx.profiles.values())ctx.notify(profile)}, // main passes this in; it tells every window
  normalizeFinishedDownload:v=>v,store:{downloads:[{id:'old',status:'interrupted'},{id:'done',status:'completed'}]}});
 ctx.storeWriter=require('../electron/store-writer.js').createStoreWriter({getStore:()=>ctx.store,persist:()=>{persisted++;return true}});
 const gateSource=slice('let installGate=false','const responseInfo=new WeakMap()');
 vm.runInContext(gateSource,ctx);
 assert.equal(ctx.isInstallGate(),false,'real download gate starts inactive');
 assert.equal(ctx.hasPendingDownloadRetry(),false,'no retry pending in normal control fixture');
 vm.runInContext(slice("handle('download-control',","handle('download-icon',"),ctx);
 const item={paused:false,pause(){this.paused=true},resume(){this.paused=false},cancel(){}};
 ctx.activeDownloads.set('live',{item,record:{id:'live',status:'progressing',speed:900},private:false});
 assert.equal(handlers.get('download-control')({private:false},'live','pause'),true);
 assert.equal(ctx.activeDownloads.get('live').record.status,'paused');assert.equal(notified.length,1,'Pause is reflected immediately');
 assert.equal(handlers.get('download-remove')({private:false},'live'),false,'A running download is not removable');
 assert.equal(handlers.get('download-remove')({private:true},'old'),false,'Private windows cannot edit shared history');
 assert.equal(handlers.get('download-remove')({private:false},'old'),true);
 assert.deepEqual(ctx.store.downloads.map(d=>d.id),['done']);
 assert.equal(handlers.get('downloads-clear')({private:false}),true);assert.equal(ctx.store.downloads.length,0);
 assert(persisted>=2);

 // 4. Session saves cannot be postponed forever by frequent notifications.
 let now=0,saves=0;const timers=[];
 const sctx=vm.createContext({SAFE_MODE:false,Date:{now:()=>now},Math,lifecycle:{sessionReady:true,isQuitting:false,sessionSaveTimer:null},
  saveSessionWindows:()=>{saves++},
  setTimeout:(fn,ms)=>{const t={fn,at:now+ms,live:true};timers.push(t);return t},clearTimeout:t=>{if(t)t.live=false}});
 vm.runInContext(slice('let sessionSaveDue=0;','function notify(p)'),sctx);
 for(let i=0;i<20;i++){
  sctx.scheduleSessionSave();now+=450;
  for(const t of timers)if(t.live&&t.at<=now){t.live=false;sctx.lifecycle.sessionSaveTimer=null;t.fn()}
 }
 assert(saves>=3,'Tabs are saved during a long download, not only after it ends ('+saves+')');

 // 5. Closing the last window with running downloads asks first (KINAN's own box, so the close is stopped and done
 //    again by retry when the person leaves); staying keeps the window, and the box is not stacked twice.
 let asked=0,answer=0,retried=0;const qctx=vm.createContext({console,String,activeDownloads:new Map([['x',{private:false,record:{id:'x',status:'progressing'},item:{getReceivedBytes:()=>5,getTotalBytes:()=>9,getSavePath:()=>'/tmp/x'}}]]),
  nativeText:k=>k,store:{downloads:[]},persist(){},normalizeFinishedDownload:v=>v,
  dialog:{showMessageBox:async()=>{asked++;return{response:answer}}}});
 vm.runInContext(gateSource,qctx);
 assert.equal(qctx.hasPendingDownloadRetry(),false,'real retry reservation state initially empty');
 vm.runInContext(slice('function runningDownloads(){','function setupDownloads('),qctx);
 const retry=()=>{assert.equal(qctx.confirmCloseWithDownloads(null),true,'only the immediate retry inherits approval');retried++};const flush=()=>new Promise(r=>setImmediate(r));
 assert.equal(qctx.confirmCloseWithDownloads(null,retry),false,'The close waits for the answer');
 assert.equal(qctx.confirmCloseWithDownloads(null,retry),false);assert.equal(asked,1,'One box at a time');
 await flush();assert.equal(retried,0,'Keep downloading cancels the close');
 answer=1;assert.equal(qctx.confirmCloseWithDownloads(null,retry),false);await flush();
 assert.equal(retried,1,'Leaving closes again');assert.equal(qctx.store.downloads.length,0,'a retry request alone does not checkpoint');
 answer=0;assert.equal(qctx.confirmCloseWithDownloads(null,retry),false);assert.equal(asked,3,'a later close asks again');await flush();
 qctx.keepUnfinishedDownloads();assert.equal(qctx.store.downloads[0].status,'interrupted','committed teardown leaves an unfinished-download checkpoint');
 assert(source.includes("if(profiles.size===1&&!hasIndependentWindows()&&!lifecycle.isQuitting&&!confirmCloseWithDownloads(win,()=>{if(!win.isDestroyed())win.close()})){event.preventDefault();return}"),'Last-window close is guarded; a live independent floating window keeps transfers running');

 // 6. The UI patches rows in place and never offers Cancel on a dead entry.
 const ui=appSource();
 assert(ui.includes('patchDownloadRows(panel,items);return')&&ui.includes('patchDownloadRows(target,items);return'),'Both lists patch in place');
 assert(ui.includes("(live?b('cancel'")&&ui.includes("(!browser.private&&!live?b('remove'"),'Cancel only for live downloads, Remove for finished normal downloads');
 // A failed row that Retry (or a new click on the same link) restarts keeps its id: failing again must be told again
 // (notice and popover), the way the first failure was, not swallowed because the row was already seen as failed.
 {const a=ui.indexOf('function trackDownloadResults(');assert(a>=0,'trackDownloadResults');const b=ui.indexOf('\n}',a);
  const notice={hidden:true,textContent:'',classList:{remove(){}}},popover={hidden:true},opened=[],notices=[];
  const ctx=vm.createContext({browser:{downloads:[]},$:id=>id==='notice'?notice:popover,activeModal:'',downloadsPopoverOnly:'',drawRecentDownloads(){},
   downloadSeen:new Map(),downloadUnseenDone:new Set(),downloadUnseenFailed:new Set(),downloadResultsReady:true,
   downloadScanBlocked:require('../electron/download-safety.js').downloadScanBlocked,downloadDetail:d=>[d.scan],noticeText:m=>notices.push(m),fillName:(k,n)=>k+':'+n,autoOpenDownloadsPopover:id=>opened.push(id)});
  vm.runInContext(ui.slice(a,b+2),ctx);
  for(const status of ['progressing','interrupted','progressing','interrupted']){ctx.browser.downloads=[{id:'r1',filename:'Hark-Setup.exe',status}];ctx.trackDownloadResults()}
  assert.equal(notices.length,2,'a restarted row that fails again shows the failure notice again: '+JSON.stringify(notices));
  assert.deepEqual(opened,['r1','r1','r1','r1'],'the popover opens for the start and the failure, each time: '+JSON.stringify(opened));
  const row={id:'scan-test',filename:'inert.exe',status:'completed',scanRequired:true,scan:'scanning'};
  ctx.browser.downloads=[row];ctx.trackDownloadResults();assert.equal(ctx.downloadUnseenDone.size,0,'a pending verdict never adds success');
  row.scan='threat';ctx.trackDownloadResults();assert.equal(ctx.downloadUnseenDone.size,0);assert.equal(ctx.downloadUnseenFailed.has(row.id),true);assert.equal(notices.at(-1),'inert.exe: threat');
  const safe={...row,id:'clean-test',scan:'scanning'};ctx.browser.downloads=[safe];ctx.trackDownloadResults();safe.scan='clean';ctx.trackDownloadResults();assert.equal(ctx.downloadUnseenDone.has(safe.id),true);
 }
 // A fast download that failed after some bytes and kept them stays live with Resume; it also offers Retry (start over
 // from the source in that row), and its text does not say it cannot resume. A row that truly cannot resume keeps Retry
 // and the "cannot resume" text; a private window has no Retry (download-retry refuses private rows).
 {const a=ui.indexOf('const DOWNLOAD_STATUS_KEYS='),b=ui.indexOf('const downloadShape=',a),c=ui.indexOf('function downloadActions(',b),e=ui.indexOf('let recentDownloadShape',c);
  assert(a>=0&&b>a&&c>b&&e>c,'download row helpers');
  const ctx=vm.createContext({browser:{private:false},t:k=>k,locale:'en',downloadBytes:n=>String(n),validURL:()=>false,esc:x=>String(x),rowIcon:a=>'<'+a+'>'});
  vm.runInContext(ui.slice(a,b)+ui.slice(c,e)+';globalThis.rowApi={downloadActions,downloadDetail};',ctx);
  const acts=d=>[...ctx.rowApi.downloadActions(d,'data-recent-download').matchAll(/data-recent-download="([a-z]+)"/g)].map(m=>m[1]);
  const kept={id:'k1',status:'interrupted',canResume:true,fast:true,received:3145728,total:6291463};
  assert.deepEqual(acts(kept).filter(x=>x==='resume'||x==='retry').sort(),['resume','retry'],'kept bytes: Resume and Retry: '+acts(kept));
  assert.notEqual(ctx.rowApi.downloadDetail(kept)[0],'downloadInterrupted','kept bytes: not the "cannot resume" text');
  assert.equal(ctx.rowApi.downloadDetail(kept)[0],'downloadInterruptedResumable');
  const dead={id:'d1',status:'interrupted',canResume:false,received:0,total:0};
  assert.deepEqual(acts(dead).filter(x=>x==='resume'||x==='retry'),['retry'],'cannot resume: Retry only');assert.equal(ctx.rowApi.downloadDetail(dead)[0],'downloadNotStarted','no byte ever arrived: it could not start (download-fast-fallback-qa.js)');assert.equal(ctx.rowApi.downloadDetail({...dead,received:2048})[0],'downloadInterrupted','bytes then lost, cannot resume: the "cannot resume" text');
  const scanning={id:'scan',status:'completed',filename:'inert.exe',scan:'scanning',scanRequired:true};
  assert.equal(ctx.rowApi.downloadDetail(scanning)[0],'downloadScanBusy');assert.deepEqual(acts(scanning),[]);
  for(const scan of ['threat','missing','unavailable']){const row={...scanning,scan};assert.notEqual(ctx.rowApi.downloadDetail(row)[0],'downloadCompleted');assert.deepEqual(acts(row),['remove'])}
  const paused={id:'p1',status:'paused',canResume:true,fast:true,received:5,total:9};assert.ok(!acts(paused).includes('retry'),'a paused row has no Retry');
  ctx.browser.private=true;assert.ok(!acts(kept).includes('retry'),'private window: no Retry');ctx.browser.private=false;
  const i18n=fs.readFileSync(path.join(__dirname,'../ui/i18n.js'),'utf8'),defs=[...i18n.matchAll(/"downloadInterruptedResumable":\s*"([^"]*)"/g)].map(m=>m[1]);
  assert.equal(defs.length,2,'downloadInterruptedResumable defined once in Arabic and once in English');assert.ok(!/[A-Za-z]/.test(defs[0])&&/[\u0600-\u06ff]/.test(defs[0]),'Arabic text without Latin letters');assert.ok(/^[\x20-\x7e\u2014]+$/.test(defs[1]),'English text')}
 // Opening a finished file: a double-click (two clicks before the first open returns) opens it once, "show in folder"
 // likewise; a path with Arabic letters and spaces is opened as written; a file moved or deleted is not opened and the
 // list says so with its own text (downloadOpenFailed), not the tab-action error, in the popover and the downloads list.
 {const focusModule=require.resolve('../electron/external-file-focus.js'),focusArmed=[];require.cache[focusModule]={id:focusModule,filename:focusModule,loaded:true,children:[],paths:[],exports:{watchFileWindow:(win,file)=>{const entry={win,file,openedBefore:opened.length,cancelled:false};focusArmed.push(entry);return{cancel:()=>{entry.cancelled=true}}}}};
  const {registerDownloadIpc}=require('../electron/download-ipc.js');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-open-'));
  const file=path.join(dir,'تقرير مالي 2026 (نهائي).pdf');fs.writeFileSync(file,'x');const store={downloads:[{id:'o1',status:'completed',path:file,filename:path.basename(file)}]};
  const opened=[],shown=[],ipc=new Map();const shell={openPath:async p=>{opened.push(p);await new Promise(r=>setTimeout(r,40));return ''},showItemInFolder:p=>{shown.push(p)}};
  registerDownloadIpc({handle:(n,fn)=>ipc.set(n,fn),getStore:()=>store,storeWriter:{update:()=>({ok:true})},notifyAll(){},activeDownloads:new Map(),downloadPreview:{},resumeAvailable:()=>false,state:()=>({}),openTab(){},safeWebURL:()=>true,
   shell,nativeImage:{createFromDataURL:()=>({resize:()=>({})})},app:{getPath:()=>dir}});
  const p={win:{isDestroyed:()=>false,blur(){}}};const open=()=>ipc.get('download-open-file')(p,'o1'),folder=()=>ipc.get('download-open')(p,'o1');
  const both=await Promise.all([open(),open()]);assert.deepEqual(both,[true,true],'both clicks answer true (no error shown for the second)');
  assert.equal(opened.length,1,'a double-click opens the file once: '+opened.length);assert.equal(opened[0],file,'Arabic name with spaces opened as written');
  assert.equal(focusArmed.length,1,'opening a file arms the Windows observer once');assert.equal(focusArmed[0].file,file,'the observer watches the opened file');assert.equal(focusArmed[0].openedBefore,0,'the observer is armed before openPath, which is not a window-ready signal');assert.equal(focusArmed[0].cancelled,false,'a successful open leaves the observer running');
  await new Promise(r=>setTimeout(r,120));assert.equal(await open(),true);assert.equal(opened.length,1,'a click right after the open does not open it again');
  assert.deepEqual([await folder(),await folder()],[true,true]);assert.equal(shown.length,1,'show in folder twice in a row shows it once: '+shown.length);
  await new Promise(r=>setTimeout(r,1100));assert.equal(await open(),true);assert.equal(opened.length,2,'a later click opens it again');
  fs.renameSync(file,file+'.moved');await new Promise(r=>setTimeout(r,1100));assert.equal(await open(),false,'a moved file is not opened');assert.equal(await folder(),false);assert.equal(opened.length,2);
  fs.renameSync(file+'.moved',file);await new Promise(r=>setTimeout(r,1100));const armedBefore=focusArmed.length;shell.openPath=async()=> 'The file could not be opened';
  assert.equal(await open(),false,'an open that fails is reported as false');assert.equal(focusArmed.length,armedBefore+1,'the observer is armed for the failing attempt too');
  assert.equal(focusArmed.at(-1).cancelled,true,'a failed open cancels the Windows observer instead of waiting out its timeout');
  fs.rmSync(dir,{recursive:true,force:true});
  const i18n=fs.readFileSync(path.join(__dirname,'../ui/i18n.js'),'utf8'),defs=[...i18n.matchAll(/"downloadOpenFailed":\s*"([^"]*)"/g)].map(m=>m[1]);
  assert.equal(defs.length,2,'downloadOpenFailed defined once in Arabic and once in English');assert.ok(!/[A-Za-z]/.test(defs[0])&&/[\u0600-\u06ff]/.test(defs[0]),'Arabic text without Latin letters');assert.ok(/^[\x20-\x7e]+$/.test(defs[1]),'English text');
  const events=require('./ui-source.js').partSource('app-events.js'),a=events.indexOf('if(b.dataset.downloadAction){'),b=events.indexOf('if(b?.hasAttribute',a);assert(a>=0&&b>a,'downloads list click handler');
  assert.match(events.slice(a,b),/downloadOpenFailed/,'the downloads list says a file could not be opened (moved or deleted) in its own words')}
 // Dragging a finished download out of the list (main's kinan:download-drag): a file Defender flagged and kept is never
 // dragged out (it is never opened either); a file in progress, moved or deleted is not; a finished file with an Arabic
 // name and spaces is handed to startDrag as written. The lists do not make a flagged file draggable.
 {const {registerDownloadIpc}=require('../electron/download-ipc.js');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-drag-'));
  const file=path.join(dir,'صورة العطلة 1.png');fs.writeFileSync(file,'x');const flagged=path.join(dir,'bad tool.exe');fs.writeFileSync(flagged,'x');
  const store={downloads:[{id:'ok',status:'completed',path:file},{id:'bad',status:'completed',path:flagged,scan:'threat'},{id:'scan',status:'completed',path:flagged,scan:'scanning',scanRequired:true},{id:'unknown',status:'completed',path:flagged,scan:'unavailable',scanRequired:true},{id:'legacy',status:'completed',path:flagged,scan:'realtime'},{id:'missing',status:'completed',path:flagged,scan:'missing'},{id:'run',status:'progressing',path:file},{id:'gone',status:'completed',path:path.join(dir,'gone.zip')}]};
  const ipc=new Map(),dragged=[];const contents={startDrag:o=>dragged.push(o.file)};
  const dl=registerDownloadIpc({handle:(n,fn)=>ipc.set(n,fn),getStore:()=>store,storeWriter:{update:()=>({ok:true})},notifyAll(){},activeDownloads:new Map(),downloadPreview:{},resumeAvailable:()=>false,state:()=>({}),openTab(){},safeWebURL:()=>true,
   shell:{openPath:async()=>'',showItemInFolder(){}},nativeImage:{createFromDataURL:()=>({resize:()=>({})})},app:{getPath:()=>dir}});
  // The drag is a request with an answer (kinan:download-drag is invoke-style), so the list can say a refused drag.
  assert.equal(typeof ipc.get('download-drag'),'function','download-drag is a guarded window channel with an answer');assert.equal(typeof dl.dragOut,'function','main and the floating window share one drag path');
  const answers=['ok','bad','scan','unknown','missing','run','gone'].map(id=>ipc.get('download-drag')({private:false,win:{webContents:contents}},id));
  assert.deepEqual(answers,[true,false,false,false,false,false,false],'drag answers: '+JSON.stringify(answers));
  assert.deepEqual(dragged,[file],'only the finished, unflagged, present file is dragged out: '+JSON.stringify(dragged));
  assert.equal(ipc.get('download-drag')({private:true,win:{webContents:contents}},'ok'),false,'a private window never drags');assert.equal(ipc.get('download-drag')({private:false,win:{webContents:contents}},{id:'ok'}),false);
  const p={private:false,win:{isDestroyed:()=>false,webContents:contents}};
  for(const id of ['bad','scan','unknown','missing',...(process.platform==='win32'?['legacy']:[])]){
   assert.equal(await ipc.get('download-open-file')(p,id),false,'unsafe item cannot open: '+id);
   assert.equal(await ipc.get('download-open')(p,id),false,'unsafe item cannot reveal: '+id);
  }
  assert.equal(dl.dragOut(contents,'ok'),true);assert.equal(dl.dragOut(contents,'gone'),false);assert.equal(dl.dragOut(null,'ok'),false);assert.equal(dragged.length,2);fs.rmSync(dir,{recursive:true,force:true});
  const policy=require('../electron/channel-policy.js').POLICY;assert.deepEqual(policy['download-drag'],{private:'deny',refuse:false,writes:'none'},'download-drag private policy');
  const mainText=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8'),preload=fs.readFileSync(path.join(__dirname,'../electron/preload.js'),'utf8');
  assert.ok(!mainText.includes("ipcMain.on('kinan:download-drag'"),'the one-way drag message is gone');assert.match(preload,/downloadDragStart=id=>ipcRenderer\.invoke\('kinan:download-drag'/,'preload asks and waits for the answer');
  const di18n=fs.readFileSync(path.join(__dirname,'../ui/i18n.js'),'utf8'),ddefs=[...di18n.matchAll(/"downloadDragFailed":\s*"([^"]*)"/g)].map(m=>m[1]);
  assert.equal(ddefs.length,2,'downloadDragFailed defined once in Arabic and once in English');assert.ok(!/[A-Za-z]/.test(ddefs[0])&&/[\u0600-\u06ff]/.test(ddefs[0]),'Arabic text without Latin letters');assert.ok(/^[\x20-\x7e]+$/.test(ddefs[1]),'English text');
  const ui=require('./ui-source.js').partSource('app-managers.js');const drags=[...ui.matchAll(/drag=([^;]+?)\?' draggable="true" data-drag-download=/g)].map(m=>m[1]);
  assert.equal(drags.length,2,'the popover and the downloads list build the drag attribute');for(const d of drags){assert.match(d,/!downloadScanBlocked\(d\)/,'a blocked file is not draggable in the list: '+d);assert.match(d,/!browser\.private/,'a private window list does not offer a drag main refuses: '+d)}
  assert.match(ui,/downloadDragStart\(id\)\)\.then\(ok=>\{if\(ok!==true\)notice\('downloadDragFailed'\)/,'a refused drag says so in the main list and popover')}
 console.log('PASS download UX: readable Blob names, HLS pause beyond timeout, immediate control feedback, removable history, quit confirmation, bounded session-save delay, in-place list updates.');
})().catch(e=>{console.error(e);process.exit(1)});
