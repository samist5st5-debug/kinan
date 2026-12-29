'use strict';
// Private-window favicon leak (0.9.118): the shell view runs in the default session, so a site icon address handed
// to it as <img src> was fetched with the normal profile's cookies and cache, even for a private or account tab.
// Icons must reach the shell only as PNG data: URLs read through the tab's own session; a private tab's icon is
// never stored in the site-icon cache (saved in the profile), and the shell CSP loads no http/https images.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createWebsiteIconService}=require('../electron/site-icons.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const csp=(read('ui/index.html').match(/Content-Security-Policy" content="([^"]+)"/)||[])[1]||'';
const imgSrc=(csp.match(/img-src([^;]*)/)||[])[1]||'';
assert(imgSrc&&!/\bhttps?:/.test(imgSrc),'The shell CSP must not let <img> load site addresses: '+imgSrc);
const tabs=read('electron/tabs-controller.js');
const handler=(tabs.match(/on\('page-favicon-updated'[\s\S]*?\n\s*notify\(p\);\}\);/)||[])[0]||'';
assert(handler,'page-favicon-updated handler not found');
assert(/sessionFetch\(wc\.session,/.test(handler),'Tab icons are read through the tab\'s own session');
assert(/p\.private\?Promise\.resolve\(''\):service\.remember\(/.test(handler),'A private tab\'s icon never goes through the persistent cache');
assert(/service\.download\(source,fetcher,true\)/.test(handler)&&/p\.iconData/.test(handler),'The icon data reaches the window\'s in-memory map');
const main=read('electron/main.js');
assert(/favicon:shellIcon\(p,t\.favicon,t\.url\)/.test(main)&&/siteFavicon:t\.siteGroup\?shellIcon\(p,t\.siteFavicon,t\.url\)/.test(main),'state() gives the shell data: icons only');
const toolbar=require('./ui-source.js').partSource('app-toolbar.js');
assert(!/validURL\((?:item\.favicon|overflowIcon\(tab\))\)/.test(toolbar),'The tab strip draws only data: icons');
(async()=>{
 let writes=0;const sessions=[];
 const png=Buffer.from('89504e470d0a1a0a','hex');
 const image={createFromBuffer:()=>({isEmpty:()=>false,resize:()=>({toDataURL:()=>'data:image/png;base64,AAAA'})})};
 const service=createWebsiteIconService(image,{},()=>writes++,async()=>{throw Error('the shared icon session must not be used')});
 const tabFetcher=name=>async(url,options)=>{sessions.push([name,url,options.redirect]);
  if(url.endsWith('/big.png'))return new Response(Buffer.alloc(400_000),{headers:{'content-type':'image/png'}});
  if(url.endsWith('/page.html'))return new Response('<html>',{headers:{'content-type':'text/html'}});
  return new Response(png,{headers:{'content-type':'image/png'}})};
 // Private tab: read through its own session, nothing cached or saved.
 assert.equal(await service.download('http://127.0.0.1:8080/favicon.ico',tabFetcher('private'),true),'data:image/png;base64,AAAA');
 assert.equal(writes,0,'A private tab icon is never saved');assert.deepEqual(Object.keys(service.cache),[]);
 assert.deepEqual(sessions[0].slice(0,2),['private','http://127.0.0.1:8080/favicon.ico']);
 await assert.rejects(service.download('https://example.com/big.png',tabFetcher('private'),true),/Oversized/,'size cap');
 await assert.rejects(service.download('https://example.com/page.html',tabFetcher('private'),true),/Unexpected icon content/,'content-type check');
 await assert.rejects(service.download('file:///c:/x.png',tabFetcher('private'),true),/Unsafe/,'only http(s)');
 await assert.rejects(service.download('https://u:p@example.com/a.png',tabFetcher('private'),true),/Unsafe/,'no credentials in the address');
 // A normal or account tab: its own session, cached by site.
 assert.equal(await service.remember('https://example.com/a','https://example.com/favicon.ico',tabFetcher('account')),'data:image/png;base64,AAAA');
 assert.equal(writes,1);assert(sessions.some(x=>x[0]==='account'));
 console.log('PASS favicon shell: icons read through the tab\'s own session, data: only in the shell (CSP has no http/https img-src), private icons never cached or saved, size and content-type checked.');
})().catch(e=>{console.error(e);process.exitCode=1});
