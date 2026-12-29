'use strict';
// Synthetic loopback bytes, no real media or accounts.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {parseMPD,DASHDownload,DirectDownload}=require('../electron/media-download.js');
const bytes=Buffer.from('INITIDX0VID1IDX1VID2OTHER');
const mpd=(list,representation='<Representation id="v" bandwidth="1"><BaseURL>track.bin</BaseURL></Representation>')=>'<MPD type="static"><Period><AdaptationSet mimeType="video/mp4">'+list+representation+'</AdaptationSet></Period></MPD>';
const inherited='<SegmentList timescale="10" duration="20"><Initialization range="0-3"/><SegmentURL mediaRange="8-11" indexRange="4-7"/><SegmentURL mediaRange="16-19" indexRange="12-15"/></SegmentList>';
const mediaURL='http://127.0.0.1:1/manifest.mpd';
const cases=[];
const test=(name,fn)=>cases.push([name,fn]);
test('inheritance, byte ranges, initialization and duration',()=>{
 const p=parseMPD(mpd(inherited),mediaURL).video;
 assert.equal(p.map,'http://127.0.0.1:1/track.bin');
 assert.deepEqual(p.mapRange,{start:0,length:4});
 assert.deepEqual(p.segments,[{url:'http://127.0.0.1:1/track.bin',range:{start:8,length:4},duration:2},{url:'http://127.0.0.1:1/track.bin',range:{start:16,length:4},duration:2}]);
 const singleQuote=parseMPD(mpd(inherited.replaceAll('"',"'")),mediaURL).video;assert.deepEqual(singleQuote,p);
 const override=parseMPD(mpd(inherited,'<Representation id="v"><BaseURL>track.bin</BaseURL><SegmentList duration="10"><SegmentURL mediaRange="16-19"/></SegmentList></Representation>'),mediaURL).video;
 assert.deepEqual(override.mapRange,{start:0,length:4});assert.deepEqual(override.segments,[{url:'http://127.0.0.1:1/track.bin',range:{start:16,length:4},duration:1}]);
});
test('invalid/ambiguous indexes and ranges fail closed',()=>{
 for(const bad of ['9-1','x-2','0-9007199254740991','-1-2','2-2x','9007199254740992-9007199254740993']){
  assert.throws(()=>parseMPD(mpd('<SegmentList><SegmentURL media="track.bin" mediaRange="'+bad+'"/></SegmentList>'),mediaURL),/media-range/);
 }
 assert.throws(()=>parseMPD(mpd('<SegmentList><SegmentURL media="track.bin" indexRange="0-1"/></SegmentList>'),mediaURL),/media-.*range/);
 assert.throws(()=>parseMPD(mpd('<SegmentList><Initialization range="0-x"/><SegmentURL media="track.bin"/></SegmentList>'),mediaURL),/media-range/);
 assert.throws(()=>parseMPD(mpd('<ContentProtection/>'+inherited),mediaURL),/media-encrypted/);
 assert.throws(()=>parseMPD(mpd(inherited).replace('static','dynamic'),mediaURL),/media-live/);
});
test('actual loopback range saves only requested bytes; wrong server response refuses publication',async()=>{
 let mode='good',calls=[];
 const server=http.createServer((req,res)=>{
  if(req.url==='/manifest.mpd'){res.end(mpd(inherited));return}
  if(req.url!=='/track.bin'){res.writeHead(404);res.end();return}
  calls.push(req.headers.range||'no-range');
  const m=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');
  if(!m||mode==='ignore'){res.writeHead(200);res.end(bytes);return}
  const start=+m[1],end=+m[2];
  const claimedEnd=mode==='bad-header'?end+1:end;
  const body=mode==='short'?bytes.subarray(start,end):bytes.subarray(start,end+1);
  res.writeHead(206,{'Content-Range':'bytes '+start+'-'+claimedEnd+'/'+bytes.length});
  res.end(body);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-media-integrity-'));
 try{
  for(const type of ['good','ignore','bad-header','short']){
   mode=type;calls=[];
   const d=new DASHDownload({url:'http://127.0.0.1:'+server.address().port+'/manifest.mpd',fetchImpl:fetch});
   await d.prepare();const output=path.join(dir,type+'.mp4');d.setSavePath(output);await d.start();
   if(type==='good'){assert.equal(d.getState(),'completed');assert.deepEqual(fs.readFileSync(output),Buffer.from('INITVID1VID2'));assert.deepEqual(calls,['bytes=0-3','bytes=8-11','bytes=16-19']);}
   else{assert.equal(d.getState(),'interrupted',type);assert(!fs.existsSync(output));assert(!fs.readdirSync(dir).some(x=>x.endsWith('.part')));}
  }
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true})}
});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('direct preparation has a finite header deadline and cancels late ignored-abort response',async()=>{
 let aborted=false,cancelled=0;
 const d=new DirectDownload({url:mediaURL,fetchImpl:async(_u,o)=>{o.signal.addEventListener('abort',()=>aborted=true);await delay(65);return new Response(new ReadableStream({cancel(){cancelled++}}),{headers:{'Content-Type':'video/mp4'}})}});
 const result=await Promise.race([d.prepare(20).then(()=> 'success',e=>e.message),delay(100).then(()=> 'unbounded')]);
 assert.equal(result,'media-prepare-timeout');await delay(80);assert(aborted);assert.equal(cancelled,1);assert.equal(d.response,null);
});
test('actual HTTP header deadline closes stalled request; prepared response stays live until cancelled',async()=>{
 const closed=new Set();let started=0;
 const server=http.createServer((req,res)=>{
  started++;res.on('close',()=>closed.add(req.url));
  if(req.url==='/ready'){res.writeHead(200,{'Content-Type':'video/mp4'});res.flushHeaders()}
  // /stalled never responds; /ready intentionally remains open after its headers.
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const waitClose=async url=>{for(let i=0;i<30&&!closed.has(url);i++)await delay(20);assert(closed.has(url),url+' socket closed')};
 try{
  const ready=new DirectDownload({url:base+'/ready',fetchImpl:fetch});
  await ready.prepare(150);await delay(180);assert(!ready.controller.signal.aborted);assert(!closed.has('/ready'));ready.cancel();await waitClose('/ready');
  const stalled=new DirectDownload({url:base+'/stalled',fetchImpl:fetch});
  await assert.rejects(stalled.prepare(100),/media-prepare-timeout/);assert(stalled.controller.signal.aborted);await waitClose('/stalled');
  assert.equal(started,2);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
});
const callSaveTracks=()=>{
 const source=fs.readFileSync(path.join(__dirname,'../electron/page-actions.js'),'utf8');
 const start=source.indexOf('async function saveTracks('),end=source.indexOf('async function saveMedia(',start);
 assert(start>=0&&end>start);
 return new Function('env','with(env){'+source.slice(start,end)+';return saveTracks}')
};
test('actual two-track path cleans both responses before ownership is handed off',async()=>{
 const invoke=callSaveTracks();
 for(const mode of ['audio-error','audio-timeout','lost-before','cancel','lost-during-dialog','dialog-error','success']){
  let cancelled=0,dialogCalls=0,tracked=0,errors=0,videoPrepared=false;
  const items=[];
  class TestDirect extends DirectDownload{
   constructor(o){super(o);items.push(this);}
   prepare(){return super.prepare(20);}
  }
  const wc={session:{},getURL:()=>mediaURL,getTitle:()=> 'fixture'};
  const env={
   liveContents:()=>wc,youTubeMedia:()=>false,mediaWebURL:()=>true,
   sessionFetch:(_session,address,{signal})=>{
    const audio=address.endsWith('/audio');
    if(audio&&mode==='audio-timeout')return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
    const body=new ReadableStream({cancel(){cancelled++;}});
    if(!audio)videoPrepared=true;
    return Promise.resolve(new Response(body,{status:audio&&mode==='audio-error'?503:200,headers:{'Content-Type':audio?'audio/mp4':'video/mp4'}}));
   },
   cleanPageTitle:x=>x,DirectDownload:TestDirect,ownsPage:()=>mode!=='lost-before'&&!(mode==='lost-during-dialog'&&dialogCalls),
   JoinedDownload:class{once(){}async start(){}},
   dialog:{showSaveDialog:async()=>{dialogCalls++;if(mode==='dialog-error')throw Error('fixture');return{canceled:mode==='cancel',filePath:'/synthetic/out.mp4'}}},
   app:{getPath:()=>'/synthetic'},nativeText:x=>x,path,trackDownload:()=>tracked++,tellShell:()=>errors++,mediaErrorKey:x=>x.message,fileErrorCode:x=>x.message,console:{warn(){}}
  };
  const result=await Promise.race([invoke(env)({}, {}, mediaURL+'/video',mediaURL+'/audio'),delay(100).then(()=> 'unbounded')]);
  assert(videoPrepared);assert.equal(result,mode==='success',mode);
  if(mode==='success'){assert.equal(tracked,1);assert(!items.some(x=>x.cancelled));for(const i of items)i.cancel();continue}
  assert.equal(tracked,0,mode);assert(items.every(x=>x.controller.signal.aborted),mode);
  const expected=mode==='audio-timeout'?1:2;
  assert.equal(cancelled,expected,mode);
  if(['audio-error','audio-timeout','lost-before'].includes(mode))assert.equal(dialogCalls,0,mode);
  if(['audio-error','audio-timeout','dialog-error'].includes(mode))assert.equal(errors,1,mode);
 }
});
(async()=>{let fail=0;for(const [name,fn] of cases){try{await fn();console.log('PASS',name)}catch(e){fail++;console.error('FAIL',name,e.message)}}process.exitCode=fail?1:0})().catch(e=>{console.error(e);process.exitCode=1});
