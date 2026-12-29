'use strict';
// PDF editor fonts: the fonts installed on this device, for writing into a PDF (owner 2026-12-08: «choose from the
// fonts on the device and embed the chosen one»). Windows: %WINDIR%\Fonts and the per-user
// %LOCALAPPDATA%\Microsoft\Windows\Fonts; macOS and Linux: the usual font folders. Only the small header tables are
// read (the table list, «name», «OS/2», «fvar»), never a whole folder of files, and the list is kept for the session.
// The editor gets family names and opaque ids; a font's bytes are read only when a save needs them, by id, so the
// editor can never name a path. Variable TrueType fonts (glyf + fvar, as Google's Cairo, Rubik or Tajawal come) are
// listed and written in their default instance (the glyf outlines; owner 2026-12-13 15:04: «the picker does not list
// the system's fonts»); CFF2 variable fonts, which the PDF writer cannot subset, are left out. On Windows a font can be
// installed anywhere and named in the registry (HKLM and HKCU …\CurrentVersion\Fonts): those files are read too.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const EXT=/\.(ttf|otf|ttc)$/i;
const MAX_FILES=4000,MAX_DEPTH=4,MAX_FONT_BYTES=60*1024*1024;

function fontFolders(platform=process.platform,env=process.env,home=os.homedir()){
 if(platform==='win32'){
  const out=[path.win32.join(env.WINDIR||env.SystemRoot||'C:\\Windows','Fonts')];
  if(env.LOCALAPPDATA)out.push(path.win32.join(env.LOCALAPPDATA,'Microsoft','Windows','Fonts'));
  return out;
 }
 if(platform==='darwin')return ['/System/Library/Fonts','/Library/Fonts',path.join(home,'Library','Fonts')];
 return ['/usr/share/fonts','/usr/local/share/fonts',path.join(home,'.local','share','fonts'),path.join(home,'.fonts')];
}
function readAt(fd,offset,length){const b=Buffer.alloc(length);const n=fs.readSync(fd,b,0,length,offset);return n===length?b:b.subarray(0,n)}
function utf16be(b){let s='';for(let i=0;i+1<b.length;i+=2)s+=String.fromCharCode(b.readUInt16BE(i));return s}
// One face at `offset` in the file: its names, weight, italic, Arabic/Latin coverage and whether it is variable.
// Written once as steps that ask for bytes (yield [offset,length]); readFace drives it with synchronous reads, and the
// editor's list (listAsync) with asynchronous ones, so main never waits on a folder of font files (owner 2026-12-11).
function readFace(fd,offset){return runSync(faceSteps(offset),(at,length)=>readAt(fd,at,length))}
function runSync(steps,read){let next=steps.next();while(!next.done)next=steps.next(read(...next.value));return next.value}
async function runAsync(steps,read){let next=steps.next();while(!next.done)next=steps.next(await read(...next.value));return next.value}
function* faceSteps(offset){
 const head=yield [offset,12];if(head.length<12)return null;
 const tag=head.readUInt32BE(0);
 if(tag!==0x00010000&&tag!==0x4f54544f&&tag!==0x74727565)return null; // TrueType, 'OTTO', 'true'
 const count=head.readUInt16BE(4);if(!count||count>200)return null;
 const dir=yield [offset+12,count*16],tables={};
 for(let i=0;i<count;i++){const at=i*16;if(at+16>dir.length)break;tables[dir.toString('latin1',at,at+4)]={offset:dir.readUInt32BE(at+8),length:dir.readUInt32BE(at+12)}}
 if(!tables.name||!tables.cmap)return null;
 const nameTable=yield [tables.name.offset,Math.min(tables.name.length,256*1024)];
 if(nameTable.length<6)return null;
 const n=nameTable.readUInt16BE(2),store=nameTable.readUInt16BE(4),names={};
 for(let i=0;i<n;i++){
  const at=6+i*12;if(at+12>nameTable.length)break;
  const platform=nameTable.readUInt16BE(at),encoding=nameTable.readUInt16BE(at+2),lang=nameTable.readUInt16BE(at+4),id=nameTable.readUInt16BE(at+6);
  const len=nameTable.readUInt16BE(at+8),off=nameTable.readUInt16BE(at+10);
  if(![1,2,4,6,16,17].includes(id))continue;
  const raw=nameTable.subarray(store+off,store+off+len);
  let value='',rank=0;
  if(platform===3&&(encoding===1||encoding===10)){value=utf16be(raw);rank=lang===0x409?3:2}
  else if(platform===0){value=utf16be(raw);rank=2}
  else if(platform===1&&encoding===0){value=raw.toString('latin1');rank=lang===0?1:0}
  else continue;
  value=value.replace(/\0/g,'').trim();
  if(value&&(!names[id]||names[id].rank<rank))names[id]={value,rank};
 }
 const family=(names[16]||names[1])?.value,style=(names[17]||names[2])?.value||'Regular';
 if(!family||family.startsWith('.'))return null;
 let weight=400,italic=/italic|oblique/i.test(style),arabic=false,latin=true;
 if(tables['OS/2']){
  const os2=yield [tables['OS/2'].offset,Math.min(tables['OS/2'].length,96)];
  if(os2.length>=64){weight=os2.readUInt16BE(4)||400;const range1=os2.readUInt32BE(42);arabic=!!(range1&(1<<13));latin=!!(range1&1);italic=italic||!!(os2.readUInt16BE(62)&1)}
 }
 return {family:family.slice(0,120),style:style.slice(0,60),fullName:(names[4]?.value||family).slice(0,160),postscriptName:(names[6]?.value||'').slice(0,120),
  weight,italic,arabic,latin,variable:!!tables.fvar,cff2:!!tables.CFF2};
}
// Every face in one file (a .ttc holds several).
// A Windows network path is not a local installed font. Check again after
// resolving aliases, including drive paths that redirect to a UNC share.
const isUnc=file=>typeof file==='string'&&/^[\\/]{2}/.test(file);
function resolvedFontSync(file){
 if(isUnc(file))return null;
 try{const p=fs.realpathSync(file);return isUnc(p)?null:p}catch{return null}
}
async function resolvedFont(file){
 if(isUnc(file))return null;
 try{const p=await fs.promises.realpath(file);return isUnc(p)?null:p}catch{return null}
}
function readFontFile(file){
 let fd;
 try{
  const local=resolvedFontSync(file);if(!local)return [];
  fd=fs.openSync(local,'r');
  const head=readAt(fd,0,12);if(head.length<12)return [];
  if(head.toString('latin1',0,4)==='ttcf'){
   const count=Math.min(head.readUInt32BE(8),64),offsets=readAt(fd,12,count*4),out=[];
   for(let i=0;i<count;i++){const face=readFace(fd,offsets.readUInt32BE(i*4));if(face)out.push({...face,index:i,collection:true})}
   return out;
  }
  const face=readFace(fd,0);return face?[{...face,index:0,collection:false}]:[];
 }catch{return []}
 finally{if(fd!==undefined)try{fs.closeSync(fd)}catch{}}
}
async function readFontFileAsync(file){
 let handle;
 try{
  const local=await resolvedFont(file);if(!local)return [];
  handle=await fs.promises.open(local,'r');
  const read=async(offset,length)=>{const b=Buffer.alloc(length);const {bytesRead}=await handle.read(b,0,length,offset);return bytesRead===length?b:b.subarray(0,bytesRead)};
  const head=await read(0,12);if(head.length<12)return [];
  if(head.toString('latin1',0,4)==='ttcf'){
   const count=Math.min(head.readUInt32BE(8),64),offsets=await read(12,count*4),out=[];
   for(let i=0;i<count;i++){const face=await runAsync(faceSteps(offsets.readUInt32BE(i*4)),read);if(face)out.push({...face,index:i,collection:true})}
   return out;
  }
  const face=await runAsync(faceSteps(0),read);return face?[{...face,index:0,collection:false}]:[];
 }catch{return []}
 finally{if(handle)try{await handle.close()}catch{}}
}
async function walkAsync(dir,depth,out){
 if(depth>MAX_DEPTH||out.length>=MAX_FILES||isUnc(dir))return;
 let entries=[];try{const local=await resolvedFont(dir);if(!local)return;entries=await fs.promises.readdir(local,{withFileTypes:true})}catch{return}
 for(const e of entries){
  if(out.length>=MAX_FILES)return;
  const file=path.join(dir,e.name);
  if(e.isDirectory())await walkAsync(file,depth+1,out);
  else if((e.isFile()||e.isSymbolicLink())&&EXT.test(e.name))out.push(file);
 }
}
function walk(dir,depth,out){
 if(depth>MAX_DEPTH||out.length>=MAX_FILES||isUnc(dir))return;
 let entries=[];try{const local=resolvedFontSync(dir);if(!local)return;entries=fs.readdirSync(local,{withFileTypes:true})}catch{return}
 for(const e of entries){
  if(out.length>=MAX_FILES)return;
  const file=path.join(dir,e.name);
  if(e.isDirectory())walk(file,depth+1,out);
  else if((e.isFile()||e.isSymbolicLink())&&EXT.test(e.name))out.push(file);
 }
}
// The font files the Windows registry names by full path (a font installed outside the Fonts folders). `reg query`
// prints «    Name (TrueType)    REG_SZ    C:\\path\\font.ttf»; a bare file name lives in the Fonts folder (read anyway).
function parseRegistryFonts(text){
 const out=[];
 for(const line of String(text||'').split(/\r?\n/)){const m=/\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/.exec(line);if(!m)continue;const v=m[1].trim();
  if(/^[a-z]:[\\/]/i.test(v)&&EXT.test(v)&&!out.includes(v))out.push(v)}
 return out;
}
function registryFontFiles(platform=process.platform){
 if(platform!=='win32')return Promise.resolve([]);
 const {execFile}=require('node:child_process'),keys=['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts','HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'];
 return Promise.all(keys.map(k=>new Promise(res=>{try{execFile('reg',['query',k],{windowsHide:true,timeout:8000,maxBuffer:8*1024*1024},(err,out)=>res(err?[]:parseRegistryFonts(out)))}catch{res([])}})))
  .then(lists=>[...new Set(lists.flat())]);
}
// Fonts for the editor's picker, grouped by family: [{family, arabic, latin, faces:[{id, style, weight, italic}]}].
// Preferred defaults (an Arabic font that also has Latin letters) come first in `defaults`.
const PREFERRED=['Segoe UI','Tahoma','Arial','Noto Naskh Arabic','Noto Sans Arabic','DejaVu Sans'];
const FALLBACKS=['Segoe UI','Arial','Tahoma','Noto Sans','DejaVu Sans','Liberation Sans','Noto Naskh Arabic','Noto Sans Arabic','Segoe UI Symbol','DejaVu Sans Mono'];
function createPdfFonts({folders=fontFolders(),readFile=fs.promises.readFile,extraFiles=registryFontFiles}={}){
 let cache=null;
 const faces=new Map(); // id -> {file,index,postscriptName,collection}
 let pending=null;
 function scan(){
  if(cache)return cache;
  const files=[];for(const dir of folders)walk(dir,0,files);
  return build(files.sort().map(file=>[file,readFontFile(file)]));
 }
 // The same list without blocking main: folders and headers are read asynchronously, eight files at a time; one scan
 // is shared by every caller and the result is kept for the session like scan()'s (the editor asks it, pdf-editor-ipc.js).
 function listAsync(){
  if(cache)return Promise.resolve(cache);
  if(pending)return pending;
  const run=Promise.resolve().then(async()=>{
   const files=[];
   for(const dir of folders){if(pending!==run)return listAsync();await walkAsync(dir,0,files)}
   if(pending!==run)return listAsync();
   const seen=new Set(files.map(f=>f.toLowerCase()));for(const f of await Promise.resolve(extraFiles()).catch(()=>[]))if(!seen.has(String(f).toLowerCase())&&files.length<MAX_FILES){seen.add(String(f).toLowerCase());files.push(f)}
   if(pending!==run)return listAsync();
   files.sort();const read=new Array(files.length);let next=0;
   await Promise.all(Array.from({length:Math.min(8,files.length)},async()=>{while(pending===run&&next<files.length){const i=next++;read[i]=[files[i],await readFontFileAsync(files[i])]}}));
   // After reset, waiting callers follow the replacement scan. Only that scan may publish the list and face IDs.
   return pending===run?(cache||build(read)):listAsync();
  }).finally(()=>{if(pending===run)pending=null});
  pending=run;
  return run;
 }
 function build(fileFaces){
  faces.clear();
  const families=new Map();let seq=0;
  for(const [file,found] of fileFaces){
   for(const face of found){
    if(face.variable&&face.cff2)continue;
    const key=face.family.toLowerCase();
    let fam=families.get(key);if(!fam){fam={family:face.family,arabic:false,latin:false,faces:[]};families.set(key,fam)}
    if(fam.faces.some(f=>f.style===face.style))continue;
    const id='f'+(++seq).toString(36);
    faces.set(id,{file,index:face.index,collection:face.collection,postscriptName:face.postscriptName});
    fam.arabic=fam.arabic||face.arabic;fam.latin=fam.latin||face.latin;
    fam.faces.push({id,style:face.style,weight:face.weight,italic:face.italic});
   }
  }
  const list=[...families.values()].sort((a,b)=>a.family.localeCompare(b.family,'en'));
  const byName=name=>list.find(f=>f.family.toLowerCase()===name.toLowerCase());
  const regular=fam=>fam&&(fam.faces.find(f=>!f.italic&&f.weight===400)||fam.faces.find(f=>!f.italic)||fam.faces[0]);
  const bold=fam=>fam&&fam.faces.find(f=>!f.italic&&f.weight>=600)||null;
  for(const fam of list){fam.regular=regular(fam)?.id||null;fam.bold=bold(fam)?.id||null}
  const defaultFamily=(PREFERRED.map(byName).find(f=>f&&f.arabic&&f.latin)||PREFERRED.map(byName).find(f=>f&&f.arabic)||list.find(f=>f.arabic&&f.latin)||list.find(f=>f.arabic)||list[0]||null);
  const fallbacks=FALLBACKS.map(byName).filter(Boolean).map(f=>f.regular).filter(Boolean);
  // Any Arabic face, so a family without Arabic letters still writes Arabic.
  const anyArabic=list.find(f=>f.arabic)?.regular;if(anyArabic&&!fallbacks.includes(anyArabic))fallbacks.push(anyArabic);
  cache={families:list.map(f=>({family:f.family,arabic:f.arabic,latin:f.latin,regular:f.regular,bold:f.bold})),
   defaultFamily:defaultFamily?.family||'',fallbacks:fallbacks.slice(0,8)};
  return cache;
 }
 // The bytes of one face by id (never by path). A face inside a collection is named by its PostScript name.
 async function fontBytes(id){
  await listAsync();
  const face=faces.get(String(id||''));if(!face)return null;
  const local=await resolvedFont(face.file);if(!local)return null;
  const st=await fs.promises.stat(local).catch(()=>null);
  if(!st||!st.isFile()||st.size>MAX_FONT_BYTES)return null;
  const bytes=await readFile(local);
  return {bytes:new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength),postscriptName:face.collection?face.postscriptName:''};
 }
 return {list:scan,listAsync,fontBytes,reset(){pending=null;cache=null;faces.clear()}};
}
module.exports={createPdfFonts,readFontFile,parseRegistryFonts};
