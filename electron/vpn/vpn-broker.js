'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),{StringDecoder}=require('node:string_decoder');
const PROTOCOL_VERSION=2;
// One native elevation session per browser process. Secrets travel over stdin
// and a PID-checked, ACL-restricted pipe, never through command-line arguments.
function createVpnBroker({resourcesPath=process.resourcesPath||'',platform=process.platform,spawnProcess=spawn,startupTimeoutMs=60000,requestTimeoutMs=65000}={}){
 let session=null,closed=false;
 const file=()=>[path.join(resourcesPath,'vpn','KINAN VPN Broker.exe'),path.join(__dirname,'..','..','build','vpn','KINAN VPN Broker.exe')].find(p=>fs.existsSync(p))||'';
 const available=()=>platform==='win32'&&!!file();
 function reset(current,error){
  if(session!==current)return;
  session=null;
  clearTimeout(current.timer);
  current.rejectReady(error);
  if(current.waiting){clearTimeout(current.waiting.timer);current.waiting.reject(error);current.waiting=null}
  try{current.child.stdin.end()}catch{}
 }
 function start(){
  if(session)return session.ready;
  if(!available())return Promise.reject(Error('engine-missing'));
  const child=spawnProcess(file(),['--client'],{shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']});
  const current={child,initialized:false,waiting:null,buffer:'',sequence:0,decoder:new StringDecoder('utf8')};
  let resolveReady;
  current.ready=new Promise((resolve,reject)=>{resolveReady=resolve;current.rejectReady=reject});
  session=current;
  current.timer=setTimeout(()=>reset(current,Error('elevation-timeout')),startupTimeoutMs);
  current.timer.unref?.();
  child.stdout.on('data',chunk=>{
   if(session!==current)return;
   current.buffer+=current.decoder.write(chunk);if(current.buffer.length>131072){reset(current,Error('broker-closed'));return}
   let at;while(session===current&&(at=current.buffer.indexOf('\n'))>=0){
    const line=current.buffer.slice(0,at).trim();current.buffer=current.buffer.slice(at+1);if(!line)continue;
    let message;try{message=JSON.parse(line)}catch{reset(current,Error('broker-protocol'));return}
    if(!message||typeof message!=='object'||Array.isArray(message)){reset(current,Error('broker-protocol'));return}
    if(!current.initialized){
     if(message.ready===true){
      if(message.protocol!==PROTOCOL_VERSION){reset(current,Error('broker-version'));return}
      clearTimeout(current.timer);current.initialized=true;resolveReady(current);
     }
     else reset(current,Error(message.error||'elevation-failed'));
    }else if(current.waiting){
     const job=current.waiting;
     if(message.requestId!==job.requestId||typeof message.ok!=='boolean'){reset(current,Error('broker-protocol'));return}
     current.waiting=null;clearTimeout(job.timer);
     const {requestId,...response}=message;void requestId;job.resolve(response);
    }
   }
  });
  child.on('error',()=>reset(current,Error('elevation-failed')));
  child.on('exit',()=>reset(current,Error('broker-closed')));
  child.stdin.on('error',()=>reset(current,Error('broker-closed')));
  return current.ready;
 }
 let queue=Promise.resolve();
 function request(action,profile,config){
  const perform=async()=>{
   if(closed)return{ok:false,error:'broker-closed'};
   // Merely opening Settings must never request elevation.
   if(action==='status'&&!session)return null;
   try{
    const current=await start();
    if(closed||session!==current)return{ok:false,error:'broker-closed'};
    return await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reset(current,Error('broker-timeout')),requestTimeoutMs);timer.unref?.();
     const requestId=++current.sequence;
     current.waiting={resolve,reject,timer,requestId};
     try{current.child.stdin.write(JSON.stringify({requestId,action,profile,...(config?{config}:{})})+'\n')}
     catch{reset(current,Error('broker-closed'))}
    });
   }catch(e){return{ok:false,error:e.message||'failed'}};
  };
  const next=queue.then(perform,perform);queue=next.catch(()=>{});return next;
 }
 return{available,request,close:()=>{closed=true;if(session)reset(session,Error('broker-closed'))}};
}
module.exports={createVpnBroker};
