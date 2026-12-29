 // Wallpaper folder: the main process lists and scales the images; the shell keeps which one is shown and when it
 // changed (in the wallpaper preference), shows a new one at each launch or after the chosen minutes.
 let folderInfo=null,folderTimer=0,folderStarted=false;
 function loadFolderInfo(redraw){
  return Promise.resolve(api.wallpaperFolderState?.()).then(info=>{
   const changed=JSON.stringify(info||null)!==JSON.stringify(folderInfo);folderInfo=info||null;
   if(redraw&&changed&&custom==='background'&&studioRoot())openCustomize('background');
   return folderInfo;
  }).catch(()=>null);
 }
 // Only one window turns the folder wallpaper: the one holding the rotation lease (renewed at each turn, taken over
 // when its holder closed or stopped renewing). Its save reaches the other windows through the storage event
 // (app.js), which show the same image without saving again; before, every open window advanced the folder and
 // saved its whole preference copy at each turn.
 const ROTATION_KEY='kinan-wallpaper-rotation-v1',rotationId=Math.random().toString(36).slice(2);
 function leadsRotation(){
  if(getBrowser().private)return false;
  const ttl=Math.max(1,p().wallpaper.every||60)*90000+10000;let lease=null;
  try{lease=JSON.parse(localStorage.getItem(ROTATION_KEY)||'null')}catch{}
  if(lease&&lease.id!==rotationId&&lease.until>Date.now())return false;
  try{localStorage.setItem(ROTATION_KEY,JSON.stringify({id:rotationId,until:Date.now()+ttl}))}catch{}
  return true;
 }
 window.addEventListener('pagehide',()=>{try{if(JSON.parse(localStorage.getItem(ROTATION_KEY)||'null')?.id===rotationId)localStorage.removeItem(ROTATION_KEY)}catch{}});
 // Choosing another folder can leave the wallpaper preference as it was (same mode, index and time), so the other
 // windows are told apart from it: their Home card and folder wallpaper start again on the new folder.
 const FOLDER_KEY='kinan-wallpaper-folder-v1';
 function announceFolder(){if(getBrowser().private)return;try{localStorage.setItem(FOLDER_KEY,Date.now()+':'+Math.random().toString(36).slice(2))}catch{}}
 function showNewFolder(){
  wallResetFolderThumbs();void loadFolderInfo(true);
  if(p().wallpaper.mode==='folder'&&folderStarted)void showFolderImage(p().wallpaper.folderIndex,false);
 }
 // A folder chosen from the Home card (home-board.js).
 window.KINAN_WALLPAPER_FOLDER_CHANGED=()=>{leaveHomeColour();announceFolder();showNewFolder()};
 window.addEventListener('storage',event=>{
  if(event.key!==FOLDER_KEY)return;
  showNewFolder();homeBoard.wallStart();
 });
 // A corrupt or oversized picture gives nothing: the ones after it are tried (20 a turn at most; when all of those
 // fail, the turning window keeps its place at the last one, so the next turn carries on from there).
 let folderTurn=0; // a newer picture drops the answer of a search still running
 async function showFolderImage(index,persist=true){
  const turn=++folderTurn;
  try{
   let result=await api.wallpaperFolderImage?.(index),tried=index;
   if(!result?.data){
    const info=await api.wallpaperFolderState?.(),tries=Math.min(Number(info?.count)||0,20);
    while(!result?.data&&tried-index<tries-1&&turn===folderTurn&&p().wallpaper.mode==='folder')result=await api.wallpaperFolderImage?.(++tried);
   }
   if(turn!==folderTurn||p().wallpaper.mode!=='folder')return;
   if(persist){p().wallpaper.folderIndex=result?.data?result.index:tried;p().wallpaper.folderChanged=Date.now();save()}
   if(!result?.data)return;
   window.KINAN_HOME_APPEARANCE.setFolderImage(result.data);applyWallpaper();
  }catch{}
 }
 // The Home wallpaper card picks one of the folder images for KINAN itself. It never touches the Windows desktop
 // wallpaper: the whole browser background changes, here and in every other open KINAN window.
 function setFolderWallpaper(index){
  const wanted=Math.max(0,Math.trunc(Number(index)||0)),w=p().wallpaper;
  return Promise.resolve(api.wallpaperFolderImage?.(wanted)).then(result=>{
   if(!result?.data)return false;
   folderTurn++;w.mode='folder';w.folderIndex=Number(result.index)||wanted;w.folderChanged=Date.now();leaveHomeColour();
   save();folderStarted=true;
   window.KINAN_HOME_APPEARANCE.setFolderImage(result.data);applyWallpaper();
   scheduleFolder();
   if(studioRoot())redrawLook('background');
   return true;
  }).catch(()=>false);
 }
 window.KINAN_FOLDER_WALLPAPER_SET=setFolderWallpaper;
 function scheduleFolder(){
  clearInterval(folderTimer);folderTimer=0;
  const w=p().wallpaper;if(w.mode!=='folder'||!w.every)return;
  folderTimer=setInterval(()=>{if(leadsRotation())void showFolderImage(p().wallpaper.folderIndex+1)},w.every*60000);
 }
 function syncFolder(){
  const w=p().wallpaper;
  if(w.mode!=='folder'){if(folderStarted){folderStarted=false;clearInterval(folderTimer);window.KINAN_HOME_APPEARANCE.setFolderImage('')}return}
  if(folderStarted)return;
  folderStarted=true;
  // At launch: the next image when the folder changes at each launch or the interval has passed, else the same one.
  // A second window opened meanwhile shows the current image (only the rotating window advances it).
  const due=!w.every||Date.now()-w.folderChanged>=w.every*60000;
  if(due&&w.folderChanged&&leadsRotation())void showFolderImage(w.folderIndex+1);else void showFolderImage(w.folderIndex,false);
  scheduleFolder();
 }
 // Another window changed the wallpaper preference (app.js storage event): show its image, never save it again.
 window.KINAN_FOLDER_WALLPAPER_SYNC=()=>{
  if(p().wallpaper.mode!=='folder'||!folderStarted)return syncFolder();
  void showFolderImage(p().wallpaper.folderIndex,false);scheduleFolder();
 };
