'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const {document,Event}=parseHTML('<html><body><div id="downloadsPopover"></div></body></html>');
const file=fs.readFileSync(path.join(__dirname,'../ui/features/downloads-ui.js'),'utf8');
const start=file.indexOf('let recentDownloadShape'),end=file.indexOf('// A download that finishes opens',start);
const guardStart=file.indexOf('const downloadScanBlocked='),guardEnd=file.indexOf('const liveDownload=',guardStart);
assert(start>=0&&end>start&&guardStart>=0&&guardEnd>guardStart);
const panel=document.getElementById('downloadsPopover'),drags=[];
let closes=0;
const complete={id:'done',filename:'images.jpg',status:'completed'},running={id:'run',filename:'running.zip',status:'progressing'},
 threat={id:'threat',filename:'threat.bin',status:'completed',scan:'threat'},
 pending={id:'pending',filename:'pending.exe',status:'completed',scan:'scanning',scanRequired:true},
 unverified={id:'unverified',filename:'unknown.exe',status:'completed',scan:'unavailable',scanRequired:true};
const ctx={document,browser:{private:false,downloads:[complete,running,threat,pending,unverified]},downloadsPopoverOnly:'',locale:'ar',downloadIconCache:new Map(),downloadIconRequested:new Map(),
 $:()=>panel,downloadShape:d=>d.id+':'+d.status,liveDownload:d=>d.status==='progressing',t:x=>x,esc:x=>String(x),KinanIcons:{svg:()=>''},
 downloadPercent:()=>0,KinanMotion:{progress:()=>'<span class="km-progress"><i></i></span>',confirmHTML:start=>start},DOWNLOAD_STATUS_KEYS:{progressing:'working'},patchDownloadRows(){},fileTypeBadge:()=>'',downloadDetailText:()=>'-',
 downloadActions:()=>'<button type="button"><span>Action</span></button>',closeDownloadsPopover(){closes++},activeModal:null,
 hasOpenOverlay:()=>false,Date,api:{downloadIcon:async()=>null,uiOverlay:async()=>{},downloadDragStart:async id=>{drags.push(id);return true}}};
vm.createContext(ctx);vm.runInContext(file.slice(guardStart,guardEnd)+file.slice(start,end),ctx);ctx.drawRecentDownloads();
const done=panel.querySelector('[data-dl-row="done"]'),action=done.querySelector('.recent-file-actions span');
const send=(target,type)=>{const e=new Event(type,{bubbles:true,cancelable:true});target.dispatchEvent(e);return e.defaultPrevented};
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 assert.equal(done.getAttribute('draggable'),'true');
 assert.equal(done.querySelectorAll('[data-drag-download]').length,0,'only the row initiates the native file drag');
 assert.equal(done.querySelector('.recent-file-name').getAttribute('title'),'images.jpg');
 assert.equal(panel.querySelector('[data-dl-row="run"]').hasAttribute('draggable'),false);
 assert.equal(panel.querySelector('[data-dl-row="threat"]').hasAttribute('draggable'),false);
 for(const id of ['pending','unverified'])assert.equal(panel.querySelector('[data-dl-row="'+id+'"]').hasAttribute('draggable'),false);
 assert.equal(send(action,'pointerdown'),false,'do not cancel the action button press');
 assert.equal(send(done,'dragstart'),true,'cancel drag when native events target the ancestor of the action');
 await flush();assert.deepEqual(drags,[]);assert.equal(closes,0);
 assert.equal(send(action,'dragstart'),true,'also cancel a drag targeted at the action itself');
 await flush();assert.deepEqual(drags,[]);
 for(const target of [done,done.querySelector('[data-dl-detail]'),done.querySelector('.recent-file-icon')]){
  send(target,'pointerdown');
  assert.equal(send(target,'dragstart'),true);
  await flush();
 }
 assert.deepEqual(drags,['done','done','done'],'blank row, details and icon all delegate the same file drag');
 assert.equal(closes,3);
 ctx.browser.private=true;ctx.downloadsPopoverOnly='done';ctx.drawRecentDownloads();
 assert.equal(panel.querySelector('[data-dl-row="done"]').hasAttribute('draggable'),false);
 const styles=fs.readFileSync(path.join(__dirname,'../ui/experience-v2.css'),'utf8');
 assert.doesNotMatch(styles,/\.recent-(?:file-name|file-icon|download-row)\[data-drag-download\][^{]*\{[^}]*cursor:grab/);
 console.log('PASS finished download row drag: blank space, details, icon, action buttons, blocked/running/private rows, no grab cursor');
})().catch(e=>{console.error(e);process.exitCode=1});
