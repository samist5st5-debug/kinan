'use strict';
// Theme Pack import/export. A theme is data only: the file is chosen through a native dialog, read with a hard size
// limit, validated by the shared ui/theme-packs.js model and never evaluated. Export writes exactly the validated pack
// to the path the user chose; no path, image or HTML from the document reaches the renderer or the profile store.
const PACKS=require('../ui/theme-packs.js');

function registerThemePackIpc({handle,dialog,app,fs,path,nativeText}){
 handle('theme-import',async p=>{
  const picked=await dialog.showOpenDialog(p.win,{title:nativeText('kxThemeImport'),properties:['openFile'],
   filters:[{name:nativeText('kxThemeFiles'),extensions:['json','kinantheme']}]});
  if(picked.canceled||!picked.filePaths?.[0])return{status:'canceled'};
  let fd;
  try{
   const flags=fs.constants.O_RDONLY|(fs.constants.O_NONBLOCK||0);
   fd=await fs.promises.open(picked.filePaths[0],flags);
   const stat=await fd.stat();
   if(!stat.isFile())return{status:'invalid',error:'not-a-file'};
   if(stat.size>PACKS.MAX_BYTES)return{status:'too-large'};
   // Check and read the same descriptor, with a one-byte sentinel for files that grow while open.
   const bytes=Buffer.alloc(PACKS.MAX_BYTES+1);
   let used=0;
   while(used<bytes.length){
    const {bytesRead}=await fd.read(bytes,used,bytes.length-used,used);
    if(!bytesRead)break;
    used+=bytesRead;
   }
   if(used>PACKS.MAX_BYTES)return{status:'too-large'};
   const result=PACKS.parse(bytes.toString('utf8',0,used));
   return result.ok?{status:'imported',format:result.format,pack:result.pack}:{status:'invalid',error:result.error};
  }catch{return{status:'failed'}}
  finally{if(fd)await fd.close().catch(()=>{})}
 });
 handle('theme-export',async(p,value)=>{
  const pack=PACKS.normalize(value);
  if(!pack)return{status:'invalid'};
  const chosen=await dialog.showSaveDialog(p.win,{title:nativeText('kxThemeExport'),
   defaultPath:path.join(app.getPath('documents'),PACKS.fileName(pack)),
   filters:[{name:nativeText('kxThemeFiles'),extensions:['json']}]});
  if(chosen.canceled||!chosen.filePath)return{status:'canceled'};
  try{
   const file=/\.json$/i.test(chosen.filePath)?chosen.filePath:chosen.filePath+'.kinantheme.json';
   await fs.promises.writeFile(file,PACKS.toJson(pack),'utf8');
   return{status:'saved',name:pack.name.en};
  }catch{return{status:'failed'}}
 });
}

module.exports={registerThemePackIpc};
