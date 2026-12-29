'use strict';
// A small ZIP writer for «تنزيل الكل» in the page media panel (owner 2026-12-12): every file goes into one .zip,
// stored as is (pictures and videos are already compressed), written to disk entry by entry so a large set
// never sits in memory twice. Plain ZIP (no ZIP64): the panel caps the whole archive well under 4 GB.
// File names are UTF-8 (general purpose flag bit 11), so Arabic names open correctly in Windows Explorer.
const fs=require('node:fs');

const CRC_TABLE=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(buf){let c=0xFFFFFFFF;for(let i=0;i<buf.length;i++)c=CRC_TABLE[(c^buf[i])&0xFF]^(c>>>8);return(c^0xFFFFFFFF)>>>0}

function dosTime(date){
 const d=date instanceof Date?date:new Date();
 const time=(d.getHours()<<11)|(d.getMinutes()<<5)|Math.floor(d.getSeconds()/2);
 const day=((Math.max(1980,d.getFullYear())-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
 return{time,day};
}

// Names inside the archive: no folders, no characters Windows refuses, unique (a second «photo.jpg» becomes «photo (2).jpg»).
function safeEntryName(name,used){
 let base=String(name||'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').replace(/^[.\s]+|[.\s]+$/g,'').slice(0,150)||'file';
 const dot=base.lastIndexOf('.');
 const stem=dot>0?base.slice(0,dot):base,ext=dot>0?base.slice(dot):'';
 let candidate=base,n=2;
 while(used.has(candidate.toLowerCase()))candidate=stem+' ('+(n++)+')'+ext;
 used.add(candidate.toLowerCase());
 return candidate;
}

function createZipWriter(file){
 const fd=fs.openSync(file,'w');
 let offset=0;const central=[];const used=new Set();let closed=false;
 const write=buf=>{fs.writeSync(fd,buf,0,buf.length);offset+=buf.length};
 return{
  // Adds one file and returns the name it got inside the archive.
  add(name,data,date){
   if(closed)throw new Error('closed');
   const bytes=Buffer.isBuffer(data)?data:Buffer.from(data);
   if(offset+bytes.length>0xF0000000)throw new Error('too-large');
   const entry=safeEntryName(name,used),nameBuf=Buffer.from(entry,'utf8');
   const crc=crc32(bytes),{time,day}=dosTime(date),at=offset;
   const h=Buffer.alloc(30);
   h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x0800,6);h.writeUInt16LE(0,8);
   h.writeUInt16LE(time,10);h.writeUInt16LE(day,12);h.writeUInt32LE(crc,14);
   h.writeUInt32LE(bytes.length,18);h.writeUInt32LE(bytes.length,22);h.writeUInt16LE(nameBuf.length,26);h.writeUInt16LE(0,28);
   write(h);write(nameBuf);write(bytes);
   central.push({nameBuf,crc,size:bytes.length,time,day,at});
   return entry;
  },
  get count(){return central.length},
  get size(){return offset},
  close(){
   if(closed)return;closed=true;
   try{
    const start=offset;
    for(const e of central){
     const c=Buffer.alloc(46);
     c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x0800,8);c.writeUInt16LE(0,10);
     c.writeUInt16LE(e.time,12);c.writeUInt16LE(e.day,14);c.writeUInt32LE(e.crc,16);c.writeUInt32LE(e.size,20);c.writeUInt32LE(e.size,24);
     c.writeUInt16LE(e.nameBuf.length,28);c.writeUInt16LE(0,30);c.writeUInt16LE(0,32);c.writeUInt16LE(0,34);c.writeUInt16LE(0,36);
     c.writeUInt32LE(0,38);c.writeUInt32LE(e.at,42);
     write(c);write(e.nameBuf);
    }
    const end=Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(0,4);end.writeUInt16LE(0,6);
    end.writeUInt16LE(central.length,8);end.writeUInt16LE(central.length,10);
    end.writeUInt32LE(offset-start,12);end.writeUInt32LE(start,16);end.writeUInt16LE(0,20);
    write(end);
   }finally{fs.closeSync(fd)}
  },
  abort(){if(!closed){closed=true;try{fs.closeSync(fd)}catch{}}try{fs.unlinkSync(file)}catch{}}
 };
}

module.exports={createZipWriter,crc32};
