'use strict';
const assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const SNAP=require('../electron/tab-snapshots.js'),{trackBacking}=require('../electron/window-backing.js');
const tick=()=>new Promise(r=>setImmediate(r));
function pendingContents(){
 const callbacks=[];let calls=0;
 const wc={isDestroyed:()=>false,capturePage(){calls++;return new Promise(resolve=>callbacks.push(resolve))}};
 return {wc,callbacks,get calls(){return calls},finishAll(value){for(const resolve of callbacks.splice(0))resolve(value)}};
}
const jpeg={isEmpty:()=>false,resize:()=>({toJPEG:()=>Buffer.from('fresh')})};
function solid(){const image={isEmpty:()=>false,getSize:()=>({width:64,height:40}),crop:()=>image,
 resize:({width,height})=>({toBitmap:()=>{const b=Buffer.alloc(width*height*4);for(let i=0;i<b.length;i+=4){b[i]=48;b[i+1]=32;b[i+2]=16;b[i+3]=255}return b}})};return image}
(async()=>{
 const a=pendingContents(),t={view:{webContents:a.wc}},p={tabSnapshotsOn:true,tabs:[t]};
 const jobs=Array.from({length:12},()=>SNAP.take(p,t));
 await Promise.all(jobs);assert.equal(a.calls,2,'no more than two native tab captures may remain unresolved after UI timeout');
 assert.equal(SNAP.get(p,t),null);a.finishAll(jpeg);await tick();assert.equal(SNAP.get(p,t),null,'a timed-out native result cannot publish');
 a.wc.capturePage=async()=>jpeg;assert(await SNAP.take(p,t),'fresh snapshot works once native captures settle');
 const b=pendingContents(),w=new EventEmitter(),paints=[];
 Object.assign(w,{isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,getContentSize:()=>[64,40],contentView:{children:[{webContents:b.wc,getBounds:()=>({x:0,y:0,width:64,height:40})}]}});
 const track=trackBacking(w,{paint:c=>paints.push(c),fallback:()=>'#ffffff'});
 for(let i=0;i<6;i++)await track.measure();
 assert.equal(b.calls,2,'timed-out backing captures must not accumulate');
 b.finishAll(solid());await tick();assert.deepEqual(paints,[],'late native results cannot repaint the window');
 b.wc.capturePage=async()=>solid();assert.equal(await track.measure(),'#102030');assert.deepEqual(paints,['#102030']);w.emit('closed');
 console.log('PASS capture backpressure: native requests bounded, stale results denied, new captures recover');
})().catch(e=>{console.error(e);process.exitCode=1});
