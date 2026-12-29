'use strict';
// Windows VPN profile integration. No bundled VPN, scripts, admin elevation or secrets.
const path=require('node:path');
const {execFile}=require('node:child_process');

// A fixed, human-readable command. Never interpolate user input or use -EncodedCommand.
const QUERY='[Console]::OutputEncoding=[Text.Encoding]::UTF8; '+
  'Get-VpnConnection -ErrorAction Stop | '+
  'Select-Object Name,ConnectionStatus,TunnelType,SplitTunneling | ConvertTo-Json -Compress -Depth 2';
function safeProfileName(name){
 return typeof name==='string'&&name.length>0&&name.length<=160&&name.trim()===name&&
  !/^[/-]/.test(name)&&!/[\\/\u0000-\u001f\u007f]/.test(name);
}
function parseProfiles(stdout){
 let parsed;
 try{parsed=JSON.parse(String(stdout||'').replace(/^\uFEFF/,'').trim())}catch{return []}
 const data=Array.isArray(parsed)?parsed:(parsed&&typeof parsed==='object'?[parsed]:[]);
 return data.filter(v=>v&&safeProfileName(v.Name)).slice(0,200).map(v=>({
  name:v.Name,
  status:v.ConnectionStatus==='Connected'?'connected':v.ConnectionStatus==='Connecting'?'connecting':v.ConnectionStatus==='Disconnecting'?'disconnecting':'disconnected',
  type:String(v.TunnelType||'').slice(0,24),
  split: v.SplitTunneling===true
 }));
}
function createWindowsVpnBridge({
 platform=process.platform,runner=execFile,windowsRoot=process.env.SystemRoot||'C:\\Windows'
}={}){
 const powershell=path.win32.join(windowsRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const rasdial=path.win32.join(windowsRoot,'System32','rasdial.exe');
 const run=(exe,args)=>new Promise((resolve,reject)=>{
  runner(exe,args,{shell:false,windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:192*1024},
   (error,out)=>error?reject(Error('system-command-failed')):resolve(out));
 });
 async function list(){
  if(platform!=='win32')return {supported:false,profiles:[]};
  try{
   const text=await run(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',QUERY]);
   return{supported:true,profiles:parseProfiles(text)};
  }catch{return{supported:true,profiles:[],error:'unavailable'}}
 }
 async function change(action,name){
  if(platform!=='win32'||!['connect','disconnect'].includes(action)||!safeProfileName(name))
   return{ok:false,error:'unsupported'};
  const before=await list();
  if(before.error)return{ok:false,error:'unavailable'};
  const item=before.profiles.find(x=>x.name===name);
  if(!item)return{ok:false,error:'missing'};
  const desired=action==='connect'?'connected':'disconnected';
  if(item.status===desired)return{ok:true,profiles:before.profiles};
  if(item.status==='connecting'||item.status==='disconnecting')return{ok:false,error:'busy',profiles:before.profiles};
  try{
   await run(rasdial,action==='connect'?[name]:[name,'/disconnect']);
   const after=await list(),now=after.profiles.find(x=>x.name===name);
   return{ok:!after.error&&now?.status===desired,error:after.error?'unavailable':
    now?.status===desired?undefined:'unverified',profiles:after.profiles};
  }catch{return{ok:false,error:'failed'}}
 }
 return{list,change};
}
module.exports={createWindowsVpnBridge,parseProfiles,safeProfileName,QUERY};