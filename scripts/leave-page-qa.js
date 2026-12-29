'use strict';
// Exercise the actual beforeunload handlers with a toy WebContents, without starting Electron.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const source=fs.readFileSync(require.resolve('../electron/tabs-controller.js'),'utf8');
const start=source.indexOf('let leaveDocument='),end=source.indexOf("on('context-menu'",start);
assert(start>=0&&end>start);
function fixture(){
 const wc=new EventEmitter(),p={win:{isDestroyed:()=>false}},t={};
 let now=10000,reply,loads=0,asked=0,sync=0,failed=false;
 const dialog={
  showMessageBox(){asked++;return new Promise(resolve=>{reply=resolve})},
  showMessageBoxSync(){sync++;return 0}
 };
 Object.assign(wc,{isDestroyed:()=>false,getURL:()=>'https://draft.invalid',navigationHistory:{},
  loadURL(){loads++;return failed?Promise.reject(Error('cancelled')):Promise.resolve()}});
 vm.runInNewContext(source.slice(start,end),{wc,t,p,dialog,on:wc.on.bind(wc),ownsPage:()=>true,nativeText:key=>key,Date:{now:()=>now}});
 return {
  link(){t.navIntent={url:'https://next.invalid',at:++now}},
  navigate(){now++;wc.emit('did-navigate')},
  leave(){let allowed=false;wc.emit('will-prevent-unload',{preventDefault(){allowed=true}});return allowed},
  async reply(response,fail=false){failed=fail;reply({response});await new Promise(resolve=>setImmediate(resolve))},
  counts:()=>({loads,asked,sync})
 };
}
async function check(){
 let f=fixture();f.link();assert(!f.leave());assert(!f.leave());await f.reply(0);
 assert.deepEqual(f.counts(),{loads:0,asked:1,sync:0});
 f=fixture();f.link();assert(!f.leave());await f.reply(1);assert(f.leave());
 assert.equal(f.counts().loads,1);assert(!f.leave());
 f=fixture();f.link();assert(!f.leave());f.navigate();await f.reply(1);
 assert.equal(f.counts().loads,0,'an old answer cannot navigate a replacement document');
 f=fixture();f.link();assert(!f.leave());await f.reply(1);f.navigate();
 assert(!f.leave(),'a new document never inherits approval');
 assert.equal(f.counts().sync,1);
 f=fixture();f.link();assert(!f.leave());await f.reply(1,true);
 assert(!f.leave(),'a failed replay must not approve the next attempt');
 f=fixture();f.link();assert(!f.leave());await f.reply(1);f.link();
 assert(!f.leave(),'a different click needs its own confirmation');
 console.log('PASS leave page: stay, single replay, replacement document, replay failure and changed intent');
}
check().catch(error=>{console.error(error);process.exitCode=1});
