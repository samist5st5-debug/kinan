'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

// Each test owns one isolated directory and disposes it in its own finally.
function createTempDir(prefix){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),prefix));
 return {dir,dispose:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
module.exports={createTempDir};
