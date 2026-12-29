'use strict';
// Fixed compiled Windows helper. Only a bounded binary frame carries the random
// recovery key through an anonymous pipe. No shell, secret args/env/files, or logging.
const {spawn}=require('node:child_process'),path=require('node:path');
const PREFIX='dpapi-current-user-v1:';
const defaultHelper=path.join(__dirname,'..','build','recovery-key','KINAN Recovery Key.exe');
function transform(mode,bytes,helper=defaultHelper){
 if(process.platform!=='win32'||!Buffer.isBuffer(bytes)||!['protect','unprotect'].includes(mode)||bytes.length<1||bytes.length>4096||!path.isAbsolute(helper))return Promise.reject(Error('recovery-dpapi-unavailable'));
 return new Promise((resolve,reject)=>{
  const frame=Buffer.alloc(4+bytes.length);frame.writeUInt32LE(bytes.length);bytes.copy(frame,4);
  const child=spawn(helper,[mode],{windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
  let chunks=[],size=0,finished=false;
  const finish=(ok,value)=>{if(finished){value?.fill(0);return}finished=true;clearTimeout(timer);frame.fill(0);for(const b of chunks)b.fill(0);chunks=[];ok?resolve(value):reject(Error('recovery-dpapi-failed'))};
  const timer=setTimeout(()=>{child.kill();finish(false)},7000);timer.unref?.();
  child.stdout.on('data',b=>{if(finished){b.fill(0);return}size+=b.length;if(size>4100){b.fill(0);child.kill();finish(false);return}chunks.push(b)});
  child.stderr.on('data',()=>{});
  child.on('error',()=>finish(false));child.stdin.on('error',()=>finish(false));
  child.on('close',code=>{
   if(finished)return;
   if(code!==0||size<5){finish(false);return}
   const result=Buffer.concat(chunks,size),length=result.readUInt32LE(0);
   if(length!==size-4||length<1||length>4096){result.fill(0);finish(false);return}
   const value=Buffer.from(result.subarray(4));result.fill(0);finish(true,value);
  });
  child.stdin.end(frame);
 });
}
async function protect(key,helper){if(key.length!==32)throw Error('recovery-dpapi-invalid');const encrypted=await transform('protect',key,helper);try{return PREFIX+encrypted.toString('base64')}finally{encrypted.fill(0)}}
async function unprotect(value,helper){if(typeof value!=='string'||!value.startsWith(PREFIX)||!/^dpapi-current-user-v1:[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('recovery-dpapi-invalid');return transform('unprotect',Buffer.from(value.slice(PREFIX.length),'base64'),helper)}
module.exports={PREFIX,protect,unprotect,defaultHelper};
