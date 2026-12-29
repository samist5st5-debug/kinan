'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');
const {EventEmitter,once}=require('node:events');
const {markFromInternet}=require('./media-download.js');

// Join a video-only and an audio-only fragmented MP4 (what X, Instagram and HLS/DASH players fetch as two tracks)
// into one MP4 with both tracks, without re-encoding: one moov holding both traks and both trex (the audio track
// renumbered to 2), then every fragment (moof + mdat) of both files in decode-time order, the audio fragments' tfhd
// renumbered and every mfhd numbered in turn. A plain (non-fragmented) or MPEG-TS file is refused: the caller keeps
// the two files as before.
const CONTAINERS=new Set(['moov','trak','mdia','minf','stbl','mvex','moof','traf','edts']);
function boxes(buf,start=0,end=buf.length){
 const out=[];let at=start;
 while(at+8<=end){
  let size=buf.readUInt32BE(at),head=8;const type=buf.toString('latin1',at+4,at+8);
  if(size===1){if(at+16>end)throw Error('mp4-box');size=Number(buf.readBigUInt64BE(at+8));head=16}else if(size===0)size=end-at;
  if(size<head||at+size>end)throw Error('mp4-box');
  out.push({type,start:at,head,end:at+size});at+=size;
 }
 if(at!==end)throw Error('mp4-box');
 return out;
}
const box=(type,parts)=>{const body=Buffer.concat(parts),head=Buffer.alloc(8);head.writeUInt32BE(8+body.length);head.write(type,4,'latin1');return Buffer.concat([head,body])};
const find=(buf,b,type)=>boxes(buf,b.start+b.head,b.end).find(x=>x.type===type);
// A copy of box b with every leaf passed through edit(type, body copy) and containers rebuilt around them.
function rebuild(buf,b,edit){
 if(CONTAINERS.has(b.type))return box(b.type,boxes(buf,b.start+b.head,b.end).map(c=>rebuild(buf,c,edit)).filter(Boolean));
 const body=Buffer.from(buf.subarray(b.start+b.head,b.end));
 const out=edit(b.type,body);return out===null?null:box(b.type,[out||body]);
}
function timescale(buf,trak){const mdhd=find(buf,find(buf,trak,'mdia'),'mdhd');const v=buf[mdhd.start+mdhd.head];return buf.readUInt32BE(mdhd.start+mdhd.head+(v===1?20:12))}
function movieScale(buf,moov){const mvhd=find(buf,moov,'mvhd');const v=buf[mvhd.start+mvhd.head];return buf.readUInt32BE(mvhd.start+mvhd.head+(v===1?20:12))}
function parse(buf,kind){
 const top=boxes(buf),moov=top.find(b=>b.type==='moov');
 if(!moov||!find(buf,moov,'mvex'))throw Error('mp4-not-fragmented');
 const traks=boxes(buf,moov.start+moov.head,moov.end).filter(b=>b.type==='trak');
 const handler=t=>{const hdlr=find(buf,find(buf,t,'mdia'),'hdlr');return buf.toString('latin1',hdlr.start+hdlr.head+8,hdlr.start+hdlr.head+12)};
 const trak=traks.find(t=>handler(t)===(kind==='video'?'vide':'soun'));
 if(!trak||traks.length!==1)throw Error('mp4-tracks');
 const fragments=[];
 for(const b of top){
  if(b.type==='moof'){
   const traf=find(buf,b,'traf'),tfdt=traf&&find(buf,traf,'tfdt'),tfhd=traf&&find(buf,traf,'tfhd');let time=0;
   // An absolute base-data-offset would point into the old file once the fragment moves.
   if(!tfhd||buf.readUInt32BE(tfhd.start+tfhd.head)&1)throw Error('mp4-base-offset');
   if(tfdt){const v=buf[tfdt.start+tfdt.head];time=v===1?Number(buf.readBigUInt64BE(tfdt.start+tfdt.head+4)):buf.readUInt32BE(tfdt.start+tfdt.head+4)}
   fragments.push({moof:b,data:[],time});
  }else if(b.type==='mdat'&&fragments.length)fragments.at(-1).data.push(b);
 }
 if(!fragments.length)throw Error('mp4-not-fragmented');
 return {buf,top,moov,trak,fragments,scale:timescale(buf,trak),movie:movieScale(buf,moov)};
}
function join(videoBuf,audioBuf){
 const v=parse(videoBuf,'video'),a=parse(audioBuf,'audio');
 const setTrack=(id,offset)=>body=>{body.writeUInt32BE(id,offset);return body};
 const tkhdId=(body,id)=>{body.writeUInt32BE(id,body[0]===1?20:12);return body};
 // Edit lists count in the movie timescale: the audio file's are moved to the video file's movie timescale.
 const elst=body=>{if(a.movie===v.movie)return body;const ver=body[0],n=body.readUInt32BE(4),size=ver===1?20:12;
  for(let i=0;i<n;i++){const at=8+i*size;if(ver===1)body.writeBigUInt64BE(BigInt(Math.round(Number(body.readBigUInt64BE(at))*v.movie/a.movie)),at);else body.writeUInt32BE(Math.round(body.readUInt32BE(at)*v.movie/a.movie)>>>0,at)}return body};
 const videoTrak=rebuild(v.buf,v.trak,(type,body)=>type==='tkhd'?tkhdId(body,1):undefined);
 const audioTrak=rebuild(a.buf,a.trak,(type,body)=>type==='tkhd'?tkhdId(body,2):type==='elst'?elst(body):undefined);
 const trex=(p,id)=>{const t=find(p.buf,find(p.buf,p.moov,'mvex'),'trex');return rebuild(p.buf,t,(type,body)=>setTrack(id,4)(body))};
 const mvex=box('mvex',[...(()=>{const mehd=find(v.buf,find(v.buf,v.moov,'mvex'),'mehd');return mehd?[Buffer.from(v.buf.subarray(mehd.start,mehd.end))]:[]})(),trex(v,1),trex(a,2)]);
 const mvhd=rebuild(v.buf,find(v.buf,v.moov,'mvhd'),(type,body)=>{body.writeUInt32BE(3,body.length-4);return body});
 const moov=box('moov',[mvhd,videoTrak,audioTrak,mvex]);
 const ftyp=v.top.find(b=>b.type==='ftyp');
 const all=[...v.fragments.map(f=>({...f,p:v,id:1,t:f.time/v.scale})),...a.fragments.map(f=>({...f,p:a,id:2,t:f.time/a.scale}))].sort((x,y)=>x.t-y.t||x.id-y.id);
 let seq=0;
 const parts=[ftyp?Buffer.from(v.buf.subarray(ftyp.start,ftyp.end)):box('ftyp',[Buffer.from('isom\0\0\x02\0isomiso6mp41','latin1')]),moov];
 for(const f of all){
  seq++;parts.push(rebuild(f.p.buf,f.moof,(type,body)=>type==='mfhd'?setTrack(seq,4)(body):type==='tfhd'?setTrack(f.id,4)(body):undefined));
  for(const d of f.data)parts.push(f.p.buf.subarray(d.start,d.end));
 }
 return Buffer.concat(parts);
}
const MAX_MERGE=1536*1024*1024;
async function mergeFiles(videoPath,audioPath,outPath,fsPromises=fs.promises){
 const [vs,as]=await Promise.all([fsPromises.stat(videoPath),fsPromises.stat(audioPath)]);
 if(vs.size+as.size>MAX_MERGE)throw Error('mp4-too-large'); // shortcut: joined in memory; past 1.5 GB the two files stay apart
 const joined=join(await fsPromises.readFile(videoPath),await fsPromises.readFile(audioPath));
 // Unique name, opened exclusively before any bytes are written: a pre-existing file at a
 // colliding name is never truncated or removed — another name is tried. Ownership starts
 // at the successful open, so a write that fails part-way (ENOSPC) still cleans up the
 // partial temporary this call created, and nothing else.
 let temp=null,created=false;
 try{
  for(let attempt=0;;attempt++){
   temp=outPath+'.kinan-join-'+process.pid+'-'+crypto.randomBytes(8).toString('hex')+'.part';
   let handle;
   try{handle=await fsPromises.open(temp,'wx',0o600)}
   catch(error){if(error?.code!=='EEXIST'||attempt>=7)throw error;continue}
   created=true;
   try{await handle.writeFile(joined)}finally{await handle.close()}
   break;
  }
  // Publish without replacing anything: link() refuses a destination that appeared while
  // the tracks were downloading or joining, so that file keeps its bytes and the caller
  // falls back to keeping both tracks instead of reporting a false completion.
  await fsPromises.link(temp,outPath);
  created=false;
  await fsPromises.rm(temp,{force:true}).catch(()=>{});
 }catch(error){if(created)await fsPromises.rm(temp,{force:true}).catch(()=>{});throw error}
}
// One download for the downloads list made of a video and an audio download: both are fetched to temporary files
// beside the chosen name, joined into it, and the two removed. If they cannot be joined, the video keeps the chosen
// name and the audio is kept beside it as "<name>.audio.<ext>" (as before), and «joinFailed» is set.
class JoinedDownload extends EventEmitter{
 constructor(video,audio){super();this.video=video;this.audio=audio;this.state='progressing';this.savePath='';this.cancelled=false;this.joinFailed=false;
  for(const part of [video,audio])part.on('updated',()=>this.emit('updated',{},'progressing'))}
 getFilename(){return this.video.getFilename()}getURL(){return this.video.getURL()}getURLChain(){return this.video.getURLChain()}getMimeType(){return 'video/mp4'}
 getTotalBytes(){return (this.video.getTotalBytes()||0)+(this.audio.getTotalBytes()||0)}getReceivedBytes(){return (this.video.getReceivedBytes()||0)+(this.audio.getReceivedBytes()||0)}
 getSavePath(){return this.savePath}isPaused(){return !!this.video.isPaused?.()}canResume(){return !!this.video.canResume?.()}getState(){return this.state}
 setSavePath(file){this.savePath=file}setSaveDialogOptions(){throw Error('media-explicit-save-required')}
 pause(){this.video.pause?.();this.audio.pause?.();this.emit('updated',{},'progressing')}resume(){this.video.resume?.();this.audio.resume?.();this.emit('updated',{},'progressing')}
 cancel(){this.cancelled=true;this.video.cancel?.();this.audio.cancel?.()}
 async start(){
  if(!this.savePath||this.started)throw Error('media-not-prepared');this.started=true;
  const stamp='.kinan-'+process.pid+'-'+crypto.randomBytes(8).toString('hex'),videoFile=this.savePath+stamp+'.video',audioFile=this.savePath+stamp+'.audio';
  const run=(part,file)=>{part.setSavePath(file);const done=once(part,'done');void part.start();return done.then(([,state])=>state)};
  const [vState,aState]=await Promise.all([run(this.video,videoFile),run(this.audio,audioFile)]);
  const drop=f=>fs.promises.rm(f,{force:true}).catch(()=>{});
  if(vState!=='completed'||aState!=='completed'){await drop(videoFile);await drop(audioFile);this.state=this.cancelled?'cancelled':'interrupted';this.error=this.video.error||this.audio.error;this.emit('done',{},this.state);return}
  try{await mergeFiles(videoFile,audioFile,this.savePath);await drop(videoFile);await drop(audioFile);await markFromInternet(this.savePath,this.video.getURL(),this.video.headers?.Referer)}
  catch{
   // The tracks could not be joined: keep both. A rename that fails must not discard the other
   // track or report completed — the unrenamed file stays where it is and the state says so.
   this.joinFailed=true;
   const ext=this.audio.plan?.extension||'m4a';
   const audioPath=this.savePath.replace(/(\.[a-z0-9]{2,5})?$/i,'')+'.audio.'+ext;
   // Publish the audio without replacing anything: link() refuses an existing destination,
   // so a sidecar name that appeared during the transfer keeps its file, both tracks stay
   // where they are, and the state below says interrupted instead of completed.
   const audioKept=await fs.promises.link(audioFile,audioPath)
    .then(async()=>{await drop(audioFile);return true},()=>false);
   // Same no-replace rule for the video itself: a destination that appeared meanwhile
   // keeps its file, the video track stays where it is, and the state says interrupted.
   const videoKept=audioKept?await fs.promises.link(videoFile,this.savePath)
    .then(async()=>{await drop(videoFile);return true},()=>false):false;
   if(!videoKept||!audioKept){
    this.state=this.cancelled?'cancelled':'interrupted';
    this.error='media-join-keep-failed';
    this.emit('done',{},this.state);return;
   }
  }
  this.state='completed';this.emit('done',{},'completed');
 }
}

// Cut a fragmented MP4 (one track, or a joined two-track file) to a time range without re-encoding:
// the fragments overlapping the range stay, each track's decode times (tfdt) are rebased to its first
// kept fragment, and the header durations follow the kept span. Cutting is on fragment boundaries, so
// the clip can start up to one fragment early. A plain (non-fragmented) file is refused: the caller
// says so instead of guessing. Edit lists are dropped: they would shift the rebased fragments.
function trimFragmented(buf,clip){
 const top=boxes(buf),moov=top.find(b=>b.type==='moov');
 if(!moov||!find(buf,moov,'mvex'))throw Error('mp4-not-fragmented');
 const traks=boxes(buf,moov.start+moov.head,moov.end).filter(b=>b.type==='trak');
 if(!traks.length||traks.length>2)throw Error('mp4-tracks');
 const trackId=t=>{const tkhd=find(buf,t,'tkhd');return buf.readUInt32BE(tkhd.start+tkhd.head+(buf[tkhd.start+tkhd.head]===1?20:12))};
 const scales=new Map(traks.map(t=>[trackId(t),timescale(buf,t)]));
 const movie=movieScale(buf,moov);
 const fragments=[];
 for(const b of top){
  if(b.type==='moof'){
   const parts=[];
   for(const traf of boxes(buf,b.start+b.head,b.end).filter(x=>x.type==='traf')){
    const tfhd=find(buf,traf,'tfhd'),tfdt=find(buf,traf,'tfdt');
    if(!tfhd||buf.readUInt32BE(tfhd.start+tfhd.head)&1)throw Error('mp4-base-offset');
    const id=buf.readUInt32BE(tfhd.start+tfhd.head+4);
    let time=0;
    if(tfdt){const v=buf[tfdt.start+tfdt.head];time=v===1?Number(buf.readBigUInt64BE(tfdt.start+tfdt.head+4)):buf.readUInt32BE(tfdt.start+tfdt.head+4)}
    parts.push({id,time});
   }
   if(!parts.length)throw Error('mp4-not-fragmented');
   fragments.push({moof:b,data:[],parts});
  }else if(b.type==='mdat'&&fragments.length)fragments.at(-1).data.push(b);
 }
 if(!fragments.length)throw Error('mp4-not-fragmented');
 // Each fragment's end is the next fragment of the same track; the last one borrows the previous length.
 const starts=new Map();
 for(const f of fragments)for(const part of f.parts){
  if(!starts.has(part.id))starts.set(part.id,[]);
  starts.get(part.id).push(part.time/(scales.get(part.id)||1));
 }
 const span=(id,at)=>{const list=starts.get(id)||[];const i=list.indexOf(at);
  return i>=0&&i+1<list.length?list[i+1]-at:i>0?at-list[i-1]:10};
 const kept=fragments.filter(f=>f.parts.some(part=>{
  const scale=scales.get(part.id)||1,at=part.time/scale;
  return at<clip.end&&at+span(part.id,at)>clip.start;
 }));
 if(!kept.length)throw Error('media-clip-empty');
 const firstAt=new Map(),lastEnd=new Map();
 for(const f of kept)for(const part of f.parts){
  const scale=scales.get(part.id)||1,at=part.time/scale;
  if(!firstAt.has(part.id)||at<firstAt.get(part.id))firstAt.set(part.id,at);
  const end=at+span(part.id,at);
  if(!lastEnd.has(part.id)||end>lastEnd.get(part.id))lastEnd.set(part.id,end);
 }
 const keptSeconds=Math.max(...[...firstAt.keys()].map(id=>lastEnd.get(id)-firstAt.get(id)),0.1);
 const setDuration=(body,seconds,scale)=>{const value=Math.max(1,Math.round(seconds*scale));
  if(body[0]===1)body.writeBigUInt64BE(BigInt(value),24);else body.writeUInt32BE(value>>>0,16);return body};
 const editMoov=(type,body)=>{
  if(type==='mvhd'||type==='mehd')return setDuration(body,keptSeconds,movie);
  if(type==='tkhd')return setDuration(body,keptSeconds,movie);
  if(type==='mdhd'){const scale=body.readUInt32BE(body[0]===1?20:12);return setDuration(body,keptSeconds,scale)}
  return undefined;
 };
 const newMoov=box('moov',boxes(buf,moov.start+moov.head,moov.end).map(child=>{
  if(child.type!=='trak')return rebuild(buf,child,editMoov);
  return box('trak',boxes(buf,child.start+child.head,child.end)
   .filter(x=>x.type!=='edts').map(x=>rebuild(buf,x,editMoov)));
 }));
 const ftyp=top.find(b=>b.type==='ftyp');
 const out=[ftyp?Buffer.from(buf.subarray(ftyp.start,ftyp.end))
  :box('ftyp',[Buffer.from('isom\0\0\x02\0isomiso6mp41','latin1')]),newMoov];
 let seq=0;
 for(const f of kept){
  seq++;
  out.push(box('moof',boxes(buf,f.moof.start+f.moof.head,f.moof.end).map(child=>{
   if(child.type==='mfhd')return rebuild(buf,child,(type,body)=>{body.writeUInt32BE(seq,4);return body});
   if(child.type!=='traf')return Buffer.from(buf.subarray(child.start,child.end));
   const tfhd=find(buf,child,'tfhd'),id=buf.readUInt32BE(tfhd.start+tfhd.head+4);
   const offset=Math.round((firstAt.get(id)||0)*(scales.get(id)||1));
   return box('traf',boxes(buf,child.start+child.head,child.end).map(leaf=>{
    if(leaf.type!=='tfdt')return Buffer.from(buf.subarray(leaf.start,leaf.end));
    return rebuild(buf,leaf,(type,body)=>{
     if(body[0]===1)body.writeBigUInt64BE(BigInt(Math.max(0,Number(body.readBigUInt64BE(4))-offset)),4);
     else body.writeUInt32BE(Math.max(0,body.readUInt32BE(4)-offset)>>>0,4);
     return body;
    });
   }));
  })));
  for(const d of f.data)out.push(buf.subarray(d.start,d.end));
 }
 return Buffer.concat(out);
}

module.exports={join,JoinedDownload,boxes,trimFragmented,mergeFiles};
