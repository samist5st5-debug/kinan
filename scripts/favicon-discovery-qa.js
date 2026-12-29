'use strict';
const assert=require('node:assert/strict');
const {createWebsiteIconService,discoverIcons,iconURL}=require('../electron/site-icons.js');
assert.deepEqual(discoverIcons('<link rel="shortcut icon" href="/brand/icon.png"><link href="//cdn.example.com/a.png" rel="apple-touch-icon"><link rel="stylesheet" href="/x">','https://example.com/'),['https://example.com/brand/icon.png','https://cdn.example.com/a.png']);
for(const value of ['http://example.com/icon','https://127.0.0.1/icon','https://u:p@example.com/a','https://localhost/a','file:///x','https://example.com:9000/a'])assert.equal(iconURL(value),'');
(async()=>{
 let writes=0;const calls=[];
 const fetcher=async url=>{
  calls.push(url);
  if(url==='https://example.com/favicon.ico')return new Response(null,{status:302,headers:{location:'/brand/icon.png'}});
  if(url==='https://example.com/brand/icon.png')return new Response(new Uint8Array([1]),{headers:{'content-type':'image/png'}});
  return new Response('missing',{status:404});
 };
 const image={createFromBuffer:()=>({isEmpty:()=>false,resize:()=>({toDataURL:()=> 'data:image/png;base64,AAAA'})})};
 const service=createWebsiteIconService(image,{},()=>writes++,fetcher);
 assert.equal(await service.getIcon('https://example.com/page'),'data:image/png;base64,AAAA');assert.equal(writes,1);assert(calls.includes('https://example.com/brand/icon.png'));assert(!calls.some(x=>x.includes('google.com')),'First-party redirect needs no provider');
 let seenPrivate=false;
 const unsafe=createWebsiteIconService(image,{},()=>{},async url=>{if(url.includes('127.0.0.1'))seenPrivate=true;return new Response(null,{status:302,headers:{location:'https://127.0.0.1/private'}})});
 assert.equal(await unsafe.getIcon('https://example.com/'),'');assert.equal(seenPrivate,false);
 const page=createWebsiteIconService(image,{},()=>{},async url=>url==='https://example.com/'?new Response('<link rel="icon" href="/nested/a.png">',{headers:{'content-type':'text/html'}}):url.endsWith('/nested/a.png')?new Response(new Uint8Array([1]),{headers:{'content-type':'image/png'}}):new Response(null,{status:404}));
 assert.equal(await page.getIcon('https://example.com/'),'data:image/png;base64,AAAA');
 // A winner leaves no need to download/decode the other candidate icons. The losers own large buffers until aborted.
 let active=0,aborted=0,decodes=0;
 const raceService=createWebsiteIconService({createFromBuffer:()=>{decodes++;return image.createFromBuffer()}},{},()=>{},(url,{signal})=>{
  if(url.endsWith('/favicon.ico'))return Promise.resolve(new Response(new Uint8Array([1]),{headers:{'content-type':'image/png'}}));
  active++;return new Promise((resolve,reject)=>{let held=new Uint8Array(350000);held.fill(1);let timer;const done=()=>{clearTimeout(timer);active--;held=null};
   const cancel=()=>{aborted++;done();reject(signal.reason)};signal.addEventListener('abort',cancel,{once:true});
   timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);const bytes=held;done();resolve(new Response(bytes,{headers:{'content-type':'image/png'}}))},150);
  });
 });
 assert.equal(await raceService.getIcon('https://race.example/page'),'data:image/png;base64,AAAA');
 console.log('favicon race: active losers='+active+', aborted='+aborted+', native decodes='+decodes);
 assert.equal(active,0,'losing fetches retain buffers after the winner');assert.equal(aborted,2);assert.equal(decodes,1);
 console.log('OK bounded favicon redirects, declared paths, first-party preference and private URL rejection.');
})().catch(e=>{console.error(e);process.exitCode=1});
