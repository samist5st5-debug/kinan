'use strict';
// Download speed benchmark (Electron): Chromium's own DownloadItem vs the fast engine (multi-connection)
// vs the fast engine forced to one connection, against a local origin that serves a large file with ranges.
//   electron scripts/fast-download-speed-benchmark.js [--mib=256] [--rate=5] [--runs=1] [--uneven=1]
// --rate is MiB/s PER CONNECTION (0 = unthrottled loopback). Loopback numbers measure KINAN's own overhead
// (writes, progress, connection handling), throttled numbers show the multi-connection gain. --uneven=1 serves every
// third ranged request at a quarter of the rate (a slow path or a busy mirror), which is where a static split stalls.
const {app,session,net}=require('electron');
const http=require('node:http'),fs=require('node:fs'),fsp=fs.promises,os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {createFastDownload,createElectronRequest,createLimiter}=require('../electron/fast-download');
const arg=(name,def)=>{const a=process.argv.find(x=>x.startsWith('--'+name+'='));return a?Number(a.split('=')[1]):def};
const MiB=1048576,size=arg('mib',256)*MiB,rate=arg('rate',0)*MiB,runs=arg('runs',1),uneven=arg('uneven',0);
const userData=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-speed-electron-'));app.setPath('userData',userData);
const payload=crypto.randomBytes(size),expected=crypto.createHash('sha256').update(payload).digest('hex');
const sha=file=>new Promise((resolve,reject)=>{const h=crypto.createHash('sha256');fs.createReadStream(file).on('data',d=>h.update(d)).on('end',()=>resolve(h.digest('hex'))).on('error',reject)});
let requests=0,peak=0,open=0,sockets=0,ranged=0;
function serve(req,res){
  requests++;open++;const slow=uneven&&/bytes=/.test(req.headers.range||'')&&(++ranged%3===2);const speed=slow?rate/4:rate;peak=Math.max(peak,open);res.on('close',()=>open--);
  const m=/bytes=(\d+)-(\d*)/.exec(req.headers.range||'');const start=m?+m[1]:0,end=m&&m[2]!==''?Math.min(+m[2],size-1):size-1;
  res.writeHead(m?206:200,{'content-length':end-start+1,'content-type':'application/octet-stream','accept-ranges':'bytes',etag:'"speed"',
    'content-disposition':'attachment; filename="big.exe"',...(m?{'content-range':`bytes ${start}-${end}/${size}`}:{})});
  let at=start;const began=Date.now(),piece=256*1024;
  const pump=()=>{
    while(at<=end){
      if(speed){const allowed=(Date.now()-began)/1000*speed-(at-start);if(allowed<piece&&end-at+1>allowed){return void setTimeout(pump,10)}}
      const next=Math.min(end+1,at+piece);const ok=res.write(payload.subarray(at,next));at=next;if(!ok)return void res.once('drain',pump);
    }
    res.end();
  };pump();
}
app.whenReady().then(async()=>{
  const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'kinan-speed-'));const server=http.createServer(serve);server.on('connection',()=>sockets++);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/big.exe';
  const ses=session.fromPartition('speed-benchmark');const results=[];
  const timed=async(name,fn)=>{for(let n=0;n<runs;n++){const file=path.join(dir,name+'-'+n+'.bin');requests=0;peak=0;sockets=0;ranged=0;const t=performance.now();await fn(file);const ms=Math.round(performance.now()-t);
    if(await sha(file)!==expected)throw Error(name+' hash mismatch');await fsp.rm(file,{force:true});results.push({name,ms,MiBs:+(size/MiB/(ms/1000)).toFixed(1),requests,peakConnections:peak,tcpConnections:sockets})}};
  try{
    await timed('chromium',file=>new Promise((resolve,reject)=>{ses.once('will-download',(_e,item)=>{item.setSavePath(file);item.once('done',(_x,s)=>s==='completed'?resolve():reject(Error(s)))});ses.downloadURL(url)}));
    const fast=(opts)=>file=>createFastDownload({url,dest:file,request:createElectronRequest(net,ses),limiter:createLimiter(12,{perHost:opts.perHost||8}),...opts}).start();
    await timed('fast-1conn',fast({connections:1,minSegmentBytes:size}));
    await timed('fast-default',fast({}));
    if(process.env.KINAN_BENCH_EXTRA){await timed('fast-ramp2',fast({initialConnections:2}));await timed("fast-4host",fast({perHost:4}))}
    console.log(JSON.stringify({platform:process.platform,MiB:size/MiB,ratePerConnMiBs:rate/MiB,uneven:!!uneven,results},null,1));
  }finally{server.close();await fsp.rm(dir,{recursive:true,force:true});await fsp.rm(userData,{recursive:true,force:true}).catch(()=>{})}
}).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
