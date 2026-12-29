'use strict';
const {fileErrorCode}=require('./error-log.js');
const {liveStore}=require('./live-store.js');
// Downloads controller (tracking a download, the list shown in a window, progress updates, asking before closing with transfers running, and preparing a session for downloads), moved out of main.js with the code unchanged.
const {markDownload,createDefenderScanner,createRealtimeProbe,executableKind,downloadScanBlocked}=require('./download-safety.js');
const fs=require('node:fs'),path=require('node:path');
const heldPublish=require('./held-download-publish.js');
const {describedDownloadFilename,uniqueDownloadDestination,normalizeFinishedDownload,resumeAvailable,siteOf,sameDownload}=require('./download-state.js');

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// getStore() is current profile data (main replaces the object on restore, so it is read on every use); the rest is what main owns
function createDownloadsController({getStore,app,dialog,onOpenExternal=null,permissionPrompt=null,screenShare=null,forcedImageDownloads,forcedPositions,mediaCatalog,nativeText,noteDownloadRoute,notify,persist,persistentSession,profiles,recoverForcedDownload,safeWebURL,downloadSafety={},isOnline=null,networkPollMs=1000}){
 const store=liveStore(getStore);
const activeDownloads=new Map();
let installGate=false,checkpointInProgress=false;
const deferredRestoreSessions=new Set(),retryReservations=new Map();
const retryURL=url=>{try{const u=new URL(url);u.hash='';return u.href}catch{return ''}};
// Retry reserves a fresh terminal-history request through dispatch and
// Chromium will-download acceptance. A timed-out dispatch leaves a bounded
// owner+URL tombstone, not a global shutdown or installer lock. Electron
// supplies no exact caller token; this reduces late-event ambiguity.
const retryTombstones=new WeakMap();
const RETRY_QUIET_MS=60000,RETRY_QUIET_LIMIT=64;
function retryQuiet(wc,target){
 const quiet=retryTombstones.get(wc);
 const now=Date.now();if(quiet)for(const [url,until] of quiet)if(until<=now)quiet.delete(url);
 const outstanding=[...retryReservations.values()].filter(x=>x.wc===wc).length;
 return !!quiet?.has(target)||(quiet?.size||0)+outstanding>=RETRY_QUIET_LIMIT;
}
function markRetryQuiet(wc,target){
 let quiet=retryTombstones.get(wc);if(!quiet){quiet=new Map();retryTombstones.set(wc,quiet)}
 quiet.set(target,Date.now()+RETRY_QUIET_MS);
}
function consumeRetryQuiet(wc,target){const quiet=retryTombstones.get(wc);return !!quiet?.delete(target)}
function reserveDownloadRetry(id,wc,url){
 const target=retryURL(url);
 if(!wc||!target||installGate||checkpointInProgress||retryQuiet(wc,target)||retryReservations.size>=RETRY_QUIET_LIMIT||retryReservations.has(id)||[...retryReservations.values()].some(x=>x.wc===wc&&x.url===target))return null;
 let timer,resolve;const completion=new Promise(r=>{resolve=r});
 const token={wc,url:target,dispatched:false,
  dispatch(){
   if(token.dispatched||retryReservations.get(id)!==token)return completion;
   token.dispatched=true;
   timer=setTimeout(()=>{if(retryReservations.get(id)===token){markRetryQuiet(wc,target);token.finish(false)}},30000);timer.unref?.();return completion;
  },
  finish(accepted){
   if(retryReservations.get(id)!==token)return;
   retryReservations.delete(id);clearTimeout(timer);resolve(accepted===true);
  }};
 retryReservations.set(id,token);return token;
}
function isRetryReserved(id){return retryReservations.has(id)}
function hasPendingDownloadRetry(){return retryReservations.size>0}
// Update consent is not consent to interrupt an active download. Hold ingress
// only while the verified installer is being started (and until successful quit).
function beginInstallGate(){
 for(const [url,x] of nativeRetry)if(Date.now()-x.at>30000)nativeRetry.delete(url);
 if(installGate||checkpointInProgress||retryReservations.size||activeDownloads.size||nativeRetry.size)return false;
 installGate=true;return true;
}
function isInstallGate(){return installGate}
function releaseInstallGate(){
 if(!installGate)return;
 installGate=false;
 const sessions=[...deferredRestoreSessions];deferredRestoreSessions.clear();
 for(const ses of sessions)restoreFastDownloads(ses);
}
const responseInfo=new WeakMap();
const {eligible,createFastItem,requestHeaders}=require('./fast-download/browser');
const {isNetworkError}=require('./fast-download/retry.js');
const fastNetworkFailure=item=>{const message=String(item.snapshot?.().error||'');return !!message&&(isNetworkError({message})||/download-offline|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|EHOSTDOWN/.test(message))};
const {createElectronRequest,createLimiter}=require('./fast-download');
// 8 per site (measured 2.2 s vs 3.3 s at 4); Chromium still opens at most 6 HTTP/1.1 sockets per host and shares
// them with the page, so a page request to that site (onSendHeaders in setupDownloads) drops it to 4 for a while.
const connectionLimiter=createLimiter(12,{perHost:8,pageReserve:2,yieldMs:10000});
const transferQueue=require('./fast-download/queue').createQueue(3);
// Internet gone: a fast job waits (record.waiting='network', "waiting for connection") and never asks while Chromium
// says the computer is offline; waking from sleep makes the waiting jobs ask again at once.
const networkOnline=typeof isOnline==='function'?()=>{try{return isOnline()!==false}catch{return true}}:()=>{try{return require('electron').net.isOnline()!==false}catch{return true}};
// A download the network stopped (owner, Windows 0.9.166: the row said «paused» and only went on after Resume was
// pressed, and «waiting for connection» never showed): Chromium's own item interrupted but resumable, Chromium's item
// paused while the computer is offline (not by the person), or a fast job that failed on the network. The row says
// «waiting for connection» (status progressing, waiting 'network') and KINAN resumes it by itself once the computer
// is online again, asking again with a growing pause (1 s up to 30 s) while resumes still fail, for up to 30 minutes
// without a byte, like the fast engine's own wait. A pause the person pressed (entry.userPaused) is never resumed.
const NETWORK_WAIT_MS=30*60000;
const networkWaits=new Set();let networkTimer=null;
function waitForNetworkEntry(entry){
  const {record}=entry;
  if(!entry.netWait)entry.netWait={since:Date.now(),tries:0,next:0,received:record.received||0};
  record.status='progressing';record.waiting='network';record.speed=0;
  networkWaits.add(entry);
  if(!networkTimer){networkTimer=setInterval(networkTick,networkPollMs);networkTimer.unref?.()}
}
function endNetworkWait(entry){
  entry.netWait=null;networkWaits.delete(entry);
  if(entry.record.waiting==='network')entry.record.waiting=null;
  if(!networkWaits.size&&networkTimer){clearInterval(networkTimer);networkTimer=null}
}
function networkTick(){
  const now=Date.now();
  for(const entry of networkWaits){
    const {record,item}=entry;
    if(!entry.netWait||!activeDownloads.has(record.id)||entry.dropped||entry.userPaused||entry.asking||entry.quitCheckpointPending){endNetworkWait(entry);continue}
    if(now-entry.netWait.since>=NETWORK_WAIT_MS){endNetworkWait(entry);record.status=item.isPaused?.()?'paused':'interrupted';record.speed=0;persist();scheduleDownloadUpdate();continue}
    if(!networkOnline()||now<entry.netWait.next)continue;
    entry.netWait.tries++;entry.netWait.next=now+Math.min(30000,1000*Math.pow(2,Math.min(entry.netWait.tries-1,5)));
    try{item.resume()}catch{}
    if(entry.netWait){record.status='progressing';record.waiting='network'}scheduleDownloadUpdate();
  }
  if(!networkWaits.size&&networkTimer){clearInterval(networkTimer);networkTimer=null}
}
async function stopFastDownloads(snapshot=[...activeDownloads.values()]){
 if(checkpointInProgress||retryReservations.size)return false;
 checkpointInProgress=true;
 const live=new Set(activeDownloads.values()),entries=snapshot.filter(x=>x.item.fast&&live.has(x)&&!x.quitCheckpointPending);
 // The caller's snapshot must not include transfers that started later.
 for(const x of entries){
  x.quitCheckpointPending=true;x.recordedOnQuit=true;endNetworkWait(x);
  if(x.asking){x.asking=false;x.dropped=true}
  x.record.status='interrupted';x.record.speed=0;
 }
 try{
  const results=await Promise.allSettled(entries.map(async x=>x.item.interrupt()));
  const saved=results.every(x=>x.status==='fulfilled');
  if(!saved)console.warn('Fast download checkpoint could not be saved; retained previous checkpoint.');
  // A publication already in progress may finish before the suspend resolves.
  for(const x of entries){x.record.status=x.item.getState?.()==='completed'?'completed':'interrupted';x.record.speed=0}
  persist();return saved;
 }finally{for(const x of entries)x.quitCheckpointPending=false;checkpointInProgress=false}
}
// The folder downloads go to: the one chosen in Settings (store.downloadFolder) while it still exists, else the system's.
function downloadsDir(){const chosen=store.downloadFolder;try{if(typeof chosen==='string'&&chosen&&fs.statSync(chosen).isDirectory())return chosen}catch{}return app.getPath('downloads')}
// Every finished file carries Windows' internet mark. Risky downloads require an explicit Defender verdict
// even with real-time protection on. The completed transfer remains inaccessible from KINAN during scanning;
// unknown verdicts are not evidence of safety. Private verdicts stay in the private session's in-memory rows.
const safetyPlatform=downloadSafety.platform||process.platform,markFile=downloadSafety.mark||markDownload;
const defender=downloadSafety.scanner||createDefenderScanner();
const realtime=downloadSafety.realtime||createRealtimeProbe({platform:safetyPlatform});
try{for(const d of store.downloads||[])if(d?.scan==='scanning')d.scan='unavailable'}catch{}
const pendingScans=new Map();
function scanFinished(stored,referrer,{file=stored.path,privateSession=null,heldProof=null}={}){
  // The Windows zone stream may change the timestamp. Bind the volume, file ID,
  // creation time and byte count across marking, then check mtime across the scan.
  let scanProof=null,markIdentityLost=false;
  const stillPublished=now=>!!now&&['dev','ino','birthtimeNs','size'].every(key=>now[key]===heldProof[key]);
  const marked=Promise.resolve().then(()=>{
    if(heldProof&&!sameHeldFile(heldProof,heldStat(file))){markIdentityLost=true;return false}
    return markFile(file,privateSession?{private:true}:{url:stored.url,referrer});
  }).catch(()=>false);
  delete stored.scanRequired;delete stored.scan;delete stored.threat;delete stored.removed;
  if(safetyPlatform!=='win32')return;
  const risky=executableKind(stored.filename)||executableKind(file);
  if(store.downloadScan===false){stored.scan='disabled';return}
  if(!risky&&realtime.state()==='on'){stored.scan='realtime';return}
  stored.scanRequired=risky;
  stored.scan='scanning';
  const token={};pendingScans.set(stored.id,token);
  const finish=result=>{
    if(pendingScans.get(stored.id)!==token)return;
    pendingScans.delete(stored.id);
    const list=privateSession?privateFinishedDownloads.get(privateSession):store.downloads;
    const live=list?.find(d=>d.id===stored.id&&(privateSession||d.path===file)&&d.scan==='scanning');if(!live)return;
    // Preserve a threat verdict even if the scanner quarantined the object.
    if(heldProof&&result?.state!=='threat'&&(!scanProof||!sameHeldFile(scanProof,heldStat(file)))){
      live.status='interrupted';live.scanRequired=true;live.scan='unavailable';
      if(!privateSession)live.path='';
    }else live.scan=['clean','threat','missing'].includes(result?.state)?result.state:'unavailable';
    if(live.scan==='threat'){live.threat=result.threat||'';live.removed=!!result.removed}
    if(!privateSession)persist();
    for(const profile of profiles.values())if(!privateSession||profile.private&&profile.networkSession===privateSession)notify(profile);
    sendDownloadUpdate();
  };
  void marked.then(()=>{
    if(heldProof){
      const current=heldStat(file);
      if(markIdentityLost||!stillPublished(current))return {state:'unavailable'};
      scanProof=current;
    }
    return defender.scan(file);
  }).then(finish,()=>finish({state:'unavailable'}));
}
let downloadCounter=0,downloadUpdateAt=0;
// Private completion rows are shared only by windows using this in-memory Electron session.
const privateFinishedDownloads=new WeakMap(),closingPrivateDownloads=new WeakSet();
function closePrivateDownloadConnections(ses){
  if(!closingPrivateDownloads.has(ses)||[...activeDownloads.values()].some(v=>v.private&&v.networkSession===ses))return;
  closingPrivateDownloads.delete(ses);
  void Promise.resolve().then(()=>ses.closeAllConnections?.()).catch(error=>console.warn('Private download connections could not be closed:',fileErrorCode(error)));
}
function releasePrivateDownloads(ses){
  privateFinishedDownloads.delete(ses);
  // Closing an incognito window must not abort a download already saving to a user-selected file.
  closingPrivateDownloads.add(ses);closePrivateDownloadConnections(ses);
}
function trackDownload(ses,item,webContents,explicitPath,downloadEvent,restoredRecord){
 // Electron supplies the originating webContents and URL chain but no
 // per-downloadURL request token. This matches only a dispatched same-owner
 // retry; duplicate explicit retries of that owner+URL are refused.
 let reservation;
 if(downloadEvent&&webContents){try{
  const first=retryURL(item.getURLChain?.()[0]||item.getURL());
  if(!consumeRetryQuiet(webContents,first))reservation=[...retryReservations.values()].find(x=>x.dispatched&&x.wc===webContents&&x.url===first);
 }catch{}}
 let accepted=false;
 try{accepted=trackDownloadCore(ses,item,webContents,explicitPath,downloadEvent,restoredRecord);return accepted}
 finally{reservation?.finish(accepted===true)}
}
function trackDownloadCore(ses,item,webContents,explicitPath,downloadEvent,restoredRecord){
    if(installGate&&!restoredRecord){downloadEvent?.preventDefault();try{void Promise.resolve(item.cancel()).catch(()=>{})}catch{}return false}
    noteDownloadRoute(webContents);
    const filename=describedDownloadFilename(item.getFilename(),typeof item.getMimeType==='function'?item.getMimeType():'',
      webContents&&typeof webContents.getTitle==='function'&&!webContents.isDestroyed?.()?webContents.getTitle():'');
    const privateDownload=!persistentSession(ses);
    const retryNative=!privateDownload&&!restoredRecord&&!explicitPath?takeNativeRetry(typeof item.getURLChain==='function'?item.getURLChain():[item.getURL()]):null;
    // The same link again (a new click, or Retry) while its failed row is still listed takes that row's place, so failures
    // do not pile up as one row per click and Retry restarts the download in the row it was pressed on.
    const failedRow=!retryNative&&!restoredRecord&&!explicitPath&&persistentSession(ses)?failedRowFor(typeof item.getURLChain==='function'?item.getURLChain():[item.getURL()]):null;
    let id=retryNative?.id||restoredRecord?.id||failedRow?.id||'d'+Date.now().toString(36)+'-'+(++downloadCounter);
    pendingScans.delete(id);
    const record={...(restoredRecord||{}),id,filename,status:restoredRecord?'paused':'progressing',received:restoredRecord?.received||0,total:item.getTotalBytes(),
      at:Date.now(),path:'',url:safeWebURL(item.getURL())?item.getURL():'',private:privateDownload};
    const destination=uniqueDownloadDestination(downloadsDir(),filename,{
      reserved:[...activeDownloads.values()].map(v=>v.record.path).filter(Boolean)
    });
    const chain=typeof item.getURLChain==='function'?item.getURLChain():[item.getURL()];
    const imageKey=chain.map(url=>webContents?.id+':'+url).find(key=>forcedImageDownloads.has(key));
    const forcedAt=forcedImageDownloads.get(imageKey);forcedImageDownloads.delete(imageKey);
    const forcedPosition=forcedPositions.get(imageKey);forcedPositions.delete(imageKey);
    for(const [key,at] of forcedImageDownloads)if(Date.now()-at>30000){forcedImageDownloads.delete(key);forcedPositions.delete(key)}
    // Chrome's two questions before a download a page did not need: a page starting a second download (clicked or
    // not) since it opened is "multiple downloads" (Block / Always allow, remembered per site), and a file downloaded
    // before is "Download this file again?". Only pages in tabs: KINAN's own windows (the list's "download again",
    // the shell) are never asked. While asked, the transfer is held under a hidden name and left out of the list;
    // a small file can finish before the answer, so Cancel deletes that held file instead of leaving a "(1)" copy.
    const askLocation=!explicitPath&&!!(store.downloadAskLocation||(forcedAt&&Date.now()-forcedAt<30000));
    const fromTab=!!webContents&&[...profiles.values()].some(profile=>profile.tabs?.some(tab=>tab.view?.webContents===webContents)||profile.peeks?.some(x=>x.wc===webContents));
    let limited='';
    if(fromTab&&!explicitPath&&!forcedAt&&!retryNative&&repeatOnPage(webContents)){
      const origin=pageOrigin(webContents);
      if(!(store.multiDownloadAllowed||[]).includes(origin)){
        const state=pageDownloads.get(webContents);
        if(state?.blocked||state?.asking){try{item.cancel()}catch{}return} // blocked on this page, or already asked
        limited=origin||'-';
      }
    }
    const entry={item,record,private:privateDownload,networkSession:ses,clearNetworkWait:()=>endNetworkWait(entry)};
    // The same file is matched by any address in its redirect chain (download links often redirect to a signed,
    // changing address), or by the same file name from the same site; a copy still downloading counts too.
    // Sites like WhatsApp Web or Google Sheets hand a fresh blob: address each time, so the page's site and the
    // file name (and size, when known) identify it too. Checked with "ask where to save" on as well (it used to
    // skip the check, the save path being unknown until chosen).
    // A restored item keeps the address its page first asked for (Retry uses it; the chain now holds only the final one).
    record.sourceUrl=restoredRecord?.sourceUrl||(safeWebURL(chain[0])?chain[0]:'');
    record.site=restoredRecord?.site||siteOf(chain[0])||(webContents?pageOrigin(webContents):'');
    const repeatCheck=fromTab&&!privateDownload&&!explicitPath&&!forcedAt&&!limited&&!retryNative;
    const active=repeatCheck?[...activeDownloads.values()].find(other=>!other.private&&!other.dropped&&!other.asking&&sameDownload(other.record,record,chain)):null;
    const earlier=repeatCheck&&!active?
      (store.downloads||[]).find(d=>d?.status==='completed'&&!downloadScanBlocked(d)&&d.path&&sameDownload(d,record,chain)&&fs.existsSync(d.path)):null;
    // Chrome's insecure-download warning: a program or script fetched over plain http (not a loopback address) or from an http page.
    const plain=u=>{try{const x=new URL(u);return x.protocol==='http:'&&!/^(localhost|127\.|\[::1\]|::1)/i.test(x.hostname)&&!x.hostname.endsWith('.localhost')}catch{return false}};
    const insecure=!limited&&!explicitPath&&!forcedAt&&/\.(exe|msi|bat|cmd|ps1|scr|vbs|js|jar|apk|dll)$/i.test(filename)&&(chain.some(plain)||(fromTab&&plain(webContents.getURL())));
    const question=limited?{kind:'multiple',origin:limited}:insecure?{kind:'insecure'}:active?{kind:'again',earlier:active.record,still:true}:
      earlier?{kind:'again',earlier,still:false}:null;
    const meta=responseInfo.get(ses)?.get(webContents?.id+':'+item.getURL());
    const fastEligible=downloadEvent&&!askLocation&&!retryNative&&!privateDownload&&store.uiPreferences?.fastDownloadEnabled!==false&&meta&&Date.now()-meta.at<30000&&eligible({url:record.url,total:record.total,...meta});
    // The same file again (Retry, or the link clicked on the page) after its signed link expired: continue that list
    // item from its kept bytes under the new address (the manifest's size and validator still decide, else from zero).
    const adopt=fastEligible&&!question&&!askLocation&&!explicitPath?(store.downloads||[]).find(d=>d?.fast&&d.expired&&d.status==='interrupted'&&d.path&&
      d.fastSessionPath===(ses.storagePath||'')&&!activeDownloads.has(d.id)&&(!d.total||d.total===record.total)&&sameDownload(d,record,chain)&&fs.existsSync(d.path+'.kinanpart.json')):null;
    if(adopt){id=adopt.id;Object.assign(record,{id,received:adopt.received||0,segments:adopt.segments,sourceUrl:adopt.sourceUrl||record.sourceUrl,site:adopt.site||record.site,expired:null})}
    if(question){
      entry.asking=true;entry.askLocation=askLocation;entry.holdPath=destination+'.'+require('node:crypto').randomUUID()+'.kinan-hold';
      item.setSavePath(entry.holdPath);
    }else if(explicitPath){item.setSavePath(explicitPath);record.path=explicitPath}
    // «اسأل أين أحفظ» holds a normal transfer like the other questions: nothing enters the list (and nothing opens
    // it) before the folder is chosen, and a cancelled dialog leaves no row at all, the way Chrome does. An explicit
    // «حفظ الصورة باسم» is a chosen destination, not a preference: its dialog opens at once, as it always has.
    // The answer of that dialog is the item's own save path: the row takes it (path and name) once given, and the
    // location question below is not asked again (it used to put the row at Downloads/<name>, a file never written).
    else if(askLocation&&!fastEligible&&forcedAt){item.setSaveDialogOptions({defaultPath:destination});entry.nativeDialog=true}
    else if(askLocation){entry.asking=true;entry.askLocation=true;entry.holdPath=destination+'.'+require('node:crypto').randomUUID()+'.kinan-hold';item.setSavePath(entry.holdPath)}
    else if(askLocation){record.path=destination;entry.asking=true;entry.askLocation=true}
    else{item.setSavePath(destination);record.path=destination}
    if(adopt)record.path=adopt.path;
    if(fastEligible){
      const original=item;
      item=createFastItem({url:record.url,dest:record.path||destination,filename,mime:original.getMimeType(),total:record.total,
        headers:requestHeaders(webContents?.getURL()),beforeRename:temp=>markFile(temp,{url:record.url,referrer:webContents&&!webContents.isDestroyed?.()?webContents.getURL():'',private:privateDownload}).catch(()=>false),request:createElectronRequest(require('electron').net,ses),limiter:connectionLimiter,queue:transferQueue,isOnline:networkOnline,
        ...(adopt?{resumeExisting:true,adoptUrl:true,initial:{received:adopt.received||0,total:record.total,segments:adopt.segments}}:{}),
        onProgress:s=>{record.fast=true;record.segments=s.segments;record.connections=s.connections;record.eta=s.eta;record.speed=s.speed}});
      entry.item=item;entry.holdPath='';record.fast=true;record.fastSessionPath=ses.storagePath||'';downloadEvent.preventDefault();
    }
    activeDownloads.set(id,entry);
    if(item.fast&&!privateDownload){store.downloads=store.downloads.filter(x=>x.id!==id);store.downloads.unshift(record);persist()}
    for(const profile of profiles.values())notify(profile);
    let sampleAt=Date.now(),sampleBytes=0;
    // «Save … as» through Chromium's dialog: the path chosen there, as soon as the item has it.
    const takeChosenPath=()=>{if(!entry.nativeDialog)return;const chosen=item.getSavePath?.();if(chosen&&chosen!==record.path){record.path=chosen;record.filename=path.basename(chosen)}};
    entry.takeChosenPath=takeChosenPath;
    item.on('updated',(_ev,state)=>{
      takeChosenPath();
      if(item.fast){const s=item.snapshot();Object.assign(record,{fast:true,segments:s.segments,connections:s.connections,eta:s.eta,speed:s.speed});record.waiting=s.phase==='running'&&s.waiting||null;record.restarted=s.restarted||null;record.expired=s.error==='download-link-expired'||null;record.resumeInvalid=s.error==='download-resume-invalid'||null}
      if(item.fast&&entry.netWait&&state!=='interrupted'){if(item.getReceivedBytes()>entry.netWait.received)endNetworkWait(entry);else record.waiting='network'}
      record.status=state==='interrupted'?'interrupted':item.isQueued?.()?'queued':item.isPaused()?'paused':'progressing';
      record.received=item.getReceivedBytes();record.total=item.getTotalBytes();
      // Retain an early identity when available. This detects a changed path,
      // but Electron does not expose the native writer handle or its digest.
      if(entry.holdPath&&!entry.heldFirst)entry.heldFirst=heldStat(entry.holdPath);
      // Stopped by the network (see waitForNetworkEntry): waiting for connection, resumed by KINAN, never «paused».
      // Offline: wait as long as it takes (up to 30 minutes). Online (a server or file error looks the same to Electron,
      // which gives no reason): three quick tries, then the row is «interrupted» with its buttons as before. The tries
      // come back after each further MiB, so a flaky line keeps going but a refused file does not loop.
      if(!item.fast&&!entry.asking&&!entry.userPaused&&!entry.dropped&&(state==='interrupted'&&item.canResume?.()||record.status==='paused'&&(entry.netWait||!networkOnline()))){
        if(entry.netBudget===undefined||record.received-(entry.netMark||0)>=1048576){entry.netBudget=3;entry.netMark=record.received}
        if(!networkOnline())waitForNetworkEntry(entry);
        else if(entry.netBudget>0){entry.netBudget--;waitForNetworkEntry(entry)}
        else endNetworkWait(entry);
      }
      else if(entry.netWait&&record.status==='progressing'&&!item.isPaused()&&record.received>entry.netWait.received)endNetworkWait(entry);
      else if(entry.netWait&&record.status==='progressing')record.waiting='network';
      const now=Date.now();
      if(record.status!=='progressing'){record.speed=0;sampleAt=now;sampleBytes=record.received}
      else if(now-sampleAt>=1000){
        const rate=Math.max(0,(record.received-sampleBytes)*1000/(now-sampleAt));
        record.speed=record.speed?Math.round(record.speed*0.6+rate*0.4):Math.round(rate);sampleAt=now;sampleBytes=record.received;
      }
      if(item.fast&&now-(entry.savedAt||0)>=1000){entry.savedAt=now;persist()}
      scheduleDownloadUpdate();
    });
    let referrer='';try{referrer=webContents&&!webContents.isDestroyed?.()?webContents.getURL():''}catch{}
    const recoverable=!explicitPath&&forcedAt&&Date.now()-forcedAt<30000&&webContents&&!webContents.isDestroyed?.()?chain[0]:'';
    const finish=(status,{noFallback=false}={})=>{
      // The fast engine could not start this file (no byte written): any refusal or answer it cannot use (401/403,
      // 400/405, a range it did not ask for, a compressed or whole 200 to its ranged parts, a request error) is not
      // a reason the file cannot download, since Chromium's own downloader (one plain GET, like every browser) may
      // still get it. Only a full disk is final. Seen on hark.com/windows: Hark-Setup.exe ended «interrupted» at once.
      const fastError=item.fast?String(item.snapshot?.().error||''):'';
      const refused=!noFallback&&item.fast&&!item.restored&&!restoredRecord&&status==='interrupted'&&!entry.recordedOnQuit&&!entry.dropped&&!item.getReceivedBytes()&&item.snapshot?.().restarted!=='no-range'&&!!fastError&&!/ENOSPC|disk-full|EEXIST|dest-exists/i.test(fastError);
      if(refused&&record.sourceUrl&&!adopt){
        if(fastError)console.warn('Fast download could not start ('+(/^download-http-[45]\d\d$/.test(fastError)?fastError:fileErrorCode(item.job?.error))+'); continuing with Chromium\'s downloader.');
        // Only the download job knows whether it owns the partial file.
        activeDownloads.delete(id);
        // The row stays a starting download (not «interrupted») until Chromium's item takes its place.
        Object.assign(record,{status:'progressing',received:0,speed:0,fast:null,segments:null,connections:null,eta:null,waiting:null});persist();scheduleDownloadUpdate();
        const source=record.sourceUrl;nativeRetry.set(source,{id,at:Date.now()});
        try{if(webContents&&!webContents.isDestroyed?.())webContents.downloadURL(source);else ses.downloadURL(source)}catch{nativeRetry.delete(source)}
        if(nativeRetry.has(source)||activeDownloads.has(id)){
          // Chromium never took it up (the page closed in between): the row ends as a download that could not start.
          const timer=setTimeout(()=>{if(nativeRetry.get(source)?.id===id&&!activeDownloads.has(id)){nativeRetry.delete(source);finish(status,{noFallback:true})}},30000);timer.unref?.();
          return;
        }
      }
      if(item.fast&&status==='interrupted'&&!entry.recordedOnQuit&&!entry.userPaused&&item.canResume()&&fastNetworkFailure(item)){waitForNetworkEntry(entry);persist();scheduleDownloadUpdate();return}
      if(item.fast&&status==='interrupted'&&!entry.recordedOnQuit&&item.canResume()){record.status='interrupted';record.speed=0;if(protectedDownloadDir(record.path||destination))record.protectedFolder=true;persist();scheduleDownloadUpdate();return}
      activeDownloads.delete(id);
      if(privateDownload)closePrivateDownloadConnections(ses);
      if(recoverable&&status==='interrupted'){
        const owner=[...profiles.values()].find(profile=>!profile.win.isDestroyed()&&profile.tabs.some(tab=>tab.view?.webContents===webContents));
        if(owner){for(const profile of profiles.values())notify(profile);void recoverForcedDownload(owner,webContents,recoverable,forcedPosition||{});return}
      }
      if(entry.dropped){if(item.fast){store.downloads=store.downloads.filter(x=>x.id!==id);persist()}dropHeld(entry);for(const profile of profiles.values())notify(profile);return}
      takeChosenPath();
      // A save dialog closed without a choice leaves no row, as in Chrome.
      if(entry.nativeDialog&&!record.path&&status==='cancelled'){for(const profile of profiles.values())notify(profile);return}
      const savedPath=entry.heldResultPathSet?entry.finalPath:entry.finalPath||item.getSavePath();
      if(privateDownload){
        if(status==='completed'&&savedPath){
          // Keep only what the private row displays: never the path, URL or referrer.
          if([...profiles.values()].some(p=>p.private&&p.networkSession===ses&&!p.win.isDestroyed())){
            const row=normalizeFinishedDownload({id,filename:record.filename,status,received:item.getReceivedBytes(),
              total:item.getTotalBytes(),at:record.at,speed:0,private:true});
            scanFinished(row,'',{file:savedPath,privateSession:ses,heldProof:entry.heldProof});
            privateFinishedDownloads.set(ses,[row,...(privateFinishedDownloads.get(ses)||[])].slice(0,100));
          }else{const row={id,filename:record.filename};scanFinished(row,'',{file:savedPath,privateSession:ses,heldProof:entry.heldProof})}
        }
        for(const profile of profiles.values())if(profile.private&&profile.networkSession===ses)notify(profile);
        return;
      }
      // A fast transfer that wins publication during quit needs its ordinary completed
      // history row and safety verdict, not the interrupted checkpoint written earlier.
      if(entry.recordedOnQuit&&!(item.fast&&status==='completed')){if(status==='completed')void Promise.resolve().then(()=>markFile(savedPath,{url:record.url,referrer})).catch(()=>{});for(const profile of profiles.values())notify(profile);return;}
      const stored=normalizeFinishedDownload({...record,speed:0,status,received:item.getReceivedBytes(),
        total:item.getTotalBytes(),path:savedPath,private:false});
      if(status==='interrupted'&&protectedDownloadDir(savedPath||destination))stored.protectedFolder=true;
      if(status==='completed'&&stored.path)scanFinished(stored,referrer,{heldProof:entry.heldProof});
      store.downloads=store.downloads.filter(x=>x.id!==id);store.downloads.unshift(stored);
      store.downloads=store.downloads.slice(0,200);persist();
      for(const profile of profiles.values())notify(profile);
    };
    entry.finish=status=>{
      // A held file is moved to the name chosen once the answer came (it may have finished before that).
      if(!entry.holdPath||entry.dropped||status!=='completed'||!entry.finalPath)return finish(status);
      const requested=entry.finalPath,source=heldAtDecision(entry);
      const interrupted=error=>{
        console.warn('Held download could not be moved:',fileErrorCode(error));
        entry.heldResultPathSet=true;entry.finalPath=sameHeldFile(source,heldStat(entry.holdPath))?entry.holdPath:'';
        // A late collision or quit must not delete the held file or mark/scan the unrelated chosen path.
        if(entry.recordedOnQuit&&!entry.private){const row=store.downloads.find(d=>d.id===record.id);if(row){row.path=entry.finalPath;persist()}}
        finish('interrupted',{noFallback:true});
        // A missing or changed source is not a verified recovery path.
        if(!entry.recordedOnQuit)heldSaveNotice(entry,webContents,requested,entry.finalPath,entry.recoveryDir);
      };
      if(entry.recordedOnQuit||!source)return interrupted(Error('held-source-unavailable'));
      entry.publishingHeld=true;
      const publication=entry.heldChoice
        ?heldPublish.publishHeld(entry.holdPath,entry.heldChoice,source,{mayPublish:()=>!entry.recordedOnQuit&&!entry.dropped&&!reservedHeldName(entry,requested),onRecovery:dir=>{entry.recoveryDir=dir}}).then(result=>result.published)
        :moveFile(entry.holdPath,requested,source);
      void publication.then(published=>{
        if(entry.recordedOnQuit||!sameHeldFile(source,heldStat(entry.holdPath))||!sameHeldFile(published,heldStat(requested)))return interrupted(Error('held-publication-changed'));
        entry.heldProof=published;
        record.path=requested;record.filename=path.basename(requested);finish(status);
        // Preserve the original through a confirmed quit or any failed publication.
        // This is an ordinary competing-path check, not an atomic native delete guarantee.
        if(!entry.recordedOnQuit&&sameHeldFile(source,heldStat(entry.holdPath))&&sameHeldFile(published,heldStat(requested)))try{fs.unlinkSync(entry.holdPath)}catch{}
      },interrupted);
    };
    item[item.fast?'on':'once']('done',(_ev,status)=>{
      if(entry.holdPath&&status==='completed'){
        // done can precede the save decision. Do not take the first snapshot
        // only after the picker resolves, when the file may already differ.
        const seen=heldStat(entry.holdPath),received=item.getReceivedBytes();
        if(seen&&seen.nlink===1n&&Number.isSafeInteger(received)&&received>=0&&seen.size===BigInt(received)&&
           (!entry.heldFirst||['dev','ino','birthtimeNs'].every(k=>entry.heldFirst[k]===seen[k])))entry.heldCompleted=seen;
      }
      if(entry.asking){entry.doneStatus=status;return} // finished before the answer: settled by the answer
      entry.finish(status);
    });
    if(question)holdAndAsk(entry,question,webContents,destination);
    else if(askLocation&&!entry.nativeDialog)holdAndAsk(entry,{kind:'location'},webContents,destination);
    if(item.fast&&!item.restored&&!entry.asking)setImmediate(()=>item.begin());
    else if(item.fast&&adopt)setImmediate(()=>item.resume());
    return true;
}
// A folder Windows' Controlled Folder Access guards by default (Documents, Pictures, Videos, Music): a download that
// fails there is refused, and the list says so instead of a bare failure.
let protectedDirs=null;
function protectedDownloadDir(p){
 try{
  if(!protectedDirs)protectedDirs=['documents','pictures','videos','music'].map(name=>{try{return app.getPath(name)}catch{return ''}}).filter(Boolean);
  const norm=path.normalize(String(p||'')).toLowerCase();
  return protectedDirs.some(dir=>dir&&norm.startsWith(path.normalize(dir).toLowerCase()+path.sep));
 }catch{return false}
}
// The save picker returns a path, not proof of which existing file the person authorised replacing.
// Do not overwrite a file that appeared during a held transfer. The interrupted row retains the held bytes.
function heldStat(file){try{const stat=fs.lstatSync(file,{bigint:true});return stat.isFile()&&stat.ino!==0n?stat:null}catch{return null}}
function sameHeldFile(a,b){return !!a&&!!b&&['dev','ino','birthtimeNs','size','mtimeNs'].every(k=>a[k]===b[k])}
async function moveFile(from,to,source){
  // Automatic held transfers only publish to an exclusive name on the same volume.
  // Manual choices use the recoverable publication helper.
  await fs.promises.link(from,to);
  const published=heldStat(to);
  if(!sameHeldFile(source,published))throw Error('held-publication-changed');
  return published;
}
function heldAtDecision(entry){
 const before=entry.heldCompleted;
 if(!before)return null;
 const now=heldStat(entry.holdPath);
 return sameHeldFile(before,now)&&now.nlink===1n&&before.ctimeNs===now.ctimeNs?before:null;
}
function dropHeld(entry){
 // Chromium manages its own cancelled partial. Never remove a second path
 // on that notification. A completed item may still await a picker answer.
 // These comparisons reject observed changes, not swaps inside the OS call.
 if(!entry.retainHeldOnCollision&&heldAtDecision(entry))try{fs.rmSync(entry.holdPath,{force:true})}catch{}
}
function reservedHeldName(entry,file){const key=path.resolve(file).toLowerCase();return [...activeDownloads.values()].some(other=>other!==entry&&[other.finalPath,other.record.path].some(p=>p&&path.resolve(p).toLowerCase()===key))}
function heldDialogOwner(entry,webContents){
 return entry.private?[...profiles.values()].find(p=>p.private&&p.networkSession===entry.networkSession&&!p.win.isDestroyed()):ownerOf(webContents);
}
function heldSaveNotice(entry,webContents,requested,recovery,recoveryDir=''){
 const owner=heldDialogOwner(entry,webContents);
 if(entry.recordedOnQuit||entry.private&&!owner||typeof dialog.showMessageBox!=='function')return;
 const options={type:'warning',title:nativeText('downloadHeldNameTitle'),message:nativeText(recovery?'downloadHeldNameRetained':'downloadHeldNameFailed'),
   detail:[requested,recovery,recoveryDir].filter(Boolean).join('\n'),buttons:[nativeText('close')],noLink:true};
 void (owner?dialog.showMessageBox(owner.win,options):dialog.showMessageBox(options)).catch(()=>{});
}
async function chooseHeldName(entry,owner,webContents,destination){
 let suggested=destination;
 for(let attempt=0;attempt<10;attempt++){
   const picked=await (owner?dialog.showSaveDialog(owner.win,{defaultPath:suggested}):dialog.showSaveDialog({defaultPath:suggested})).catch(()=>({canceled:true}));
   if(entry.dropped||entry.recordedOnQuit)return 'closed';
   if(picked.canceled||!picked.filePath)return 'cancel';
   // A picker returns a path, not a bound replacement identity.
   let target;try{target=heldPublish.choiceFor(picked.filePath)}catch{}
   if(target&&!target.prior&&!reservedHeldName(entry,picked.filePath)){entry.finalPath=picked.filePath;entry.heldChoice=entry.holdPath?target:null;return 'download'}
   entry.retainHeldOnCollision=true;suggested=picked.filePath;
   const conflictOwner=heldDialogOwner(entry,webContents);
   if(entry.private&&!conflictOwner||typeof dialog.showMessageBox!=='function')return 'cancel';
   // A name from a picker cannot authorize a path-based rename. Keep the
   // previous file in place and let the user choose a fresh name or stop.
   const options={type:'warning',title:nativeText('downloadHeldNameTitle'),message:nativeText('downloadHeldNameOccupied'),detail:picked.filePath,
     buttons:[nativeText('downloadHeldChooseName'),nativeText('cancel')],defaultId:0,cancelId:1,noLink:true};
   let answer;try{answer=await (conflictOwner?dialog.showMessageBox(conflictOwner.win,options):dialog.showMessageBox(options))}catch{return 'cancel'}
   if(entry.dropped||entry.recordedOnQuit)return 'closed';
   if(answer.response!==0)return 'cancel';
 }
 return 'cancel';
}
const pageDownloads=new WeakMap(); // webContents -> {count,gestureAt,lastAt,asked}
function pageOrigin(wc){try{return new URL(wc.getURL()).origin}catch{return ''}}
// Downloads a page started since its last click or key: the first passes, any later one without a new gesture asks
// (Chrome's download limiter), so a script's burst is asked about and a person's clicks just download. A new document starts over.
function repeatOnPage(wc){
  if(!wc||wc.isDestroyed?.()||typeof wc.on!=='function')return false;
  let state=pageDownloads.get(wc);
  if(!state){
    state={count:0,asking:false,blocked:false,gestureAt:0,lastAt:0};pageDownloads.set(wc,state);
    wc.on('did-navigate',()=>{state.count=0;state.blocked=false});
    // Chrome's limiter allows one download per user gesture: a click or key after the last download starts over.
    wc.on('before-mouse-event',(_e,input)=>{if(input.type==='mouseDown')state.gestureAt=Date.now()});
    wc.on('before-input-event',(_e,input)=>{if(input.type==='keyDown')state.gestureAt=Date.now()});
  }
  if(state.gestureAt>state.lastAt&&!state.asking){state.count=0;state.blocked=false}
  state.lastAt=Date.now();
  return state.count++>0;
}
// KINAN's own message box: Block / Always allow this site (remembered in multiDownloadAllowed, managed in
// Settings > Downloads). Block holds for this page until it opens another document.
function askMultipleDownloads(owner,wc,origin){
  const state=pageDownloads.get(wc);if(state)state.asking=true;
  let host=origin;try{host=new URL(origin).host}catch{}
  const options={type:'warning',title:nativeText('multiDownloadTitle'),message:nativeText('multiDownloadTitle'),site:/^https?:/.test(origin)?host:'',icon:'download',
    buttons:[nativeText('multiDownloadBlock'),nativeText('multiDownloadAllow').replace(/{host}|{الموقع}/g,host)],defaultId:0,cancelId:0,noLink:true};
  return (owner?dialog.showMessageBox(owner.win,options):dialog.showMessageBox(options)).then(({response})=>{
    if(state)state.asking=false;
    if(response!==1||!/^https?:/.test(origin)){if(state)state.blocked=true;return 'cancel'}
    store.multiDownloadAllowed=[...new Set([...(store.multiDownloadAllowed||[]),origin])].slice(-500);persist();
    return 'download';
  },()=>{if(state){state.asking=false;state.blocked=true}return 'cancel'});
}
// Keep / Discard before an insecurely fetched program is saved (default Discard), in KINAN's own box.
function askInsecure(owner,name){
  const options={type:'warning',title:nativeText('insecureDownloadTitle'),message:nativeText('insecureDownloadTitle'),detail:nativeText('insecureDownloadDetail'),
    tone:'danger',icon:'privacy',well:{icon:'file',title:name},
    buttons:[nativeText('insecureDownloadKeep'),nativeText('insecureDownloadDiscard')],defaultId:1,cancelId:1,noLink:true};
  return (owner?dialog.showMessageBox(owner.win,options):dialog.showMessageBox(options)).then(({response})=>response===0?'download':'cancel',()=>'cancel');
}
function ownerOf(webContents){
  return [...profiles.values()].find(profile=>!profile.win.isDestroyed()&&(profile.tabs.some(tab=>tab.view?.webContents===webContents)||profile.peeks?.some(x=>x.wc===webContents)))||
    [...profiles.values()].find(profile=>!profile.win.isDestroyed()&&profile.win.isFocused())||[...profiles.values()].find(profile=>!profile.win.isDestroyed())||null;
}
// Asked in KINAN's own message box (kinan-dialog.js through main's dialog), as Chrome asks: Download / Open existing
// file / Cancel; while the first copy is still downloading there is nothing to open yet, so Download / Cancel.
function askDownloadAgain(owner,question,name){
  const {earlier,still}=question;
  const buttons=still?[nativeText('downloadAgainYes'),nativeText('downloadAgainCancel')]:
    [nativeText('downloadAgainYes'),nativeText('downloadAgainOpen'),nativeText('downloadAgainCancel')];
  const options={type:'question',title:nativeText('downloadAgainTitle'),
    message:nativeText(still?'downloadAgainActive':'downloadAgainMessage'),
    detail:nativeText('downloadAgainDetail').replace(/{name}|{الاسم}/g,name),icon:'download',well:{icon:'file',title:path.basename(earlier.path||earlier.filename||'')},
    buttons,defaultId:0,cancelId:buttons.length-1,noLink:true};
  return (owner?dialog.showMessageBox(owner.win,options):dialog.showMessageBox(options)).then(({response})=>
    response===0?'download':!still&&response===1?'open':'cancel',()=>'cancel');
}
// The held download waits paused under its hidden name. Download picks the real name then (asking where, when
// "ask where to save" is on) and carries on, or moves the file if it already finished; Cancel and Open existing
// stop it and delete what was held.
function holdAndAsk(entry,question,webContents,destination){
  const {item,record}=entry;try{item.pause()}catch{}
  const owner=ownerOf(webContents);
  const reserved=()=>[...activeDownloads.values()].map(v=>v.finalPath||v.record.path).filter(Boolean);
  const answer=question.kind==='location'?Promise.resolve('download'):question.kind==='multiple'?askMultipleDownloads(owner,webContents,question.origin):question.kind==='insecure'?askInsecure(owner,record.filename):
    askDownloadAgain(owner,question,path.basename(uniqueDownloadDestination(downloadsDir(),record.filename,{reserved:reserved()})));
  void answer.then(async choice=>{
    if(entry.dropped||entry.recordedOnQuit)return;
    if(choice==='download'){
      if(entry.askLocation){
        choice=await chooseHeldName(entry,owner,webContents,destination);
        if(choice==='closed'||entry.dropped||entry.recordedOnQuit)return;
      }else entry.finalPath=uniqueDownloadDestination(downloadsDir(),record.filename,{reserved:reserved()});
    }
    entry.asking=false;
    if(choice==='download'){
      record.path=entry.finalPath;if(item.fast)item.setSavePath(entry.finalPath);
      if(entry.doneStatus)entry.finish(entry.doneStatus);else try{item.resume()}catch{}
    }else{
      entry.dropped=true;
      if(entry.retainHeldOnCollision&&heldStat(entry.holdPath))heldSaveNotice(entry,webContents,'',heldAtDecision(entry)?entry.holdPath:'');
      if(entry.doneStatus)entry.finish(entry.doneStatus);else try{item.cancel()}catch{}
      if(choice==='open')require('electron').shell.showItemInFolder(question.earlier.path); // shown, not run: it may be a program
    }
    for(const profile of profiles.values())notify(profile);
  });
}
// Downloads visible to one window: its private session's live and completed items, or the
// shared live items followed by stored history.
function downloadList(p){
  return p.private?
    [...activeDownloads.values()].filter(v=>v.private&&!v.asking&&v.networkSession===p.networkSession)
      .map(v=>({...v.record,canResume:resumeAvailable(v.item,v.record.status)})).concat(privateFinishedDownloads.get(p.networkSession)||[]).slice(0,100):
    [...activeDownloads.values()].filter(v=>!v.private&&!v.asking&&!(v.nativeDialog&&!v.record.path)).map(v=>({
      ...v.record,canResume:resumeAvailable(v.item,v.record.status)
    })).concat(store.downloads.filter(x=>!activeDownloads.has(x.id)).map(normalizeFinishedDownload).filter(Boolean).map(row=>{
      // Old executable history may have only the real-time status (or no result at all). Display that accurately
      // without touching the file or silently rescanning it. The native boundary independently rejects it.
      if(row.status==='completed'&&downloadScanBlocked(row,safetyPlatform)&&(!row.scan||['realtime','unavailable'].includes(row.scan)))return {...row,scanRequired:true,scan:'unavailable'};
      return row;
    })).slice(0,100);
}
// Progress ticks send only the download list (not the whole browser state),
// throttled with a guaranteed trailing update so the last change is shown.
let downloadUpdateTimer=null;
function sendDownloadUpdate(){
  downloadUpdateTimer=null;downloadUpdateAt=Date.now();
  for(const profile of profiles.values())
    if(!profile.win.isDestroyed()&&!profile.win.webContents.isDestroyed())profile.win.webContents.send('kinan:downloads',downloadList(profile));
}
function scheduleDownloadUpdate(){
  if(downloadUpdateTimer)return;
  downloadUpdateTimer=setTimeout(sendDownloadUpdate,Math.max(0,450-(Date.now()-downloadUpdateAt)));
}
function runningDownloads(){return [...activeDownloads.values()].filter(v=>!v.asking&&['progressing','paused','queued'].includes(v.record.status))}
// Ask once before the browser closes with transfers still running (as Chrome
// does). On confirmation, keep a history entry for each unfinished download.
// The question is KINAN's own box (asynchronous), so the close is stopped now and, when the person chooses to leave,
// done again through retry() (closing the window or quitting the app).
let downloadsQuitConfirmed=false,downloadsQuitAsking=false;
function stayOpenNotice(win,key){
 if(downloadsQuitAsking)return;
 downloadsQuitAsking=true;
 const options={type:'warning',title:nativeText('downloadsQuitTitle'),message:nativeText(key),buttons:[nativeText('close')],defaultId:0,cancelId:0,noLink:true};
 void Promise.resolve().then(()=>win&&!win.isDestroyed()?dialog.showMessageBox(win,options):dialog.showMessageBox(options))
  .catch(error=>console.warn('Downloads close notice unavailable:',fileErrorCode(error))).finally(()=>{downloadsQuitAsking=false});
}
function retryConfirmedClose(retry){
  const previous=downloadsQuitConfirmed;downloadsQuitConfirmed=true;
  try{retry()}finally{downloadsQuitConfirmed=previous}
}
function publishingHeldDownload(){return [...activeDownloads.values()].some(entry=>entry.publishingHeld)}
function confirmCloseWithDownloads(win,retry){
  if(publishingHeldDownload()){stayOpenNotice(win,'downloadsQuitPublishing');return false}
  if(retryReservations.size){stayOpenNotice(win,'downloadsQuitRetryPending');return false}
  if(downloadsQuitConfirmed)return true;
  const allAtAsk=new Set(activeDownloads.values()),runningAtAsk=new Set(runningDownloads());
  const count=runningAtAsk.size;if(!count)return true;
  if(downloadsQuitAsking)return false;
  const options={type:'warning',title:nativeText('downloadsQuitTitle'),message:nativeText('downloadsQuitMessage').replace('{count}',String(count)).replace('{العدد}',String(count)),
    buttons:[nativeText('downloadsQuitStay'),nativeText('downloadsQuitExit')],defaultId:0,cancelId:0,noLink:true};
  downloadsQuitAsking=true;
  void (win&&!win.isDestroyed()?dialog.showMessageBox(win,options):dialog.showMessageBox(options)).then(({response})=>{
    downloadsQuitAsking=false;if(response!==1||typeof retry!=='function')return;
    // Consent covers the downloads actually described by this question,
    // never another transfer or retry started while it was open.
    if(publishingHeldDownload()){stayOpenNotice(win,'downloadsQuitPublishing');return}
    if(retryReservations.size||[...activeDownloads.values()].some(x=>!allAtAsk.has(x))||runningDownloads().some(x=>!runningAtAsk.has(x))){
      stayOpenNotice(win,'downloadsQuitChanged');return;
    }
    try{retryConfirmedClose(retry)}catch(error){console.warn('Downloads close retry failed:',fileErrorCode(error))}
  },error=>{downloadsQuitAsking=false;console.warn('Downloads close question unavailable:',fileErrorCode(error))});
  return false;
}
function keepUnfinishedDownloads(){
  for(const entry of activeDownloads.values()){
    if(entry.asking){
      // The user never chose to save this held transfer. Cancel it as on a closed save dialog.
      // Do not scan Downloads or infer ownership of an older .kinan-hold from its filename.
      entry.recordedOnQuit=true;entry.dropped=true;entry.asking=false;
      if(entry.doneStatus)entry.finish(entry.doneStatus);else try{entry.item.cancel()}catch{}
      continue;
    }
    if(entry.private){if(entry.holdPath)entry.recordedOnQuit=true;continue}entry.recordedOnQuit=true;
    store.downloads=store.downloads.filter(x=>x.id!==entry.record.id);
    store.downloads.unshift(normalizeFinishedDownload({...entry.record,speed:0,status:'interrupted',
      received:entry.item.getReceivedBytes(),total:entry.item.getTotalBytes(),path:entry.item.getSavePath?.()||entry.record.path,private:false}));
  }
  store.downloads=store.downloads.slice(0,200);persist();
}
const preparedDownloadSessions=new WeakSet();
// navigator.permissions.query (page-preload.js, kinan:page-permission-state). Electron's check handler can only say
// true or false, so Chromium read "denied" for every site with no saved answer although KINAN asks on request.
// The page reads: granted when the check handler allows it, denied when blocked (saved for good, or for a private
// window's session) or never askable, prompt when the request handler below would ask. Granting stays the request
// handler's alone; this only answers what a query reads.
const QUERY_PERMISSION=new Map([['geolocation','geolocation'],['notifications','notifications'],['camera','media'],['microphone','media'],['clipboard-read','clipboard-read']]);
let permissionChecks=null;
function permissionState(wc,origin,name){
  try{
    const permission=QUERY_PERMISSION.get(name);if(!permission||!permissionChecks)return 'denied';
    const site=new URL(origin).origin;if(!/^https?:\/\//.test(site))return 'denied';
    const {allowed,answered,isChromeUi}=permissionChecks;
    if(isChromeUi(wc))return 'denied';
    if(store.sitePermissions?.[site]?.[permission]==='block'||permissionPrompt?.saved?.(wc?.session,site,permission)==='block')return 'denied';
    if(allowed(permission,site,wc)||answered(permission,site,wc))return 'granted';
    return permissionPrompt?.ASKABLE?.has(permission)?'prompt':'denied';
  }catch{return 'denied'}
}
function restoreFastDownloads(ses){
 if(!ses.storagePath||!persistentSession(ses))return;
 if(installGate){deferredRestoreSessions.add(ses);return}
 for(const d of [...(store.downloads||[])]){
  if(!d.fast||d.expired||d.resumeInvalid||!['interrupted','progressing','paused','queued'].includes(d.status)||d.fastSessionPath!==ses.storagePath||!d.path||!safeWebURL(d.url)||activeDownloads.has(d.id)||!fs.existsSync(d.path+'.kinanpart.json'))continue;
  const item=createFastItem({url:d.url,dest:d.path,filename:d.filename,total:d.total,initial:{received:d.received,total:d.total,segments:d.segments},resumeExisting:true,
   request:createElectronRequest(require('electron').net,ses),limiter:connectionLimiter,queue:transferQueue,isOnline:networkOnline});
  store.downloads=store.downloads.filter(x=>x.id!==d.id);trackDownload(ses,item,null,d.path,undefined,d);
 }
}
// Waking from sleep: waiting fast jobs ask the network again at once (hooked once, after app ready).
let wakeHooked=false;
function hookWake(){if(wakeHooked)return;try{const pm=require('electron').powerMonitor;if(pm&&typeof pm.on==='function'){pm.on('resume',()=>{for(const x of activeDownloads.values())try{if(!x.quitCheckpointPending)x.item.job?.wake?.()}catch{}});wakeHooked=true}}catch{}}
// A fast download the server refused before its first byte (401/403/404/410: a one-time or session-bound link that
// Chromium's own request already used) is asked again from the page's first address by Chromium's own downloader,
// in the same list row, the way the file would have downloaded without KINAN's engine.
const nativeRetry=new Map();
function takeNativeRetry(chain){for(const [url,x] of nativeRetry)if(Date.now()-x.at>30000)nativeRetry.delete(url);const url=chain.find(u=>nativeRetry.has(u));if(!url)return null;const x=nativeRetry.get(url);nativeRetry.delete(url);return x}
// A listed download that failed or was cancelled and cannot resume, asked for again from one of the same addresses (a fast
// item whose expired link kept its bytes is left to the adopt path, which continues it).
function failedRowFor(chain){
 const urls=(chain||[]).filter(Boolean);if(!urls.length)return null;
 return (store.downloads||[]).find(d=>d&&['interrupted','cancelled'].includes(d.status)&&!d.private&&!activeDownloads.has(d.id)&&
  [d.sourceUrl,d.url].some(u=>u&&urls.includes(u))&&!(d.fast&&d.expired)&&!(d.path&&fs.existsSync(d.path+'.kinanpart.json')))||null;
}
function setupDownloads(ses){
  if(preparedDownloadSessions.has(ses))return;
  preparedDownloadSessions.add(ses);hookWake();
  restoreFastDownloads(ses);
  screenShare?.attach(ses);
  // Observes only (no callback, nothing waits): a page request fires this before it gets a socket.
  if(typeof ses.webRequest.onSendHeaders==='function')ses.webRequest.onSendHeaders({urls:['http://*/*','https://*/*']},details=>{if(details.webContentsId&&connectionLimiter.busy)try{connectionLimiter.yieldHost(new URL(details.url).host.toLowerCase())}catch{}});
  ses.on('will-download',(event,item,webContents)=>trackDownload(ses,item,webContents,undefined,event));
  // Media is noted from response headers without holding the response: a blocking onHeadersReceived made every
  // request of every page wait for the main process.
  ses.webRequest.onResponseStarted({urls:['http://*/*','https://*/*']},details=>{mediaCatalog.observe(details);let info=responseInfo.get(ses);if(!info){info=new Map();responseInfo.set(ses,info)}const headers=details.responseHeaders||{};const encoding=Object.entries(headers).find(([k])=>k.toLowerCase()==='content-encoding')?.[1];const mime=String(Object.entries(headers).find(([k])=>k.toLowerCase()==='content-type')?.[1]?.[0]||'');info.set(details.webContentsId+':'+details.url,{at:Date.now(),method:details.method,mime,direct:require('./fast-download/media').isDirectMedia({url:details.url,mime}),encoding:String(Array.isArray(encoding)?encoding[0]:encoding||'identity').toLowerCase()});while(info.size>200)info.delete(info.keys().next().value)});
  // Permissions are opt-in per origin. No screen capture or arbitrary WebUSB
  // access is allowed by this policy for a website.
  // Baseline permission allowlist: ['notifications','geolocation','media'].
  // mediaKeySystem is protected video (Widevine: Netflix, Prime Video...): allowed by default like in Chrome,
  // unless the user blocked it for that site. screen-wake-lock (navigator.wakeLock: recipes, slides, maps) is
  // granted like in Chrome, which never prompts for it; Chromium only grants it to a visible page.
  const permitted=new Set(['notifications','geolocation','media','clipboard-read','clipboard-sanitized-write','fullscreen','pointerLock','mediaKeySystem','screen-wake-lock']);
  // KINAN's own chrome (the transparent UI view, never a website) requests 'media' once, from
  // capture-ipc.js, for the page-recording feature's getUserMedia(desktop) call: that is not a site
  // permission to grant or remember, so it is allowed outright instead of being looked up by origin.
  const isChromeUi=wc=>{try{return [...profiles.values()].some(pr=>pr.ui&&!pr.ui.webContents.isDestroyed()&&pr.ui.webContents.id===wc?.id)}catch{return false}};
  const allowed=(permission,origin,wc)=>{
    try{
      // Electron 45 reports the recording's getUserMedia(desktop) as 'display-capture' (before: 'media').
      if((permission==='media'||permission==='display-capture')&&isChromeUi(wc))return true;
      // The font picker in KINAN's own settings lists this computer's fonts (queryLocalFonts); no website gets it.
      if(permission==='local-fonts')return isChromeUi(wc);
      // The weather card reads where this computer is from the Windows location service; no website gets it this way.
      if(permission==='geolocation'&&isChromeUi(wc))return true;
      if(!permitted.has(permission))return false;
      const policy=store.sitePermissions?.[new URL(origin).origin]?.[permission];
      // Chromium still requires a user gesture and an iframe's allowfullscreen.
      // A saved explicit block wins; normal player controls work by default.
      // Writing to the clipboard (a site's Copy button) is allowed like in every
      // browser; Chromium still requires a user gesture. Reading stays opt-in.
      return policy==='allow'||((permission==='fullscreen'||permission==='clipboard-sanitized-write'||permission==='mediaKeySystem'||permission==='screen-wake-lock')&&policy!=='block');
    }
    catch{return false}
  };
  // A private window's answers to the question below live in its session only (site-permission-prompt.js).
  const answered=(permission,origin,wc)=>{try{return permissionPrompt?.saved(wc?.session,new URL(origin).origin,permission)==='allow'}catch{return false}};
  ses.setPermissionCheckHandler((wc,permission,origin)=>allowed(permission,origin,wc)||answered(permission,origin,wc));
  // The same checks answer a page's navigator.permissions.query (permissionState below); they read no session state.
  permissionChecks||={allowed,answered,isChromeUi};
  ses.setPermissionRequestHandler((wc,permission,callback,details)=>{
    // An address for another program reached from a server redirect, an iframe or location= in a script: Electron
    // asks this permission before handing it to the system. KINAN asks the person itself (external-links.js) and
    // opens it only on yes, so Electron's own opening is always refused here.
    if(permission==='openExternal'){try{onOpenExternal?.(wc,details)}catch{}callback(false);return}
    const origin=details?.requestingUrl||details?.securityOrigin||'';
    // A website asking to see the screen is asked about every time and never remembered (screen-share.js).
    if(permission==='display-capture'&&screenShare&&!isChromeUi(wc)){screenShare.consent(wc,origin).then(ok=>callback(ok===true),()=>callback(false));return}
    if(allowed(permission,origin,wc)||answered(permission,origin,wc)){callback(true);return}
    // Camera, microphone, location, notifications and reading the clipboard were refused without a word unless the
    // site had been allowed in Settings first: now the site is asked about once (Allow / Block, remembered per site).
    let site='';try{site=new URL(origin).origin}catch{}
    if(permissionPrompt?.ASKABLE?.has(permission)&&/^https?:/.test(site)&&!isChromeUi(wc)&&store.sitePermissions?.[site]?.[permission]!=='block'){
      permissionPrompt.ask(wc,permission,site,details).then(ok=>callback(ok===true),()=>callback(false));return;
    }
    callback(false);
  });
}
return {activeDownloads,trackDownload,downloadList,releasePrivateDownloads,confirmCloseWithDownloads,keepUnfinishedDownloads,retryConfirmedClose,setupDownloads,permissionState,stopFastDownloads,beginInstallGate,releaseInstallGate,isInstallGate,reserveDownloadRetry,isRetryReserved,hasPendingDownloadRetry};
}
module.exports={createDownloadsController};
