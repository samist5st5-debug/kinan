'use strict';
/*
 * KINAN in-browser VPN engine.
 *
 * Runs the bundled userspace WireGuard client (wireproxy, ISC licence) as a
 * child process. It creates no network adapter and needs no administrator
 * rights: it exposes an HTTP proxy on 127.0.0.1 that only this browser uses.
 * The proxy requires a random per-run username/password so other local
 * programs cannot borrow the tunnel. A bounded framed configuration travels
 * only through inherited stdin; no cleartext config file is created.
 *
 * Readiness ownership (A-5.10): before any byte (not even the username in a decoy) is written to the proxy
 * port, the operating system must show that the very connection KINAN opened was accepted by a socket the
 * spawned child holds (its PID on Windows, its fd table on Linux). A listener that answers but is not that
 * child, or a connection whose owner cannot be proven, never receives credentials and is never ready.
 */
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');

const BASE64_KEY=/^[A-Za-z0-9+/]{43}=$/;
const ADDRESS=/^[0-9A-Fa-f:.]+\/\d{1,3}$/;
const ENDPOINT=/^(?:[A-Za-z0-9.-]{1,253}|\[[0-9A-Fa-f:]+\]|[0-9.]{7,15}):\d{1,5}$/;

function validTunnelProfile(p){
 return !!p&&BASE64_KEY.test(p.privateKey||'')&&BASE64_KEY.test(p.peerPublicKey||'')&&
  Array.isArray(p.addresses)&&p.addresses.length>0&&p.addresses.length<=4&&p.addresses.every(a=>ADDRESS.test(a))&&
  ENDPOINT.test(p.endpoint||'')&&(!p.presharedKey||BASE64_KEY.test(p.presharedKey))&&
  (!p.dns||(Array.isArray(p.dns)&&p.dns.length<=4&&p.dns.every(d=>/^[0-9A-Fa-f:.]{2,45}$/.test(d))))&&
  (!p.mtu||(Number.isInteger(p.mtu)&&p.mtu>=1200&&p.mtu<=1500));
}
// Every value is validated against a strict pattern above, so no line can
// inject another directive into the generated file.
function renderTunnelConfig(p,{port,username,password}){
 if(!validTunnelProfile(p))throw Error('invalid-tunnel-profile');
 if(!/^[A-Za-z0-9]{8,64}$/.test(username)||!/^[A-Za-z0-9]{16,128}$/.test(password))throw Error('invalid-proxy-credentials');
 return ['[Interface]','PrivateKey = '+p.privateKey,'Address = '+p.addresses.join(', '),
  'DNS = '+(p.dns&&p.dns.length?p.dns:['1.1.1.1','1.0.0.1']).join(', '),'MTU = '+(p.mtu||1280),'',
  '[Peer]','PublicKey = '+p.peerPublicKey,...(p.presharedKey?['PresharedKey = '+p.presharedKey]:[]),
  'Endpoint = '+p.endpoint,'AllowedIPs = 0.0.0.0/0, ::/0','PersistentKeepalive = 25','',
  '[http]','BindAddress = 127.0.0.1:'+port,'Username = '+username,'Password = '+password,''].join('\n');
}
function freePort(){
 return new Promise((resolve,reject)=>{const server=net.createServer();server.unref();server.on('error',reject);
  server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>resolve(port))})});
}
// Ownership proof: is the server side of the loopback connection (port <- clientPort) held by process pid?
// Fails closed: an unreadable table, an unknown platform or a socket not yet attributed is "not proven".
function linuxOwns(pid,port,clientPort,root='/proc'){
 const hex=n=>n.toString(16).toUpperCase().padStart(4,'0');
 const local='0100007F:'+hex(port),remote='0100007F:'+hex(clientPort);
 let inode=null;
 for(const line of fs.readFileSync(root+'/net/tcp','utf8').split('\n').slice(1)){
  const f=line.trim().split(/\s+/);
  if(f[1]===local&&f[2]===remote&&f[3]==='01'&&f[9]&&f[9]!=='0'){inode=f[9];break}
 }
 if(!inode)return false;
 const want='socket:['+inode+']',dir=root+'/'+pid+'/fd';
 return fs.readdirSync(dir).some(fd=>{try{return fs.readlinkSync(dir+'/'+fd)===want}catch{return false}});
}
// Windows: Get-NetTCPConnection (NetTCPIP module, Windows 8 / Server 2012 and later) reports MSFT_NetTCPConnection.State
// as its numeric enum (Established = 5) and OwningProcess as a number, so the answer does not depend on the display
// language the way netstat's translated state word does (ESTABLISHED is HERGESTELLT on a German display). PowerShell
// is the in-box one at its absolute path, run without a shell; the only values in its fixed script are the two port
// integers validated here. Each output line must be exactly "<state> <pid>" in ASCII digits ([string] casts are
// culture-invariant in PowerShell). Any error, exit code, timeout, missing cmdlet or unexpected line is "not proven".
const WINDOWS_TCP_ESTABLISHED=5;
const isPort=n=>Number.isInteger(n)&&n>0&&n<=65535;
function windowsOwnerQuery(port,clientPort){
 const powershell=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const script="$ErrorActionPreference='Stop';Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort "+port+
  ' -RemoteAddress 127.0.0.1 -RemotePort '+clientPort+"|ForEach-Object{[string][int]$_.State+' '+[string][uint32]$_.OwningProcess}";
 return {file:powershell,args:['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
  options:{windowsHide:true,timeout:5000,shell:false,maxBuffer:64*1024}};
}
function windowsOwns(pid,port,clientPort,run=execFile){
 if(!Number.isInteger(pid)||pid<=0||!isPort(port)||!isPort(clientPort))return Promise.resolve(false);
 const {file,args,options}=windowsOwnerQuery(port,clientPort);
 return new Promise(resolve=>{
  try{
   run(file,args,options,(error,stdout)=>{
    if(error)return resolve(false);
    const lines=String(stdout).split(/\r?\n/).filter(line=>line!=='');
    const rows=lines.map(line=>/^(\d{1,3}) ([1-9]\d{0,9})$/.exec(line));
    resolve(rows.length>0&&rows.every(Boolean)&&
     rows.some(row=>Number(row[1])===WINDOWS_TCP_ESTABLISHED&&Number(row[2])===pid));
   });
  }catch{resolve(false)}
 });
}
async function connectionOwnedBy({pid,port,clientPort}){
 if(!Number.isInteger(pid)||pid<=0||!clientPort)return false;
 try{
  if(process.platform==='win32')return await windowsOwns(pid,port,clientPort);
  if(process.platform==='linux')return linuxOwns(pid,port,clientPort);
 }catch{}
 return false;
}
// wireproxy's [http] proxy answers 401 to a wrong password and 405 to a method it never forwards, so readiness
// is an answer only a process that read this run's config can give, and nothing is dialled through the tunnel.
// A port that merely accepts connections (another program, or a proxy without these credentials) is not ready.
// Each probe connection walks one explicit state: connecting -> proving -> proven -> sent -> accepted. Nothing is
// written before 'proven' (proveOwner confirmed this connection's server side belongs to the owned child), and a
// status line counts only in 'sent' (the request was written after that proof). Any byte that arrives earlier
// poisons the connection ('rejected'); a timeout, an abort or a socket error never yields a status.
function proxyStatus(port,auth,{signal,ms,owner,connect=net.connect,trace}={}){
 return new Promise((resolve,reject)=>{
  let text='',finished=false,state='connecting';
  const move=next=>{state=next;trace?.push(next)};
  trace?.push(state);
  const socket=connect({host:'127.0.0.1',port});
  const onAbort=()=>finish(Error('tunnel-exited'));
  const timer=setTimeout(()=>finish(null,0),ms);
  function finish(error,status){
   if(finished)return;
   finished=true;
   clearTimeout(timer);
   signal?.removeEventListener('abort',onAbort);
   socket.destroy();
   if(error)reject(error);else resolve(status);
  }
  signal?.addEventListener('abort',onAbort,{once:true});
  socket.setEncoding('latin1');
  socket.on('connect',async()=>{
   if(finished||state!=='connecting')return;
   move('proving');
   let proven=false;
   for(let i=0;i<10&&!finished&&!proven;i++){
    try{proven=await owner.prove({pid:owner.pid,port,clientPort:socket.localPort})===true}catch{proven=false}
    if(!proven&&!finished)await new Promise(r=>setTimeout(r,20));
   }
   if(finished||state!=='proving')return;
   if(!proven){move('rejected');return finish(null,-1)}
   move('proven');
   socket.write('OPTIONS * HTTP/1.1\r\nHost: 127.0.0.1\r\nProxy-Authorization: Basic '+
    Buffer.from(auth).toString('base64')+'\r\nConnection: close\r\n\r\n');
   if(finished||state!=='proven')return;
   move('sent');
  });
  socket.on('data',chunk=>{
   if(finished)return;
   // A reply before the proof, or before this run's request went out, is not an answer to it.
   if(state!=='sent'){move('rejected');return finish(null,-1)}
   text+=chunk;
   const line=/^HTTP\/1\.[01] (\d{3})[ \r]/.exec(text);
   if(line){move('accepted');finish(null,Number(line[1]))}else if(text.length>64||text.includes('\n'))finish(null,0);
  });
  socket.on('error',()=>finish(null,0));
  socket.on('close',()=>finish(null,0));
  if(signal?.aborted)onAbort();
 });
}
function pause(ms,signal){
 return new Promise((resolve,reject)=>{
  const onAbort=()=>{clearTimeout(timer);reject(Error('tunnel-exited'))};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',onAbort);resolve()},ms);
  signal?.addEventListener('abort',onAbort,{once:true});
 });
}
async function waitForPort(port,{timeout=8000,isAlive=()=>true,signal,username,password,pid,proveOwner}={}){
 if(!username||!password)throw Error('invalid-proxy-credentials');
 if(!Number.isInteger(pid)||pid<=0||typeof proveOwner!=='function')throw Error('tunnel-owner-unproven');
 const owner={pid,prove:proveOwner};
 const end=Date.now()+timeout,decoy=username+':'+token(32);
 const gone=()=>signal?.aborted||!isAlive();
 for(;;){
  if(gone())throw Error('tunnel-exited');
  if(Date.now()>=end)throw Error('tunnel-timeout');
  if(await proxyStatus(port,decoy,{signal,ms:Math.max(1,end-Date.now()),owner})===401&&
   await proxyStatus(port,username+':'+password,{signal,ms:Math.max(1,end-Date.now()),owner})===405){
   if(gone())throw Error('tunnel-exited');
   return;
  }
  if(gone())throw Error('tunnel-exited');
  await pause(Math.max(1,Math.min(100,end-Date.now())),signal);
 }
}
const token=n=>crypto.randomBytes(n).toString('base64').replace(/[^A-Za-z0-9]/g,'').slice(0,n);

function createBrowserTunnel({executable,spawnImpl=spawn,onExit=()=>{},allocatePort=freePort,awaitPort=waitForPort,proveOwner=connectionOwnedBy,readyTimeoutMs=8000,stopTimeoutMs=3000}={}){
 let child=null,current=null,stopping=false,stopPending=null,starting=null;
 function available(){try{return !!executable&&fs.statSync(executable).isFile()}catch{return false}}
 async function start(profile){
  if(child||starting||stopPending)throw Error('tunnel-running');
  if(!available())throw Error('tunnel-runtime-missing');
  const attempt={cancelled:false};
  starting=attempt;
  try{
   attempt.done=launch(profile,attempt);
   return await attempt.done;
  }finally{starting=null}
 }
 async function launch(profile,attempt){
  const port=await allocatePort(),username='kinan'+token(10),password=token(32);
  if(attempt.cancelled)throw Error('tunnel-exited');
  const payload=Buffer.from(renderTunnelConfig(profile,{port,username,password}),'utf8');
  if(!payload.length||payload.length>16384)throw Error('tunnel-config-size');
  const frame=Buffer.alloc(payload.length+4);frame.writeUInt32BE(payload.length);payload.copy(frame,4);payload.fill(0);
  let own=null,endProbe,pipeFailed=false,timer;
  const deadlineAt=Date.now()+readyTimeoutMs;
  const ended=new Promise(resolve=>{endProbe=resolve});
  try{
   if(attempt.cancelled)throw Error('tunnel-exited');
   stopping=false;
   own=spawnImpl(executable,['-s','--config-stdin'],{windowsHide:true,stdio:['pipe','ignore','pipe'],shell:false});
   child=own;
   const alive=()=>child===own&&!attempt.cancelled&&!stopping&&!pipeFailed&&own.exitCode==null&&own.signalCode==null;
   const probe=new AbortController();
   const exited=(code,signal)=>{
    if(child!==own)return;
    frame.fill(0);
    child=null;current=null;
    endProbe();
    probe.abort();
    if(!stopping)onExit({code,signal,stderr:''});
   };
   own.once('exit',exited);
   // Failed spawn has no PID and may never emit exit. A failed kill is not proof of exit.
   own.on('error',()=>{if(!own.pid)exited(null,null)});
   own.stderr?.resume();
   if(!own.stdin)throw Error('tunnel-config-pipe-missing');
   const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('tunnel-timeout')),Math.max(1,deadlineAt-Date.now()))});
   let failPipe;
   const pipeFault=new Promise((_,reject)=>{failPipe=reject});
   const sent=new Promise(resolve=>{
    const failed=()=>{pipeFailed=true;probe.abort();failPipe(Error('tunnel-config-pipe'))};
    own.stdin.on('error',failed);
    try{own.stdin.end(frame,()=>{frame.fill(0);resolve()})}catch{failed()}
   });
   await Promise.race([ended,sent,pipeFault,deadline]);
   if(!alive())throw Error('tunnel-exited');

   // A probe supplied by a caller may not observe abort. Exit still wins the race.
   await Promise.race([ended,pipeFault,deadline,awaitPort(port,{timeout:Math.max(1,deadlineAt-Date.now()),isAlive:alive,signal:probe.signal,username,password,pid:own.pid,proveOwner})]);
   if(!alive())throw Error('tunnel-exited');
   current={port,username,password};
   return {...current};
  }catch(error){
   if(!attempt.cancelled)await stopChild();
   throw error;
  }finally{
   // No filesystem cleanup is necessary or attempted. If launch was never
   // handed to a pipe, discard our frame directly.
   clearTimeout(timer);
   if(!own?.stdin)frame.fill(0);
  }
 }
 async function stop(){
  const attempt=starting;
  if(attempt)attempt.cancelled=true;
  await stopChild();
  if(attempt)await attempt.done.catch(()=>{});
 }
 async function stopChild(){
  if(stopPending)return stopPending;
  const own=child;if(!own){current=null;return}
  // Do not report a closed tunnel while its process may still be listening on the configured port.
  stopping=true;current=null;
  stopPending=new Promise((resolve,reject)=>{
   const finish=error=>{clearTimeout(timer);own.removeListener('exit',stopped);error?reject(error):resolve()};
   const stopped=()=>finish();
   const timer=setTimeout(()=>finish(Error('tunnel-stop-unverified')),stopTimeoutMs);
   own.once('exit',stopped);
   try{if(own.kill()===false&&child===own)finish(Error('tunnel-stop-unverified'))}
   catch{if(child===own)finish(Error('tunnel-stop-unverified'))}
  }).finally(()=>{stopPending=null});
  return stopPending;
 }
 return {available,start,stop,running:()=>!!child,credentials:()=>current&&{...current}};
}
module.exports={createBrowserTunnel,renderTunnelConfig,validTunnelProfile,connectionOwnedBy,linuxOwns,windowsOwns,proxyStatus};
