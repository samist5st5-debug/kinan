'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const entry=path.join(__dirname,'dependency-audit.js');
const script=fs.readFileSync(entry,'utf8');
const zero={info:0,low:0,moderate:0,high:0,critical:0};
const clean={metadata:{vulnerabilities:zero},vulnerabilities:{}};
const jsonResult=(response,status=0)=>({stdout:JSON.stringify(response),status});
async function exercise(result,{failures=[],warn=true}={}){
 const messages=[];let artifact=null;
 const customRequire=name=>{
  if(name==='node:child_process')return {spawnSync:()=>result};
  if(name==='node:fs')return {mkdirSync(){},writeFileSync(_target,text){artifact=JSON.parse(text)}};
  if(name==='node:path')return path;
  if(name==='./engine-audit.js')return {auditEngine:async()=>({version:'45.0.0',warnings:[],failures})};
  if(name.endsWith(path.join('node_modules','electron','package.json')))return {version:'45.0.0'};
  throw Error('Unexpected require: '+name);
 };
 const input={require:customRequire,__dirname,process:{argv:['node',entry,...(warn?['--warn']:[])],platform:'linux',exit:()=>assert.fail('mock must finish with exitCode')},
  console:{log:m=>messages.push(m),warn:m=>messages.push(m),error:m=>messages.push(m)}};
 await vm.runInNewContext(script,input,{filename:entry});
 assert(artifact);
 return {messages,artifact,exitCode:input.process.exitCode||0};
}
(async()=>{
 const unavailable=await exercise(jsonResult({error:{code:'OFFLINE'}},1));
 assert.equal(unavailable.artifact.verdict,'incomplete');
 assert.equal(unavailable.artifact.counts,null);
 assert(unavailable.messages.some(m=>m.startsWith('INCOMPLETE'))&&!unavailable.messages.some(m=>m.startsWith('PASS')));
 const malformed=await exercise(jsonResult({}));
 assert.equal(malformed.artifact.npmAvailable,false);
 assert.equal(malformed.exitCode,0);
 const strictIncomplete=await exercise(jsonResult({}),{warn:false});
 assert.equal(strictIncomplete.artifact.verdict,'incomplete');
 assert.equal(strictIncomplete.exitCode,1);
 const strictCountsOnly=await exercise(jsonResult({metadata:{vulnerabilities:{...zero,high:1}},vulnerabilities:{}}),{warn:false});
 assert.equal(strictCountsOnly.artifact.verdict,'findings');
 assert.equal(strictCountsOnly.exitCode,1);
 assert.equal((await exercise(jsonResult(clean),{warn:false})).exitCode,0);
 const advisory=await exercise(jsonResult({metadata:{vulnerabilities:{...zero,high:1}},vulnerabilities:{fixture:{severity:'high'}}},1));
 assert.equal(advisory.artifact.verdict,'findings');
 assert(!advisory.messages.some(m=>m.startsWith('PASS')));
 const engine=await exercise(jsonResult(clean),{failures:['unsupported mock engine']});
 assert.equal(engine.artifact.verdict,'findings');
 assert(!engine.messages.some(m=>m.startsWith('PASS')));
 const noFindings=await exercise(jsonResult(clean));
 assert.equal(noFindings.artifact.verdict,'clear');
 assert(noFindings.messages.some(m=>m.startsWith('PASS')));
 console.log('PASS dependency audit result: mock advisory and engine findings, missing audit data, clean run, unchanged warn policy');
})().catch(error=>{console.error(error);process.exitCode=1});
