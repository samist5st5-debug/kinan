'use strict';
// A throttled test origin for the resume tests: which validators it sends (strong ETag, weak ETag + Last-Modified,
// Last-Modified only, none), whether it honours ranges, a file that changes (version bump: a new ETag/Last-Modified and
// new bytes, and an If-Range that no longer matches gets the whole new file with 200), and a link that expires (403/410).
// It counts the bytes it sends and remembers every Range / If-Range it was asked for.
const http=require('node:http');
const MiB=1048576;
function bytesFor(version,size){const b=Buffer.allocUnsafe(size);for(let i=0;i<size;i++)b[i]=(i*31+version*101+7)&0xff;return b}
async function createOrigin({size=8*MiB+123,rate=2*MiB,validators='strong',ranges=true}={}){
 const st={version:1,validators,ranges,expired:0,requests:0,served:0,ifRange:[],rangeStarts:[],paths:[]};
 const files=new Map();const body=()=>{if(!files.has(st.version))files.set(st.version,bytesFor(st.version,size));return files.get(st.version)};
 const sockets=new Set();
 const handler=(req,res)=>{
  st.requests++;st.paths.push(req.url);
  if(st.expired&&req.url.startsWith('/f.bin')){res.writeHead(st.expired,{'content-length':0});return res.end()}
  const data=body(),etag=`"v${st.version}"`,lastModified=new Date(Date.UTC(2026,0,st.version)).toUTCString();
  const headers={'content-type':'application/octet-stream'};
  if(st.validators==='strong')headers.etag=etag;
  if(st.validators==='weak'){headers.etag='W/'+etag;headers['last-modified']=lastModified}
  if(st.validators==='lastmod')headers['last-modified']=lastModified;
  const m=st.ranges&&/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');
  if(req.headers['if-range'])st.ifRange.push(req.headers['if-range']);
  const current=req.headers['if-range']===undefined||req.headers['if-range']===etag||req.headers['if-range']===lastModified;
  let start=0,end=data.length-1,status=200;
  if(m&&current){start=+m[1];end=Math.min(+m[2],data.length-1);status=206;headers['content-range']=`bytes ${start}-${end}/${data.length}`;headers['accept-ranges']='bytes';if(end>start)st.rangeStarts.push(start)}
  headers['content-length']=end-start+1;res.writeHead(status,headers);
  let at=start;const began=Date.now();
  const pump=()=>{if(res.destroyed)return;while(at<=end){const allowed=rate?(Date.now()-began)/1000*rate-(at-start):Infinity;if(allowed<16384&&end-at+1>allowed)return void setTimeout(pump,5);const next=Math.min(end+1,at+16384);res.write(data.subarray(at,next));st.served+=next-at;at=next}res.end()};pump();
 };
 const track=srv=>srv.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s))});
 let server=http.createServer(handler);track(server);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const base=`http://127.0.0.1:${server.address().port}`;
 return {st,base,url:base+'/f.bin',bytes:v=>bytesFor(v||st.version,size),size,
  dropAll(){for(const s of sockets)s.destroy()},
  // Off the network (connection refused) until up().
  down(){server.close();for(const s of sockets)s.destroy()},
  up(){return new Promise(r=>{server=http.createServer(handler);track(server);server.listen(port,'127.0.0.1',r)})},
  close(){for(const s of sockets)s.destroy();return new Promise(d=>server.close(()=>d()))}};
}
module.exports={createOrigin,MiB};
