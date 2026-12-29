'use strict';
// The Home folder-wallpaper card, run for real (ui/home-board.js and the folder code of ui/kinan-experience.js and
// ui/app.js in two windows sharing one storage): a folder changed in one window reaches the card of the other, and a
// picture that cannot be shown (corrupt, or over the size limit) never leaves the card stuck. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const between=(text,from,to)=>{const a=text.indexOf(from),b=text.indexOf(to,a);assert(a>=0&&b>a,'source slice: '+from);return text.slice(a,b)};
const boardSource=read('ui/home-board.js'),experience=read('ui/kinan-experience.js'),app=read('ui/app.js');
const folderCode=between(experience,' // Wallpaper folder: the main process lists',' // A custom color recolors');
const chooseCode=between(experience,"  if(name==='wallpaper-folder-choose')","  if(name==='wall-gallery')");
const syncCode=between(app,'// Takes from another copy every field','function layoutPreferences(')+between(app,'// Another KINAN window saved its preferences','async function restoreNativeUiPreferences(');
const flush=async()=>{for(let i=0;i<200;i++)await Promise.resolve()};

// One profile: the chosen folder (the main process) and the storage the windows share.
const profile={folders:{one:['1a','1b','1c'],two:['2a','2b','2c']},chosen:'one',next:'two'};
const storage=new Map(),windows=[];
function openWindow(){
 const listeners={},classes=new Set(),image={style:{backgroundImage:''}};
 const card={hidden:true,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},querySelector:()=>image};
 const files=()=>profile.folders[profile.chosen]||[];
 const clicks=[];
 const state=async()=>({chosen:!!profile.chosen,name:profile.chosen,count:files().length});
 const api={wallpaperFolderState:state,wallpaperFolderChoose:async()=>{profile.chosen=profile.next;return state()},
  // As electron/wallpaper-folder-ipc.js: the index wraps, and a picture that cannot be shown answers null.
  wallpaperFolderImage:async index=>{const list=files();if(!list.length)return null;const at=((index%list.length)+list.length)%list.length;return list[at].startsWith('bad')?null:{index:at,count:list.length,data:list[at]}}};
 const win={listeners,timers:new Map(),background:'',private:false,held:null};
 // The card's picture button, as a person presses it.
 win.pressCard=()=>{for(const fn of clicks)fn({preventDefault:()=>{},target:{closest:s=>s.includes('data-wall-home')?{blur:()=>{}}:null}})};
 const localStorage={getItem:key=>storage.has(key)?storage.get(key):null,removeItem:key=>storage.delete(key),setItem:(key,value)=>{
  if(storage.get(key)===String(value))return;storage.set(key,String(value));
  for(const other of windows)if(other!==win)for(const listener of other.listeners.storage||[])listener({key,newValue:String(value)});
 }};
 const pref={wallpaper:{mode:'folder',folderIndex:0,folderChanged:0,every:0},home:{sections:{wallpaperPreview:true},positions:{}},fieldStamps:{}};
 let saved=JSON.stringify(pref.wallpaper);
 const context={pref,console,localStorage,api,window:null,setInterval:(fn,ms)=>{win.timers.set(ms,fn);return 1},clearInterval:()=>{},setTimeout:()=>1,clearTimeout:()=>{},
  document:{getElementById:id=>id==='homeWallCard'?card:null,addEventListener:(name,fn)=>{if(name==='click')clicks.push(fn)},querySelector:()=>null},
  addEventListener:(name,fn)=>(listeners[name]||=[]).push(fn),p:()=>context.pref,getBrowser:()=>({private:win.private}),migrate:x=>x,stamps:()=>context.pref.fieldStamps,
  save:()=>{const next=JSON.stringify(context.pref.wallpaper);if(next!==saved){saved=next;context.pref.fieldStamps.wallpaper=Date.now()}localStorage.setItem('kinan-home-v1',JSON.stringify(context.pref))},
  redrawSyncedPreferences:()=>{},fieldsOf:()=>({}),savedFields:{},custom:'',studioRoot:()=>null,openCustomize:()=>{},redrawLook:()=>{},wallResetFolderThumbs:()=>{},h:{notify:()=>{}}};
 context.window=context;vm.createContext(context);
 context.KINAN_HOME={};context.KINAN_HOME_APPEARANCE={setFolderImage:data=>{win.background=data}};
 vm.runInContext(boardSource,context);
 vm.runInContext(app.match(/^function leaveHomeColour.*$/m)[0],context);
 context.homeBoard=context.KINAN_HOME_BOARD.create({getPref:()=>context.pref,api,notice:()=>{}});
 vm.runInContext('function applyWallpaper(){homeBoard.wallSync()}\nfunction appearance(){syncFolder()}\n'+folderCode+'\nfunction choose(name){\n'+chooseCode+'}\n'+syncCode,context);
 Object.assign(win,{context,board:context.homeBoard,shown:()=>classes.has('hb-wall-empty')?'':(image.style.backgroundImage.match(/url\("(.*)"\)/)||[])[1]||''});
 windows.push(win);return win;
}
async function secondWindow(){
 profile.chosen='one';profile.next='two';
 const first=openWindow(),second=openWindow();
 for(const win of windows){win.context.appearance();win.board.wallStart();await flush()}
 assert.equal(second.shown(),'1a');
 await first.context.choose('wallpaper-folder-choose');await flush();
 assert.equal(first.shown(),'2a','the window that chose shows the new folder');
 assert.equal(second.shown(),'2a','the other window shows the new folder at once');
 // Choosing again changes nothing in the wallpaper preference (same mode, index and time): the other window still follows.
 profile.next='one';await first.context.choose('wallpaper-folder-choose');await flush();
 assert.equal(second.shown(),'1a','a second change of folder reaches the other window too');
 windows.length=0;storage.clear();
}
async function unreadable(){
 const run=async(list,index,steps)=>{
  profile.folders.test=list;profile.chosen='test';
  const win=openWindow();win.context.pref.wallpaper.folderIndex=index;win.board.wallStart();await flush();
  const seen=[win.shown()];for(const step of steps){await win.board.wallShow(step);await flush();seen.push(win.shown())}
  windows.length=0;return seen;
 };
 assert.deepEqual(await run(['a','bad','c','d'],0,[1,1,1,1]),['a','c','d','a','c'],'the minute clock passes over a bad picture and reaches the ones after it');
 assert.deepEqual(await run(['a','bad','c'],2,[-1,-1]),['c','a','c'],'the back arrow passes over it too');
 assert.deepEqual(await run(['bad','b','c'],0,[1]),['b','c'],'a bad current picture does not leave the card empty');
 assert.deepEqual(await run(['bad1','bad2'],0,[1,1]),['','',''],'only bad pictures: the empty card, and the search ends');
 const many=[...Array(30).fill('bad'),'good'];
 assert((await run(many,0,[1])).includes('good'),'a long run of bad pictures is passed over a few at a time');
}
// The folder wallpaper itself, turned by its own timer every few minutes.
async function rotation(){
 const run=async(list,turns,index=0)=>{
  profile.folders.test=list;profile.chosen='test';
  const win=openWindow();Object.assign(win.context.pref.wallpaper,{every:5,folderIndex:index});win.context.appearance();await flush();
  const seen=[win.background];
  for(let i=0;i<turns;i++){win.timers.get(5*60000)();await flush();seen.push(win.background)}
  windows.length=0;storage.clear();return seen;
 };
 assert.deepEqual(await run(['a','bad','c'],3),['a','c','a','c'],'the rotation passes over a bad picture');
 assert.deepEqual(await run(['bad','b','c'],1),['b','b'],'a bad current picture at launch gives the next one');
 assert.deepEqual(await run(['bad1','bad2'],2),['','',''],'only bad pictures: the search ends');
 assert((await run(['a',...Array(30).fill('bad'),'good'],2)).includes('good'),'a long run of bad pictures is passed over a few at a time');
}
// Choosing a folder from the Home card (its folder had nothing to show) changes this window's wallpaper too.
async function fromCard(){
 profile.folders.test=['bad1','bad2'];profile.chosen='test';profile.next='two';
 const win=openWindow();win.context.appearance();win.board.wallStart();await flush();
 win.pressCard();await flush();
 assert.equal(win.shown(),'2a','the card shows the new folder');
 assert.equal(win.background,'2a','and so does the wallpaper of the same window');
 windows.length=0;storage.clear();
 // A private window writes nothing shared, not even the folder signal.
 win.private=true;const other=openWindow();other.private=true;other.context.KINAN_WALLPAPER_FOLDER_CHANGED();
 assert(!storage.has('kinan-wallpaper-folder-v1'),'a private window writes no folder signal');
 windows.length=0;storage.clear();
}
// A search still passing over bad pictures never replaces a picture chosen after it started.
async function lateSearch(){
 profile.folders.test=['a','bad','c','d'];profile.chosen='test';
 const win=openWindow();win.context.appearance();await flush();
 const real=win.context.api.wallpaperFolderImage;let release;
 win.context.api.wallpaperFolderImage=(index,size)=>index===1?new Promise(resolve=>{release=()=>resolve(null)}):real(index,size);
 const search=win.context.showFolderImage(1);await flush();
 await win.context.KINAN_FOLDER_WALLPAPER_SET(3);release();await search;await flush();
 assert.equal(win.background,'d','the chosen picture stays');
 assert.equal(win.context.pref.wallpaper.folderIndex,3,'and stays saved');
 windows.length=0;storage.clear();
}
(async()=>{
 const only=process.argv[2];
 if(!only||only==='card')await fromCard();
 if(!only||only==='late')await lateSearch();
 if(only==='card'||only==='late')return;
 if(only!=='unreadable'&&only!=='rotation')await secondWindow();
 if(only!=='windows'&&only!=='rotation')await unreadable();
 if(only!=='windows'&&only!=='unreadable')await rotation();
 console.log('PASS Home wallpaper card: a folder change reaches every window; unreadable pictures are passed over.');
})().catch(error=>{console.error(error.message);process.exit(1)});
