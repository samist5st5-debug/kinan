'use strict';
// Local error log: written as JSON lines, repeats within a minute counted (not written), query strings never
// kept, rotated at 512 KB with one old file, never throws; the main process sends warnings, unexpected errors
// and ended helper processes to it. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fileErrorCode,createErrorLog,MAX_BYTES}=require('../electron/error-log.js');
// Error log.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-log-'));let now=1_800_000_000_000;
const log=createErrorLog({directory:path.join(dir,'logs'),now:()=>now});
const boom=new Error('boom');
assert(log.write('warn','Fetch failed for https://x.example/p?token=SECRET#frag',boom));
assert.equal(log.write('warn','Fetch failed for https://x.example/p?token=SECRET#frag',boom),false,'a repeat within a minute is counted, not written');
now+=61000;assert(log.write('warn','Fetch failed for https://x.example/p?token=SECRET#frag',boom));
const lines=fs.readFileSync(log.file,'utf8').trim().split('\n').map(JSON.parse);
assert.equal(lines.length,2);assert.equal(lines[1].repeatedBefore,1);assert(!fs.readFileSync(log.file,'utf8').includes('SECRET'),'query strings are never kept');
assert(lines[0].message.includes('boom'));
const fileFailure=Object.assign(new Error('/home/SECRET/report'),{code:'ENOENT'});
assert.equal(fileErrorCode(fileFailure),'ENOENT');
assert.equal(fileErrorCode({code:'SECRET'}),'UNKNOWN');
assert.equal(fileErrorCode({get code(){throw Error('SECRET')}}),'UNKNOWN');
log.write('warn','Backup file not read:',fileErrorCode(fileFailure));
log.write('warn','Authorization: Basic SECRET\nCookie: a=SECRET; b=SECRET\nrefresh_token=SECRET');
const sample=fs.readFileSync(log.file,'utf8');
assert(sample.includes('Backup file not read: ENOENT')&&!sample.includes('SECRET'));
fs.writeFileSync(log.file,'x'.repeat(MAX_BYTES+10));now+=61000;log.write('error','after rotation');
assert(fs.existsSync(log.file+'.1')&&fs.statSync(log.file).size<1000,'rotated at 512 KB, one old file kept');
assert.equal(createErrorLog({directory:'\0bad'}).write('x','y'),false,'a log that cannot be written never throws');
// More distinct warnings than the repeat cache stays bounded without a disk sweep.
const writes=[];
const isolated=createErrorLog({directory:'mock-logs',now:()=>now,fsModule:{
 mkdirSync(){},statSync:()=>({size:0}),appendFileSync(_file,text){writes.push(JSON.parse(text))}
}});
isolated.write('warn','cold fixture');isolated.write('warn','frequent fixture');
for(let i=0;i<800;i++){
 assert(isolated.write('warn','unique fixture '+i));
 if(i%10===0)assert.equal(isolated.write('warn','frequent fixture'),false);
}
assert.equal(writes.length,802);
assert(isolated.write('warn','cold fixture'),'a cold evicted key may be logged again, not lost');
assert.equal(isolated.write('warn','frequent fixture'),false);
now+=61000;assert(isolated.write('warn','frequent fixture'));
assert.equal(writes.at(-1).repeatedBefore,81);

fs.rmSync(dir,{recursive:true,force:true});

// A failed append must leave the same warning eligible for an immediate retry.
let attempts=0;
const saved=[];
const retry=createErrorLog({directory:'mock-retry',now:()=>now,fsModule:{
 mkdirSync(){},statSync:()=>({size:0}),appendFileSync(_file,text){
  if(++attempts===1)throw new Error('synthetic failure');
  saved.push(JSON.parse(text));
 }
}});
const warnAgain=()=>retry.write('warn','retry fixture');
assert.equal(warnAgain(),false);
assert.equal(warnAgain(),true,'retry immediately after failed append');
assert.equal(warnAgain(),false,'suppress duplicates after success');
assert.equal(attempts,2);
assert.equal(saved.length,1);
assert.equal(saved[0].message,'retry fixture');
now+=61000;
assert(warnAgain());
assert.equal(saved[1].repeatedBefore,1);
const main=fs.readFileSync(path.join(__dirname,'..','electron/main.js'),'utf8').replace(/\r\n/g,'\n');
assert(main.includes("process.on('uncaughtException',")&&main.includes("process.on('unhandledRejection',")&&main.includes("app.on('child-process-gone',"),'unexpected errors and helper processes are logged');
// Every warning still goes to the log, sorted first by log-filter.js (failed navigations become short load-failed lines).
assert(main.includes("console[level]=(...args)=>{let entry={kind:level,parts:args};try{entry=classifyConsole(level,args)}catch{}if(entry)errorLog.write(entry.kind,...entry.parts);original(...args)}"),'every warning goes to the log too');
console.log('OK error log: JSON lines, repeats counted, no query strings, rotation, never throws; warnings and crashes recorded.');
