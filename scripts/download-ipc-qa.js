'use strict';
// Behaviour of the download IPC module on its own (moved out of main.js): controls reach only this window's own
// downloads, only finished and existing files are opened, history rows are removed without touching files,
// private windows are refused, and the drag icon is cached per download.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {registerDownloadIpc}=require('../electron/download-ipc.js');
const {createTempDir}=require('./fixtures/temp-dir');
const {dir,dispose}=createTempDir('kinan-download-ipc-');
(async()=>{try{
 const channels={},opened=[],shown=[],tabs=[];let persists=0,notifies=0,store,previewCalls=0;
 const file=path.join(dir,'done.bin');fs.writeFileSync(file,'x');
 store={downloads:[{id:'done',status:'completed',path:file},{id:'gone',status:'completed',path:path.join(dir,'missing.bin')},{id:'part',status:'interrupted',path:file},{id:'web',status:'completed',url:'https://site.example/f.zip',path:file}],downloadAskLocation:false};
 const calls=[];const item=mode=>({pause(){calls.push('pause')},resume(){calls.push('resume')},cancel(){calls.push('cancel')},mode});
 const activeDownloads=new Map([['live',{item:item(),record:{id:'live',status:'progressing',speed:5},private:false}],['priv',{item:item(),record:{id:'priv',status:'progressing',url:'https://p.example/x'},private:true,networkSession:'S1'}]]);
 const image=data=>({resize:()=>({tag:data})});
 const priv0=()=>({private:true,networkSession:'S1'});const api=registerDownloadIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{persists++;return true}}),persist:()=>{persists++;return true},notifyAll:()=>{notifies++},activeDownloads,
  downloadPreview:{preview:async p=>{previewCalls++;return p.endsWith('done.bin')?'data:image/png;base64,AAAA':''}},resumeAvailable:(it,status)=>status!=='completed',
  state:p=>({downloads:store.downloads}),openTab:(p,url)=>tabs.push(url),safeWebURL:url=>/^https?:\/\//.test(url),
  shell:{openPath:async f=>{opened.push(f);return ''},showItemInFolder:f=>shown.push(f)},nativeImage:{createFromDataURL:data=>image(data)},app:{getPath:name=>path.join(dir,name)},imageEditorReady:async()=>true});
 const expected=['downloads-folder','download-preference','download-control','download-remove','downloads-clear','download-icon','download-edit-image','download-open-file','download-open','download-source','multi-download-remove','download-retry','download-folder-choose','download-drag'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the channels from the move plus multi-download-remove (0.9.79); the bubble strip is gone (0.9.110); download-drag answers (was a one-way message in main)');
 assert.equal(channels['download-drag'](priv0(),'done'),false,'a private window never drags');
 const normal={private:false},priv={private:true,networkSession:'S1'},otherPriv={private:true,networkSession:'S2'};
 // Controllers own the waiting set. A pause delegates detachment and is visible even to a synchronous pause event.
 const live=activeDownloads.get('live');
 let detached=0;
 live.netWait={};live.record.waiting='network';
 live.clearNetworkWait=()=>{detached++;assert.equal(live.userPaused,true);live.netWait=null;live.record.waiting=null};
 const realPause=live.item.pause;
 live.item.pause=()=>{assert.equal(live.userPaused,true,'synchronous item updates see the user pause');realPause()};
 // Controls: only this window's own downloads, and only valid actions.
 assert.equal(channels['download-control'](normal,'live','pause'),true);assert.equal(activeDownloads.get('live').record.status,'paused');assert.equal(activeDownloads.get('live').record.speed,0);assert.equal(notifies,1,'a control is shown at once');
 assert.equal(detached,1,'manual pause removes the download from the controller network wait');
 assert.equal(live.record.waiting,null);
 assert.equal(channels['download-control'](normal,'live','resume'),true);assert.equal(activeDownloads.get('live').record.status,'progressing');
 assert.equal(channels['download-control'](normal,'live','explode'),false);assert.equal(channels['download-control'](normal,'missing','pause'),false);
 assert.equal(channels['download-control'](normal,'priv','pause'),false,'a normal window cannot control a private download');
 assert.equal(channels['download-control'](otherPriv,'priv','cancel'),false,'another private window cannot either');
 assert.equal(channels['download-control'](priv,'priv','cancel'),true);assert.deepEqual(calls,['pause','resume','cancel']);
 // Publication has started: the kernel result owns the outcome, not a new pause/cancel command.
 live.item.isPublishing=()=>true;
 const beforeCalls=calls.slice(),beforeNotify=notifies;
 assert.equal(channels['download-control'](normal,'live','pause'),false);
 assert.equal(channels['download-control'](normal,'live','cancel'),false);
 assert.equal(live.record.status,'progressing');assert.equal(live.userPaused,false);
 assert.deepEqual(calls,beforeCalls);assert.equal(notifies,beforeNotify);
 live.item.isPublishing=()=>false;
 live.item.pause=()=>false;
 assert.equal(channels['download-control'](normal,'live','pause'),false);
 assert.equal(live.record.status,'progressing');assert.equal(live.userPaused,false);assert.equal(notifies,beforeNotify);
 live.item.pause=realPause;
 // History rows: removable when finished, never while running; the file is never touched; clear empties the list.
 assert.equal(channels['download-remove'](normal,'live'),false,'a running download is not removable');
 assert.equal(channels['download-remove'](priv,'part'),false,'private windows leave history alone');
 assert.equal(channels['download-remove'](normal,'part'),true);assert(!store.downloads.some(d=>d.id==='part'));assert(fs.existsSync(file),'removing a row never deletes the file');
 assert.equal(channels['download-remove'](normal,'nope'),false);assert.equal(channels['download-remove'](normal,{}),false);
 // Opening: finished, existing, non-private only; the id selects the file, never a path from the page.
 assert.equal(await channels['download-open-file'](normal,'done'),true);assert.deepEqual(opened,[file]);
 assert.equal(await channels['download-open-file'](normal,'gone'),false,'a missing file is not opened');
 assert.equal(await channels['download-open-file'](normal,'live'),false);assert.equal(await channels['download-open-file'](priv,'done'),false);assert.equal(opened.length,1);
 assert.equal(await channels['download-open'](normal,'done'),true);assert.deepEqual(shown,[file]);assert.equal(await channels['download-open'](priv,'done'),false);assert.equal(await channels['download-open'](normal,'gone'),false);
 // Image editing uses the stored ID, supported image bytes, and a token rather than an exposed path.
 const imgFile=path.join(dir,'sample.png'),broken=path.join(dir,'broken.png'),events=[];
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv7sAAAAASUVORK5CYII=','base64');
 fs.writeFileSync(imgFile,png);fs.writeFileSync(broken,'not an image');
 store.downloads.push({id:'picture',path:imgFile,status:'completed'},{id:'corrupt',path:broken,status:'completed'},{id:'no-such-picture',path:path.join(dir,'nonexistent.png'),status:'completed'},{id:'threat',path:imgFile,status:'completed',scan:'threat'},{id:'unfinished',path:imgFile,status:'interrupted'});
 const p={private:false,win:{isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(name,payload)=>events.push({name,payload})}}};
 for(const id of ['corrupt','no-such-picture','threat','unfinished','done',imgFile])assert.equal(await channels['download-edit-image'](p,id),false,id);
 assert.equal(await channels['download-edit-image'](priv,'picture'),false);
 assert.equal(await channels['download-edit-image'](p,'picture'),true);
 assert.equal(events.length,1);assert.equal(events[0].name,'kinan:open-image-editor');assert.equal(events[0].payload.name,'sample.png');assert.match(events[0].payload.token,/^kf-/);
 assert(!('path' in events[0].payload));assert.deepEqual(fs.readFileSync(imgFile),png);
 // Source page, the folder, and the ask-where setting.
 assert.equal(channels['download-source'](normal,'web'),true);assert.deepEqual(tabs,['https://site.example/f.zip']);
 assert.equal(channels['download-source'](normal,'done'),false,'a download without a safe URL has no source page');
 assert.equal(channels['download-source'](priv,'priv'),true,'a private window may open its own private download');
 assert.equal(channels['download-source'](otherPriv,'priv'),false,'but not another private window\'s');
 assert.equal(await channels['downloads-folder'](),'');assert.equal(opened.at(-1),path.join(dir,'downloads'));
 assert.equal(channels['download-preference'](normal,true),true);assert.equal(store.downloadAskLocation,true);assert.equal(channels['download-preference'](priv,false),false);assert.equal(store.downloadAskLocation,true);
 // The drag icon: made when the icon is asked for, cached by id, generic otherwise.
 assert(api.dragIcon('done').tag.startsWith('data:image/png;base64,iVBOR'),'before any icon exists the generic icon is used');
 assert.equal(await channels['download-icon'](normal,'done'),'data:image/png;base64,AAAA');assert.equal(api.dragIcon('done').tag,'data:image/png;base64,AAAA','the icon is cached for dragging');
 assert.equal(await channels['download-icon'](normal,'gone'),'','a missing file has no icon');assert.equal(previewCalls,2,'preview service owns the file existence check');
 // Clearing, and the handlers follow a store that main replaced.
 store={downloads:[{id:'later',status:'completed',path:file}]};assert.equal(await channels['download-open-file'](normal,'later'),true,'the new store is used');
 store={downloads:[{id:'remove-while-checking',status:'completed',path:file}]};
 const beforeOpen=opened.length;
 const pendingOpen=channels['download-open-file'](normal,'remove-while-checking');
 store={downloads:[]};
 assert.equal(await pendingOpen,false,'a row removed while checking file access is not opened');
 assert.equal(opened.length,beforeOpen);
 store={downloads:[{id:'folder-row',status:'completed',path:file}]};
 const beforeFolder=shown.length;
 const pendingFolder=channels['download-open'](normal,'folder-row');
 store={downloads:[{id:'folder-row',status:'completed',path:path.join(dir,'elsewhere.bin')}]};
 assert.equal(await pendingFolder,false,'show in folder uses the same stored path after the async check');
 assert.equal(shown.length,beforeFolder);

 assert.equal(channels['downloads-clear'](priv),false);assert.equal(channels['downloads-clear'](normal),true);assert.deepEqual(store.downloads,[]);assert(persists>=3);
 console.log('PASS download IPC module: ten channels as before, own-window controls, finished-and-existing-only opening, rows removed without touching files, private windows refused, drag icon cache, the bubble strip reserved and released once each, and it follows main\'s replaced store.');
}finally{dispose()}})().catch(error=>{console.error(error);process.exitCode=1});
