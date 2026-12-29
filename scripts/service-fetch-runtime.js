'use strict';
// Real Chromium network requests against local sockets only. The baseline flag
// diagnoses the bundled Node fetch implementation; it is never used by KINAN.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {app,session,net}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-service-fetch-')));app.disableHardwareAcceleration();
const pause=ms=>new Promise(r=>setTimeout(r,ms));let server,proxy;
const deadline=setTimeout(()=>{console.error('Service network QA timeout');app.exit(1)},30000);
process.on('uncaughtException',e=>{console.error(e.stack);app.exit(1)});
(async()=>{try{
 await app.whenReady();
 const body=Buffer.alloc(2*1024*1024,97);
 server=http.createServer((req,res)=>{
  res.setHeader('Connection','close');
  if(req.url==='/large'){res.writeHead(200,{'Content-Length':body.length});return res.end(body);}
  if(req.url==='/truncated'){res.writeHead(200,{'Content-Length':body.length});return res.end('partial');}
  if(req.url==='/slow')return;
  if(req.url==='/moved'){res.writeHead(302,{Location:'/cookie'});return res.end()}
  res.setHeader('Set-Cookie','service-test=must-not-persist; Path=/');res.end(req.headers.cookie||'no-cookie');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 if(process.argv.includes('--node-baseline')){
  for(let i=0;i<8;i++){const r=await global.fetch(base+'/large');await pause(150);await r.body.cancel();}
  await pause(800);console.log('Node baseline survived this local timing; packaged Windows error remains direct evidence.');
 }else{
  // The in-browser VPN puts every session behind a local proxy that asks for a username and password.
  const PROXY_USER={username:'kinan',password:'tunnel-secret'};let proxied=0;
  proxy=http.createServer((req,res)=>{
   if(req.headers['proxy-authorization']!=='Basic '+Buffer.from(PROXY_USER.username+':'+PROXY_USER.password).toString('base64')){res.writeHead(407,{'Proxy-Authenticate':'Basic realm="kinan-vpn"','Connection':'close'});return res.end()}
   proxied++;
   const headers={...req.headers};delete headers['proxy-authorization'];
   const upstream=http.request(req.url,{method:req.method,headers},answer=>{res.writeHead(answer.statusCode,answer.headers);answer.on('error',()=>res.destroy());answer.pipe(res)});
   upstream.on('error',()=>res.destroy());req.pipe(upstream);
  });
  await new Promise(r=>proxy.listen(0,'127.0.0.1',r));const proxyPort=proxy.address().port;
  const credentialsFor=authInfo=>authInfo.isProxy&&authInfo.port===proxyPort?PROXY_USER:null;
  const sessionFetch=require('../electron/session-fetch.js').createSessionFetch({net,credentialsFor});
  const request=require('../electron/service-fetch').createServiceFetch(session,ses=>ses.setProxy({proxyRules:'http://127.0.0.1:'+proxyPort,proxyBypassRules:'<-loopback>'}),sessionFetch);
  assert.equal(await(await request(base+'/moved')).text(),'no-cookie','Redirects are followed by default');
  const moved=await request(base+'/moved',{redirect:'manual'});assert.equal(moved.status,302);assert.equal(moved.headers.get('location'),base+'/cookie');
  await assert.rejects(request(base+'/moved',{redirect:'error'}));
  assert(proxied>=3,'Service requests went through the proxy');
  const icons=session.fromPartition('kinan-service-fetch-icons');await icons.setProxy({proxyRules:'http://127.0.0.1:'+proxyPort,proxyBypassRules:'<-loopback>'});
  assert.equal((await icons.fetch(base+'/cookie',{credentials:'omit'})).status,407,'session.fetch alone cannot answer the proxy sign-in (the Skipper HTTP 407)');
  assert.equal(await(await sessionFetch(icons,base+'/cookie',{credentials:'omit'})).text(),'no-cookie','Any session behind the proxy signs in');
  await session.defaultSession.cookies.set({url:base,name:'website-secret',value:'keep-private'});
  assert.equal(await(await request(base+'/cookie')).text(),'no-cookie');
  assert.equal(await(await request(base+'/cookie',{credentials:'include'})).text(),'no-cookie','Service requests cannot opt into website cookies');
  assert.equal((await session.fromPartition('kinan-services').cookies.get({url:base})).length,0,'Service response cookies are not persisted');
  assert.equal((await session.defaultSession.cookies.get({url:base}))[0].name,'website-secret');
  for(let i=0;i<8;i++){const r=await request(base+'/large');await pause(100);assert.equal((await r.arrayBuffer()).byteLength,body.length);}
  const ignored=await request(base+'/large');await pause(250);await ignored.body.cancel();
  await assert.rejects(async()=>{const r=await request(base+'/truncated');await r.text();});
  const controller=new AbortController(),pending=request(base+'/slow',{signal:controller.signal});setTimeout(()=>controller.abort(),100);await assert.rejects(pending);
  await assert.rejects(request('file:///private-data'));await assert.rejects(request('https://name:secret@example.test'));
  console.log('PASS Chromium service transport: socket FIN/backpressure, abandoned and truncated bodies, abort, website cookie isolation, no service-cookie persistence, VPN proxy sign-in and manual/error redirects.');
 }
 clearTimeout(deadline);server.closeAllConnections();server.close();proxy?.closeAllConnections();proxy?.close();app.exit(0);
}catch(e){console.error(e.stack);server?.closeAllConnections();server?.close();app.exit(1)}})();
