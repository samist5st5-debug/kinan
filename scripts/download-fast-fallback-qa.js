'use strict';
// A fast download (several ranged connections, electron/fast-download) that cannot start (the server refuses the
// ranged probe, answers it in a way the engine rejects, or ignores the ranged parts) before a single byte arrived
// falls back to Chromium's own downloader in the same list row, the way the file downloads in other browsers
// (seen on hark.com/windows: Hark-Setup.exe ended «انقطع التنزيل — لا يمكن استئنافه…» at once). Only a pause,
// a cancel, a full disk or bytes already written keep the engine's own outcome. A download that still failed says
// it could not start, not that a session ended. Run: node scripts/download-fast-fallback-qa.js
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {EventEmitter}=require('node:events');
const root=path.join(__dirname,'..');
const fastDownload=require('../electron/fast-download');
// The engine's Electron transport (net.request on the tab's session) is replaced by the plain Node one: same contract.
fastDownload.createElectronRequest=()=>fastDownload.createNodeRequest();
const {createDownloadsController}=require('../electron/downloads-controller.js');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-fast-fallback-'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){const end=Date.now()+8000;while(Date.now()<end){const x=fn();if(x)return x;await delay(15)}throw Error('timed out: '+label)}
const SIZE=5477152; // Hark-Setup.exe's size: just over the 4 MiB the fast engine takes
const payload=Buffer.alloc(SIZE,77);
// The way each path misbehaves for ranged requests only; a plain GET (what Chromium's downloader sends) always works.
const MODES={
 'refuse-400':(req,res)=>{res.writeHead(400,{'content-type':'text/plain'});res.end('no ranges for you')},
 'bad-range':(req,res)=>{res.writeHead(206,{'content-type':'application/octet-stream','content-range':'bytes 5-9/'+SIZE,'content-length':5});res.end('xxxxx')},
 'compressed':(req,res)=>{res.writeHead(200,{'content-type':'application/octet-stream','content-encoding':'br','content-length':7});res.end('notreal')},
 // The 1-byte probe is answered (a cache), the parts are not: a whole 200 to each ranged part.
 'parts-ignored':(req,res)=>{if(req.headers.range==='bytes=0-0'){res.writeHead(206,{'content-type':'application/octet-stream','content-range':'bytes 0-0/'+SIZE,'content-length':1,etag:'"a"'});return res.end('M')}res.writeHead(200,{'content-type':'application/octet-stream','content-length':SIZE,etag:'"b"'});res.end(payload)},
};
class NativeItem extends EventEmitter{
 constructor(url){super();this.url=url;this.state='progressing';this.savePath='';this.received=0}
 getFilename(){return path.basename(new URL(this.url).pathname)}getMimeType(){return 'application/vnd.microsoft.portable-executable'}getURL(){return this.url}getURLChain(){return [this.url]}
 getTotalBytes(){return SIZE}getReceivedBytes(){return this.received}getSavePath(){return this.savePath}setSavePath(p){this.savePath=p}setSaveDialogOptions(){}
 isPaused(){return false}canResume(){return false}getState(){return this.state}pause(){}resume(){}
 cancel(){if(this.state!=='progressing')return;this.state='cancelled';this.emit('done',{},'cancelled')}
 complete(){fs.writeFileSync(this.savePath,payload);this.received=SIZE;this.state='completed';this.emit('done',{},'completed')}
 interrupt(){this.state='interrupted';this.emit('done',{},'interrupted')}
}
(async()=>{
 let mode='refuse-400';const seen=[];
 const server=http.createServer((req,res)=>{seen.push({mode,range:req.headers.range||''});if(req.headers.range&&MODES[mode])return MODES[mode](req,res);res.writeHead(200,{'content-type':'application/octet-stream','content-length':SIZE});res.end(payload)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const downloads=path.join(tmp,'Downloads');fs.mkdirSync(downloads);
  const store={downloads:[],multiDownloadAllowed:['https://hark.com'],downloadAskLocation:false,downloadScan:false,uiPreferences:{}};
  const asked=[];
  const page=new EventEmitter();page.id=7;page.getURL=()=>'https://hark.com/windows';page.getTitle=()=>'Hark for Windows';page.isDestroyed=()=>false;
  page.downloadURL=url=>asked.push(url);
  const win={isDestroyed:()=>false,isFocused:()=>true,webContents:{isDestroyed:()=>false,send(){}}};
  const profile={win,tabs:[{view:{webContents:page}}],private:false};
  let onResponse=null;
  const ses=new EventEmitter();ses.storagePath=path.join(tmp,'profile');
  ses.webRequest={onResponseStarted:(_f,cb)=>{onResponse=cb},onSendHeaders(){}};ses.setPermissionCheckHandler=()=>{};ses.setPermissionRequestHandler=()=>{};
  const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>downloads},dialog:{showMessageBox:async()=>({response:0})},forcedImageDownloads:new Map(),forcedPositions:new Map(),
   mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:s=>s===ses,profiles:new Map([[1,profile]]),recoverForcedDownload(){},
   safeWebURL:u=>/^https?:/.test(u),downloadSafety:{platform:'linux',mark:async()=>false,scanner:{scan:async()=>({state:'unavailable'})},realtime:{state:()=>'unknown'}}});
  ctl.setupDownloads(ses);assert.ok(onResponse,'the controller watches responses to pick fast downloads');
  // Chromium hands the click to will-download: the response was seen first, then the item arrives.
  async function click(name){
   const url=base+'/'+name;
   onResponse({webContentsId:7,url,method:'GET',responseHeaders:{'content-type':['application/vnd.microsoft.portable-executable']}});
   let prevented=false;const item=new NativeItem(url);
   ctl.trackDownload(ses,item,page,undefined,{preventDefault(){prevented=true}});
   return {url,item,prevented};
  }
  const rowOf=id=>ctl.downloadList(profile).filter(d=>d.id===id);

  for(const m of ['refuse-400','bad-range','compressed','parts-ignored']){
   mode=m;asked.length=0;
   const name='Hark-Setup-'+m+'.exe',{url,prevented}=await click(name);
   assert.ok(prevented,m+': a 5.2 MB GET is taken by the fast engine');
   const id=[...ctl.activeDownloads.values()].find(x=>x.record.url===url)?.record.id;assert.ok(id,m+': the fast item is listed');
   // The engine fails before its first byte: Chromium's own downloader is asked for the same address, same row.
   await until(()=>asked.length||store.downloads.find(d=>d.id===id&&d.status==='interrupted'),m+': fast failure settled');
   assert.deepEqual(asked,[url],m+': falls back to Chromium\'s own download of the same address (got «'+(store.downloads.find(d=>d.id===id)?.status||'')+'» with no fallback)');
   assert.ok(!store.downloads.some(d=>d.id===id&&d.status==='interrupted'),m+': no dead «interrupted» row is left behind');
   // Chromium's download arrives: it is not taken by the fast engine again, keeps the row, and completes.
   const again=new NativeItem(url);let retaken=false;
   onResponse({webContentsId:7,url,method:'GET',responseHeaders:{'content-type':['application/vnd.microsoft.portable-executable']}});
   ctl.trackDownload(ses,again,page,undefined,{preventDefault(){retaken=true}});
   assert.equal(retaken,false,m+': the fallback is never handed to the fast engine again (no loop)');
   assert.equal(rowOf(id).length,1,m+': the fallback continues in the same single row');
   again.complete();await until(()=>store.downloads.find(d=>d.id===id&&d.status==='completed'),m+': completed');
   assert.equal(fs.readFileSync(path.join(downloads,name)).length,SIZE,m+': the whole file is saved under its name');
   assert.ok(!fs.existsSync(path.join(downloads,name+'.kinanpart'))&&!fs.existsSync(path.join(downloads,name+'.kinanpart.json')),m+': no engine leftovers');
  }

  // The fallback also failed (the server refuses everyone): the row says the download could not start.
  mode='refuse-400';asked.length=0;
  {const {url}=await click('refused-everywhere.exe');await until(()=>asked.length,'fallback asked');
   const again=new NativeItem(url);ctl.trackDownload(ses,again,page,undefined,{preventDefault(){}});again.interrupt();
   const row=await until(()=>store.downloads.find(d=>d.url===url&&d.status==='interrupted'),'interrupted row');
   assert.equal(row.received||0,0);
   const ui=require('./ui-source.js').partSource('app-managers.js');
   assert.match(ui,/downloadNotStarted/,'a download that failed before any byte names that, not a lost session');}

  // A working server keeps the fast engine end to end (the fallback is only for a start that failed).
  mode='none';asked.length=0;
  {const {url}=await click('works.exe');const done=await until(()=>store.downloads.find(d=>d.url===url&&d.status==='completed'),'fast completed');
   assert.equal(done.fast,true,'a ranged server is still downloaded by the fast engine');assert.equal(asked.length,0,'no fallback when the engine works');
   assert.ok(seen.some(s=>s.mode==='none'&&/^bytes=0-0$/.test(s.range)),'the engine probed with a ranged request');}

  // Strings: Arabic and English, each key once, no Latin letters in the Arabic one.
  const i18n=fs.readFileSync(path.join(root,'ui/i18n.js'),'utf8');
  for(const key of ['downloadNotStarted']){
   const hits=i18n.match(new RegExp('\\b'+key+'\\s*:','g'))||[];const quoted=i18n.match(new RegExp('"'+key+'"\\s*:','g'))||[];
   assert.equal(hits.length+quoted.length,2,key+' is defined once in Arabic and once in English');
   const ar=new RegExp(key+'\\s*:\\s*\'([^\']*)\'').exec(i18n.slice(i18n.indexOf('translations.ar,')))?.[1]||'';assert.ok(ar&&!/[A-Za-z]/.test(ar),key+' Arabic text has no Latin letters');
  }
  // The row's detail line, from the list's own code: a failed start is named, and the Arabic line is not joined with a
  // middle dot that reads as the Arabic zero «٠» before the time (seen as «… الاتصال. ٠ 09:01 ص»).
  const managers=require('./ui-source.js').partSource('app-managers.js');
  const from=managers.indexOf('const DOWNLOAD_STATUS_KEYS'),to=managers.indexOf('const downloadShape');assert.ok(from>=0&&to>from);
  const vm=require('node:vm'),words={ar:{},en:{}};
  const ctx=vm.createContext({locale:'ar',t:k=>words[ctx.locale][k]||k,downloadBytes:n=>n+' B',Date});
  const {translations}=require('../ui/i18n.js');
  Object.assign(words.ar,translations.ar);Object.assign(words.en,translations.en);
  vm.runInContext(managers.slice(from,to)+';this.detail=downloadDetailText;',ctx);
  const failed={status:'interrupted',received:0,canResume:false,at:new Date(2026,11,5,9,1).getTime()};
  const ar=ctx.detail(failed);
  assert.ok(ar.startsWith(translations.ar.downloadNotStarted),'Arabic: a failed start is named: '+ar);
  assert.ok(!/·/.test(ar)&&/، /.test(ar),'Arabic: parts joined with the Arabic comma, no middle dot: '+ar);
  assert.ok(!/\.\s*،/.test(ar),'Arabic: no full stop left before the comma: '+ar);
  ctx.locale='en';const en=ctx.detail(failed);
  assert.ok(en.startsWith(translations.en.downloadNotStarted)&&/ · /.test(en),'English keeps its middle dot: '+en);
  ctx.locale='ar';const kept=ctx.detail({status:'interrupted',received:2048,canResume:false,at:failed.at});
  assert.ok(kept.startsWith(translations.ar.downloadInterrupted.replace(/[.]$/,'')),'bytes received then lost keeps the interrupted wording: '+kept);
  console.log('PASS fast download fallback: refused / bad range / compressed / ranged parts ignored before the first byte continue in Chromium\'s downloader in the same row; a working server stays fast; a failed start is named.');
 }finally{await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
