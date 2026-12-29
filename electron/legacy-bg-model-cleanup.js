'use strict';
// The AI background removal («بالذكاء الاصطناعي (للصور)» in the KINAN Editor) was removed on 2026-12-14 at the owner's
// request: the results were poor and it used a lot of memory. Earlier versions downloaded its model (BiRefNet lite,
// about 123 MB) on first use into <userData>/editor-models/birefnet-lite, through a «birefnet-lite.part» folder.
// retire() removes both, then editor-models itself when nothing else is left in it. Silent, asynchronous and best
// effort: it never throws and never blocks the start (a locked file simply stays until a later start).
const fs=require('node:fs'),path=require('node:path');
const FOLDER='editor-models',MODEL='birefnet-lite';
async function retire({userData,fsModule=fs}={}){
 try{
  if(!userData)return{ok:true,skipped:true};
  const dir=path.join(userData,FOLDER),fsp=fsModule.promises;
  await Promise.all([MODEL,MODEL+'.part'].map(name=>fsp.rm(path.join(dir,name),{recursive:true,force:true}).catch(()=>{})));
  let left=null;try{left=await fsp.readdir(dir)}catch{return{ok:true,folder:false}}
  if(left.length===0){await fsp.rmdir(dir).catch(()=>{});return{ok:true,folder:'removed'}}
  return{ok:true,folder:'kept'};
 }catch{return{ok:false}}
}
module.exports={retire,FOLDER,MODEL};
