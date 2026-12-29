'use strict';
// Byte-for-byte recovery point before this version first touches profile stores.
// No migration, decryption, cookie database or runtime directory copying.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const STORE=/^(?:kinan-data\.json(?:\.protected\.bak)?|(?:kinan-data\.json|kinan-tasks\.json|kinan-login-session(?:-[\w-]{1,100})?\.json)(?:\.bak)?)$/;
const MAX_STORE_BYTES=96*1024*1024;
const MAX_MANIFEST_BYTES=1024*1024;
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function snapshotBytes(fsModule,file,limit){
 const stat=fsModule.lstatSync(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>limit)throw Error('unsafe-recovery-source');
 const bytes=fsModule.readFileSync(file);
 if(bytes.length>limit||bytes.length!==stat.size)throw Error('unsafe-recovery-source');
 return bytes;
}
function createUpgradeSnapshot({directory,version,migration=null,fsModule=fs}){
 if(typeof version!=='string'||!/^\d[\w.-]{0,60}$/.test(version))throw Error('invalid-snapshot-version');
 if(migration!==null&&(typeof migration!=='string'||!/^[-a-z0-9]{1,40}$/.test(migration)))throw Error('invalid-snapshot-migration');
 const parent=path.join(directory,'recovery'),slot=migration?version+'-'+migration:version;
 const destination=path.join(parent,slot),manifest=path.join(destination,'manifest.json');
 if(fsModule.existsSync(parent)){const p=fsModule.lstatSync(parent);if(!p.isDirectory()||p.isSymbolicLink())throw Error('unsafe-recovery-source')}
 if(fsModule.existsSync(destination)){
  const d=fsModule.lstatSync(destination);if(!d.isDirectory()||d.isSymbolicLink())throw Error('invalid-recovery-point');
  const old=JSON.parse(snapshotBytes(fsModule,manifest,MAX_MANIFEST_BYTES).toString('utf8'));
  const seen=new Set();
  if(!old||old.version!==version||(old.migration??null)!==migration||!Array.isArray(old.files)||old.files.some(f=>{
   if(!f||typeof f.name!=='string'||!STORE.test(f.name)||seen.has(f.name)||!Number.isSafeInteger(f.bytes)||f.bytes<0||f.bytes>MAX_STORE_BYTES||!/^[0-9a-f]{64}$/.test(f.sha256))return true;
   seen.add(f.name);
   const bytes=snapshotBytes(fsModule,path.join(destination,f.name),MAX_STORE_BYTES);
   return bytes.length!==f.bytes||digest(bytes)!==f.sha256;
  }))throw Error('invalid-recovery-point');
  // A first run may have had no primary. Preserve that checkpoint separately, but do not
  // let it stand in for the first actual plaintext profile introduced without a version bump.
  const primary=path.join(directory,'kinan-data.json');
  if(migration&&!migration.endsWith('-populated')&&!seen.has('kinan-data.json')&&fsModule.existsSync(primary)){
   const bytes=snapshotBytes(fsModule,primary,MAX_STORE_BYTES);let raw;
   try{raw=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))}catch{}
   if(raw?.format!=='kinan-profile')return createUpgradeSnapshot({directory,version,migration:migration+'-populated',fsModule});
  }
  return{status:'existing',files:old.files.length};
 }
 const names=fsModule.readdirSync(directory).filter(name=>STORE.test(name));
 fsModule.mkdirSync(parent,{recursive:true,mode:0o700});
 const temporary=fsModule.mkdtempSync(path.join(parent,'.pending-'));let committed=false;
 try{
  const files=[];
  for(const name of names){
   const source=path.join(directory,name),bytes=snapshotBytes(fsModule,source,MAX_STORE_BYTES),target=path.join(temporary,name);
   const fd=fsModule.openSync(target,'wx',0o600);try{fsModule.writeFileSync(fd,bytes);fsModule.fsyncSync(fd)}finally{fsModule.closeSync(fd)}
   if(digest(fsModule.readFileSync(target))!==digest(bytes))throw Error('recovery-verification-failed');
   files.push({name,bytes:bytes.length,sha256:digest(bytes)});
  }
  const fd=fsModule.openSync(path.join(temporary,'manifest.json'),'wx',0o600);
  try{fsModule.writeFileSync(fd,JSON.stringify({version,...(migration?{migration}:{}),createdAt:new Date().toISOString(),files},null,2));fsModule.fsyncSync(fd)}finally{fsModule.closeSync(fd)}
  fsModule.renameSync(temporary,destination);committed=true;
  return{status:names.length?'created':'new-profile',files:names.length};
 }finally{if(!committed)fsModule.rmSync(temporary,{recursive:true,force:true})}
}
module.exports={createUpgradeSnapshot};
