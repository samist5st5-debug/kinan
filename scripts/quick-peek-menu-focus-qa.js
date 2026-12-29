'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const v4=process.argv.includes('--v4'),base=v4?process.env.KINAN_PEEK_V4_SOURCE:path.join(__dirname,'../electron');assert(base,'set KINAN_PEEK_V4_SOURCE for previous-source comparison');const read=f=>fs.readFileSync(path.join(base,f),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));let fail=0;
async function check(name,fn){try{await fn();console.log('PASS '+name)}catch(e){fail++;console.error('FAIL '+name+': '+e.message)}}
function section(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)}
function overlay(){
 let todo=[],originFocus=0,peekFocus=0,shellFocus=0;
 const origin={isDestroyed:()=>false,focus:()=>originFocus++},wc={isDestroyed:()=>false,focus:()=>peekFocus++},view={},peek={wc,view,menuRevision:2};
 const shell={isDestroyed:()=>false,focus:()=>shellFocus++,executeJavaScript:()=>new Promise(r=>todo.push(r))};
 const p={overlayOpen:true,overlayPassive:false,overlayFocusGeneration:0,activeId:1,peekOrigin:1,peekIndex:0,peeks:[peek],tabs:[{id:1,wc:origin}],themedMenuEpoch:null,themedMenu:null,peekLifecycleFocus:{peek,revision:2,epoch:null},win:{webContents:shell,isDestroyed:()=>false,contentView:{children:[view]}}};
 const h={};vm.runInNewContext(section(read('window-tabs-ipc.js'),"handle('ui-overlay'","// A click on the page"),{handle:(n,f)=>h[n]=f,resizeView(){},liveContents:t=>t?.wc});
 return{p,todo,open:x=>h['ui-overlay'](p,x),stats:()=>({originFocus,peekFocus,shellFocus})}
}
function native({delayed=false}={}){
 let focus=0,pop=0,done,release;
 const owner={isDestroyed:()=>false,focus:()=>focus++},peek={wc:owner},shell={isDestroyed:()=>false,isFocused:()=>false,executeJavaScript:code=>code.includes('.add(')&&delayed?new Promise(r=>release=r):Promise.resolve(true)};
 const p={activeId:1,overlayOpen:false,overlayPassive:false,overlayFocusGeneration:1,tabs:[],win:{webContents:shell,isDestroyed:()=>false}};
 const c=vm.createContext({getQuickPeek:()=>({ownerOf:who=>who===owner?{p,peek}:null}),liveContents:()=>null,Menu:{buildFromTemplate:()=>({popup:opts=>{pop++;done=opts.callback}})}});
 vm.runInContext(section(read('context-menus.js'),'async function popupNativeMenu','// UI audit B3')+';this.open=popupNativeMenu;',c);
 return{p,open:()=>c.open(p,[{}],null,owner,()=>true),release:()=>release(),done:()=>done(),stats:()=>({focus,pop})}
}
(async()=>{
 await check('ordinary owned lifecycle close still focuses current preview',async()=>{const f=overlay();f.open(false);f.todo[0](false);await tick();assert.equal(f.stats().peekFocus,1);assert.equal(f.stats().originFocus,0)});
 await check('A close/nav then unrelated B modal opens: B closes with ordinary focus, not stale preview',async()=>{const f=overlay();f.open(false);f.open(true);f.open(false);f.todo[0](false);f.todo[1](false);await tick();assert.equal(f.stats().originFocus,1);assert.equal(f.stats().peekFocus,0)});
 await check('B shell input preserves keyboard instead of either page',async()=>{const f=overlay();f.open(false);f.open(true);f.open(false);f.todo[0](false);f.todo[1](true);await tick();assert.equal(f.stats().originFocus,0);assert.equal(f.stats().peekFocus,0)});
 await check('native preview fallback naturally closes and restores owner',async()=>{const f=native();await f.open();assert.equal(f.stats().pop,1);f.done();assert.equal(f.stats().focus,1)});
 await check('native fallback completion cannot focus preview after unrelated modal opens',async()=>{const f=native();await f.open();f.p.overlayFocusGeneration++;f.p.overlayOpen=true;f.done();assert.equal(f.stats().focus,0)});
 await check('fallback waiting before popup cannot open over newly active unrelated modal',async()=>{const f=native({delayed:true}),pending=f.open();await tick();f.p.overlayFocusGeneration++;f.p.overlayOpen=true;f.release();await pending;assert.equal(f.stats().pop,0)});
 if(fail)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
