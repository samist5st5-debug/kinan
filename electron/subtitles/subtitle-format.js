'use strict';
// Video subtitles, reading a subtitle file: bytes in, cues out ({start,end,text}, seconds, sorted). Main process only.
//  decodeText(bytes)   BOM (UTF-8, UTF-16 LE/BE) first; then strict UTF-8; a file that is not valid UTF-8 and has
//                      bytes in the Arabic range of Windows-1256 is read as windows-1256 (most older Arabic .srt files
//                      are), anything else as windows-1252. TextDecoder in Node and Electron carries both legacy tables.
//  parseSubtitle(text) SubRip (.srt), WebVTT (.vtt) and the dialogue lines of SubStation (.ass/.ssa); tags, ASS
//                      override blocks ({\an8}) and VTT voice/class spans are removed, line breaks kept.
//  readSubtitleFile(bytes,{episode})  also opens a zip (yauzl, already an app dependency) and picks the subtitle file in it:
//                      the one naming the wanted SxxEyy when there are several, else the largest.
const yauzl=require('yauzl');

const MAX_BYTES=8*1024*1024,MAX_CUES=20000,MAX_TEXT=600;

function validUtf8(bytes){
 try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);return true}catch{return false}
}
// Share of bytes in 0xC1..0xFE that are Arabic letters in Windows-1256 (C1-D6, D8-DF, E1, E3-E6, EC-ED, F0-F3, F5, F6, F8, FA)
// rather than accented Latin: decides 1256 against 1252 for a file that is not UTF-8.
function looksArabic1256(bytes){
 let high=0,arabic=0;
 for(let i=0;i<bytes.length&&i<200000;i++){
  const b=bytes[i];if(b<0x80)continue;high++;
  if((b>=0xC1&&b<=0xDF&&b!==0xD7)||[0xE1,0xE3,0xE4,0xE5,0xE6,0xEC,0xED,0xF0,0xF1,0xF2,0xF3,0xF5,0xF6,0xF8,0xFA].includes(b)||b===0xC1)arabic++;
 }
 return high>0&&arabic/high>0.6;
}
function decodeText(input){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input||[]);
 if(bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF)return {text:new TextDecoder('utf-8').decode(bytes.subarray(3)),encoding:'utf-8'};
 if(bytes[0]===0xFF&&bytes[1]===0xFE)return {text:new TextDecoder('utf-16le').decode(bytes.subarray(2)),encoding:'utf-16le'};
 if(bytes[0]===0xFE&&bytes[1]===0xFF)return {text:new TextDecoder('utf-16be').decode(bytes.subarray(2)),encoding:'utf-16be'};
 // UTF-16 without a BOM: every other byte zero in the first lines.
 if(bytes.length>8){let zeroOdd=0,zeroEven=0;for(let i=0;i<Math.min(bytes.length,400);i++)if(!bytes[i])(i%2?zeroOdd++:zeroEven++);
  if(zeroOdd>50&&zeroEven<5)return {text:new TextDecoder('utf-16le').decode(bytes),encoding:'utf-16le'};
  if(zeroEven>50&&zeroOdd<5)return {text:new TextDecoder('utf-16be').decode(bytes),encoding:'utf-16be'}}
 if(validUtf8(bytes))return {text:new TextDecoder('utf-8').decode(bytes),encoding:'utf-8'};
 const encoding=looksArabic1256(bytes)?'windows-1256':'windows-1252';
 return {text:new TextDecoder(encoding).decode(bytes),encoding};
}

// 00:01:02,345 / 00:01:02.345 / 01:02.345 (VTT short form) / 0:01:02.34 -> seconds.
function parseTime(value){
 const m=/^\s*(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,:](\d{1,3}))?\s*$/.exec(String(value||''));
 if(!m)return NaN;
 const frac=m[4]?Number(m[4].padEnd(3,'0'))/1000:0;
 return (Number(m[1]||0)*3600)+Number(m[2])*60+Number(m[3])+frac;
}
function cleanText(text){
 return String(text||'')
  .replace(/\{\\[^}]*\}/g,'')                         // ASS override blocks {\an8}{\i1}
  .replace(/\\N/gi,'\n').replace(/\\h/g,' ')
  .replace(/<\/?(?:[a-z]+)(?:[.\s][^>]*)?>/gi,'')     // <i>, <b>, <font ...>, <c.yellow>, <v Bob>
  .replace(/<\d{1,2}:\d{2}[^>]*>/g,'')                // VTT karaoke timestamps
  .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&')
  .split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n').slice(0,MAX_TEXT);
}
function finish(cues){
 const out=cues.filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start&&c.start>=0&&c.text)
  .sort((a,b)=>a.start-b.start||a.end-b.end).slice(0,MAX_CUES);
 // Drop exact duplicates (some files repeat every cue).
 const seen=new Set();
 return out.filter(c=>{const k=c.start.toFixed(3)+'|'+c.text;if(seen.has(k))return false;seen.add(k);return true})
  .map((c,id)=>({id,start:Math.round(c.start*1000)/1000,end:Math.round(c.end*1000)/1000,text:c.text}));
}
const ARROW=/(\S+)\s*-->\s*(\S+)/;
function parseSrtOrVtt(text){
 const lines=String(text).replace(/\r\n?/g,'\n').split('\n'),cues=[];
 let i=0;
 // WebVTT header, NOTE/STYLE/REGION blocks are skipped by the arrow test below.
 while(i<lines.length){
  const m=ARROW.exec(lines[i]);
  if(!m){i++;continue}
  const start=parseTime(m[1]),end=parseTime(m[2]);i++;
  const body=[];
  while(i<lines.length&&lines[i].trim()!==''&&!ARROW.test(lines[i])){body.push(lines[i]);i++}
  // A bare number on the last line is the next SRT index when a file has no blank lines between cues.
  if(body.length>1&&/^\d+$/.test(body[body.length-1].trim())&&ARROW.test(lines[i]||''))body.pop();
  cues.push({start,end,text:cleanText(body.join('\n'))});
 }
 return cues;
}
function parseAss(text){
 const lines=String(text).replace(/\r\n?/g,'\n').split('\n');
 let format=['layer','start','end','style','name','marginl','marginr','marginv','effect','text'];const cues=[];
 for(const line of lines){
  const f=/^Format:\s*(.*)$/i.exec(line);
  if(f&&/start/i.test(f[1])&&/text/i.test(f[1])){format=f[1].split(',').map(x=>x.trim().toLowerCase());continue}
  const d=/^Dialogue:\s*(.*)$/i.exec(line);if(!d)continue;
  const parts=d[1].split(','),head=parts.slice(0,format.length-1),body=parts.slice(format.length-1).join(',');
  const at=name=>head[format.indexOf(name)];
  cues.push({start:parseTime(at('start')),end:parseTime(at('end')),text:cleanText(body)});
 }
 return cues;
}
function parseSubtitle(text){
 const value=String(text||'').replace(/^\uFEFF/,'');
 if(/^\s*\[Script Info\]/i.test(value)||/^Dialogue:/m.test(value)&&!ARROW.test(value))return {format:'ass',cues:finish(parseAss(value))};
 return {format:/^\s*WEBVTT/.test(value)?'vtt':'srt',cues:finish(parseSrtOrVtt(value))};
}

const SUB_EXT=/\.(srt|vtt|ass|ssa)$/i;
function isZip(bytes){return bytes.length>4&&bytes[0]===0x50&&bytes[1]===0x4B&&bytes[2]===0x03&&bytes[3]===0x04}
function unzipEntries(bytes){
 return new Promise((resolve,reject)=>{
  yauzl.fromBuffer(Buffer.from(bytes),{lazyEntries:true},(error,zip)=>{
   if(error)return reject(error);
   const files=[];let total=0;
   zip.on('entry',entry=>{
    if(/\/$/.test(entry.fileName)||!SUB_EXT.test(entry.fileName)||entry.uncompressedSize>MAX_BYTES||files.length>=60){zip.readEntry();return}
    zip.openReadStream(entry,(err,stream)=>{
     if(err){zip.readEntry();return}
     const chunks=[];stream.on('data',c=>{total+=c.length;if(total>MAX_BYTES*4){stream.destroy();zip.close();reject(Error('subtitle-zip-oversize'))}else chunks.push(c)});
     stream.on('end',()=>{files.push({name:entry.fileName,bytes:Buffer.concat(chunks)});zip.readEntry()});
     stream.on('error',()=>zip.readEntry());
    });
   });
   zip.on('end',()=>resolve(files));zip.on('error',reject);zip.readEntry();
  });
 });
}
// The file in a pack meant for season/episode: SxxEyy, 1x02 or "E02" in its name; else the largest subtitle file.
function pickFile(files,{season,episode}={}){
 if(!files.length)return null;
 if(Number.isInteger(episode)){
  const want=files.filter(f=>{const e=episodeOfName(f.name);return e&&e.episode===episode&&(!Number.isInteger(season)||e.season==null||e.season===season)});
  if(want.length)return want.sort((a,b)=>b.bytes.length-a.bytes.length)[0];
  if(files.length>1&&files.some(f=>episodeOfName(f.name)))return null; // a pack without the wanted episode
 }
 return [...files].sort((a,b)=>b.bytes.length-a.bytes.length)[0];
}
function episodeOfName(name){
 const n=String(name||'');
 let m=/s(\d{1,2})[ ._-]*e(\d{1,3})/i.exec(n);if(m)return {season:+m[1],episode:+m[2]};
 m=/(?:^|[^\d])(\d{1,2})x(\d{2,3})(?:[^\d]|$)/i.exec(n);if(m)return {season:+m[1],episode:+m[2]};
 m=/(?:^|[ ._-])e(?:p|pisode)?[ ._-]?(\d{1,3})(?:[^\d]|$)/i.exec(n);if(m)return {season:null,episode:+m[1]};
 return null;
}
async function readSubtitleFile(input,options={}){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input||[]);
 if(bytes.length>MAX_BYTES)throw Error('subtitle-oversize');
 let file={name:options.name||'',bytes};
 if(isZip(bytes)){
  const files=await unzipEntries(bytes);
  file=pickFile(files,options);
  if(!file)throw Error('subtitle-episode-not-in-pack');
 }
 const {text,encoding}=decodeText(file.bytes);
 const parsed=parseSubtitle(text);
 if(!parsed.cues.length)throw Error('subtitle-empty');
 return {...parsed,encoding,name:file.name};
}

module.exports={decodeText,parseTime,cleanText,parseSubtitle,readSubtitleFile,episodeOfName,isZip,validUtf8,MAX_BYTES};
