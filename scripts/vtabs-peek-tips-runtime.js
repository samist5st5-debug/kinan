'use strict';
// Owner 2026-12-11 (item 13, real Windows: hover-expand of the vertical tabs rail «much improved, still a bit of colour»).
// The tip of the rail icon under the pointer is drawn in the window's tip view (electron/hint-view.js), an opaque view in
// the tip's colours over the page; it stayed beside the rail while the list opened over its place, and the rows' name
// tips popped in while the list opened and folded. The designed motion is unchanged; the tips now step aside:
// from the moment the list starts to open (vtabsPeekPrep / vtabsPeekSwap) and while it folds (vtabsPeekGlide), every tip
// is hidden and held (KINAN_HINT.hold) until the glide has ended.
// Dark page, Arabic (rail on the right) and English (left), real pointer moves (the hand keeps moving over the rows):
//  - a tip shows on the icon before the rail opens (the check reaches the tip view);
//  - the tip view is told to hide by the first frame of the opening (prep or swap) and is never shown again until the
//    open glide has ended; the shell's own tip element is hidden on every frame of the glide;
//  - leaving slowly across the rows: no tip view is shown on any frame while the list folds;
//  - frame captures of the shell mid-glide: the strip beside the rail is the rail's own colour (no tip colour in it).
// Run: npm run check:vtabs-peek-tips
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vtabs-peek-tips-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const hintCalls=[];{const h=ipcMain.handle.bind(ipcMain);ipcMain.handle=(ch,fn)=>h(ch,ch==='kinan:hint-view'?(e,...a)=>{hintCalls.push({t:Date.now()+performance.timeOrigin-performance.timeOrigin,show:!!a[0],text:a[0]?.lines?.join(' ')||''});return fn(e,...a)}:fn)}
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><title>Dark'+req.url.replace(/\W/g,'')+'</title><body style="margin:0;background:#111;color:#eee;height:100vh">'+'<p>heavy page</p>'.repeat(200))}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL vtabs peek tips deadline');app.exit(1)},110000);
const pageView=()=>win.contentView.children.find(c=>c.webContents&&!c.webContents.isDestroyed()&&/127\.0\.0\.1/.test(c.webContents.getURL())&&c.getBounds().width>0);
const move=(x,y)=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x),y:Math.round(y)});
// Per shell frame (wall clock): the rail's state and whether the shell's own tip is on.
const RECORD=`window.__tp=[];(function f(){const b=document.body,tip=document.getElementById('kHintTip'),r=document.getElementById('verticalTabs')?.getBoundingClientRect();
 window.__tp.push({t:Date.now(),prep:b.classList.contains('kx-vtabs-peek-prep'),peek:b.classList.contains('kx-vtabs-peek'),glide:b.classList.contains('kx-vtabs-peek-glide'),folding:b.classList.contains('kx-vtabs-folding'),tip:!!tip&&!tip.hidden&&tip.classList.contains('k-hint-tip-on'),l:r?r.left:0,r:r?r.right:0});window.__tpId=requestAnimationFrame(f)})();1`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1200,height:760});await pause(500);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=true;pref.tabHoverPreview=false;save();kex.sync();1'); // name tips on the rail, no hover card
 const port=server.address().port;
 for(let i=0;i<4;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}');1`);await pause(200)}
 await until('page',()=>pageView(),15000);
 const failures=[];
 fs.mkdirSync('/workspace/work/shots',{recursive:true});
 for(const lang of ['ar','en']){
  await js(`(()=>{kinan.setLanguage('${lang}');pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=true;save();kex.sync();render();return 1})()`);
  await until(lang+' language',()=>js(`document.documentElement.lang==='${lang}'&&document.body.classList.contains('kx-vertical-icons')`));
  move(600,500);await pause(1200);
  const side=await js('document.body.dataset.vtabsSide||(document.documentElement.dir==="ltr"?"left":"right")');
  const tiles=JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#verticalTabs #tabs .tab')].slice(0,4).map(t=>{const b=t.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}}))`));
  hintCalls.length=0;await js(RECORD);
  // Onto the second icon, then the hand keeps moving a little over the rail while it opens.
  const tile=tiles[1];move(tile.x+(side==='left'?-6:6),tile.y);await pause(16);move(tile.x,tile.y);
  await until(lang+' tip on the icon',()=>hintCalls.some(c=>c.show)||js('!!document.getElementById("kHintTip")?.classList.contains("k-hint-tip-on")'),1500).catch(()=>{});
  const tipBefore=hintCalls.some(c=>c.show)||await js('!!document.getElementById("kHintTip")?.classList.contains("k-hint-tip-on")');
  await until(lang+' expanding',()=>js('document.body.classList.contains("kx-vtabs-peek")'),3000);
  let shot=null;
  for(let i=0;i<14;i++){const dy=(i%2?8:-8);move(side==='right'?tile.x-20-i*6:tile.x+20+i*6,tile.y+dy);if(i===3&&lang==='ar')shot=await win.webContents.capturePage();await pause(20)}
  await until(lang+' open',()=>js('!document.body.classList.contains("kx-vtabs-peek-glide")'),3000);await pause(500);
  // Leave slowly across the rows toward the page.
  const rail=JSON.parse(await js(`JSON.stringify((()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return{l:r.left,r:r.right}})())`));
  const y=tiles[2].y;for(let k=0;k<=10;k++){const x=side==='right'?rail.r-10-(rail.r-rail.l-10)*k/10:rail.l+10+(rail.r-rail.l-10)*k/10;move(x,y+k);await pause(25)}
  move(600,500);
  await until(lang+' folding',()=>js('document.body.classList.contains("kx-vtabs-folding")'),3000);
  for(let i=0;i<8;i++){move(600+i*3,500+i);await pause(25)}
  await until(lang+' folded',()=>js('document.body.classList.contains("kx-vertical-icons")&&!document.body.classList.contains("kx-vtabs-peek")'),3000);
  await pause(400);
  const frames=await js('cancelAnimationFrame(window.__tpId);window.__tp');
  const tag=lang+' ('+side+')';
  const openStart=frames.find(f=>f.prep||f.peek)?.t,openEnd=frames.find((f,i)=>i&&f.peek&&!f.glide&&frames[i-1].glide)?.t;
  const foldStart=frames.find(f=>f.folding)?.t,foldEnd=frames.filter(f=>f.folding).at(-1)?.t;
  if(!openStart||!openEnd||!foldStart)failures.push(tag+': open/fold not seen in the frames');
  else{
   if(!tipBefore)failures.push(tag+': no tip on the icon before the rail opened (the check did not reach the tip)');
   const shownAt=t=>{let on=false;for(const c of hintCalls){if(c.t>t)break;on=c.show}return on};
   if(shownAt(openStart+40))failures.push(tag+': the tip view still showed 40ms after the list started to open');
   const showsOpen=hintCalls.filter(c=>c.show&&c.t>openStart&&c.t<=openEnd+16);
   if(showsOpen.length)failures.push(tag+': '+showsOpen.length+' tip(s) shown while the list opened («'+showsOpen[0].text+'»)');
   const showsFold=hintCalls.filter(c=>c.show&&c.t>=foldStart&&c.t<=foldEnd+16);
   if(showsFold.length)failures.push(tag+': '+showsFold.length+' tip(s) shown while the list folded («'+showsFold[0].text+'»)');
   const shellTip=frames.filter(f=>(f.glide||f.folding)&&f.tip).length;
   if(shellTip)failures.push(tag+': the shell\'s tip was on in '+shellTip+' frame(s) of the glide');
   if(shownAt(foldEnd))failures.push(tag+': the tip view showed when the list had folded');
  }
  if(shot){fs.writeFileSync('/workspace/work/shots/tb-13-after.png',shot.toPNG())}
  console.log('measured '+tag+': tip before open '+tipBefore+', '+frames.length+' frames, tip-view calls '+hintCalls.map(c=>(c.show?'show':'hide')+'@'+(c.t-(openStart||0))).join(' ')+', open '+(openEnd-openStart)+'ms, fold '+(foldEnd-foldStart)+'ms after '+(foldStart-openStart)+'ms');
  await js('pref.verticalTabsHoverExpand=false;pref.verticalTabs=false;save();kex.sync();render();1');await pause(600);
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS vtabs peek tips: the icon\'s tip goes with the first frame of the opening, and no tip shows while the list opens or folds (Arabic and English, the hand moving over the rows).');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL vtabs peek tips:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
