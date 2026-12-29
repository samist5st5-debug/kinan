'use strict';
// Same Windows compiler and build-resource convention as the snap helper.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{execFileSync,spawnSync}=require('node:child_process');
const {protect,unprotect,defaultHelper}=require('../electron/orphan-recovery-dpapi.js');
(async()=>{
 if(process.platform!=='win32')throw Error('Windows required for recovery-key helper');
 const compiler=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
 if(!fs.existsSync(compiler))throw Error('Windows .NET Framework compiler unavailable');
 const out=defaultHelper;fs.mkdirSync(path.dirname(out),{recursive:true});
 execFileSync(compiler,['/nologo','/target:exe','/optimize+','/reference:System.Security.dll','/out:'+out,path.join(__dirname,'..','windows','orphan-recovery-key.cs')],{stdio:'inherit',shell:false});
 const key=crypto.randomBytes(32);let round;
 try{const envelope=await protect(key,out);round=await unprotect(envelope,out);assert(key.equals(round));const b=Buffer.from(envelope.slice(envelope.indexOf(':')+1),'base64');b[b.length-1]^=1;await assert.rejects(unprotect(envelope.slice(0,envelope.indexOf(':')+1)+b.toString('base64'),out));await assert.rejects(protect(key,path.join(path.dirname(out),'not-present-recovery-key.exe')));const malformed=spawnSync(out,['protect'],{input:Buffer.from([255,255,255,255]),windowsHide:true,shell:false});assert.notEqual(malformed.status,0);assert.equal(malformed.stdout.length,0);console.log('Native recovery key helper compiled; round-trip, tamper, framing and child-error refusal passed.')}finally{key.fill(0);round?.fill(0)}
})().catch(e=>{console.error(e.message);process.exitCode=1});
