'use strict';
// Wallpaper folder IPC: JPEG, PNG and WebP images directly in the chosen folder are listed (other files and
// sub-folders are not), the shell sees only the folder's name and count, private windows cannot choose, and
// header dimensions/bytes are checked before nativeImage. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {registerWallpaperFolderIpc,MAX_FILE}=require('../electron/wallpaper-folder-ipc.js');
const header=(w,h)=>{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12,'ascii');b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b};
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-walls-'));
 for(const name of ['b.jpg','a.PNG','c.webp'])fs.writeFileSync(path.join(dir,name),header(12,7));
 fs.writeFileSync(path.join(dir,'e.jpg'),'x');
 fs.writeFileSync(path.join(dir,'notes.txt'),'x');
 fs.writeFileSync(path.join(dir,'d.jpeg.bak'),'x');
 fs.mkdirSync(path.join(dir,'sub.jpg'));
 const store={wallpaperFolder:''},channels={};let saved=0;
 const picture=(w,h)=>({isEmpty:()=>false,getSize:()=>({width:w,height:h}),resize:()=>({isEmpty:()=>false,getSize:()=>({width:w,height:h}),toJPEG:()=>Buffer.from([1,2])}),toJPEG:()=>Buffer.from([1,2])});
 const empty={isEmpty:()=>true};
 let decoded=0;
 const nativeImage={createFromBuffer:bytes=>{decoded++;return bytes[0]===0x89?picture(12,7):empty}};
 registerWallpaperFolderIpc({handle:(name,fn)=>{channels[name]=fn},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{saved++;return true}}),persist:()=>{saved++;return true},
  dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[dir]})},nativeImage});
 assert.deepEqual(await channels['wallpaper-folder-choose']({private:true}),{chosen:false,name:'',count:0},'private windows cannot choose');
 const state=await channels['wallpaper-folder-choose']({private:false,win:{}});
 assert.deepEqual(state,{chosen:true,name:path.basename(dir),count:4},'jpg, png and webp only, no path');
 assert.equal(saved,1);
 const normal=await channels['wallpaper-folder-image']({},0);
 assert.equal(normal.ok,undefined);assert.match(normal.data,/^data:image\/jpeg;base64,/,'a normal small header opens');
 assert.equal(decoded,1);
 assert.equal(await channels['wallpaper-folder-image']({},3),null,'an unreadable image gives nothing');
 assert.equal(decoded,2);
 let lowCalls=0,lowChannels={};
 registerWallpaperFolderIpc({handle:(name,fn)=>{lowChannels[name]=fn},getStore:()=>store,storeWriter:{update:()=>({ok:true})},dialog:{},nativeImage:{createFromBuffer:()=>{lowCalls++;return picture(12,7)}},pictureLimits:{edge:10,maxPixels:100}});
 assert.equal(await lowChannels['wallpaper-folder-image']({},0),null,'low test threshold rejects an ordinary 12x7 header');
 assert.equal(lowCalls,0,'header rejection happens before nativeImage');
 registerWallpaperFolderIpc({handle:(name,fn)=>{lowChannels[name]=fn},getStore:()=>store,storeWriter:{update:()=>({ok:true})},dialog:{},nativeImage:{createFromBuffer:()=>{lowCalls++;return picture(12,7)}},pictureLimits:{maxBytes:8}});
 assert.equal(await lowChannels['wallpaper-folder-image']({},0),null,'low test byte cap rejects an ordinary 33-byte picture');
 assert.equal(lowCalls,0,'size rejection happens before nativeImage');
 assert.equal(channels['wallpaper-folder-clear']({private:false}),true);assert.equal((await channels['wallpaper-folder-state']()).chosen,false);
 assert.equal(MAX_FILE,40*1024*1024);
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('PASS wallpaper folder: JPEG/PNG/WebP listed, name and count only, private refused, clear, header/size bounds and low test threshold.');
})().catch(error=>{console.error(error);process.exit(1)});
