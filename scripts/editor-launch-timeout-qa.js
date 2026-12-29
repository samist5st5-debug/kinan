'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const main=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const code=main.slice(main.indexOf('const SHELL_LOAD_MS='),main.indexOf('function handleSecondInstance'));
const timers=new Map();
let sequence=0;
const setTimeout=(fn,delay)=>{timers.set(++sequence,{fn,delay});return sequence};
const clearTimeout=id=>timers.delete(id);
function advance(delay){
 const next=[...timers].find(([,job])=>job.delay===delay);
 if(next){timers.delete(next[0]);next[1].fn()}
 return !!next;
}
const pageGate=fs.readFileSync(path.join(__dirname,'../electron/page-gate.js'),'utf8');
const fallbacks=[];
const ctx=vm.createContext({module:{},setTimeout,clearTimeout,newTab:(_p,url)=>fallbacks.push(url),
 EDITOR_FILES:{readPicture:async()=>({ok:true,name:'fixture'})}});
vm.runInContext(pageGate,ctx);
const api=vm.runInContext(code+'\n;({shellReady,pdfEditorOn,openInEditors})',ctx);
const make=overrides=>{
 const wc=Object.assign(new EventEmitter(),{isLoading:()=>true,isDestroyed:()=>false},overrides);
 return {wc,p:{win:{webContents:wc,isDestroyed:()=>false}}};
};
(async()=>{
 let {wc,p}=make();
 const load=api.shellReady(p);
 wc.emit('did-fail-load',{},-3,'cancelled','',false); // failed subframe is not shell failure
 wc.emit('did-finish-load');
 assert(advance(400));
 assert.equal(await load,true);
 assert.equal(wc.eventNames().length,0);
 assert.equal(timers.size,0);

 ({wc,p}=make());
 const fail=api.shellReady(p);
 wc.emit('did-fail-load',{},-2,'failed','',true);
 assert.equal(await fail,false);
 assert.equal(wc.eventNames().length,0);
 assert.equal(timers.size,0);

 ({wc,p}=make());
 const crash=api.shellReady(p);
 wc.emit('did-finish-load');wc.emit('render-process-gone');
 assert.equal(await crash,false);
 assert.equal(timers.size,0);

 ({wc,p}=make());
 const missing=api.shellReady(p);
 assert(advance(10000));
 assert.equal(await missing,false);
 assert.equal(wc.eventNames().length,0);

 ({wc,p}=make({isLoading:()=>false,executeJavaScript:async()=>true}));
 assert.equal(await api.pdfEditorOn(p),true);
 wc.executeJavaScript=async()=>false;
 assert.equal(await api.pdfEditorOn(p),false);
 wc.executeJavaScript=async()=>{throw Error('shell gone')};
 assert.equal(await api.pdfEditorOn(p),false);
 wc.executeJavaScript=()=>new Promise(()=>{});
 const probe=api.openInEditors(p,[{kind:'pdf',url:'file:///example.pdf'}]);
 for(let i=0;i<5;i++)await Promise.resolve();
 assert(advance(2000));
 await probe;
 assert.deepEqual(fallbacks,['file:///example.pdf']);
 assert.equal(timers.size,0);
 console.log('PASS editor launches: shell failure and timeouts settle; PDF preference failures fall back to the browser.');
})().catch(error=>{console.error(error);process.exitCode=1});
