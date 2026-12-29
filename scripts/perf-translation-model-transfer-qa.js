'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {Worker}=require('node:worker_threads'),LT=require('../electron/translation/local-translate.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tr-transfer-'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
let verified=0;const expected=[];const parts={};
fs.mkdirSync(path.join(root,'engine'));fs.mkdirSync(path.join(root,'models','en-ar'),{recursive:true});
for(const [i,p] of ['model','lex','vocab'].entries()){const raw=Buffer.alloc(1024*1024+i*17,0x41+i),data=zlib.gzipSync(raw),file=p+'.gz';expected.push(sha(raw));fs.writeFileSync(path.join(root,'models','en-ar',file),data);parts[p]={file,sha256:sha(data)}}
fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify({pairs:{'en-ar':{from:'en',to:'ar',files:parts}}}));
fs.writeFileSync(path.join(root,'engine','translator-worker.js'),"// "+LT.PATCH_MARK+"\nconst {parentPort}=require('node:worker_threads'),c=require('node:crypto');const sha=b=>c.createHash('sha256').update(Buffer.from(b)).digest('hex');let expected="+JSON.stringify(expected)+";parentPort.on('message',({id,name,args})=>{try{let result=true;if(name==='loadTranslationModel'){const x=args[1],got=[x.model,x.shortlist,...x.vocabs].map(sha);if(JSON.stringify(got)!==JSON.stringify(expected))throw Error('received wrong model bytes')}if(name==='translate')result=args[0].texts.map(t=>({target:{text:'ok:'+t.text}}));parentPort.postMessage({id,result})}catch(e){parentPort.postMessage({id,error:{message:e.message}})}});");
class CheckedWorker extends Worker{
 postMessage(msg,transfer){
  if(msg.name!=='loadTranslationModel')return super.postMessage(msg,transfer);
  const owned=[msg.args[1].model,msg.args[1].shortlist,...msg.args[1].vocabs];
  assert(Array.isArray(transfer)&&transfer.length===owned.length&&transfer.every((x,i)=>x===owned[i]),'model parts must be transferred by ownership');
  assert(owned.every((x,i)=>sha(Buffer.from(x))===expected[i]));
  super.postMessage(msg,transfer);
  assert(owned.every(x=>x.byteLength===0),'all sender model buffers detach after transfer');verified++;
 }
}
(async()=>{const tr=LT.createLocalTranslator({root,WorkerClass:CheckedWorker,freeMemory:()=>8e9,lanes:1});
 try{assert.deepEqual(await tr.translate(['one','two'],'en','ar'),['ok:one','ok:two']);assert.equal(verified,1);
 assert.deepEqual(await tr.translate(['three'],'en','ar'),['ok:three']);assert.equal(verified,1,'loaded model recurs without rereading');tr.stop();
 assert.deepEqual(await tr.translate(['four'],'en','ar'),['ok:four']);assert.equal(verified,2,'fresh buffer ownership after worker restart');console.log('PASS model transfer: exact bytes, sender detached, cache reuse and worker restart')}
 finally{tr.stop();if(path.dirname(root).toLowerCase()===os.tmpdir().toLowerCase()&&path.basename(root).startsWith('kinan-tr-transfer-'))fs.rmSync(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
