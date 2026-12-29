'use strict';
// Run the production before-quit callback, using virtual time and synthetic
// transfers. No real downloads, profile storage, or forced process exit.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../electron/main.js'),'utf8');
const start=source.indexOf("app.on('before-quit',event=>{"),end=source.indexOf('\n  });',start);
assert(start>0&&end>start);
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(){
 let resolve,reject;
 const pending=new Promise((r,j)=>{resolve=r;reject=j}),jobs=new Set(),messages=[];
 const counts={stop:0,quit:0,exit:0,confirm:0,prevent:0};
 const ctx=vm.createContext({SAFE_MODE:false,QUIT_FLUSH_MS:3000,QUIT_HARD_MS:8000,
  nativeText:k=>k,fileErrorCode:()=> 'FIXTURE',console:{warn(){}},lifecycle:{},
  BrowserWindow:{getFocusedWindow:()=>null},nativeDialog:{showMessageBox:async(...a)=>{messages.push(a.at(-1));return {response:0}}},
  app:{on:(name,cb)=>ctx.quit=cb,quit(){counts.quit++},exit(){counts.exit++}},
  activeDownloads:new Map([[1,{item:{fast:true}}]]),stopFastDownloads:()=>{counts.stop++;return pending},
  confirmCloseWithDownloads:()=>{counts.confirm++;return true},retryConfirmedClose:f=>f(),
  setTimeout:(f,ms)=>{const h={f,ms,unref(){}};jobs.add(h);return h},clearTimeout:t=>jobs.delete(t)});
 const w0=source.indexOf('function confirmLastWindowClose('),w1=source.indexOf('// Taskbar jump list',w0);
 assert(w0>0&&w1>w0);
 vm.runInContext(source.slice(w0,w1),ctx);
 vm.runInContext(source.slice(start,end+6),ctx);
 return {ctx,resolve,reject,counts,messages,jobs,request:()=>ctx.quit({preventDefault(){counts.prevent++}}),
  expire(){for(const job of [...jobs]){assert(job.ms>0&&job.ms<=30000);jobs.delete(job);job.f()}}};
}
(async()=>{
 for(const mode of ['stuck','success','rejection','failed-save','new-transfer','slow-success','slow-error']){
  const f=fixture();f.request();f.request();await tick();assert.equal(f.counts.stop,1);assert.equal(f.counts.confirm,1);assert.equal(f.counts.prevent,2);
  const slow=mode==='stuck'||mode.startsWith('slow');
  if(slow){f.expire();await tick();assert.equal(f.messages.length,1,'stalled save needs an explicit stay-open notice');assert.equal(f.counts.exit,0);assert.equal(f.counts.quit,0);f.request();await tick();assert.equal(f.counts.stop,1)}
  if(mode==='new-transfer')f.ctx.activeDownloads.set(2,{item:{fast:false}});
  if(mode!=='stuck'){
   f.ctx.activeDownloads.delete(1);
   if(mode==='rejection'||mode==='slow-error')f.reject(Error('dummy'));
   else f.resolve(mode!=='failed-save');
   await tick();f.expire();await tick();
   assert.equal(f.ctx.lifecycle.fastDownloadQuitCheckpoint,null);
   assert.equal(f.counts.quit,mode==='success'?1:0,mode+' must not resume a stale close');
   if(['failed-save','rejection'].includes(mode))assert.equal(f.messages.length,1);
  }
  assert.equal(f.counts.exit,0);console.log('PASS quit checkpoint',mode);
 }

 for(const mode of ['normal','fast','pending','another-window','floating','destroyed','cancel']){
  const f=fixture(),{ctx,counts}=f;
  ctx.profiles=new Map([[1,{}]]);let closed=0,gone=false,floating=false;
  ctx.floatingBrowser={hasIndependentWindows:()=>floating};
  if(mode==='normal'||mode==='pending')ctx.activeDownloads.clear();
  if(mode==='pending')ctx.lifecycle.fastDownloadQuitCheckpoint={expired:false};
  if(mode==='cancel')ctx.confirmCloseWithDownloads=()=>{counts.confirm++;return false};
  assert.equal(ctx.confirmLastWindowClose({isDestroyed:()=>gone},()=>closed++),mode==='normal');
  if(mode==='another-window')ctx.profiles.set(2,{});
  if(mode==='destroyed')gone=true;
  if(mode==='floating')floating=true;
  await tick();ctx.activeDownloads.clear();f.resolve(true);await tick();
  assert.equal(counts.confirm,mode==='pending'?0:1);
  assert.equal(counts.stop,['normal','pending','cancel'].includes(mode)?0:1);
  assert.equal(counts.quit,0,'must not dispatch unrelated before-quit listeners');
  assert.equal(closed,mode==='fast'?1:0);
  console.log('PASS last window',mode);
 }
 const {createDownloadsController}=require('../electron/downloads-controller.js');
 for(const mode of ['success','throw','reject']){
  let saves=0,interrupts=0;
  const ctrl=createDownloadsController({getStore:()=>({}),persist:()=>saves++});
  const item={fast:true,interrupt(){interrupts++;if(mode==='throw')throw Error('fixture');if(mode==='reject')return Promise.reject(Error('fixture'))}};
  ctrl.activeDownloads.set(1,{record:{},item});ctrl.activeDownloads.set(2,{record:{},item:{fast:true,interrupt:async()=>{interrupts++}}});
  assert.equal(await ctrl.stopFastDownloads(),mode==='success');
  assert.equal(saves,1);assert.equal(interrupts,2);
  console.log('PASS controller',mode);
 }
})().catch(e=>{console.error(e);process.exitCode=1});
