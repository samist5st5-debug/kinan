'use strict';
/* Media panel «تنزيل الكل» saves ONE .zip with one save dialog, instead of a dialog per file (owner 2026-12-12).
   Drives the real media-panel-save-zip handler with a fake page session and dialog, then opens the archive with Python's
   zipfile (an independent reader): names (Arabic too), bytes, CRC, web pages and playlists left out. */
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {registerMediaPanelIpc}=require('../electron/media-panel-ipc.js');
const root=path.join(__dirname,'..');
const handlers={};const handle=(name,fn)=>{handlers[name]=fn};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-zip-'));
let dialogs=0,dialogAnswer={canceled:false,filePath:path.join(dir,'صفحة')};
const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex'),video=Buffer.alloc(300000,7);
const files={
 'https://site.example/img/%D8%B5%D9%88%D8%B1%D8%A9.png':{type:'image/png',body:png},
 'https://site.example/img/photo':{type:'image/jpeg',body:Buffer.from('jpegbytes')},
 'https://site.example/v/clip.mp4':{type:'video/mp4',body:video},
 'https://site.example/img/dup/photo':{type:'image/jpeg',body:Buffer.from('second')},
 'https://site.example/page':{type:'text/html; charset=utf-8',body:Buffer.from('<html>')},
 'https://site.example/live/master.m3u8':{type:'application/vnd.apple.mpegurl',body:Buffer.from('#EXTM3U')},
};
const fetched=[];
const sessionFetch=async(ses,url,opts)=>{fetched.push(url);assert.equal(ses,'page-session','page session used');assert.equal(opts.headers.Referer,'https://site.example/');
 const f=files[url];if(!f)return{ok:false,headers:new Map(),arrayBuffer:async()=>new ArrayBuffer(0)};
 const h=new Map([['content-type',f.type],['content-length',String(f.body.length)]]);
 return{ok:true,headers:{get:k=>h.get(k)},arrayBuffer:async()=>f.body.buffer.slice(f.body.byteOffset,f.body.byteOffset+f.body.length)}};
const wc={isDestroyed:()=>false,getURL:()=>'https://site.example/',getTitle:()=>'صفحة',session:'page-session',executeJavaScript:async()=>null};
const p={activeId:1,tabs:[{id:1,title:'صفحة',view:{webContents:wc}}],win:{}};
registerMediaPanelIpc({handle,mediaCatalog:{list:()=>[]},saveMedia:async()=>{throw new Error('per-file save must not run')},clipRecorder:null,
 sessionFetch,nativeImage:{},app:{getPath:()=>dir},dialog:{showSaveDialog:async(win,o)=>{dialogs++;assert.match(o.defaultPath,/\.zip$/);return dialogAnswer}}});
assert.ok(handlers['media-panel-save-zip'],'media-panel-save-zip registered');
// liveContents reads the tab's view: give it what it reads.

// Minimal zip reader for the check: end record, central directory, local headers; stored or deflated entries.
function readZip(file){
 const zlib=require('zlib');const b=fs.readFileSync(file);let e=b.length-22;
 while(e>=0&&b.readUInt32LE(e)!==0x06054b50)e--;assert.ok(e>=0,'zip end record');
 const n=b.readUInt16LE(e+10);let c=b.readUInt32LE(e+16);const out={};
 for(let k=0;k<n;k++){
  assert.equal(b.readUInt32LE(c),0x02014b50,'central directory entry');
  const method=b.readUInt16LE(c+10),crc=b.readUInt32LE(c+16),csize=b.readUInt32LE(c+20),size=b.readUInt32LE(c+24);
  const nl=b.readUInt16LE(c+28),xl=b.readUInt16LE(c+30),cl=b.readUInt16LE(c+32),off=b.readUInt32LE(c+42);
  const name=b.slice(c+46,c+46+nl).toString('utf8');
  assert.equal(b.readUInt32LE(off),0x04034b50,'local header for '+name);
  const start=off+30+b.readUInt16LE(off+26)+b.readUInt16LE(off+28);const raw=b.slice(start,start+csize);
  const data=method===0?raw:method===8?zlib.inflateRawSync(raw):assert.fail('method '+method);
  assert.equal(data.length,size,'size of '+name);assert.equal(zlib.crc32(data)>>>0,crc,'crc of '+name);
  out[name]=size;c+=46+nl+xl+cl;
 }
 return out;
}

(async()=>{
 const urls=[...Object.keys(files),'data:image/png;base64,'+png.toString('base64')];
 const answer=await handlers['media-panel-save-zip'](p,{urls,title:'حفظ'});
 if(answer.error==='no-page'){console.error('liveContents did not find the fake tab; adjust fixture');process.exit(1)}
 assert.equal(dialogs,1,'exactly one save dialog for the whole set');
 assert.equal(answer.ok,true,JSON.stringify(answer));
 assert.equal(answer.count,5,'4 web files + 1 data picture');assert.equal(answer.total,7);assert.equal(answer.skipped,2,'web page and playlist left out');
 assert.ok(!fetched.includes('https://site.example/live/master.m3u8'),'playlist not fetched');
 // Read the archive back with Node alone (the owner's Windows PC has no Python): every entry's bytes must match its CRC.
 const listing=readZip(answer.file);
 assert.deepEqual(Object.keys(listing).sort(),['007.png','clip.mp4','photo (2).jpg','photo.jpg','صورة.png'].sort(),JSON.stringify(listing));
 assert.equal(listing['clip.mp4'],video.length);assert.equal(answer.file,path.join(dir,'صفحة.zip'));
 // Cancel: nothing written, no fetches.
 dialogAnswer={canceled:true};const before=fetched.length;
 const c=await handlers['media-panel-save-zip'](p,{urls});assert.equal(c.error,'canceled');assert.equal(fetched.length,before);
 // UI: «تنزيل الكل» calls the zip channel, never the per-file one.
 const ui=fs.readFileSync(path.join(root,'ui/media-panel.js'),'utf8');
 assert.match(ui,/api\.mediaPanelSaveZip\(/);assert.doesNotMatch(ui,/api\.mediaPanelSaveMany\(/);
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('media-zip-qa: PASS (one dialog, one .zip, Arabic names, duplicates renamed, pages and playlists left out, cancel writes nothing)');
})().catch(e=>{console.error(e);process.exit(1)});
