'use strict';
// Real Electron check (owner 2026-12-21): a tab a page opens goes right beside the tab that opened it, as in Chrome, not
// at the end of the strip. Driven with REAL input (sendInputEvent) on local pages:
//  - Ctrl+click, middle click, target=_blank, window.open from a click, a same-origin blob: page (target=_blank link), and the page menu's
//    «فتح الرابط في تبويب جديد» / «فتح الصورة في تبويب جديد» (the owner's example: an image in a web app) and «open video in new tab»;
//  - three links from tab 2 of 5 land 2,c1,c2,c3,3 (in order, not reversed) and the opener stays in front;
//  - switching tabs, navigating the opener and closing one of its tabs start over beside the opener;
//  - the + button (and kinan.newTab) still adds at the end;
//  - a grouped opener's tabs join its group beside it; a pinned opener's go to the first place after the pinned tabs;
//  - a foreground tab (target=_blank) closed at once returns to its opener;
//  - the strip draws that order in Arabic, horizontal and vertical (DOM order = state order);
//  - the saved session keeps the new order, and a second run (--restore) brings the tabs back in it.
// TABPOS_SHOT=<file.png>: only open 3 links from tab 2 of 5 (ar, light) and save a picture of the strip (TABPOS_VERTICAL=1: the
// side list), no assertions
// (used for before/after pictures on main too). Run: npm run check:tab-open-position (both runs, one after the other)
const {app,BrowserWindow,webContents,Menu}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tabpos-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// The page menu is read from Electron's Menu (the shell's drawn menu declines, scripts/native-page-menus.js).
const menus=[];Menu.buildFromTemplate=items=>{menus.push(items);return{popup(o){setImmediate(()=>o?.callback?.())},closePopup(){}}};
// What KINAN saves is read as it goes to disk (a test machine without a keyring cannot encrypt the profile file).
const PS=require('../electron/profile-store.js'),realSave=PS.saveProfileStoreAsync;let savedStore=null;
PS.saveProfileStoreAsync=(file,value,...rest)=>{savedStore=JSON.parse(JSON.stringify(value));return realSave(file,value,...rest).catch(()=>false)};
// Second run (--restore): start from the session the first run saved; the tabs come back in that order.
const RESTORE=process.argv.includes('--restore'),SESSION_FILE=path.join(os.tmpdir(),'kinan-tabpos-session.json');
if(RESTORE)fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'restore',language:'ar',sessionWindows:JSON.parse(fs.readFileSync(SESSION_FILE,'utf8'))}));
require('./native-page-menus.js');require('../electron/main.js');
const I18N=require('../ui/i18n.js');
const SHOT=process.env.TABPOS_SHOT||'';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const timer=setTimeout(()=>{console.error('FAIL tab-open-position deadline');app.exit(1)},240000);
const MP4=fs.readFileSync(path.join(__dirname,'fixtures','media','video.mp4'));
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://x').pathname;
 if(p==='/img.png'){res.writeHead(200,{'content-type':'image/png'});return res.end(PNG)}
 if(p==='/clip.mp4'){res.writeHead(200,{'content-type':'video/mp4','content-length':MP4.length});return res.end(MP4)}
 // Each page has its own numbered icon, so the strip's tiles can be told apart in the pictures: p1…p5 grey, links blue.
 if(p.startsWith('/icon/')){const n=p.slice(6,-4),link=/-L\d$/.test(n),label=link?n.slice(-1):n.replace(/\D/g,'');
  res.writeHead(200,{'content-type':'image/svg+xml'});return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${link?'#2f6fdf':'#6b7280'}"/><text x="16" y="23" font-family="sans-serif" font-size="20" font-weight="700" fill="#fff" text-anchor="middle">${link?'↗'+label:label}</text></svg>`)}
 if(p.startsWith('/favicon')){res.writeHead(204);return res.end()}
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
 const name=p.slice(1)||'root';
 res.end(`<!doctype html><meta charset=utf-8><title>${name}</title><link rel=icon href="/icon/${name}.svg"><body style="margin:0;font:16px sans-serif">
  ${[1,2,3,4,5,6].map(k=>`<a id=a${k} href="/${name}-L${k}" style="display:block;padding:6px">link ${k}</a>`).join('')}
  <a id=blank href="/${name}-B" target=_blank style="display:block;padding:6px">blank</a>
  <button id=wo onclick="window.open('/${name}-W','_blank')" style="display:block;padding:6px">window.open</button>
  <a id=blob target=_blank style="display:block;padding:6px">blob</a>
  <script>document.getElementById('blob').href=URL.createObjectURL(new Blob(['<title>blob</title>blob page'],{type:'text/html'}))</script>
  <img id=img src="/img.png" width=80 height=40 style="display:block;background:#ccc">
  <video id=vid src="/clip.mp4" width=120 height=60 muted style="display:block"></video>`);
}).listen(0,'127.0.0.1');
(async()=>{try{
 await app.whenReady();await new Promise(r=>server.listening?r():server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 let win;for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));if(win)break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 win.setBounds({x:0,y:0,width:1280,height:720});
 await js(`pref.theme='light';save();applyTheme();true`);
 const until=async(label,test,limit=160)=>{for(let i=0;i<limit;i++){let v;try{v=await test()}catch{}if(v)return v;await wait(50)}throw Error('Timed out: '+label)};
 const st=()=>js('kinan.state()');
 if(RESTORE){
  const want=JSON.parse(fs.readFileSync(SESSION_FILE,'utf8'))[0].tabs.map(t=>t.url);
  await until('restored in the saved order',async()=>JSON.stringify((await st()).tabs.map(t=>t.url))===JSON.stringify(want),200);
  fs.rmSync(SESSION_FILE,{force:true});clearTimeout(timer);server.close();
  console.log('PASS tab-open-position restore: the saved session comes back in the order the opened tabs had ('+want.length+' tabs).');
  return app.exit(0);
 }
 const order=async()=>(await st()).tabs.map(t=>t.id);
 const titleOf=async id=>(await st()).tabs.find(t=>t.id===id)?.title;
 const pageOf=url=>webContents.getAllWebContents().find(w=>{try{return w.getURL()===url}catch{return false}});
 const open=async name=>{const url=base+'/'+name,id=await js('kinan.newTab('+JSON.stringify(url)+')');await until('loaded '+name,()=>{const w=pageOf(url);return w&&!w.isLoading()});return id};
 const wcOf=async id=>{const t=(await st()).tabs.find(x=>x.id===id);return pageOf(t.url)};
 const activate=async id=>{await js('kinan.activate('+id+')');await until('active '+id,async()=>(await st()).activeId===id);await wait(250)};
 async function press(id,selector,{button='left',modifiers=[]}={}){
  const wc=await wcOf(id);
  const at=await wc.executeJavaScript(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});const r=e.getBoundingClientRect();return{x:Math.round(r.x+Math.min(20,r.width/2)),y:Math.round(r.y+r.height/2)}})()`);
  const down=button==='middle'?[...modifiers,'middleButtonDown']:button==='right'?[...modifiers,'rightButtonDown']:modifiers;
  wc.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(60);
  wc.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button,clickCount:1,modifiers:down});await wait(30);
  wc.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button,clickCount:1,modifiers:down});
 }
 // One new tab from an action; answers its id once it has a title (so the next action sees it placed).
 async function opened(label,act){
  const before=await order();await act();
  const id=await until(label+' opens one tab',async()=>{const now=await order();const fresh=now.filter(x=>!before.includes(x));return fresh.length===1&&fresh[0]});
  await wait(350);assert.equal((await order()).length,before.length+1,label+': exactly one tab');return id;
 }
 const ctrl=(id,sel)=>opened('Ctrl+click '+sel,()=>press(id,sel,{modifiers:['control']}));
 const labels=key=>['ar','en'].map(l=>I18N.translations[l][key]);
 const menuItem=async(id,sel,key)=>{menus.length=0;await press(id,sel,{button:'right'});const items=await until('menu on '+sel,()=>menus.at(-1));
  const item=items.find(i=>labels(key).includes(i.label));assert(item,key+' in the menu: '+items.map(i=>i.label).join(' | '));return item};
 const expect=async(label,ids)=>{const now=await order();assert.deepEqual(now,ids,label+': '+JSON.stringify(now)+' expected '+JSON.stringify(ids))};
 const closeExtra=async keep=>{for(const id of await order())if(!keep.includes(id))await js('kinan.closeTab('+id+')');await until('closed extra',async()=>(await order()).length===keep.length)};

 // Five tabs (the start-up Home tab closed): + / kinan.newTab adds each at the end.
 const home=(await order())[0];
 const P=[];for(let k=1;k<=5;k++)P.push(await open('p'+k));
 await js('kinan.closeTab('+home+')');await until('home closed',async()=>!(await order()).includes(home));
 if(!SHOT)await expect('new tabs from + go to the end',P);

 // Three links from tab 2 of 5.
 await activate(P[1]);
 const c1=await ctrl(P[1],'#a1'),c2=await ctrl(P[1],'#a2'),c3=await ctrl(P[1],'#a3');
 if(SHOT){
  if(process.env.TABPOS_VERTICAL){await js('pref.verticalTabs=true;pref.verticalTabsIcons=false;save();kex.appearance();refresh();true');await until('vertical mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')`))}
  await wait(1500);
  const strip=await js(`(()=>{const r=document.getElementById('tabs').getBoundingClientRect();return ${!!process.env.TABPOS_VERTICAL}?{x:Math.max(0,Math.round(r.left)-8),y:0,width:Math.round(r.width)+16,height:Math.min(innerHeight,Math.round(r.top+520))}:{x:0,y:0,width:Math.round(innerWidth),height:Math.round(r.bottom+46)}})()`);
  fs.mkdirSync(path.dirname(SHOT),{recursive:true});fs.writeFileSync(SHOT,(await win.webContents.capturePage(strip)).toPNG());
  console.log('shot',SHOT,JSON.stringify((await st()).tabs.map(t=>t.title)));clearTimeout(timer);app.exit(0);return;
 }
 await expect('3 links from tab 2 of 5 go p2, link 1, link 2, link 3, p3',[P[0],P[1],c1,c2,c3,P[2],P[3],P[4]]);
 assert.equal((await st()).activeId,P[1],'the opener stays in front (background open unchanged)');
 // The strip draws that order (Arabic, horizontal and vertical).
 const domOrder=()=>js(`[...document.querySelectorAll('#tabs .tab[data-activate]')].map(e=>Number(e.dataset.activate))`);
 await until('strip DOM order (horizontal, ar)',async()=>JSON.stringify(await domOrder())===JSON.stringify(await order()));
 assert.equal(await js('document.documentElement.dir||getComputedStyle(document.body).direction'),'rtl','Arabic window is RTL');
 await js('pref.verticalTabs=true;pref.verticalTabsIcons=false;save();kex.appearance();refresh();true');
 await until('vertical mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')`));await wait(400);
 await until('strip DOM order (vertical, ar)',async()=>JSON.stringify(await domOrder())===JSON.stringify(await order()));
 await js('pref.verticalTabs=false;save();kex.appearance();refresh();true');await wait(400);

 // + while a run is open: still the end.
 const plus=await opened('+ button',()=>js('kinan.newTab()'));
 assert.equal((await order()).at(-1),plus,'+ adds at the end');await closeExtra([...P,c1,c2,c3]);

 // Switching away and back starts over beside the opener.
 await activate(P[3]);await activate(P[1]);
 const s1=await ctrl(P[1],'#a4');
 await expect('after a switch the next link goes right after the opener',[P[0],P[1],s1,c1,c2,c3,P[2],P[3],P[4]]);
 // The opener navigates (same page again, new document): starts over.
 const navURL=(await st()).tabs.find(t=>t.id===P[1]).url;
 await js(`kinan.navigate(${P[1]},${JSON.stringify(navURL)})`);await until('opener reloaded',()=>{const w=pageOf(navURL);return w&&!w.isLoading()});await wait(300);
 const n1=await ctrl(P[1],'#a5');
 assert.equal((await order()).indexOf(n1),(await order()).indexOf(P[1])+1,'after the opener navigates the next link goes right after it');
 // Closing one of the tabs of the current run starts over.
 const n2=await ctrl(P[1],'#a1');await js('kinan.closeTab('+n2+')');await until('n2 closed',async()=>!(await order()).includes(n2));
 const x1=await ctrl(P[1],'#a6');
 assert.equal((await order()).indexOf(x1),(await order()).indexOf(P[1])+1,'after closing one of its tabs the next link goes right after the opener');
 await closeExtra(P);

 // Middle click, window.open, a blob: page and the page menu (link, then the owner's image) chain in order.
 await activate(P[1]);
 const m=await opened('middle click',()=>press(P[1],'#a1',{button:'middle'}));
 const w=await opened('window.open',()=>press(P[1],'#wo'));
 await activate(P[1]);// window.open from a click opens in front: back to the opener (a switch, so the run starts over)
 const b=await opened('blob: page',()=>press(P[1],'#blob'));
 await until('blob tab is blob:',async()=>/^blob:/.test((await st()).tabs.find(t=>t.id===b)?.url||'')||/blob/.test(await titleOf(b)||''));
 await activate(P[1]);
 const lk=await opened('menu «open link in new tab»',async()=>(await menuItem(P[1],'#a2','ctxOpenLinkNewTab')).click());
 await activate(P[1]);
 const im=await opened('menu «open image in new tab»',async()=>(await menuItem(P[1],'#img','ctxOpenImageNewTab')).click());
 await activate(P[1]);
 const vd=await opened('menu «open video in new tab»',async()=>(await menuItem(P[1],'#vid','ctxOpenVideoNewTab')).click());
 // Middle click then window.open chain (m, w); each later one came after a switch back to the opener (a new run): P2, vd, im, lk, b, m, w.
 await expect('middle click, window.open, blob:, menu link, image and video beside the opener',[P[0],P[1],vd,im,lk,b,m,w,P[2],P[3],P[4]]);
 assert.match((await st()).tabs.find(t=>t.id===vd).url,/\/clip\.mp4$/,'the video tab shows the video');
 assert.match((await st()).tabs.find(t=>t.id===im).url,/\/img\.png$/,'the image tab shows the image');
 await closeExtra(P);

 // target=_blank opens in front; closing it at once returns to its opener.
 await activate(P[1]);
 const fb=await opened('target=_blank',()=>press(P[1],'#blank'));
 assert.equal((await order()).indexOf(fb),(await order()).indexOf(P[1])+1,'target=_blank beside the opener');
 await until('target=_blank in front',async()=>(await st()).activeId===fb);
 await js('kinan.closeTab('+fb+')');await until('back to the opener',async()=>(await st()).activeId===P[1]);

 // Grouped opener: tabs join the group beside it, in order.
 const g=await js(`kinan.groupTabs(${JSON.stringify([P[3],P[4]])},'new')`);assert(g?.ok,'group made');
 await activate(P[3]);
 const g1=await ctrl(P[3],'#a1'),g2=await ctrl(P[3],'#a2');
 await expect('grouped opener',[P[0],P[1],P[2],P[3],g1,g2,P[4]]);
 const gs=(await st()).tabs;assert(gs.filter(t=>[g1,g2].includes(t.id)).every(t=>t.groupId===g.groupId),'they join the opener\'s group');
 await closeExtra(P);

 // Pinned opener: after the pinned tabs, ungrouped, in order.
 await js('kinan.pinTab('+P[2]+',true)');await until('pinned',async()=>(await st()).tabs[0].id===P[2]);
 await activate(P[2]);
 const q1=await ctrl(P[2],'#a1'),q2=await ctrl(P[2],'#a2');
 await expect('pinned opener',[P[2],q1,q2,P[0],P[1],P[3],P[4]]);
 const qs=(await st()).tabs;assert(qs.filter(t=>[q1,q2].includes(t.id)).every(t=>!t.pinned&&!t.groupId),'not pinned, no group');

 // The saved session keeps the order.
 const want=(await st()).tabs.map(t=>t.url);
 const saved=await until('session saved',()=>{const s=savedStore?.sessionWindows;return s&&JSON.stringify(s[0]?.tabs.map(t=>t.url))===JSON.stringify(want)&&s},300);
 assert.deepEqual(saved[0].tabs.map(t=>t.url),want,'saved session order');
 fs.writeFileSync(SESSION_FILE,JSON.stringify(saved));
 clearTimeout(timer);server.close();
 console.log('PASS tab-open-position runtime: Ctrl/middle click, target=_blank, window.open, blob:, menu link + image + video open beside the opener in order 1,2,3; switch/navigate/close reset; + at end; group, pin, RTL horizontal + vertical DOM order, back to opener on close, saved session order.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
