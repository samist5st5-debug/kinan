'use strict';
// Local fixtures only. No proxy, real executable, port or account.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {createBrowserTunnel}=require('../electron/vpn/browser-tunnel.js');
const sample={privateKey:'a'.repeat(43)+'=',peerPublicKey:'b'.repeat(43)+'=',addresses:['192.0.2.1/32'],endpoint:'example.invalid:1234'};
async function checkProbe(){
 const {windowsOwns}=require('../electron/vpn/browser-tunnel.js');
 const pid=process.pid;
 const owned=(_exe,_args,opts,done)=>{
  assert.equal(opts.shell,false);
  assert.equal(opts.timeout,5000);
  done(null,'5 '+pid+'\r\n');
 };
 assert.equal(await windowsOwns(pid,4000,4001,owned),true);
 const unavailable=(_exe,_args,_opts,done)=>done(new Error('lookup unavailable'));
 assert.equal(await windowsOwns(pid,4000,4001,unavailable),false);
}
async function check(){
 await checkProbe();
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-process-'));
 const fixture=path.join(dir,'fixture');
 fs.writeFileSync(fixture,'unchanged');
 let own,kills=0,exits=0;
 function make(options={}){
  return createBrowserTunnel({executable:fixture,allocatePort:async()=>4000,
   spawnImpl:(_exe,args,opts)=>{
    assert.deepEqual(args,['-s','--config-stdin']);
    assert.deepEqual(opts,{windowsHide:true,stdio:['pipe','ignore','pipe'],shell:false});
    own=new EventEmitter();
    own.stdin=new (require('node:stream').Writable)({write(chunk,_encoding,cb){
     const n=chunk.readUInt32BE(0);assert.equal(n,chunk.length-4);
     assert(chunk.subarray(4).toString('utf8').includes('PrivateKey = '+sample.privateKey));
     assert.deepEqual(fs.readdirSync(dir),['fixture'],'no config file during launch');cb();
    }});
    own.kill=()=>{kills++;queueMicrotask(()=>own.emit('exit',0));return true};
    return own;
   },onExit:()=>{exits++},awaitPort:async()=>{},...options});
 }
 try{
  let engine=make({awaitPort:async()=>{own.emit('exit',1)}});
  await assert.rejects(engine.start(sample),/tunnel-exited/);
  assert.equal(engine.credentials(),null);
  assert.equal(engine.running(),false);
  assert.equal(exits,1);
  engine=make({awaitPort:async()=>{throw Error('timeout')}});
  await assert.rejects(engine.start(sample),/timeout/);
  assert.equal(kills,1);
  assert.equal(exits,1);
  engine=make();
  await engine.start(sample);
  await Promise.all([engine.stop(),engine.stop()]);
  await engine.stop();
  assert.equal(kills,2);
  let release;
  engine=make({allocatePort:()=>new Promise(resolve=>{release=resolve})});
  const pending=engine.start(sample);
  await assert.rejects(engine.start(sample),/tunnel-running/);
  const stopped=engine.stop();
  release(4000);
  await assert.rejects(pending,/tunnel-exited/);
  await stopped;
  assert.equal(engine.running(),false);
  engine=make({awaitPort:async()=>{own.emit('error',Error('spawn failed'))}});
  await assert.rejects(engine.start(sample),/tunnel-exited/);
  assert.equal(engine.running(),false);
  engine=make({stopTimeoutMs:15});
  await engine.start(sample);
  own.kill=()=>true;
  await assert.rejects(engine.stop(),/tunnel-stop-unverified/);
  assert.equal(engine.running(),true);
  await assert.rejects(engine.start(sample),/tunnel-running/);
  own.kill=()=>{own.emit('exit',0);return true};
  await engine.stop();
  assert.equal(engine.running(),false);
  // An exited child cannot become ready, even if the readiness probe never settles.
  for(const cancel of [false,true]){
   let started,timer;
   const probing=new Promise(resolve=>{started=resolve});
   engine=make({awaitPort:()=>{started();return new Promise(()=>{})}});
   const launching=assert.rejects(engine.start(sample),/tunnel-exited/);
   await probing;
   const shutdown=cancel?engine.stop():own.emit('exit',1);
   try{
    await Promise.race([Promise.all([launching,shutdown]),new Promise((_,reject)=>{
     timer=setTimeout(()=>reject(Error('startup still waiting after child exit')),500);
    })]);
   }finally{clearTimeout(timer)}
   assert.equal(engine.running(),false);
   assert.equal(engine.credentials(),null);
   assert.deepEqual(fs.readdirSync(dir),['fixture']);
  }
  // Broken pipe must prevent readiness; no plaintext config file even if a
  // child refuses the frame. A stalled write shares the readiness deadline.
  for(const broken of [true,false]){
   let probed=false;
   engine=make({readyTimeoutMs:30,awaitPort:async()=>{probed=true},spawnImpl:()=>{
    own=new EventEmitter();own.kill=()=>{queueMicrotask(()=>own.emit('exit',1));return true};
    own.stdin=new EventEmitter();own.stdin.end=()=>{if(broken)queueMicrotask(()=>own.stdin.emit('error',Error('EPIPE')))};
    return own;
   }});
   await assert.rejects(engine.start(sample),broken?/tunnel-config-pipe/:/tunnel-timeout/);
   assert.equal(probed,false);assert.equal(engine.running(),false);
   assert.deepEqual(fs.readdirSync(dir),['fixture']);
  }
  let sending;
  const writing=new Promise(resolve=>{sending=resolve});
  engine=make({spawnImpl:()=>{
   own=new EventEmitter();own.kill=()=>{queueMicrotask(()=>own.emit('exit',1));return true};
   own.stdin=new EventEmitter();own.stdin.end=()=>sending();return own;
  }});
  const interrupted=assert.rejects(engine.start(sample),/tunnel-exited/);
  await writing;await engine.stop();await interrupted;
  assert.deepEqual(fs.readdirSync(dir),['fixture']);
  engine=make({spawnImpl:()=>{throw Error('spawn failed')}});
  await assert.rejects(engine.start(sample),/spawn failed/);
  assert.deepEqual(fs.readdirSync(dir),['fixture']);
  assert.equal(fs.readFileSync(fixture,'utf8'),'unchanged');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 console.log('PASS tunnel process ownership, failed startup, concurrent stop and memory-only config, broken/cancelled/stalled pipe and no temporary file');
}
check().catch(error=>{console.error(error);process.exitCode=1});
