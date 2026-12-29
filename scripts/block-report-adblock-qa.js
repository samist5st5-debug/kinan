'use strict';
// The ad blocker's block-report hooks: excluded pages pass, blocked requests are
// reported, and a hook that throws never changes what gets blocked.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createAdBlocker}=require('../electron/adblock/ad-blocker.js');

(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-block-report-'));
 try{
  const reported=[];let allowPage=false,hooksThrow=false;
  const blocker=createAdBlocker({cachePath:path.join(temp,'hosts.txt'),fetchImpl:async()=>{throw Error('offline')},
   pageAllowed:()=>{if(hooksThrow)throw Error('hook');return allowPage},
   onBlocked:details=>{if(hooksThrow)throw Error('hook');reported.push(details.url)}});
  await blocker.initialize();
  let handler;assert(blocker.attach({webRequest:{onBeforeRequest:(_filter,cb)=>{handler=cb}}}));
  const request=url=>{let value,count=0;handler({url,resourceType:'script',webContentsId:7},r=>{value=r;count++});assert.equal(count,1);return value};

  assert.equal(request('https://ad.doubleclick.net/pixel').cancel,true);
  assert.deepEqual(reported,['https://ad.doubleclick.net/pixel'],'a blocked request is reported once');
  assert.deepEqual(request('https://www.google.com/'),{});
  assert.equal(reported.length,1,'allowed requests are not reported');

  allowPage=true;
  assert.deepEqual(request('https://ad.doubleclick.net/pixel'),{},'an excluded site loads its ads');
  assert.equal(reported.length,1);

  allowPage=false;hooksThrow=true;
  assert.equal(request('https://ad.doubleclick.net/pixel').cancel,true,'a throwing hook never stops blocking');

  // Without hooks the blocker behaves exactly as before.
  const plain=createAdBlocker({cachePath:path.join(temp,'plain.txt'),fetchImpl:async()=>{throw Error('offline')}});
  await plain.initialize();let plainHandler;plain.attach({webRequest:{onBeforeRequest:(_f,cb)=>{plainHandler=cb}}});
  let result;plainHandler({url:'https://ad.doubleclick.net/pixel',resourceType:'script'},r=>{result=r});
  assert.equal(result.cancel,true);
  console.log('OK block report hooks: excluded pages pass, blocked requests reported, failing hooks harmless.');
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exit(1)});
