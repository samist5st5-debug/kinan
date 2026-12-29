'use strict';
// Check the required production dependency graph inside the archive itself.
// Looking at the build machine's node_modules is not enough: the packaging
// crawler can silently omit dependencies even though they resolve on disk.
const path=require('node:path');
const goodName=/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i;
const MAX_MANIFEST=1024*1024,MAX_PACKAGES=512;
function verifyPackagedDependencies(asar,archive,pkg){
 const checked=new Set();
 function visit(manifest,from){
  const optional=manifest.optionalDependencies||{};
  for(const name of Object.keys(manifest.dependencies||{})){
   if(Object.hasOwn(optional,name))continue;
   if(!goodName.test(name)||name.split('/').some(x=>x==='.'||x==='..'))throw Error('Invalid required dependency name: '+name);
   const start=from.split('/').filter(Boolean);
   let member,record;
   while(true){
    if(start.at(-1)!=='node_modules'){
     const at=[...start,'node_modules',name,'package.json'].join('/');
     try{record=asar.statFile(archive,path.normalize(at),false)}catch{record=null}
     if(record){member=at;break}
    }
    if(!start.length)break;start.pop();
   }
   if(!member)throw Error('Missing packaged dependency '+name+' required by '+(from||'app'));
   if(checked.has(member))continue;
   if(checked.size>=MAX_PACKAGES||record.link||record.files||record.unpacked||!Number.isSafeInteger(record.size)||record.size<1||record.size>MAX_MANIFEST){
    throw Error('Invalid packaged dependency manifest: '+member);
   }
   const next=JSON.parse(asar.extractFile(archive,path.normalize(member),false).toString('utf8'));
   if(next?.name!==name)throw Error('Packaged dependency identity mismatch: '+member);
   checked.add(member);visit(next,path.posix.dirname(member));
  }
 }
 visit(pkg,'');return checked.size;
}
module.exports={verifyPackagedDependencies};
