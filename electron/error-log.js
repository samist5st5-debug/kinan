'use strict';
// A small local error log (userData/logs/kinan-errors.log): crashes, hangs, unhandled errors and the warnings
// the main process already prints, so a problem on the user's computer can be traced afterwards. Lines are
// JSON, nothing leaves the computer, one old file is kept when it passes 512 KB, and repeats of the same
// message are counted instead of written again for a minute (a failing loop cannot fill the disk).
const fs=require('node:fs'),path=require('node:path');
const MAX_BYTES=512*1024,REPEAT_MS=60000,MAX_TEXT=600,MAX_RECENT=512;
// File errors often include the user's full path. Only report known system codes.
function fileErrorCode(error){
 try{
  const code=error?.code;
  return typeof code==='string'&&Object.hasOwn(require('node:os').constants.errno,code)?code:'UNKNOWN';
 }catch{return 'UNKNOWN'}
}
function createErrorLog({directory,now=()=>Date.now(),fsModule=fs}={}){
 const file=path.join(directory,'kinan-errors.log'),old=file+'.1';
 const recent=new Map();let ready=false;
 function clean(value){
  const sensitive=/^(?:password|passwd|pwd|secret|token|access[-_]?token|refresh[-_]?token|authorization|cookie|set-cookie|api[-_]?key|private[-_]?key|card[-_]?number|cvv|passport[-_]?number|data)$/i;
  const redact=text=>String(text)
   .replace(/\b(authorization|cookie|set-cookie)[ \t]*:[^\r\n]*/gi,'$1: [redacted]')
   .replace(/https?:\/\/[^\s"'<>]+/gi,raw=>{
   try{return new URL(raw).origin+'/…'}catch{return '[url]'}
  }).replace(/\bBearer\s+[^\s,"']+/gi,'Bearer [redacted]')
   .replace(/\b(password|passwd|pwd|secret|token|access[-_]?token|refresh[-_]?token|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi,'$1=[redacted]');
  let text;
  if(value instanceof Error)text=redact(value.stack||value.message);
  else if(typeof value==='string')text=redact(value);
  else try{text=JSON.stringify(value,(key,item)=>sensitive.test(key)?'[redacted]':typeof item==='string'?redact(item):item)}catch{text='[unserializable]'}
  return String(text).slice(0,MAX_TEXT);
 }
 function write(kind,...parts){
  try{
   const message=parts.map(clean).join(' '),key=kind+'|'+message,at=now(),last=recent.get(key);
   // Keep recently repeated messages without sweeping every key on every warning.
   // Eviction only drops repeat-count state, never a warning that has not been written.
   if(last&&at-last.at<REPEAT_MS){last.count++;recent.delete(key);recent.set(key,last);return false}
   const repeated=last?.count||0;
   if(!ready){fsModule.mkdirSync(directory,{recursive:true});ready=true}
   try{if(fsModule.statSync(file).size>MAX_BYTES){try{fsModule.rmSync(old,{force:true})}catch{}fsModule.renameSync(file,old)}}catch{}
   fsModule.appendFileSync(file,JSON.stringify({at:new Date(at).toISOString(),kind,message,...(repeated?{repeatedBefore:repeated}:{})})+'\n');
   // Only a successful append starts a new suppression window.
   if(last)recent.delete(key);
   recent.set(key,{at,count:0});
   if(recent.size>MAX_RECENT)recent.delete(recent.keys().next().value);
   return true;
  }catch{return false} // the log must never break the browser
 }
 return {write,file};
}
module.exports={fileErrorCode,createErrorLog,MAX_BYTES,REPEAT_MS};
