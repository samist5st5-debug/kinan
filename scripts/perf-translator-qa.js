'use strict';
// Performance: the on-device translator (bergamot, ~330 MB per worker on Linux, more on Windows) is started lazily,
// runs ONE worker by default, unloads after 60 idle seconds, and unloads at once when the machine is short of memory
// or goes to sleep. Runs with Node only (fake worker, fake component).
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const assert=require('node:assert/strict');const {EventEmitter}=require('node:events');
const LT=require('../electron/translation/local-translate.js');
const src=fs.readFileSync(path.join(__dirname,'..','electron','translation','local-translate.js'),'utf8');
const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
assert.ok(/const IDLE_MS=60\*1000;/.test(src),'idle unload is 60 s (was 90 s, and 5 min before that)');
assert.equal(LT.DEFAULT_LANES,1,'one engine worker by default, whatever the machine (two held ~640 MB)');
assert.ok(!/availableParallelism\(\)>=4/.test(src),'the core/RAM rule that gave most PCs two workers is gone');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-perf-tr-'));
fs.mkdirSync(path.join(dir,'engine'));fs.writeFileSync(path.join(dir,'engine','translator-worker.js'),'// '+LT.PATCH_MARK);
fs.mkdirSync(path.join(dir,'models','en-ar'),{recursive:true});
const files={};
for(const part of ['model','lex','vocab']){const name=part+'.gz',data=zlib.gzipSync(Buffer.from(part));fs.writeFileSync(path.join(dir,'models','en-ar',name),data);files[part]={file:name,sha256:crypto.createHash('sha256').update(data).digest('hex')}}
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({pairs:{'en-ar':{from:'en',to:'ar',files}}}));
let made=0,alive=0,failInit=false;
class FakeWorker extends EventEmitter{
 constructor(){super();made++;alive++}
 postMessage({id,name,args}){
  if(name==='initialize'&&failInit){failInit=false;setImmediate(()=>this.emit('message',{id,error:{message:'initialization failed'}}));return}
  let result=true;if(name==='translate')result=args[0].texts.map(t=>({target:{text:'ع:'+t.text}}));setImmediate(()=>this.emit('message',{id,result}))}
 terminate(){alive--;this.emit('exit')}
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 // lazy: creating the translator and asking available() starts nothing
 let free=8e9;
 const tr=createT();function createT(){return LT.createLocalTranslator({root:dir,WorkerClass:FakeWorker,idleMs:5000,freeMemory:()=>free,totalMemory:()=>16e9,pressureCheckMs:20})}
 assert.equal(tr.lanes,1,'default pool has one lane');
 assert.equal(tr.available('en','ar'),true);assert.equal(made,0,'nothing starts before the first translation');
 await Promise.all([tr.translate(['a'],'en','ar'),tr.translate(['b'],'en','ar')]);
 assert.equal(made,1,'two jobs at once still share the one worker');assert.equal(alive,1);
 assert.equal(tr.running(),true);
 // memory pressure: free memory drops below the floor -> the idle engine unloads well before the idle timer
 free=300e6;await wait(80);
 assert.equal(alive,0,'low free memory unloads the idle engine at once');assert.equal(tr.running(),false);
 // it starts again on demand, and a busy engine is not cut mid-job
 free=8e9;assert.deepEqual(await tr.translate(['c'],'en','ar'),['ع:c']);assert.equal(alive,1);
 const long='x'.repeat(3999)+'🙂'+' نص طويل '.repeat(2700)+'END';
 const chunks=[];
 const answer=await tr.translate(['first',long,'last'],'en','ar',(start,values)=>chunks.push([start,...values]));
 assert.equal(answer[1].replaceAll('ع:',''),long);
 assert.equal(answer[1].isWellFormed(),true);
 assert.deepEqual(chunks.map(row=>row[0]),[0,1,2]);
 // trim(): sleep, lock, or an explicit release from main
 assert.equal(tr.trim(),true);await wait(10);assert.equal(alive,0,'trim() unloads an idle engine');
 assert.equal(tr.trim(),false,'trim() with nothing loaded is a no-op');
 // no pressure poller survives the engine (no timers while nothing is loaded)
 assert.equal(tr.pressureTimerActive(),false,'the memory check only runs while a worker is loaded');
 // A failed initialization leaves no half-started worker or pending poller.
 failInit=true;
 await assert.rejects(tr.translate(['d'],'en','ar'),/initialization failed/);
 assert.equal(alive,0);assert.equal(tr.running(),false);assert.equal(tr.pressureTimerActive(),false);
 assert.deepEqual(await tr.translate(['d'],'en','ar'),['ع:d']);
 // pressure threshold: max(768 MB, 8% of RAM)
 assert.equal(LT.lowMemory(700e6,16e9),true);assert.equal(LT.lowMemory(1.2e9,16e9),true,'8% of 16 GB is 1.28 GB');
 assert.equal(LT.lowMemory(2e9,16e9),false);assert.equal(LT.lowMemory(900e6,4e9),false,'small machine: 768 MB floor');
 // main.js unloads on sleep / lock and on Chromium's own low-memory signal from renderers
 assert.ok(/powerMonitor\.on\('suspend',\(\)=>localTranslator\.trim\(\)\)/.test(main),'main unloads the engine on suspend');
 assert.ok(/powerMonitor\.on\('lock-screen',\(\)=>localTranslator\.trim\(\)\)/.test(main),'main unloads the engine on lock');
 tr.stop();fs.rmSync(dir,{recursive:true,force:true});
 console.log('PASS perf translator: lazy start, one worker by default, 60 s idle unload, unload on low memory / suspend / lock, no idle timers');
})().catch(e=>{console.error(e);process.exit(1)});
