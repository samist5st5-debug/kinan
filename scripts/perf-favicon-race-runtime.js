'use strict';
// Standalone Electron / Windows synthetic native favicon benchmark; no user profile, no external requests.
// Launch the Electron engine with this script, KINAN_RAM_ROOT and KINAN_RAM_RUN set to absolute isolated directories.
const {app,nativeImage,BrowserWindow,WebContentsView,net,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const root=process.env.KINAN_RAM_ROOT,run=process.env.KINAN_RAM_RUN;
if(!root||!run)throw Error('Explicit isolated paths required');
fs.mkdirSync(run,{recursive:true});app.setPath('userData',path.join(run,'profile'));app.setPath('sessionData',path.join(run,'session'));
const {createWebsiteIconService}=require(path.join(root,'electron/site-icons.js'));
const {createQuickPeek}=require(path.join(root,'electron/quick-peek.js'));
const {createSessionFetch}=require(path.join(root,'electron/session-fetch.js'));
const {createHash}=require('node:crypto');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function crc32(buf){let crc=-1;for(const n of buf){crc^=n;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^-1)>>>0}
function chunk(type,bytes){const header=Buffer.alloc(8);header.writeUInt32BE(bytes.length);header.write(type,4);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4),bytes])));return Buffer.concat([header,bytes,crc])}
function png(size){const header=Buffer.alloc(13);header.writeUInt32BE(size);header.writeUInt32BE(size,4);header[8]=8;header[9]=2;
 const raw=Buffer.alloc((3*size+1)*size);for(let y=0;y<size;y++)raw.fill(47,y*(3*size+1)+1,(y+1)*(3*size+1));
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
const samples=[];function sample(label){const metrics=app.getAppMetrics(),m={label,t:Date.now(),processes:metrics.length,rss:process.memoryUsage().rss,workingSetKiB:metrics.reduce((n,x)=>n+(x.memory?.workingSetSize||0),0),privateKiB:metrics.reduce((n,x)=>n+(x.memory?.privateBytes||0),0)};samples.push(m);return m}
(async()=>{await app.whenReady();const small=png(48),large=png(3072);assert(large.length<350000);let slowSent=0,slowCanceled=0,slowStarted=0,decodes=0;
 const sockets=new Set();const srv=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname.startsWith('/page')){res.setHeader('Content-Type','text/html');res.end('<!doctype html><link rel="icon" href="/favicon.ico"><title>Fixture</title>');return}
  if(pathname.endsWith('favicon.ico')){res.setHeader('Content-Type','image/png');res.end(small);return}
  slowStarted++;const timer=setTimeout(()=>{if(res.destroyed)return;slowSent++;res.setHeader('Content-Type','image/png');res.end(large)},300);
  res.on('close',()=>{clearTimeout(timer);if(!res.writableEnded)slowCanceled++});
 });srv.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s))});await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+srv.address().port;let race;
 try{
  const ses=session.fromPartition('perf-icon-fixture'),sessionFetch=createSessionFetch({net,credentialsFor:()=>null});
  const service=createWebsiteIconService({createFromBuffer(bytes){decodes++;const image=nativeImage.createFromBuffer(bytes);sample('decoded-'+image.getSize().width);return image}},{},()=>{},(u,o)=>sessionFetch(ses,origin+'/'+new URL(u).host+new URL(u).pathname,o));
  // Both versions request the very same 12 hosts, in 3 waves of 4. Two large slow candidates/host.
  await sleep(700);const start=sample('before-race');const winners=[];
  for(let wave=0;wave<3;wave++){const results=await Promise.all(Array.from({length:4},(_,i)=>service.getIcon('https://site-'+(wave*4+i)+'.fixture.test/')));winners.push(...results);await sleep(1000);sample('settled-wave-'+wave)}
  assert.equal(winners.length,12);assert(winners.every(x=>x===winners[0]&&x.startsWith('data:image/png;base64,')));await sleep(1500);const final=sample('after-race');
  race={start,final,decodes,slowStarted,slowSent,slowCanceled,largeFixtureBytes:large.length,largeDecodedPixels:3072*3072,uniqueWinners:new Set(winners).size,winnerSHA256:createHash('sha256').update(winners[0]).digest('hex')};
  // Real native windows and WebContentsViews, no foreground interaction or account. Seed the known ordinary tab cache
  // near its existing limit, then adopt, release, and close 12 real peeks. The synthetic favicon URL is the only changing field.
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true}}),base=new WebContentsView({webPreferences:{sandbox:true}});win.contentView.addChildView(base);base.setBounds({x:0,y:0,width:480,height:360});await base.webContents.loadURL(origin+'/page');
  const tab={id:1,view:base},p={win,tabs:[tab],activeId:1,iconData:new Map()};const icon=nativeImage.createFromBuffer(small).toDataURL();
  for(let i=0;i<198;i++)p.iconData.set('https://seed.test/'+i+'.png',icon+i);let adopted=0;
  const peeks=createQuickPeek({WebContentsView,liveContents:t=>t?.view?.webContents,newTab:(_p,_u,_a,_account,{adopt})=>{adopted++;adopt.close();return 2},showTab(){},resizeView(){},notify(){},getStore:()=>({}),safeWebURL:u=>String(u).startsWith(origin),rememberHistory(){},iconFor:()=>icon});
  const peekStart=sample('before-adoptions');for(let i=0;i<12;i++){assert(peeks.open(p,tab,origin+'/page-'+i));const peek=p.peeks[0],wc=peek.wc;
   if(wc.isLoading())await Promise.race([new Promise(r=>wc.once('did-stop-loading',r)),sleep(1500)]);wc.emit('page-favicon-updated',{},[origin+'/distinct-'+i+'.png']);await sleep(5);peeks.toTab(p);await sleep(35)}
  await sleep(1500);const count=p.iconData.size,bytes=[...p.iconData.values()].reduce((n,v)=>n+Buffer.byteLength(v),0),peekEnd=sample('after-adoptions');assert.equal(adopted,12);assert.equal(p.peeks.length,0);assert(p.iconData.has(origin+'/distinct-11.png'));base.webContents.close();win.destroy();
  const report={root,versions:process.versions,race,peek:{start:peekStart,end:peekEnd,adopted,count,retainedPayloadBytes:bytes,firstSeedRetained:p.iconData.has('https://seed.test/0.png')},samples};
  fs.writeFileSync(path.join(run,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({race,peek:report.peek}));
 }finally{for(const socket of sockets)socket.destroy();await new Promise(r=>srv.close(r))}
 app.quit();
})().catch(e=>{fs.writeFileSync(path.join(run,'error.txt'),String(e.stack||e));console.error(e);app.exit(1)});
