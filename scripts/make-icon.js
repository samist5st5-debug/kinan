'use strict';
// Package the approved KINAN raster mark in native Windows icon sizes.
const fs=require('node:fs'),path=require('node:path');
const out=path.join(__dirname,'..','build'),assets=path.join(__dirname,'..','assets','brand');
fs.mkdirSync(out,{recursive:true});
const sizes=[16,24,32,48,64,128,256],pngs=sizes.map(n=>fs.readFileSync(path.join(assets,'icon-'+n+'.png')));
const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
let offset=header.length;
for(let i=0;i<sizes.length;i++){
 const pos=6+i*16,n=sizes[i];header[pos]=n===256?0:n;header[pos+1]=n===256?0:n;
 header.writeUInt16LE(1,pos+4);header.writeUInt16LE(32,pos+6);header.writeUInt32LE(pngs[i].length,pos+8);header.writeUInt32LE(offset,pos+12);offset+=pngs[i].length;
}
const ico=Buffer.concat([header,...pngs]);
fs.writeFileSync(path.join(out,'icon.ico'),ico);
fs.copyFileSync(path.join(assets,'icon-256.png'),path.join(out,'icon.png'));
// The NSIS installer and uninstaller use their own copies of the same approved mark.
for(const name of ['installerIcon.ico','uninstallerIcon.ico'])fs.copyFileSync(path.join(out,'icon.ico'),path.join(__dirname,'..','windows','installer','nsis',name));
console.log('KINAN approved mark packaged at '+sizes.join(', ')+' px');
