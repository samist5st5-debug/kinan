'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {readFileSync}=require('node:fs');
const ipcMain=new EventEmitter(),wc=new EventEmitter(),timers=new Set();
let id,nativeCalls=0,fail='',nativeFailure=false;
const dialog={showMessageBox(){
  nativeCalls++;
  if(nativeFailure)throw Error('closed');
  return Promise.resolve({response:0,checkboxChecked:false});
}};
const win={isDestroyed:()=>false,isMinimized:()=>false};
Object.assign(wc,{mainFrame:{},isDestroyed:()=>false,isLoading:()=>false,send(channel,data){
  if(fail===channel)throw Error('lost');
  if(channel==='kinan:dialog')id=data.id;
}});
const fixture={exports:{}};
require('node:vm').runInNewContext(readFileSync(require.resolve('../electron/kinan-dialog.js'),'utf8'),{
  module:fixture,process:{env:{}},require(name){
   if(name==='./channel-policy.js')return require('../electron/channel-policy.js');
   assert.equal(name,'electron');return {ipcMain,dialog};
  },
  setTimeout(fn,ms){assert([1500,10000].includes(ms));timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn)
});
const api=fixture.exports;
api.setWindowResolver(()=>({win,ui:{webContents:wc}}));
const open=fields=>api.showMessageBox(win,{buttons:['Yes','Cancel'],fields});
const ack=(sender=wc,senderFrame=sender.mainFrame)=>ipcMain.emit('kinan:dialog-ack',{sender,senderFrame},id);
const answer=(senderFrame=wc.mainFrame,response=0)=>ipcMain.emit('kinan:dialog-answer',{sender:wc,senderFrame},id,response,false);
async function timeout(){
  assert.equal(timers.size,1);
  const [fn]=timers;
  timers.delete(fn);
  await fn();
}
(async()=>{
  let result=open();await Promise.resolve();
  ack({mainFrame:{}});ack(wc,{});ack(wc,null);
  assert.equal(timers.size,1,'only the owning top frame can acknowledge');
  answer({},1);answer(null,1);
  assert.equal(timers.size,1,'a child or missing frame cannot settle the dialog');
  ack();ack();assert.equal(timers.size,0);
  answer();answer();assert.equal((await result).response,0);
  result=open();await Promise.resolve();await timeout();
  ack({});ack();ack();answer();assert.equal((await result).response,0);
  result=open();await Promise.resolve();wc.emit('destroyed');answer();
  assert.equal((await result).response,1);
  result=open([{name:'secret'}]);await Promise.resolve();await timeout();
  assert.equal((await result).response,1);assert.equal(nativeCalls,1);
  fail='kinan:dialog';assert.equal((await open()).response,1);
  fail='kinan:dialog-cancel';result=open();await Promise.resolve();await timeout();
  assert.equal((await result).response,1);assert.equal(nativeCalls,1);
  fail='';nativeFailure=true;result=open();await Promise.resolve();await timeout();
  assert.equal((await result).response,1);assert.equal(nativeCalls,2);
  assert.equal(timers.size,0);assert.equal(wc.eventNames().length,0);
  assert.deepEqual({...api.dialogStats()},{acknowledged:1,timedOut:4,lateAck:1,windowGone:1,sendFailed:1});
  nativeFailure=false;
  wc.isLoading=()=>true;
  result=open();win.isDestroyed=()=>true;wc.emit('destroyed');
  assert.equal((await result).response,1,'closing during initial load cancels the request');
  assert.equal(nativeCalls,2,'no detached native prompt after the owner closes');
  assert.equal(timers.size,0);assert.equal(wc.eventNames().length,0);
  console.log('PASS dialog acknowledgement, timeout, late reply, window loss and fallback failures');
})().catch(error=>{console.error(error);process.exitCode=1});
