'use strict';
const assert=require('node:assert/strict'),{createPageActions}=require('../electron/page-actions.js');
const url='https://synthetic.example/private-page-proof';
const cases=[
 ['Stopped-page notice could not be shown:',(a,p,t,w)=>a.showRendererFailure(p,t,w,'crashed')],
 ['Offline error page could not be shown:',(a,p,t,w)=>a.showNetworkFailure(p,t,w,-105,'ERR_NAME_NOT_RESOLVED',url)],
 ['Status page could not be shown:',(a,p,t,w)=>a.showHttpStatusPage(p,t,w,404,url)]
];
(async()=>{
 const results=[],warn=console.warn,warnings=[];
 try{
  console.warn=(...args)=>warnings.push(args);
  for(const [label,show] of cases)for(const code of ['ERR_FILE_NOT_FOUND','ERR_ABORTED']){
   warnings.length=0;let loaded='',notified=0;
   const wc={isDestroyed:()=>false,isLoading:()=>false,executeJavaScript:async()=>true,once(){},
    loadURL(address){loaded=address;return Promise.reject(Object.assign(new Error(code+" loading '"+address+"'"),{code}))}};
   const t={url,view:{webContents:wc},loading:true},p={win:{isDestroyed:()=>false},tabs:[t]};
   const a=createPageActions({getStore:()=>({language:'en'}),nativeText:x=>x,notify:()=>{notified++},safeWebURL:x=>x===url});
   await show(a,p,t,wc);await Promise.resolve();
   assert(loaded.startsWith('data:text/html;'));
   assert(decodeURIComponent(loaded).includes('private-page-proof'),'synthetic private path reaches generated markup');
   assert.equal(t.url,url);assert.equal(t.showingError,true);assert.equal(t.loading,false);assert.equal(notified,1);
   const expected=code==='ERR_ABORTED'?[]:[[label,code]];
   results.push({label,code,pass:JSON.stringify(warnings)===JSON.stringify(expected)});
  }
 }finally{console.warn=warn}
 assert.deepEqual(results.filter(row=>!row.pass),[],'only a stable code is logged; cancelled loads remain quiet');
 // A fresh navigation retries in the same native page; a rejected error-page load
 // must not accumulate one-shot history cleanup listeners until some later commit.
 const {EventEmitter}=require('node:events');
 const tick=()=>new Promise(r=>setImmediate(r));
 function fixture(){
  const wc=new EventEmitter(),entries=['https://previous.example/',url],removed=[];
  let commits=0;wc.on('did-navigate',()=>commits++);
  Object.assign(wc,{isDestroyed:()=>false,isLoading:()=>false,executeJavaScript:async()=>true,
   navigationHistory:{getActiveIndex:()=>entries.length-1,getEntryAtIndex:i=>({url:entries[i]}),removeEntryAtIndex:i=>{removed.push(entries[i]);entries.splice(i,1);return true}}});
  const t={url,view:{webContents:wc},loading:true},p={win:{isDestroyed:()=>false},tabs:[t]};
  const actions=createPageActions({getStore:()=>({language:'en'}),nativeText:x=>x,notify(){},safeWebURL:x=>x===url});
  return{wc,t,p,actions,entries,removed,get commits(){return commits}};
 }
 const run=async(mode,f)=>mode==='network'?f.actions.showNetworkFailure(f.p,f.t,f.wc,-105,'ERR_NAME_NOT_RESOLVED',url):f.actions.showHttpStatusPage(f.p,f.t,f.wc,404,url);
 const previousWarn=console.warn;
 try{console.warn=()=>{};for(const mode of ['network','http']){
  const f=fixture(),counts=[];
  for(let i=0;i<12;i++){f.t.showingError=false;f.t.loading=true;f.wc.loadURL=()=>Promise.reject(Object.assign(Error('synthetic replacement rejected'),{code:i%2?'ERR_ABORTED':'ERR_FILE_NOT_FOUND'}));
   await run(mode,f);await tick();counts.push(f.wc.listenerCount('did-navigate'));}
  assert.deepEqual(counts,Array(12).fill(1),mode+' retained a listener on failed retry');
  f.t.showingError=false;f.t.loading=true;f.wc.loadURL=()=>{throw Error('synthetic synchronous rejection')};
  try{await run(mode,f)}catch{}await tick();assert.equal(f.wc.listenerCount('did-navigate'),1,'synchronous rejection cleanup');
  f.t.showingError=false;f.t.loading=true;f.wc.loadURL=address=>{f.entries.push(address);return Promise.resolve()};
  await run(mode,f);await tick();assert.equal(f.wc.listenerCount('did-navigate'),2,'successful load keeps once listener until real commit');
  f.wc.emit('did-navigate',{},f.entries.at(-1));assert.deepEqual(f.removed,[url]);assert.equal(f.wc.listenerCount('did-navigate'),1,'only cleanup listener retired');assert.equal(f.commits,1,'unrelated listener preserved');
  const gone=fixture();let touched=0;gone.wc.loadURL=()=>{touched++;return Promise.resolve()};
  gone.p.tabs=[];await run(mode,gone);assert.equal(gone.wc.listenerCount('did-navigate'),1);
  gone.p.tabs=[gone.t];gone.wc.isDestroyed=()=>true;await run(mode,gone);assert.equal(gone.wc.listenerCount('did-navigate'),1);
  assert.equal(touched,0,'stale or destroyed WebContents never installs or loads a failure page');
  console.log('PASS '+mode+' failure-page retry listeners: 12 rejected replacements, sync rejection, successful late commit; baseline1 retained, stale/destroyed refused');
 }}finally{console.warn=previousWarn}
 console.log('PASS failure-page warnings: three useful errors and three silent cancellations; page state unchanged.');
})().catch(e=>{console.error(e);process.exitCode=1});
