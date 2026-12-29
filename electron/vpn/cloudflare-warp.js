'use strict';
// KINAN does not implement a VPN daemon, own a VPN provider, install services,
// or handle encryption keys. It controls the separately user-installed,
// officially signed Cloudflare WARP client through the local, fixed CLI path.
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
const {execFile}=require('node:child_process');
const {readBoundedResponse,cancelBody}=require('../bounded-input.js');
const MAX_TRACE_CHARS=8192;
const OFFICIAL_DOWNLOAD='https://one.one.one.one/';
const TRACE_URL='https://www.cloudflare.com/cdn-cgi/trace';
function parseWarpStatus(raw){
 const lines=String(raw||'').replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const main=lines.find(x=>/^(?:status(?: update)?\s*:\s*)/i.test(x))||lines[0]||'';
 if(/(?:disconnected|not connected|not registered|unregistered|no network)/i.test(main))
  return 'disconnected';
 if(/(?:^|:\s*)connecting\b/i.test(main))return 'connecting';
 if(/(?:^|:\s*)connected(?:\s|$|\()/i.test(main))return 'connected';
 return 'unknown';
}
function verifyCloudflareTunnel({request=https.get,timeout=7000}={}){
 return new Promise(resolve=>{
  let settled=false,req;
  const finish=result=>{if(!settled){settled=true;resolve(result)}};
  try{
   req=request(TRACE_URL,{agent:false,headers:{'User-Agent':'KINAN-WARP-Verification/1.0'}},response=>{
    if(response.statusCode!==200){response.resume();finish(null);return}
    let body='';
    response.setEncoding('utf8');
    response.on('data',chunk=>{
     body+=chunk;
     if(body.length>8192){req.destroy();finish(null)}
    });
    response.on('end',()=>{
     const line=body.split(/\r?\n/).find(x=>/^warp=(on|plus|off)$/i.test(x.trim()));
     finish(line?/^warp=(?:on|plus)$/i.test(line.trim()):null);
    });
    response.on('error',()=>finish(null));
   });
   req.setTimeout(timeout,()=>{req.destroy();finish(null)});
   req.on('error',()=>finish(null));
  }catch{finish(null)}
 });
}
async function verifyBrowserTunnel(networkSession){
 // Validate through Chromium itself: Node's CLI probe can succeed while the
 // actual browser session still cannot resolve/connect after a route change.
 try{
  if(typeof networkSession?.fetch!=='function')return false;
  const response=await networkSession.fetch(TRACE_URL,{signal:AbortSignal.timeout(7000),
   credentials:'omit',cache:'no-store',redirect:'error'});
  if(response.status!==200){await cancelBody(response);return false}
  // Preserve the former character limit with a UTF-8 byte cap during streaming.
  const body=(await readBoundedResponse(response,3*MAX_TRACE_CHARS)).toString('utf8');
  return body.length<=MAX_TRACE_CHARS&&body.split(/\r?\n/).some(line=>/^warp=(?:on|plus)$/i.test(line.trim()));
 }catch{return false}
}
function createCloudflareWarpBridge({
 platform=process.platform,fsModule=fs,runner=execFile,
 programFiles=process.env.ProgramW6432||process.env.ProgramFiles||'C:\\Program Files',
 verify=verifyCloudflareTunnel,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
}={}){
 const roots=[programFiles,process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LocalAppData]
  .filter(Boolean).filter((value,index,array)=>array.indexOf(value)===index);
 const candidates=roots.map(root=>path.win32.join(root,'Cloudflare','Cloudflare WARP','warp-cli.exe'));
 const guiCandidates=roots.map(root=>path.win32.join(root,'Cloudflare','Cloudflare WARP','Cloudflare WARP.exe'));
 const isFile=file=>{
  try{return fsModule.statSync(file).isFile()}catch{return false}
 };
 const executable=()=>candidates.find(isFile)||null;
 const bin=()=>executable();
 const installed=()=>platform==='win32'&&!!executable();
 const run=args=>new Promise((resolve,reject)=>{
  const executablePath=executable();
  if(!executablePath){reject(Error('WARP_CLIENT_MISSING'));return}
  runner(executablePath,args,{shell:false,windowsHide:true,encoding:'utf8',
   timeout:12000,maxBuffer:64*1024},(error,stdout)=>{
    if(error){reject(Error('WARP_CLIENT_COMMAND_FAILED'));return}
    resolve(String(stdout||''));
   });
 });
 let statusPending=null,actionPending=null;
 async function readStatus(){
  if(platform!=='win32')return{supported:false,installed:false,status:'unsupported',verified:null};
  if(!installed())return{supported:true,installed:false,status:'missing',verified:null};
  try{
   const raw=await run(['status']),parsed=parseWarpStatus(raw);
   const registrationRequired=/missing registration|registration missing|not registered|unregistered/i.test(raw);
   let verified=null;
   if(parsed==='connected')verified=await verify();
   return{supported:true,installed:true,status:parsed,verified,registrationRequired};
  }catch{return{supported:true,installed:true,status:'unknown',verified:null,error:'unavailable'}}
 }
 function status(){if(!statusPending)statusPending=readStatus().finally(()=>{statusPending=null});return statusPending}
 async function performChange(action){
  if(platform!=='win32'||!['connect','disconnect'].includes(action))return{ok:false,error:'unsupported'};
  if(!installed())return{ok:false,error:'missing'};
  try{
   const before=await status();
   if(before.error)return{ok:false,error:'unavailable',state:before};
   if(action==='connect'&&before.status==='connected'&&before.verified===true)
    return{ok:true,state:before};
   if(action==='disconnect'&&before.status==='disconnected')
    return{ok:true,state:before};
   if(action==='connect'){
    if(before.registrationRequired)return{ok:false,error:'registration-required',state:before};
    await run(['mode','warp']); // DNS-only mode is not a VPN tunnel.
   }
   await run([action]);
   let after;
   // Cloudflare's service may finish a connection asynchronously. Poll a
   // bounded number of times instead of declaring a normal startup a failure.
   for(let attempt=0;attempt<5;attempt++){
    after=await status();
    const ok=action==='connect'?
      after.status==='connected'&&after.verified===true:
      after.status==='disconnected';
    if(ok)return{ok:true,state:after};
    if(after.error)break;
    if(attempt<4)await wait(1000);
   }
   // Never leave the whole Windows device on a tunnel that did not pass the
   // reachability check; an unverified WARP state is worse than a clean
   // disconnect because it can make even ordinary sites appear offline.
   if(action==='connect'&&after?.status==='connected'&&after?.verified!==true){
    try{await run(['disconnect']);after=await status()}catch(cause){console.warn('KINAN WARP unverified disconnect:',cause?.message||cause)}
   }
   return{ok:false,state:after,error:'unverified'};
  }catch(cause){console.warn('KINAN WARP '+action+':',cause?.message||cause);return{ok:false,error:'failed'}}
 }
 function change(action){if(actionPending)return Promise.resolve({ok:false,error:'busy'});actionPending=performChange(action).finally(()=>{actionPending=null});return actionPending}
 function guiPath(){return platform==='win32'?(guiCandidates.find(isFile)||null):null}
 return{status,change,guiPath,installed,bin,downloadUrl:OFFICIAL_DOWNLOAD};
}
module.exports={createCloudflareWarpBridge,verifyBrowserTunnel,TRACE_URL};
