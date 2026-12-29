'use strict';
// Real Electron check of link routing. A local server answers like a code host: an address that belongs to
// one account is "not found" for the others. Three accounts hold cookies for it. A link clicked in another tab
// must end up in the account that can see it, be remembered, and (for a download) still download.
const {app,BrowserWindow,Menu,session,webContents}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-route-qa-'));
app.setPath('userData',profile);app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-route-dl-')));
app.commandLine.appendSwitch('disable-gpu');app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const icon=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAMElEQVR42mNkYGD4z0AEYBxVSF+FjP+JUEi2QpIVkqWQbIVkKyRZIVkKyVZIlkKyFQIAGxYIEa9e5ZIAAAAASUVORK5CYII=','base64');
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 const until=async(label,test,limit=200)=>{for(let i=0;i<limit;i++){if(await test())return;await wait(50)}throw Error('Timed out: '+label)};
 const log=[];
 const owner={'/private/repo':'bob','/files/pack.zip':'carol','/other/one':'carol'};
 const server=http.createServer((req,res)=>{
  const sid=/(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie||'')?.[1]||'';
  const pathname=new URL(req.url,'http://x').pathname;
  if(pathname.startsWith('/favicon')){res.writeHead(200,{'content-type':'image/png'});return res.end(icon)}
  log.push({path:pathname,sid});
  if(pathname==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><meta charset=utf-8><body style="font:16px sans-serif">'+
   [['repo','/private/repo'],['zip','/files/pack.zip'],['dead','/nothing/here'],['repo2','/other/one']].map(([id,href])=>'<p><a id='+id+' href="'+href+'" target=_blank style="display:block;padding:12px">'+id+'</a></p>').join(''))}
  if(pathname==='/nothing/here'||(owner[pathname]&&owner[pathname]!==sid)){res.writeHead(404,{'content-type':'text/html'});return res.end('<title>not found</title>Not Found')}
  if(pathname.endsWith('.zip')){res.writeHead(200,{'content-type':'application/zip','content-disposition':'attachment; filename="pack.zip"'});return res.end('PK-test')}
  res.writeHead(200,{'content-type':'text/html'});res.end('<title>'+pathname+'</title><link rel="icon" href="/favicon.ico">ok '+pathname);
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 const menus=require('./account-menu-driver.js')(Menu,js,wait);
 const id={};for(const [key,name] of [['a','Alice'],['b','Bob'],['c','Carol']]){id[key]=(await js('kinan.accountCreate('+JSON.stringify(name)+')')).accounts.at(-1).id}
 for(const [key,value] of [['a','alice'],['b','bob'],['c','carol']])await session.fromPartition('persist:account-'+id[key]).cookies.set({url:base+'/',name:'sid',value});
 const state=()=>js('kinan.state()');
 const opener=await js('kinan.newTab('+JSON.stringify(base+'/')+')');await wait(1500);
 const page=webContents.getAllWebContents().find(w=>w.getURL()===base+'/');
 const clickLink=async key=>{
  await js('kinan.activate('+opener+')');await wait(250);
  const at=await page.executeJavaScript(`(()=>{const r=document.getElementById(${JSON.stringify(key)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  page.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);
  page.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});page.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});
 };
 const sids=pathname=>log.filter(x=>x.path===pathname).map(x=>x.sid);
 const newTabs=async before=>(await state()).tabs.filter(t=>!before.includes(t.id));
 const closeExtras=async keep=>{for(const t of (await state()).tabs)if(!keep.includes(t.id)&&/127\.0\.0\.1/.test(t.url)&&t.id!==opener&&!t.siteGroup)await js('kinan.closeTab('+t.id+')')};
 // 1. A link to something only Bob can see: Alice's copy says "not found", Bob's works, and the tab stays in Bob.
 let before=(await state()).tabs.map(t=>t.id);
 await clickLink('repo');
 await until('repo opened in Bob',async()=>(await newTabs(before)).some(t=>t.accountId===id.b&&t.title==='/private/repo'));
 assert.deepEqual(sids('/private/repo'),['alice','bob'],'The accounts were tried in turn until one could see it');
 await wait(500);
 assert.equal((await state()).history.some(h=>h.url.endsWith('/private/repo')),true,'The page that worked is in the history');
 // 2. The same link again goes straight to Bob.
 await closeExtras([]);log.length=0;before=(await state()).tabs.map(t=>t.id);
 await clickLink('repo');
 await until('repo again in Bob',async()=>(await newTabs(before)).some(t=>t.accountId===id.b&&t.title==='/private/repo'));
 assert.deepEqual(sids('/private/repo'),['bob'],'The account that worked is remembered for that address');
 // 3. A download link: wrong accounts get a "not found" page, the right one downloads.
 await closeExtras([]);log.length=0;before=(await state()).tabs.map(t=>t.id);
 await clickLink('zip');
 await until('download starts',async()=>(await state()).downloads.some(d=>d.filename.startsWith('pack')));
 assert.deepEqual(sids('/files/pack.zip'),['alice','bob','carol'],'The download link found the account that has it');
 await until('download done',async()=>(await state()).downloads.find(d=>d.filename.startsWith('pack'))?.status==='completed');
 assert((await newTabs(before)).some(t=>t.accountId===id.c),'The tab is in the account that downloaded it');
 // 4. A dead link: every account is tried once, then it stops and shows the not-found page.
 await closeExtras([]);log.length=0;before=(await state()).tabs.map(t=>t.id);
 await clickLink('dead');
 await until('all tried',()=>sids('/nothing/here').length>=3);
 await wait(1500);
 assert.deepEqual(sids('/nothing/here'),['alice','bob','carol'],'Each account is tried once and no more');
 assert((await newTabs(before)).some(t=>/\/nothing\/here/.test(t.url)),'The not-found page stays open');
 // 5. The account that works joins the site group its site already has.
 await closeExtras([]);
 const base2=await js('kinan.newTab('+JSON.stringify(base+'/page')+','+JSON.stringify(id.a)+')');
 await until('page loaded',async()=>(await state()).tabs.find(t=>t.id===base2)?.title==='/page');await wait(600);
 assert.equal(await menus.add(base2,'Bob'),true,'A group of Alice and Bob exists');
 log.length=0;before=(await state()).tabs.map(t=>t.id);
 await clickLink('repo2');
 await until('Carol joins the group',async()=>{const tabs=(await state()).tabs,grouped=tabs.filter(t=>t.siteGroup);return grouped.length===3&&grouped.some(t=>t.accountId===id.c&&t.title==='/other/one')});
 assert.deepEqual(sids('/other/one'),['alice','bob','carol'],'Alice and Bob said not found, Carol could see it');
 const grouped=(await state()).tabs.filter(t=>t.siteGroup);
 assert.equal(new Set(grouped.map(t=>t.siteGroup)).size,1,'All three accounts are one group');
 await until('one strip item with three accounts',()=>js('document.querySelectorAll(".tab.site-group").length===1&&document.querySelectorAll(".tab.site-group .site-acc").length===3'));
 server.close();
 console.log('PASS link routing runtime: a link picks the account that can see it, the choice is remembered, a download follows, a dead link stops, the tab joins its site group.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
