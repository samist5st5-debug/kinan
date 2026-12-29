'use strict';
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const exe=path.resolve(process.argv[2]||'build/vpn/wireproxy.exe');
const cwd=path.dirname(exe);
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex'),require('./build-wireproxy-memory').WIREPROXY.exeSha256);
const pk=Buffer.alloc(32,11).toString('base64'), pub=Buffer.alloc(32,22).toString('base64'), psk=Buffer.alloc(32,33).toString('base64');
const plain=['[Interface]','PrivateKey = '+pk,'Address = 10.1.2.3/32','DNS = 127.0.0.1','MTU = 1280','','[Peer]','PublicKey = '+pub,'PresharedKey = '+psk,'Endpoint = 127.0.0.1:9','AllowedIPs = 0.0.0.0/0, ::/0','PersistentKeepalive = 25','','[http]','BindAddress = 127.0.0.1:54321','Username = kinanSynthetic','Password = fakeTestingPasswordNeverReal',''].join('\n');
function frame(s){const b=Buffer.from(s),h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b])}
const complete=frame(plain);
function run(name,parts,args=[],shouldPass=false){return new Promise((resolve,reject)=>{
 const c=spawn(exe,['--configtest','--config-stdin',...args],{cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
 let stdout='',stderr='';
 const timer=setTimeout(()=>{c.kill();reject(Error('timeout '+name))},5000);
 c.stdout.on('data',d=>stdout+=d);c.stderr.on('data',d=>stderr+=d);
 c.stdin.on('error',()=>{});c.on('error',err=>{clearTimeout(timer);reject(err)});
 c.on('close',code=>{clearTimeout(timer);try{
  assert.equal(code===0,shouldPass,name);assert.equal(stdout.includes('Config OK'),shouldPass,name);
  for(const s of [pk,pub,psk,'fakeTestingPasswordNeverReal','BAD_PRIVATE_KEY_MARKER'])assert(!stdout.includes(s)&&!stderr.includes(s),name+' leaked secret');
  console.log('PASS '+name+' exit '+code);resolve();
 }catch(e){reject(e)}});
 for(const p of parts)c.stdin.write(p);c.stdin.end();
})}
(async()=>{const pre=fs.readdirSync(cwd).sort();await run('full config with optional PSK',[complete],[],true);await run('split frame',[complete.subarray(0,1),complete.subarray(1,14),complete.subarray(14)],[],true);
await run('no PSK',[frame(plain.replace('PresharedKey = '+psk+'\n',''))],[],true);
await run('empty',[]);await run('truncated',[complete.subarray(0,35)]);await run('trailing',[complete,Buffer.from('!')]);await run('oversize',[Buffer.alloc(16389)]);
await run('invalid private key no secret logged',[frame(plain.replace(pk,'BAD_PRIVATE_KEY_MARKER'))]);
await run('WGConfig prohibited',[frame('WGConfig = never-read.ini\n'+plain)]);
await run('STDIOTunnel prohibited',[frame(plain+'\n[STDIOTunnel]\nTarget = 127.0.0.1:9\n')]);
await run('external TLS files prohibited',[frame(plain+'CertFile = forbidden.pem\n')]);
await run('file argument conflict',[complete],['--config','never-read.ini']);await run('daemon argument conflict',[complete],['--daemon']);
assert.deepEqual(fs.readdirSync(cwd).sort(),pre,'new file residue in QA cwd');console.log('PASS no new files in isolated work directory');
})().catch(e=>{console.error(e.message);process.exitCode=1});
