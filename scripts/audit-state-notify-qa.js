'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{EventEmitter}=require('node:events');
const {windowStateKey,MAX_EXACT_CODE_UNITS}=require('../electron/window-state-key.js');
const source=fs.readFileSync(path.join(__dirname,'../electron/main.js'),'utf8');
const start=source.indexOf('function notify(p)'),end=source.indexOf('const {resizeView,',start);
assert(start>=0&&end>start);
const large='عليم'.repeat((MAX_EXACT_CODE_UNITS>>2)+4);
assert.equal(windowStateKey({name:'كنان'}),JSON.stringify({name:'كنان'}));
const first=windowStateKey({icon:large,label:'A'});
assert.match(first,/^#\d+:[-\w]{43}$/);
assert.equal(windowStateKey({icon:large,label:'A'}),first);
assert.notEqual(windowStateKey({icon:large,label:'B'}),first,'changing equal-length content must invalidate a large payload');
const listeners=[],queue=[],sends=[];
function shell(){
 const wc=new EventEmitter();wc.isDestroyed=()=>false;wc.loading=false;wc.isLoading=()=>wc.loading;
 wc.send=(channel,object)=>sends.push([wc,channel,object]);listeners.push(wc);return wc;
}
const win={isDestroyed:()=>false,webContents:shell()},p={win,tabs:[],groups:[]};
let keys=0,label='A';
const original=win.webContents;
const ctx={SITES:{arrange:x=>x},arrangeGroups(){},scheduleSessionSave(){},state:()=>({icon:large,label}),
 windowStateKey:snapshot=>{keys++;return windowStateKey(snapshot)},setImmediate:fn=>queue.push(fn)};
vm.runInNewContext(source.slice(start,end),ctx);
const tick=()=>{assert.equal(queue.length,1);queue.shift()()};
function notify(){ctx.notify(p);tick()}
original.loading=true;notify();notify();
assert.equal(sends.length,2);assert.equal(keys,0,'do not serialize during loading just to discard the key');
original.loading=false;notify();notify();
assert.equal(sends.length,3,'send once ready and suppress unchanged');
assert.equal(sends[2][1],'kinan:state');
assert.equal(p.lastStateKey,first);
label='B';ctx.notify(p);ctx.notify(p);tick();
assert.equal(sends.length,4);assert.equal(sends.at(-1)[2].label,'B');
original.emit('did-start-loading');notify();notify();
assert.equal(sends.length,5,'reload invalidates the key even with no data change');
win.webContents=shell();notify();notify();original.emit('did-start-loading');notify();
assert.equal(sends.length,6,'old shell events must not invalidate a newer shell');
assert.equal(sends.at(-1)[0],win.webContents);
assert.deepEqual(listeners.map(wc=>wc.listenerCount('did-start-loading')),[1,1]);
console.log('PASS bounded renderer state keys: small exact, large compact, same-length change, in-flight load, reload, replacement, one snapshot per burst');
