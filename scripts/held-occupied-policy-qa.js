'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const api=require('../electron/held-download-publish');
async function run(kind){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'held-policy-')),old=path.join(dir,'existing.txt'),held=path.join(dir,'fixture.kinan-hold');
 fs.writeFileSync(old,'OLD');fs.writeFileSync(held,'NEW');
 const choice=api.choiceFor(old),proof=api.stat(held),f=fs.promises,orig={rename:f.rename,link:f.link};
 let attempted=false;
 try{
  f.rename=async(a,b,...args)=>{
   attempted=true;
   if(kind==='archive')fs.writeFileSync(b,'OTHER',{flag:'wx'});
   return orig.rename(a,b,...args);
  };
  f.link=async(a,b,...args)=>{
   attempted=true;
   if(kind==='source'&&a===held){fs.renameSync(held,held+'.original');fs.writeFileSync(held,'BAD',{flag:'wx'})}
   return orig.link(a,b,...args);
  };
  const result=await api.publishHeld(held,choice,proof).then(()=>null,e=>e);
  assert.equal(fs.readFileSync(old,'utf8'),'OLD','prior file must stay at the original path');
  assert.equal(fs.readFileSync(held,'utf8'),'NEW');
  assert(!attempted,'must reject before invoking path mutation');
  assert(result&&result.message==='held-replacement-unavailable');
  assert.deepEqual(fs.readdirSync(dir).sort(),['existing.txt','fixture.kinan-hold']);
  fs.writeFileSync(old,'EDIT');assert.equal(fs.readFileSync(held,'utf8'),'NEW','independent contents');
  console.log('PASS occupied',kind);
 }finally{Object.assign(f,orig)}
}
(async()=>{for(const k of ['source','archive','alias'])try{await run(k)}catch(e){process.exitCode=1;console.error('FAIL',k,e.message.split('\n')[0])}})();
