'use strict';
// Files KINAN writes itself get the Windows Mark-of-the-Web (Zone.Identifier, internet zone) like Chromium downloads.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {zoneIdentifier,markFromInternet,DirectDownload}=require('../electron/media-download.js');
(async()=>{
 assert.equal(zoneIdentifier('https://user:pw@evil.example/x.exe','https://site.example/page'),'[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://site.example/page\r\nHostUrl=https://evil.example/x.exe\r\n','internet zone, no credentials');
 assert.equal(zoneIdentifier('data:x',''),'[ZoneTransfer]\r\nZoneId=3\r\n','only web addresses are recorded');
 const writes=[];
 assert.equal(await markFromInternet('C:\\D\\x.exe','https://a.example/x.exe','',"win32",async(f,t)=>writes.push([f,t])),true);
 assert.equal(writes[0][0],'C:\\D\\x.exe:Zone.Identifier');
 assert.equal(await markFromInternet('/tmp/x','https://a.example/x','',"linux",async()=>writes.push(1)),false);assert.equal(writes.length,1,'nothing outside Windows');
 assert.equal(await markFromInternet('x','https://a.example/','',"win32",async()=>{throw Object.assign(Error('no ADS'),{code:'EINVAL'})}),false,'FAT32: no mark, no failure');
 // A finished DirectDownload is marked (checked through the source: the stream write itself is platform neutral).
 const src=fs.readFileSync(path.join(__dirname,'../electron/media-download.js'),'utf8');
 assert.equal((src.match(/rename\(temp,this\.savePath\);await markFromInternet\(this\.savePath,this\.url,this\.headers\?\.Referer\)/g)||[]).length,2,'direct and video downloads are marked');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-motw-'));
 try{const item=new DirectDownload({url:'https://a.example/f.bin',buffer:Buffer.from('abc'),mime:'application/octet-stream',filename:'f.bin'});item.savePath=path.join(dir,'f.bin');await item.start();assert.equal(item.state,'completed');assert.equal(fs.readFileSync(item.savePath,'utf8'),'abc')}
 finally{fs.rmSync(dir,{recursive:true,force:true})}
 console.log('PASS mark of the web: files KINAN saves itself are marked as downloaded from the internet on Windows.');
})().catch(e=>{console.error(e);process.exitCode=1});
