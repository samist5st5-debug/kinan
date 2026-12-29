'use strict';
// Internet cut mid-download (owner, Windows 0.9.166, bugs 1 and 2): the row said «التنزيل متوقف مؤقتاً» with a play
// button and only continued after it was pressed, and «بانتظار الاتصال» was never shown. A download stopped by the
// network (Chromium's own item interrupted but resumable, or paused while the computer is offline, or a fast job whose
// connections failed on the network) now says «بانتظار الاتصال» and resumes by itself when the network is back. A
// pause the person pressed stays paused. A fast job says «بانتظار الاتصال» as soon as the system reports offline,
// not only after its quick retries ran out. Run: node scripts/download-network-resume-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {EventEmitter}=require('node:events');
const root=path.join(__dirname,'..');
const fastDownload=require('../electron/fast-download');
fastDownload.createElectronRequest=()=>fastDownload.createNodeRequest();
const {createDownloadsController}=require('../electron/downloads-controller.js');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-net-resume-'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=6000){const end=Date.now()+ms;while(Date.now()<end){const x=fn();if(x)return x;await delay(15)}throw Error('timed out: '+label)}
const SIZE=50*1048576;
class NativeItem extends EventEmitter{
 constructor(url){super();this.url=url;this.state='progressing';this.paused=false;this.savePath='';this.received=0;this.resumes=0}
 getFilename(){return path.basename(new URL(this.url).pathname)}getMimeType(){return 'application/zip'}getURL(){return this.url}getURLChain(){return [this.url]}
 getTotalBytes(){return SIZE}getReceivedBytes(){return this.received}getSavePath(){return this.savePath}setSavePath(p){this.savePath=p}setSaveDialogOptions(){}
 isPaused(){return this.paused}canResume(){return this.state==='interrupted'||this.paused}getState(){return this.state}
 pause(){this.paused=true;this.emit('updated',{},'progressing')}
 resume(){this.resumes++;this.paused=false;this.state='progressing';this.emit('updated',{},'progressing')}
 cancel(){this.state='cancelled';this.emit('done',{},'cancelled')}
 bytes(n){this.received+=n;this.emit('updated',{},'progressing')}
 cut(){this.state='interrupted';this.emit('updated',{},'interrupted')} // Chromium: NETWORK_FAILED / DISCONNECTED, resumable
}
(async()=>{
 let online=true;
 const downloads=path.join(tmp,'Downloads');fs.mkdirSync(downloads);
 const store={downloads:[],multiDownloadAllowed:[],downloadAskLocation:false,downloadScan:false,uiPreferences:{fastDownloadEnabled:false}};
 const page=new EventEmitter();page.id=7;page.getURL=()=>'https://example.com/get';page.getTitle=()=>'Get';page.isDestroyed=()=>false;page.downloadURL=()=>{};
 const win={isDestroyed:()=>false,isFocused:()=>true,webContents:{isDestroyed:()=>false,send(){}}};
 const profile={win,tabs:[],private:false};
 const ses=new EventEmitter();ses.storagePath=path.join(tmp,'profile');
 ses.webRequest={onResponseStarted(){},onSendHeaders(){}};ses.setPermissionCheckHandler=()=>{};ses.setPermissionRequestHandler=()=>{};
 const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>downloads},dialog:{showMessageBox:async()=>({response:0})},forcedImageDownloads:new Map(),forcedPositions:new Map(),
  mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},
  safeWebURL:u=>/^https?:/.test(u),isOnline:()=>online,networkPollMs:40,
  downloadSafety:{platform:'linux',mark:async()=>false,scanner:{scan:async()=>({state:'unavailable'})},realtime:{state:()=>'unknown'}}});
 ctl.setupDownloads(ses);
 const rowOf=item=>ctl.downloadList(profile).find(d=>d.url===item.url);
 const start=name=>{const item=new NativeItem('https://example.com/'+name);ctl.trackDownload(ses,item,page,undefined,{preventDefault(){}});item.bytes(1048576);return item};

 // 1. Chromium's own download is cut by the network: waiting for connection, then resumes by itself (no button).
 {const item=start('DaVinci_Resolve.zip');
  online=false;item.cut();
  const row=await until(()=>{const r=rowOf(item);return r&&r.waiting==='network'&&r},'native cut says waiting for connection');
  assert.equal(row.status,'progressing','a network cut is not shown as interrupted or paused (status '+row.status+')');
  await delay(200);assert.equal(item.resumes,0,'nothing is asked while the computer is offline');
  online=true;
  await until(()=>item.resumes>0,'native item resumed by itself when the network came back');
  item.bytes(1048576);
  await until(()=>!rowOf(item).waiting,'bytes again: no longer waiting');
  assert.equal(rowOf(item).status,'progressing');}

 // 2. The network is back but the server is not yet reachable: it keeps trying (with a growing pause), still waiting.
 {const item=start('retry.zip');
  online=false;item.cut();await until(()=>rowOf(item)?.waiting==='network','waiting');
  const realResume=item.resume.bind(item);item.resume=()=>{item.resumes++;item.state='interrupted';item.emit('updated',{},'interrupted')}; // still failing
  online=true;await until(()=>item.resumes>=2,'asked again after a failed resume',8000);
  assert.equal(rowOf(item).waiting,'network','still waiting for connection while resumes fail');
  item.resume=realResume;await until(()=>item.state==='progressing','resumed once the server answers',8000);}

 // 2b. Online and every resume is refused (a server or file error: Electron gives no reason): three quick tries, then
 //     the row is «interrupted» with its buttons, not an endless wait.
 {const item=start('refused.zip');
  item.resume=()=>{item.resumes++;item.state='interrupted';item.emit('updated',{},'interrupted')};
  online=true;item.cut();
  await until(()=>rowOf(item)?.status==='interrupted'&&!rowOf(item).waiting,'gives up after the quick tries while online',12000);
  const tries=item.resumes;assert.ok(tries>=2&&tries<=3,'a few quick tries ('+tries+')');
  await delay(1500);assert.equal(item.resumes,tries,'no endless retry loop');}

 // 3. Chromium paused the item while the computer went offline (not the person): same, waiting then resumes by itself.
 {const item=start('paused-offline.zip');
  online=false;item.paused=true;item.emit('updated',{},'progressing');
  await until(()=>rowOf(item)?.waiting==='network','paused while offline says waiting');
  assert.equal(rowOf(item).status,'progressing');
  online=true;await until(()=>item.resumes>0&&!item.paused,'resumed by itself');}

 // 4. A pause the person pressed stays paused, online or not.
 {const item=start('user-paused.zip');
  const entry=[...ctl.activeDownloads.values()].find(x=>x.item===item);entry.userPaused=true;
  online=false;item.pause();await delay(150);online=true;await delay(250);
  assert.equal(item.resumes,0,'a pause the person chose is never resumed by KINAN');
  assert.equal(rowOf(item).status,'paused');assert.ok(!rowOf(item).waiting);}

 // 5. The download-control channel marks the person's pause and clears it on Resume.
 {const ipc=fs.readFileSync(path.join(root,'electron/download-ipc.js'),'utf8');
  assert.match(ipc,/userPaused\s*=\s*true/,'download-control pause records that the person paused');
  assert.match(ipc,/userPaused\s*=\s*false/,'download-control resume clears it');}

 // 6. A fast job says waiting for connection as soon as the system reports offline (before its quick retries end).
 {const server=http.createServer((req,res)=>{const m=/bytes=(\d+)-(\d+)?/.exec(req.headers.range||'');const s=m?+m[1]:0,e=m&&m[2]?+m[2]:SIZE-1;
   res.writeHead(m?206:200,{'content-type':'application/octet-stream','content-length':e-s+1,'accept-ranges':'bytes',etag:'"v1"',...(m?{'content-range':`bytes ${s}-${e}/${SIZE}`}:{})});
   let left=e-s+1;const iv=setInterval(()=>{if(res.destroyed||left<=0)return clearInterval(iv);if(!online)return;const n=Math.min(65536,left);left-=n;res.write(Buffer.alloc(n));if(!left){clearInterval(iv);res.end()}},25)});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let netOnline=true;
  const job=fastDownload.createFastDownload({url:'http://127.0.0.1:'+server.address().port+'/big.bin',dest:path.join(tmp,'big.bin'),request:fastDownload.createNodeRequest(),isOnline:()=>netOnline,progressIntervalMs:50});
  const run=job.start().catch(()=>{});
  await until(()=>job.snapshot().received>0,'fast bytes');
  netOnline=false;online=false;
  const seen=await until(()=>job.snapshot().waiting==='network','fast job shows waiting while the system says offline',2500).catch(()=>false);
  await job.cancel();await run;server.close();
  assert.ok(seen,'a running fast job reports waiting for connection at once when the system is offline');
  online=true;}

 // 7. The row's label for a waiting download is «بانتظار الاتصال» / "Waiting for connection", from the list's own code.
 {const {translations}=require('../ui/i18n.js');
  assert.ok(translations.ar.downloadWaitingNetwork&&!/[A-Za-z]/.test(translations.ar.downloadWaitingNetwork),'Arabic waiting label, no Latin letters');
  assert.ok(translations.en.downloadWaitingNetwork,'English waiting label');}
 console.log('PASS download network resume: a network cut waits for connection and resumes by itself (Chromium item cut or paused offline, fast job), a pause the person chose stays.');
 process.exit(0);
})().catch(e=>{console.error('FAIL download network resume:',e.message);process.exit(1)});
