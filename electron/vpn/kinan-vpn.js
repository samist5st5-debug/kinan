'use strict';
const {fileErrorCode}=require('../error-log.js');

/*
 * Personal KINAN WireGuard bridge.
 *
 * This module deliberately owns only the local client side. It never creates
 * a server, uploads keys, or silently falls back to WARP. A signed
 * wireguard.exe shipped in resources/vpn is required on Windows; when it is
 * absent the UI reports the independent engine as unavailable and the saved
 * WARP/Windows integrations remain usable.
 */
const fs=require('node:fs');
const {prepareEncryption}=require('../safe-storage-check.js');
const SAFE=require('../safe-crypto.js');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {createVpnBroker}=require('./vpn-broker.js');

const VERSION=1;
const PROFILE_ID=/^p[a-z0-9]{8,32}$/;
const BASE64_KEY=/^[A-Za-z0-9+/]{43}=$/;
const MAX_PROFILES=8;
const {MAX_CONFIG_CHARS:MAX_TEXT}=require('./config-limits.js');

function safeName(value){
  const text=String(value||'').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').slice(0,48);
  return text||'KINAN VPN';
}
function cleanLine(value){return String(value||'').trim();}
function splitList(value){return cleanLine(value).split(',').map(x=>x.trim()).filter(Boolean)}
function validKey(value){return BASE64_KEY.test(cleanLine(value))}
function validEndpoint(value){
  const text=cleanLine(value);
  return text.length>2&&text.length<=256&&!/[\s"';&|<>]/.test(text)&&
    /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\]):\d{1,5}$/.test(text);
}
function validAddress(value){
  const text=cleanLine(value);
  return text.length>2&&text.length<=256&&!/[\s"';&|<>]/.test(text)&&splitList(text).length<=32&&splitList(text).every(x=>/^[-A-Fa-f0-9:.\/]+$/.test(x));
}
function parseConfig(text){
  if(typeof text!=='string'||text.length>MAX_TEXT)throw Error('invalid-config');
  let section='';const data={interface:{},peer:{}},sections=new Set();
  for(const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
    const line=raw.replace(/\s*[#;].*$/,'').trim();
    if(!line)continue;
    const header=/^\[\s*(Interface|Peer)\s*\]$/i.exec(line);
    if(header){section=header[1].toLowerCase();if(sections.has(section))throw Error('invalid-config');sections.add(section);continue}
    const pair=/^([A-Za-z][A-Za-z0-9]*)\s*=\s*(.*?)\s*$/.exec(line);
    if(!pair||!section)continue;
    const key=pair[1].toLowerCase(),value=pair[2];
    if(Object.hasOwn(data[section],key))throw Error('invalid-config');
    data[section][key]=value;
  }
  const iface=data.interface,peer=data.peer;
  if(!validKey(iface.privatekey)||!validAddress(iface.address)||!validKey(peer.publickey)||!validEndpoint(peer.endpoint))throw Error('invalid-config');
  const allowed=splitList(peer.allowedips);
  if(!allowed.length||allowed.length>32||allowed.some(x=>!/^[-A-Fa-f0-9:.\/]+$/.test(x)))throw Error('invalid-config');
  if(peer.presharedkey&&!validKey(peer.presharedkey))throw Error('invalid-config');
  if(iface.dns&&!validAddress(iface.dns))throw Error('invalid-config');
  if(iface.mtu&&!/^\d{3,4}$/.test(iface.mtu))throw Error('invalid-config');
  const keepalive=peer.persistentkeepalive?Number(peer.persistentkeepalive):0;
  if(peer.persistentkeepalive&&(!Number.isInteger(keepalive)||keepalive<0||keepalive>65535))throw Error('invalid-config');
  return {
    privateKey:cleanLine(iface.privatekey),address:cleanLine(iface.address),dns:cleanLine(iface.dns),
    mtu:iface.mtu?Number(iface.mtu):null,publicKey:cleanLine(peer.publickey),
    presharedKey:cleanLine(peer.presharedkey),endpoint:cleanLine(peer.endpoint),allowedIPs:allowed,
    persistentKeepalive:keepalive||null
  };
}
function renderConfig(config){
  const lines=['[Interface]','PrivateKey = '+config.privateKey,'Address = '+config.address];
  if(config.dns)lines.push('DNS = '+config.dns);
  if(config.mtu)lines.push('MTU = '+config.mtu);
  lines.push('','[Peer]','PublicKey = '+config.publicKey);
  if(config.presharedKey)lines.push('PresharedKey = '+config.presharedKey);
  lines.push('AllowedIPs = '+config.allowedIPs.join(', '),'Endpoint = '+config.endpoint);
  if(config.persistentKeepalive)lines.push('PersistentKeepalive = '+config.persistentKeepalive);
  return lines.join('\r\n')+'\r\n';
}
function normalizeProfiles(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,MAX_PROFILES).filter(x=>x&&PROFILE_ID.test(String(x.id||''))).map(x=>({
    id:String(x.id),name:safeName(x.name),config:x.config
  })).filter(x=>{try{x.config=parseConfig(renderConfig(x.config));return true}catch{return false}});
}
// Async: encrypted and decrypted through safe-crypto.js (the async safeStorage API); never written without protection.
async function encodeProfiles(profiles,safeStorage){
  const payload=JSON.stringify({version:VERSION,profiles:normalizeProfiles(profiles)});
  try{return {version:VERSION,method:'safeStorage',data:await SAFE.encrypt(safeStorage,payload)}}catch{}
  return {version:VERSION,method:'unavailable',data:''};
}
// A missing store is empty. An existing but unreadable store is not safe to replace.
async function readProfiles(container,safeStorage){
  if(container==null)return {ok:true,profiles:[]};
  const failure={ok:false,profiles:[]};
  if(container.version!==VERSION||container.method!=='safeStorage'||typeof container.data!=='string'||!container.data)
    return failure;
  try{
    if(!await SAFE.ready(safeStorage))return failure;
    const value=JSON.parse(await SAFE.decrypt(safeStorage,container.data));
    if(value?.version!==VERSION||!Array.isArray(value.profiles)||value.profiles.length>MAX_PROFILES)return failure;
    const profiles=normalizeProfiles(value.profiles);
    if(profiles.length!==value.profiles.length||new Set(profiles.map(profile=>profile.id)).size!==profiles.length)return failure;
    return {ok:true,profiles};
  }catch(error){console.warn('KINAN VPN profiles decrypt failed:',fileErrorCode(error));return failure}
}
async function decodeProfiles(container,safeStorage){
  return (await readProfiles(container,safeStorage)).profiles;
}
function createKinanVpnBridge({
  platform=process.platform,runner=execFile,fsModule=fs,resourcesPath=process.resourcesPath||'',userDataPath='',safeStorageModule=null,broker=null
}={}){
  broker=broker||createVpnBroker({resourcesPath,platform});
  const tunnelDir=path.join(userDataPath||process.cwd(),'kinan-vpn-tunnels');
  const runtimeCandidates=[
    path.join(resourcesPath,'vpn','wireguard.exe'),
    path.join(__dirname,'..','..','build','vpn','wireguard.exe'),
    path.join(resourcesPath,'app.asar.unpacked','vendor','vpn','wireguard.exe'),
    path.join(resourcesPath,'resources','vpn','wireguard.exe'),
    path.join(process.cwd(),'vendor','vpn','wireguard.exe'),
    path.join(process.cwd(),'resources','vpn','wireguard.exe')
  ];
  const runtime=()=>platform==='win32'?runtimeCandidates.find(file=>{try{return fsModule.statSync(file).isFile()}catch{return false}})||'': '';
  const serviceName=id=>'KINAN-'+String(id).replace(/^p/,'').slice(0,24);
  const run=(exe,args,timeout=20000)=>new Promise((resolve,reject)=>runner(exe,args,{shell:false,windowsHide:true,encoding:'utf8',timeout,maxBuffer:128*1024},(error,stdout,stderr)=>error?reject(Object.assign(Error('vpn-command-failed'),{stderr:String(stderr||''),stdout:String(stdout||'')})):resolve(String(stdout||''))));
  const read=container=>decodeProfiles(container,safeStorageModule);
  const readChecked=container=>readProfiles(container,safeStorageModule);
  const persist=async(profiles,save)=>{const encoded=await encodeProfiles(profiles,safeStorageModule);if(encoded.method==='unavailable')return false;try{return !!await save(encoded)}catch{return false}};
  function removeConfig(id){
    try{fsModule.unlinkSync(path.join(tunnelDir,serviceName(id)+'.conf'))}catch(error){if(error.code!=='ENOENT')console.warn('KINAN VPN config cleanup failed:',fileErrorCode(error))}
  }
  async function statusOne(profile){
    if(platform!=='win32')return 'unsupported';
    if(!runtime())return 'engine-missing';
    try{
      const text=await run(path.join(process.env.SystemRoot||'C:\\Windows','System32','sc.exe'),['query','WireGuardTunnel$'+serviceName(profile.id)],10000);
      if(/RUNNING/.test(text))return 'connected';
      if(/START_PENDING|STOP_PENDING/.test(text))return 'connecting';
      return 'disconnected';
    }catch(error){return /\b1060\b/.test(String(error.stdout||'')+' '+String(error.stderr||''))?'disconnected':'unknown'}
  }
  async function state(container){
    await prepareEncryption(safeStorageModule);
    const result=await readChecked(container),items=[];
    for(const profile of result.profiles){
      const live=broker.available()?await broker.request('status',profile.id):null;
      items.push({id:profile.id,name:profile.name,status:live?.status||await statusOne(profile),verified:live?.verified===true,endpoint:profile.config.endpoint,allowedIPs:profile.config.allowedIPs});
    }
    return {supported:platform==='win32',runtimeAvailable:broker.available(),profiles:items,recoveryRequired:!result.ok,protectionAvailable:SAFE.available(safeStorageModule)};
  }
  async function change(container,action,id,save){
    await prepareEncryption(safeStorageModule);
    if(platform!=='win32'||!['connect','disconnect'].includes(action))return{ok:false,error:'unsupported'};
    const profile=(await read(container)).find(x=>x.id===id);if(!profile)return{ok:false,error:'missing'};
    if(broker.available())return broker.request(action,id,action==='connect'?renderConfig(profile.config):undefined);
    return{ok:false,error:'engine-missing'};
  }

  return {parseConfig,renderConfig,read,encodeProfiles,decodeProfiles,runtime,state,change,close:()=>broker.close(),
    importProfile:async(container,name,text,save)=>{
      let config;try{config=parseConfig(text)}catch{return{ok:false,error:'invalid-config'}}
      const result=await readChecked(container);
      if(!result.ok)return{ok:false,error:'protection'};
      if(result.profiles.length>=MAX_PROFILES)return{ok:false,error:'limit'};
      const profile={id:'p'+crypto.randomBytes(8).toString('hex'),name:safeName(name),config};
      if(!await persist([...result.profiles,profile],save))return{ok:false,error:'protection'};
      return{ok:true,profile:{id:profile.id,name:profile.name,endpoint:config.endpoint}};
    },
    removeProfile:async(container,id,save)=>{
      const result=await readChecked(container);
      if(!result.ok)return{ok:false,error:'protection'};
      const profile=result.profiles.find(x=>x.id===id);
      if(!profile)return{ok:false,error:'missing'};
      if(platform==='win32'&&runtime()){
        const stopped=await change(container,'disconnect',id,save);if(!stopped.ok)return stopped;
      }else removeConfig(id);
      return await persist(result.profiles.filter(x=>x.id!==id),save)?{ok:true}:{ok:false,error:'protection'};
    }
  };
}
module.exports={createKinanVpnBridge,parseConfig,encodeProfiles,decodeProfiles};
