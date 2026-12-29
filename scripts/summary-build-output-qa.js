'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {stageSummaryWorker}=require('./build-summary');
const {createTempDir}=require('./fixtures/temp-dir');
const {dir,dispose}=createTempDir('kinan-summary-output-');
try{
 const source=path.join(dir,'electron','summary-engine','summarizer-worker.js');
 const output=path.join(dir,'build','summary-engine');
 const target=path.join(output,'summarizer-worker.js');
 const sibling=path.join(output,'unrelated.txt');
 fs.mkdirSync(path.dirname(source),{recursive:true});
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(target,'prior');
 fs.writeFileSync(sibling,'keep');
 assert.throws(()=>stageSummaryWorker(dir),{code:'ENOENT'});
 assert.equal(fs.readFileSync(target,'utf8'),'prior');
 fs.writeFileSync(source,'replacement');
 assert.equal(stageSummaryWorker(dir),target);
 assert.equal(fs.readFileSync(target,'utf8'),'replacement');
 assert.equal(fs.readFileSync(sibling,'utf8'),'keep');
 assert.deepEqual(fs.readdirSync(output).sort(),['summarizer-worker.js','unrelated.txt']);
 console.log('PASS summary worker staging: preserves the prior output on failure, replaces only the verified worker, cleans its staging directory');
}finally{dispose()}
