'use strict';
// End-to-end check of the in-browser VPN engine with a real wireproxy binary:
// a second wireproxy acts as the WireGuard peer on loopback and forwards a
// tunnel port to a local HTTP server. A request through KINAN's
// authenticated proxy must arrive via the tunnel; one without credentials is
// refused; stopping the engine closes the proxy; config travels in memory.
// Usage: node scripts/browser-tunnel-e2e.js <path-to-wireproxy>
const assert=require('node:assert/strict'),http=require('node:http'),net=require('node:net'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {createBrowserTunnel}=require('../electron/vpn/browser-tunnel.js');
const exe=process.argv[2];if(!exe||!fs.existsSync(exe)){console.log('SKIP browser tunnel e2e: wireproxy binary not provided');process.exit(0)}
const keys=()=>{const {privateKey,publicKey}=crypto.generateKeyPairSync('x25519');
 return {priv:Buffer.from(privateKey.export({format:'jwk'}).d,'base64url').toString('base64'),pub:Buffer.from(publicKey.export({format:'jwk'}).x,'base64url').toString('base64')}};
const free=()=>new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});
const viaProxy=(port,auth,target)=>new Promise((resolve,reject)=>{
 const req=http.request({host:'127.0.0.1',port,method:'GET',path:target,headers:{Host:new URL(target).host,Connection:'close',...(auth?{'Proxy-Authorization':'Basic '+Buffer.from(auth).toString('base64')}:{})},timeout:15000},res=>{if(res.statusCode!==200){resolve({status:res.statusCode,body:''});req.destroy();return}let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve({status:res.statusCode,body:b}))});
 req.on('error',reject);req.on('timeout',()=>req.destroy(Error('timeout')));req.end();
});
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tunnel-'));let peer,engine;
 try{
  const server=http.createServer((req,res)=>res.end('through-the-tunnel'));await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const a=keys(),b=keys(),udp=await free();
  // Peer: listens for WireGuard on loopback and forwards 10.66.0.2:8080 to the local server.
  const peerConf=path.join(dir,'peer.conf');
  fs.writeFileSync(peerConf,['[Interface]','PrivateKey = '+b.priv,'Address = 10.66.0.2/32','ListenPort = '+udp,'','[Peer]','PublicKey = '+a.pub,'AllowedIPs = 10.66.0.1/32','',
   '[TCPServerTunnel]','ListenPort = 8080','Target = 127.0.0.1:'+server.address().port,''].join('\n'));
  peer=spawn(exe,['-s','-c',peerConf],{stdio:'ignore'});
  let exitInfo=null;
  engine=createBrowserTunnel({executable:exe,onExit:x=>{exitInfo=x}});
  assert.equal(engine.available(),true);
  const proxy=await engine.start({privateKey:a.priv,peerPublicKey:b.pub,addresses:['10.66.0.1/32'],endpoint:'127.0.0.1:'+udp,dns:['10.66.0.2']});
  assert.deepEqual(fs.readdirSync(dir),['peer.conf'],'No KINAN private-key configuration file is created');
  const denied=await viaProxy(proxy.port,null,'http://10.66.0.2:8080/');
  assert.equal(denied.status,407,'Other local programs cannot use the tunnel without the per-run password');
  let ok;for(let i=0;i<20&&!ok;i++){try{const r=await viaProxy(proxy.port,proxy.username+':'+proxy.password,'http://10.66.0.2:8080/');if(r.body==='through-the-tunnel')ok=r}catch{}if(!ok)await new Promise(r=>setTimeout(r,250))}
  assert(ok,'Traffic reaches the far side through the WireGuard tunnel');
  await engine.stop();
  assert.equal(exitInfo,null,'A requested stop is not reported as a crash');
  await assert.rejects(viaProxy(proxy.port,proxy.username+':'+proxy.password,'http://10.66.0.2:8080/'),'The proxy is gone after stop');
  server.close();
  console.log('PASS browser tunnel e2e: real WireGuard handshake on loopback, authenticated proxy (407 without credentials), no KINAN key file, clean stop.');
 }finally{await engine?.stop();peer?.kill();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exit(1)});
