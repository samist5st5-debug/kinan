'use strict';
// Chrome's download questions, on the real downloads controller with fake download items:
// a second download from the same page asks Block / Always allow (clicked or not), a file downloaded before asks
// "Download again?" (with "ask where to save" on too), and while asked the transfer is held under a hidden name
// and left out of the list, so a small file that finishes before Cancel leaves no "(1)" copy behind. "Ask where to
// save" holds a normal transfer the same way (nothing before the folder is chosen, no row on Cancel), and a
// failure inside a folder Windows' Controlled Folder Access guards is named as such.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {createDownloadsController}=require('../electron/downloads-controller.js');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hold-'));
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<8;i++)await tick();await new Promise(r=>setTimeout(r,30))};
class Item extends EventEmitter{
  constructor(url,name,total=500){super();this.url=url;this.name=name;this.total=total;this.state='progressing';this.paused=false;this.savePath='';this.dialogOptions=null}
  getFilename(){return this.name}getMimeType(){return 'application/octet-stream'}getURL(){return this.url}getURLChain(){return [this.url]}
  getTotalBytes(){return this.total}getReceivedBytes(){return this.state==='completed'?this.total:0}getSavePath(){return this.savePath}
  setSavePath(p){this.savePath=p}setSaveDialogOptions(o){this.dialogOptions=o}isPaused(){return this.paused}canResume(){return this.paused}getState(){return this.state}
  pause(){this.paused=true}resume(){this.paused=false}
  cancel(){if(this.state!=='progressing')return;this.state='cancelled';this.emit('done',{},'cancelled')}
  complete(){fs.writeFileSync(this.savePath,'x'.repeat(this.total));this.state='completed';this.emit('done',{},'completed')}
}
(async()=>{try{
  const downloads=path.join(tmp,'Downloads');fs.mkdirSync(downloads);
  const store={downloads:[],multiDownloadAllowed:[],downloadAskLocation:false};
  const page=new EventEmitter();page.id=7;page.getURL=()=>'https://site.example/files';page.getTitle=()=>'Files';page.isDestroyed=()=>false;
  const win={isDestroyed:()=>false,isFocused:()=>true,webContents:{isDestroyed:()=>false,send(){}}};
  const profile={win,tabs:[{view:{webContents:page}}],private:false};
  const answers=[],asked=[],saveAnswers=[];
  const dialog={
    showMessageBox(_w,options){asked.push(options);return Promise.resolve({response:answers.shift()??options.cancelId})},
    showSaveDialog(_w,options){asked.push({save:options});return Promise.resolve(saveAnswers.shift()||{canceled:true})}
  };
  const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>downloads},dialog,forcedImageDownloads:new Map(),forcedPositions:new Map(),
    mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:()=>true,
    profiles:new Map([[1,profile]]),recoverForcedDownload(){},safeWebURL:u=>/^https?:/.test(u)});
  const ses={};
  const start=(url,name,total)=>{const item=new Item(url,name,total);ctl.trackDownload(ses,item,page);return item};
  const files=()=>fs.readdirSync(downloads).sort();

  // 1. First download passes untouched.
  const first=start('https://site.example/get/firefox','Firefox Installer.exe');
  assert.equal(asked.length,0,'the first download is not asked about');
  assert.equal(first.savePath,path.join(downloads,'Firefox Installer.exe'));
  first.complete();await settle();
  assert.equal(store.downloads.length,1);

  // 2. Same page, second download (a real click does not matter): Block / Always allow. Block → nothing kept.
  answers.push(0);
  const second=start('https://site.example/get/firefox','Firefox Installer.exe');
  assert.equal(asked.at(-1).title,'multiDownloadTitle','a second download from the same page asks about multiple downloads');
  assert.match(second.savePath,/\.kinan-hold$/,'the asked download is held under a hidden name');
  assert.equal(ctl.downloadList(profile).filter(d=>d.status!=='completed').length,0,'the held download is not in the list (nor the toolbar count)');
  second.complete();await settle(); // a small file finishing before the answer
  assert.deepEqual(files(),['Firefox Installer.exe'],'Block deletes the held file even when it already finished');
  assert.equal(store.downloads.length,1,'Block leaves no list entry');
  const third=start('https://site.example/get/other','other.zip');await settle();
  assert.equal(third.state,'cancelled','once blocked, the page downloads nothing more until it opens another document');

  // 3. A new document: the limiter starts over; the same file asks "download again?". Cancel after it finished → no copy.
  page.emit('did-navigate');asked.length=0;
  answers.push(2);
  const again=start('https://site.example/get/firefox','Firefox Installer.exe');
  assert.equal(asked.at(-1).title,'downloadAgainTitle','a file downloaded before asks "download again?"');
  assert.equal(asked.at(-1).buttons.length,3,'Download / Open existing / Cancel');
  again.complete();await settle();
  assert.deepEqual(files(),['Firefox Installer.exe'],'Cancel removes a duplicate that finished during the question');
  assert.equal(store.downloads.length,1);

  // 4. Allow the site, then "Download" after it finished: moved to the "(1)" name and listed.
  store.multiDownloadAllowed.push('https://site.example');answers.push(0);
  const yes=start('https://site.example/get/firefox','Firefox Installer.exe');
  yes.complete();await settle();
  assert.deepEqual(files(),['Firefox Installer (1).exe','Firefox Installer.exe'],'Download moves the held file to its real name');
  assert.equal(store.downloads[0].path,path.join(downloads,'Firefox Installer (1).exe'));
  assert.equal(store.downloads[0].status,'completed');

  // 5. "Ask where to save" on: the duplicate check still runs, before the save dialog; Download then asks where.
  store.downloadAskLocation=true;asked.length=0;answers.push(0);
  const chosen=path.join(tmp,'chosen.exe');saveAnswers.push({canceled:false,filePath:chosen});
  const located=start('https://site.example/get/firefox','Firefox Installer.exe');
  assert.equal(located.dialogOptions,null,'no save dialog before the answer');
  assert.equal(asked[0].title,'downloadAgainTitle','asked even with "ask where to save" on');
  await settle();
  assert.ok(asked[1]?.save,'Download then shows the save dialog');
  assert.equal(located.paused,false,'and the transfer resumes');
  located.complete();await settle();
  assert.ok(fs.existsSync(chosen),'the file lands where it was saved');
  assert.equal(store.downloads[0].path,chosen);

  // 6. Still downloading: Download / Cancel only; Cancel stops it before it finishes.
  store.downloadAskLocation=false;answers.push(1);
  const running=start('https://site.example/get/big','big.iso',10_000_000);
  answers.push(1);
  const dupe=start('https://site.example/get/big','big.iso',10_000_000);
  assert.equal(asked.at(-1).message,'downloadAgainActive');
  assert.equal(asked.at(-1).buttons.length,2);
  await settle();
  assert.equal(dupe.state,'cancelled','Cancel stops a duplicate still downloading');
  assert.equal(running.state,'progressing','the first copy carries on');
  running.complete();await settle();
  assert.ok(!files().some(f=>f.endsWith('.kinan-hold')),'no held file is left behind');

  // 7. «اسأل أين أحفظ» with no other question (feat/downloads-gated-save): a normal transfer is held like the
  //    other questions - nothing in the list (and nothing in the toolbar) before the folder is chosen, and a
  //    cancelled dialog leaves no row at all, the way Chrome does.
  page.emit('did-navigate');asked.length=0;store.downloadAskLocation=true;
  const rowsBefore=store.downloads.length;
  const held=start('https://site.example/get/paper.pdf','paper.pdf');
  assert.match(held.savePath,/\.kinan-hold$/,'the transfer is held before the folder is chosen');
  assert.equal(held.dialogOptions,null,'a normal download does not open a dialog by itself');
  assert.equal(ctl.downloadList(profile).filter(d=>d.status!=='completed').length,0,'the held transfer is not in the list yet');
  await settle();
  assert.ok(asked[0]?.save,'only the save dialog opens, after the hold');
  assert.equal(asked.length,1,'no other window opened (and the toolbar stayed quiet)');
  assert.equal(held.state,'cancelled','a cancelled save dialog stops the transfer');
  assert.ok(!files().some(f=>f.endsWith('.pdf')||f.endsWith('.kinan-hold')),'a cancelled save dialog leaves no file');
  assert.equal(store.downloads.length,rowsBefore,'and no list row: no "cancelled" entry, Chrome-like');
  const chosen2=path.join(tmp,'picked.pdf');saveAnswers.push({canceled:false,filePath:chosen2});
  const picked=start('https://site.example/get/other.pdf','other.pdf');await settle();
  assert.equal(picked.paused,false,'the transfer resumes once the folder is chosen');
  picked.complete();await settle();
  assert.equal(store.downloads[0].path,chosen2,'and the file lands where it was saved');

  // 8. A failure inside a folder Windows' Controlled Folder Access guards is named as such, not a bare failure.
  page.emit('did-navigate');saveAnswers.length=0;
  saveAnswers.push({canceled:false,filePath:path.join(downloads,'tool.exe')});
  const guarded=start('https://site.example/get/tool.exe','tool.exe');await settle();
  assert.equal(guarded.paused,false,'the guarded transfer resumed after the folder was chosen');
  guarded.emit('done',{},'interrupted');await settle();
  assert.equal(store.downloads[0].status,'interrupted','the failure is recorded');
  assert.equal(store.downloads[0].protectedFolder,true,'the list says the folder is guarded (CFA hint)');
  console.log('PASS: download questions hold the transfer and leave no duplicate (multiple downloads, download again, ask where to save), "ask where to save" stays out of the list until the folder is chosen, and a guarded folder is named.');
}finally{fs.rmSync(tmp,{recursive:true,force:true})}})().catch(error=>{console.error(error);process.exitCode=1});
