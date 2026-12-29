'use strict';
// Owner 2026-12-13 (Sami, real Windows, his own KINAN recording of hark.com in Arabic: «السواد عند التوسع»): each time the
// icon rail opened on hover and folded back, a black strip showed at the rail's edge for 100-250ms. The black had the page's
// own rounded corner: it was the page view's not-yet-painted part. Since 3408ab97 the page's bounds changed once as the list
// opened (narrower) and once as it folded (wider); a WebContentsView that changes SIZE shows its unpainted part black on
// Windows until the page has drawn at the new size, and a heavy page takes 100-250ms (longer while the recorder runs).
// Now the open list never resizes the page: it keeps its resting size and only slides aside (a move: nothing to repaint).
// Over a dark (#111) and a light (#fafafa) page, Arabic (rail on the right) and English (left), real pointer moves:
//  - the page view's width and height never change during the expand and the fold (it fails at a99b5765: 2 size changes);
//  - expanded, the page's inner edge is flush with the open rail; folded, the page is back where it was;
//  - the shell is never raised or moved, the rail still glides, and the strip beside the gliding rail stays the rail's colour.
// Run: npm run check:vtabs-peek-size
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vtabs-peek-size-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const overlayCalls=[];{const h=ipcMain.handle.bind(ipcMain);ipcMain.handle=(ch,fn)=>h(ch,ch==='kinan:ui-overlay'?(e,...a)=>{overlayCalls.push(a[0]);return fn(e,...a)}:fn)}
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');const light=req.url.startsWith('/light');res.end('<!doctype html><title>'+(light?'Light':'Dark')+req.url.replace(/\W/g,'')+'</title><body style="margin:0;background:'+(light?'#fafafa;color:#222':'#111;color:#eee')+';height:100vh">'+'<p>heavy page</p>'.repeat(200))}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL vtabs peek size deadline');app.exit(1)},110000);
const pageView=()=>win.contentView.children.find(c=>c.webContents&&!c.webContents.isDestroyed()&&/127\.0\.0\.1/.test(c.webContents.getURL())&&c.getBounds().width>0);
// One shell frame captured mid-glide: the strip between the page's edge and the rail's inner edge, against the rail's own
// empty colour (its bottom, under the tabs). Returns null when the page moved during the capture (nothing to judge).
async function stripAt(side,dpr){
 const before=pageView()?.getBounds();const st=JSON.parse(await js(`JSON.stringify((()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return{l:r.left,r:r.right,b:r.bottom,w:innerWidth}})())`));
 const t0=await js('performance.timeOrigin+performance.now()');const img=await win.webContents.capturePage();const after=pageView()?.getBounds();
 // The frame read can be one the shell drew a little earlier: the rail's extent over the frames drawn since shortly before the request.
 const st2=JSON.parse(await js(`JSON.stringify((()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect(),f=(window.__pp||[]).filter(q=>q.t>=${t0}-120);return{l:Math.min(r.left,...f.map(q=>q.l)),r:Math.max(r.right,...f.map(q=>q.r))}})())`));
 if(!before||!after||before.x!==after.x||before.width!==after.width)return null;
 const size=img.getSize(),k=size.width/st.w,bmp=img.toBitmap(),px=(x,y)=>{const i=(Math.round(y*k)*size.width+Math.round(x*k))*4;return[bmp[i+2],bmp[i+1],bmp[i],bmp[i+3]]};
 const pageEdge=(side==='right'?after.x+after.width:after.x)/dpr,railEdge=side==='right'?Math.min(st.l,st2.l):Math.max(st.r,st2.r); // wherever the rail was while the frame was read
 const M=4,from=side==='right'?pageEdge+2:railEdge+M,to=side==='right'?railEdge-M:pageEdge-2;
 if(to-from<2)return{strip:0};
 const edgeX=side==='right'?st.w-2:2,bad=[];let ref=null; // the rail's own colour at the same height: its window-side edge (its padding)
 for(let x=from;x<=to;x+=2)for(let y=after.y/dpr+40;y<st.b-40;y+=37){const c=px(x,y);ref=px(edgeX,y);
  const far=Math.max(Math.abs(c[0]-ref[0]),Math.abs(c[1]-ref[1]),Math.abs(c[2]-ref[2]));
    if(c[3]<250||far>48)bad.push({x:Math.round(x),y:Math.round(y),rgba:c})}
 return{strip:Math.round(to-from),ref,bad};
}
const move=(x,y)=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x),y:Math.round(y)});
// Per frame in the shell: wall clock, the rail's box, the page frame's hole and whether the frame fills it (mask none).
const RECORD=`window.__pp=[];(function f(){const r=document.getElementById('verticalTabs')?.getBoundingClientRect(),fr=document.querySelector('body>.kx-page-frame:not([hidden])');
 let hole=null,filled=true;if(fr){const s=getComputedStyle(fr),b=fr.getBoundingClientRect();hole={l:b.left+parseFloat(s.borderLeftWidth),r:b.right-parseFloat(s.borderRightWidth)};filled=s.maskImage==='none'||s.webkitMaskImage==='none'||!document.documentElement.classList.contains('page-framed')}
 window.__pp.push({t:performance.timeOrigin+performance.now(),l:r?r.left:0,r:r?r.right:0,w:r?r.width:0,hole,filled,peek:document.body.classList.contains('kx-vtabs-peek')});window.__ppId=requestAnimationFrame(f)})();1`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1200,height:760});await pause(500);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;save();1'); // no rail tip or hover card: their own surfaces
 const port=server.address().port;
 for(let i=0;i<3;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}');1`);await pause(200)}
 await until('page',()=>pageView(),15000);
 const root=win.contentView,add=root.addChildView.bind(root),remove=root.removeChildView.bind(root);let shellMoves=[];
 root.addChildView=(view,index)=>{if(view?.webContents===win.webContents)shellMoves.push('add@'+index);return index===undefined?add(view):add(view,index)};
 root.removeChildView=view=>{if(view?.webContents===win.webContents)shellMoves.push('remove');return remove(view)};
 const failures=[];
 const tabFor=async name=>{await js(`(()=>{const t=(browser.tabs||[]).find(t=>/\\/${name}/.test(String(t.url||'')));if(t)api.activate(t.id);return 1})()`);await until('tab '+name,()=>new RegExp('/'+name).test(pageView()?.webContents.getURL()||''),8000);await pause(400)};
 await js(`kinan.newTab('http://127.0.0.1:${port}/light0');1`);await pause(300);
 for(const [lang,shade] of [['ar','p0'],['en','p0'],['ar','light0'],['en','light0']]){
  await tabFor(shade);
  await js(`(()=>{kinan.setLanguage('${lang}');pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=true;save();kex.sync();render();return 1})()`);
  await until(lang+' language',()=>js(`document.documentElement.lang==='${lang}'&&document.body.classList.contains('kx-vertical-icons')`));
  move(600,500);await pause(1200);
  const side=await js('document.body.dataset.vtabsSide||(document.documentElement.dir==="ltr"?"left":"right")'),dpr=win.webContents.getZoomFactor();
  const pageEdge=b=>(side==='right'?b.x+b.width:b.x)/dpr;
  const restPage=pageEdge(pageView().getBounds()),restRail=await js(`(()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return ${side==='right'?'r.left':'r.right'}})()`);
  const pages=[],sizes=new Set();const poll=setInterval(()=>{const v=pageView();if(v){const b=v.getBounds();pages.push({t:Date.now(),e:pageEdge(b)});sizes.add(b.width+'x'+b.height)}},2);
  overlayCalls.length=0;shellMoves=[];
  await js(RECORD);
  const tile=JSON.parse(await js(`JSON.stringify((()=>{const b=document.querySelector('#verticalTabs #tabs .tab').getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})())`));
  // Windows: one synthetic move can be swallowed (the real cursor or a slow first frame); enter again every 600ms
  // until the list opens, the same repair the site-colour check got on 2026-12-13 (6fd931ca).
  const entered=Date.now();let lastEnter=0;
  await until(lang+' expanded',async()=>{
   if(Date.now()-lastEnter>600){lastEnter=Date.now();win.focus();move(tile.x+(side==='left'?-6:6),tile.y);await pause(20);move(tile.x,tile.y)}
   return js('document.body.classList.contains("kx-vtabs-peek")')},12000);
  const openedAt=Date.now();
  const strips=[];for(let i=0;i<6;i++){const s=await stripAt(side,dpr);if(s)strips.push(s)}
  await pause(700);
  const openRail=await js(`(()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return ${side==='right'?'r.left':'r.right'}})()`),openPage=pageEdge(pageView().getBounds());
  // The same repair for the way out: a swallowed leave keeps the list open on Windows.
  let lastLeave=0;
  await until(lang+' folding',async()=>{
   if(Date.now()-lastLeave>600){lastLeave=Date.now();move(600,500);await pause(20);move(560,460)}
   return js('document.body.classList.contains("kx-vtabs-folding")')},12000);
  for(let i=0;i<5;i++){const s=await stripAt(side,dpr);if(s)strips.push(s)}
  await until(lang+' folded',()=>js('document.body.classList.contains("kx-vertical-icons")&&!document.body.classList.contains("kx-vtabs-peek")'),12000);
  await pause(600);clearInterval(poll);
  const frames=await js('cancelAnimationFrame(window.__ppId);window.__pp');
  const tag=lang+' '+(shade==='p0'?'dark':'light')+' ('+side+')';
  // The page's bounds over the whole expand and fold: one step out, one step back.
  const steps=pages.filter((q,i)=>i&&Math.abs(q.e-pages[i-1].e)>.5).length;
  if(steps>2)failures.push(tag+': the page bounds changed '+steps+' times during one expand and fold (per-frame resize; at most 2)');
  if(sizes.size>1)failures.push(tag+': the page view changed size during one expand and fold ('+[...sizes].join(' -> ')+'): a resized page shows its unpainted part black on Windows');
  const badStrips=strips.filter(s=>s.bad?.length);
  if(badStrips.length)failures.push(tag+': the strip beside the gliding rail is not the rail\'s own opaque colour '+JSON.stringify(badStrips[0].bad.slice(0,3))+' ref '+JSON.stringify(badStrips[0].ref)+' capture '+strips.indexOf(badStrips[0])+' of '+strips.length);
  if(openedAt-entered<280)failures.push(tag+': opened '+(openedAt-entered)+'ms after the pointer entered (300ms delay)');
  if(overlayCalls.length)failures.push(tag+': the shell was raised/lowered during expand and fold: ui-overlay '+JSON.stringify(overlayCalls));
  if(shellMoves.length)failures.push(tag+': the shell view moved '+shellMoves.join(','));
  // Window background between page and rail, per shell frame: the page edge at that moment against the hole and the rail.
  let worst=null,glide=new Set();
  for(const f of frames){
   glide.add(Math.round(f.w));
   const p=[...pages].reverse().find(q=>q.t<=f.t);if(!p||!f.hole)continue;
   const railEdge=side==='right'?f.l:f.r,holeEdge=side==='right'?f.hole.r:f.hole.l;
   // The part of the hole the page does not cover, and that the rail does not cover either.
   const gap=f.filled?0:side==='right'?Math.min(holeEdge,railEdge)-p.e:p.e-Math.max(holeEdge,railEdge);
   if(gap>1&&(!worst||gap>worst.gap))worst={gap:Math.round(gap*10)/10,t:Math.round(f.t-entered),page:p.e,rail:railEdge,hole:holeEdge};
  }
  if(worst)failures.push(tag+': the window background showed between the page and the rail '+JSON.stringify(worst));
  const widths=[...glide].sort((a,b)=>a-b),mid=widths.filter(w=>w>widths[0]+2&&w<widths.at(-1)-2);
  if(mid.length<2)failures.push(tag+': the rail does not glide (widths '+widths.join(',')+')');
  if(Math.abs(openPage-openRail)>2)failures.push(tag+': expanded, the page is not pushed flush with the rail (page '+openPage+', rail '+openRail+')');
  const endPage=pageEdge(pageView().getBounds());
  if(Math.abs(endPage-restPage)>1)failures.push(tag+': folded, the page is not back at its place (page '+endPage+', was '+restPage+')');
  console.log('measured '+tag+': rail '+restRail+' -> '+openRail+', page '+restPage+' -> '+openPage+' -> '+endPage+', '+frames.length+' frames, widths '+widths.length+', page steps '+steps+', sizes '+[...sizes].join('/')+', strips '+strips.map(s=>s.strip).join('/')+', ui-overlay '+overlayCalls.length+', shell moves '+shellMoves.length);
  await js('pref.verticalTabsHoverExpand=false;pref.verticalTabs=false;save();kex.sync();render();1');await pause(600);
 }
 for(const f of failures)console.log('FAIL '+f);
 assert.deepEqual(failures,[]);
 console.log('PASS vtabs peek size: the open list never resizes the page (it slides aside and back at its resting size), dark and light page, Arabic and English; the shell is never raised or moved, the rail glides and the strip beside it is the rail colour.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL vtabs peek size:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
