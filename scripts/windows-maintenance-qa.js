'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const st=require('../electron/fast-download/state.js');
const {createFastItem}=require('../electron/fast-download/browser.js');
const {test}=require('node:test');
test('an interrupted replacement keeps the original file',async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'kinan-replace-'));
 t.after(()=>fs.rm(folder,{recursive:true,force:true}));
 const dest=path.join(folder,'report.pdf'),temp=dest+'.kinanpart';
 await fs.writeFile(dest,'first');await fs.writeFile(temp,'second');
 const ctx={dest,temp,o:{overwrite:true},phase:'running'};
 await st.ensureDestFree(ctx);
 assert.equal(await fs.readFile(dest,'utf8'),'first');
 ctx.o.overwrite=false;await assert.rejects(st.publish(ctx),/download-dest-exists/);
 assert.equal(await fs.readFile(dest,'utf8'),'first');
 ctx.o.overwrite=true;await st.publish(ctx);assert.equal(await fs.readFile(dest,'utf8'),'second');
});
test('a queued download can be paused and resumed before a slot opens',async()=>{
 const queued=[],item=createFastItem({dest:'test',queue:{run:f=>{queued.push(f)}}});
 item.begin();item.pause();item.resume();
 assert.equal(item.isQueued(),true);assert.equal(queued.length,1);
 await item.cancel();await queued[0]();assert.equal(item.getState(),'cancelled');
});
test('page rows survive exact boundaries and frames spanning two parts',async()=>{
 const src=await fs.readFile(path.join(__dirname,'../electron/capture/capture-ipc.js'),'utf8');
 const start=src.indexOf('let pending=[]'),end=src.indexOf('try{',start);assert(start>0&&end>start);
 const stitch=new (Object.getPrototypeOf(async()=>{}).constructor)('onPart','frames','Buffer',
 'const MAX_DIMENSION=16000,rowBytes=4,width=1;'+src.slice(start,end)+';for(const b of frames)await append(b,b.length/4);await flush()');
 for(const lengths of [[15999],[16000],[10000,6001],[127,32000,12]]){
  const frames=lengths.map((n,i)=>Buffer.alloc(n*4,i+1)),parts=[];
  await stitch((b,n)=>{assert(n<=16000);assert.equal(b.length,n*4);parts.push(b)},frames,Buffer);
  assert.deepEqual(Buffer.concat(parts),Buffer.concat(frames));
 }
});

test('a rejected command does not report success for a partial selection',async()=>{
 const src=await fs.readFile(path.join(__dirname,'../ui/app-commands.js'),'utf8');
 const notices=[],calls=[];
 const run=new Function('api','notice',src.slice(src.indexOf('async function requireCommandResult'),src.indexOf("case'group':"))+'}};return runCommandPlan')(
  {pinTab:id=>{calls.push(id);return id===2?{ok:false}:true}},key=>notices.push(key));
 await assert.rejects(run({action:'pin',tabIds:[1,2],pinned:true}),/command-failed/);
 assert.deepEqual(calls,[1,2]);assert.deepEqual(notices,[]);
 await run({action:'pin',tabIds:[1],pinned:true});assert.deepEqual(notices,['noticeTabPinned']);
});
test('a stale window cannot revert newer tab preferences or wallpaper',()=>{
 const {projectUiPreferences,mergeUiPreferences}=require('../electron/ui-preferences.js');
 const pref=t=>projectUiPreferences({tabHoverPreview:t===2,wallpaper:{name:String(t)},fieldStamps:{tabHoverPreview:t,wallpaper:t}});
 const got=mergeUiPreferences(pref(2),pref(1)).dashboardLayout;
 assert.equal(got.tabHoverPreview,true);assert.equal(got.wallpaper.name,'2');
});

test('an invalid destination or a rejected tab keeps the whole source selection',async()=>{
 const {registerCommandBarIpc}=require('../electron/command-bar-ipc.js');
 const channels={},win={isDestroyed:()=>false,focus(){}},closed=[];
 const source={win,tabs:[{id:1,url:'https://one/'},{id:2,url:'https://two/'}]},target={win,tabs:[]};
 registerCommandBarIpc({handle:(key,fn)=>{channels[key]=fn},profiles:new Map([[1,source],[2,target]]),
  closeTab:(_,id)=>closed.push(id),moveToWindow:async()=>false,
  newTab:(to,url)=>{if(to.tabs.length)throw Error('failed');to.tabs.push({id:3,url});return 3}});
 const move=channels['command-move-tabs'];
 for(const dest of ['new',2])assert.equal((await move(source,[1,2],dest)).ok,false);
 assert.deepEqual(closed,[]);
});
