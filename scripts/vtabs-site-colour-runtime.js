'use strict';
// Owner 2026-12-13 (Sami, real Windows, his recording hark-colour-14-30: hark.com open in Arabic with the vertical tab
// list on the right): «the site's blue shows through the tab list, its rows and its icons, and at the window's edges when
// I shrink or resize it». KINAN's own UI keeps KINAN's theme colour, never a website's.
// Why: the window's native backing (BrowserWindow/contentView.setBackgroundColor) was the measured average of EVERY view
// of the window, the website included (electron/window-backing.js). Over hark.com it was hark's blue. Windows shows that
// backing at the window's edges while it is resized or shrunk, and behind the shell (a transparent WebContentsView)
// wherever the shell has not drawn its new frame yet: the vertical tab list on the window's edge, its rows and icons.
// Now only the shell (KINAN's bars, rail and Home) makes the backing.
// This check, on a hark.com-like fixture (a strong blue gradient with backdrop-filter surface cards; served by a protocol
// handler, no network) and on the same page recoloured orange, Arabic (rail on the right) and English (left), light and
// dark theme, the list pinned open, collapsed to icons, and opened by hover:
//  - the rail as the screen shows it (the backing, then every view in its stacking order): its background, tab rows,
//    icons and «new tab» are the same pixels over the blue and the orange page, and opaque in the shell;
//  - the window edge after a shrink and a grow (what Windows shows there while resizing, and behind a shell frame not yet
//    drawn): the backing is KINAN's own colour (the shell's own painted pixels), the same over the blue and the orange
//    page, never the page's;
//  - the toolbar and tab strip are the same pixels over both pages;
//  - the strip between the page and the rail as the list opens, and where the page was after a shrink: in the shell frame
//    Windows may still show (the one drawn before the change), every such point is painted, never clear (black on
//    Windows: the owner's phone video 2026-12-13, wa-15-06);
//  - the tab menu opened on a vertical tab over the page is opaque and the same over both pages, and the page still
//    shows around it (the shell's hole is clear while it is raised).
// Evidence: KINAN_VTC_SHOTS=dir writes <dir>/vtabs-colour-<lang>-<theme>-<state>.png (left: the window as composited;
// right strip: what Windows shows at the edge while resizing, the backing). Only a Windows PC shows the resize itself.
// Run: npm run check:vtabs-site-colour
const {app,BrowserWindow,session,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vtabs-site-colour-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const SHOTS=process.env.KINAN_VTC_SHOTS||'';
const SITE='https://www.hark-fixture.com';
// hark.com's look: a sky gradient from deep blue to pale cream and frosted cards (backdrop-filter) over it.
const PAGE='<!doctype html><meta charset=utf-8><title>Hark</title><style>html,body{margin:0;min-height:100%}'+
 'body{min-height:100vh;background:linear-gradient(170deg,#1f5bd6 0%,#4f8ff0 40%,#9cc4f5 75%,#efe9dc 100%) fixed;font:15px sans-serif}'+
 '.grid{display:grid;grid-template-columns:repeat(3,240px);gap:18px;padding:28px}'+
 '.card{height:150px;border-radius:22px;background:rgba(255,255,255,.32);backdrop-filter:blur(22px) saturate(1.4);-webkit-backdrop-filter:blur(22px);box-shadow:0 8px 30px rgba(20,50,120,.25)}'+
 'body.orange{background:linear-gradient(170deg,#d63a00 0%,#ff8a1f 50%,#ffd27a 100%) fixed}</style>'+
 '<div class=grid>'+'<div class=card></div>'.repeat(12)+'</div>';
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=12000){const e=Date.now()+ms;while(Date.now()<e){try{const v=await fn();if(v)return v}catch{}await pause(40)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL vtabs site colour: deadline');app.exit(1)},280000);
const rgb=hex=>{const m=/^#?(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(hex||''));assert(m,'colour '+hex);const n=parseInt(m[1],16);return[n>>16&255,n>>8&255,n&255]};
const hexOf=a=>'#'+a.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
const dist=(a,b)=>{const x=Array.isArray(a)?a:rgb(a),y=Array.isArray(b)?b:rgb(b);return Math.max(...x.map((v,i)=>Math.abs(v-y[i])))};
const pageView=()=>win.contentView.children.find(v=>v.webContents&&!v.webContents.isDestroyed()&&v.webContents.getURL().startsWith(SITE));
// The window as the screen shows it, in window pixels: the backing, then every visible view in its stacking order.
// shell: the shell's own capture alone (its alpha tells what it paints).
async function screen(){
 const [W,H]=win.getContentSize(),out=Buffer.alloc(W*H*4),back=win.getBackgroundColor(),[br,bg,bb]=rgb(back);
 for(let i=0;i<W*H;i++){out[i*4]=bb;out[i*4+1]=bg;out[i*4+2]=br;out[i*4+3]=255}
 let shell=null;
 for(const v of win.contentView.children.filter(v=>v.webContents&&!v.webContents.isDestroyed()&&v.getVisible()!==false)){
  const r=v.getBounds();if(!(r.width>1&&r.height>1))continue;
  const img=await Promise.race([v.webContents.capturePage(),pause(2000).then(()=>null)]);if(!img||img.isEmpty())continue;
  const src=img.resize({width:r.width,height:r.height}).toBitmap();
  if(v.webContents===win.webContents)shell={r,src};
  for(let y=Math.max(0,r.y);y<Math.min(H,r.y+r.height);y++)for(let x=Math.max(0,r.x);x<Math.min(W,r.x+r.width);x++){
   const i=((y-r.y)*r.width+(x-r.x))*4,o=(y*W+x)*4,a=src[i+3]/255;
   for(let c=0;c<3;c++)out[o+c]=Math.round(src[i+c]+out[o+c]*(1-a)); // Skia: premultiplied BGRA
  }
 }
 const px=(x,y)=>{x=Math.max(0,Math.min(W-1,Math.round(x)));y=Math.max(0,Math.min(H-1,Math.round(y)));const o=(y*W+x)*4;return[out[o+2],out[o+1],out[o]]};
 const alpha=(x,y)=>{if(!shell)return 0;const r=shell.r;x=Math.round(x)-r.x;y=Math.round(y)-r.y;if(x<0||y<0||x>=r.width||y>=r.height)return 0;return shell.src[(y*r.width+x)*4+3]};
 return{W,H,out,px,alpha,shell,back};
}
// KINAN's own colour: the shell's painted pixels (alpha-weighted), independently of window-backing.js.
function ownColour(s){
 if(!s.shell)return null;const {src}=s.shell,sum=[0,0,0];let area=0;
 for(let i=0;i<src.length;i+=4*7){const a=src[i+3]/255;area+=a;sum[0]+=src[i+2];sum[1]+=src[i+1];sum[2]+=src[i]}
 return area>0?hexOf(sum.map(v=>v/area)):null;
}
function siteColour(s){const v=pageView();if(!v)return null;const r=v.getBounds(),sum=[0,0,0];let n=0;
 for(let y=r.y+4;y<Math.min(s.H,r.y+r.height)-4;y+=9)for(let x=r.x+4;x<r.x+r.width-4;x+=9){const p=s.px(x,y);sum[0]+=p[0];sum[1]+=p[1];sum[2]+=p[2];n++}
 return n?hexOf(sum.map(v=>v/n)):null}
async function save(name,s){
 if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});
 const strip=48,W=s.W+strip,H=s.H,b=Buffer.alloc(W*H*4),[br,bg,bb]=rgb(s.back);
 for(let y=0;y<H;y++){s.out.copy(b,y*W*4,y*s.W*4,(y+1)*s.W*4);for(let x=s.W;x<W;x++){const o=(y*W+x)*4;b[o]=bb;b[o+1]=bg;b[o+2]=br;b[o+3]=255}}
 fs.writeFileSync(path.join(SHOTS,'vtabs-colour-'+name+'.png'),nativeImage.createFromBitmap(b,{width:W,height:H}).toPNG());
}
// The backing settles after a change (window-backing.js: 700ms of quiet, at most 3s; never while the pointer is on the
// shell, so the pointer rests first): stable for 1.2s.
async function settledBacking(){let last=win.getBackgroundColor(),since=Date.now();const end=Date.now()+7000;
 while(Date.now()<end){await pause(150);const now=win.getBackgroundColor();if(now!==last){last=now;since=Date.now()}else if(Date.now()-since>1200)break}return last}
// What Windows shows where the page has just moved away from (the rail opening, a resize) while the shell's newest frame
// is not on screen yet: the shell's previous frame there, over black (the owner's phone video, 2026-12-13). Points in the
// old page rectangle that the new one no longer covers, inside the window. Answers {n,bad,worst}.
function lateGap(prev,oldR,newR,W,H){
 let n=0,bad=0,worst=null;
 for(let y=Math.max(0,oldR.y)+6;y<Math.min(H,oldR.y+oldR.height)-6;y+=7)for(let x=Math.max(0,oldR.x);x<Math.min(W,oldR.x+oldR.width);x+=2){
  if(x>=newR.x&&x<newR.x+newR.width&&y>=newR.y&&y<newR.y+newR.height)continue;
  n++;const a=prev.alpha(x,y);if(a<250){bad++;if(!worst)worst={x,y,alpha:a}}}
 return{n,bad,worst};
}
const setOrange=on=>pageView().webContents.executeJavaScript(`document.body.classList.toggle('orange',${on});1`);
const move=(x,y)=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x),y:Math.round(y)});
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new URL(request.url).hostname==='www.hark-fixture.com'?
  new Response(PAGE,{headers:{'content-type':'text/html; charset=utf-8'}}):new Response('',{status:404}));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1200,height:760});await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;save();1');
 await js('kinan.newTab('+JSON.stringify(SITE+'/')+');1');
 await until('hark fixture shown',()=>{const v=pageView();return v&&!v.webContents.isLoading()&&v.getBounds().width>200});
 const failures=[],numbers=[];
 for(const lang of ['ar','en'])for(const theme of ['soft','midnight']){
  await js(`(()=>{kinan.setLanguage('${lang}');pref.theme='${theme}';pref.verticalTabs=true;pref.verticalTabsIcons=false;pref.verticalTabsHoverExpand=true;save();applyTheme();applyWallpaper();kex.sync();render();return 1})()`);
  await until(lang+' '+theme,()=>js(`document.documentElement.lang==='${lang}'&&document.body.classList.contains('kx-vertical-tabs')`));
  move(500,520);await pause(900);
  for(const state of ['pinned','collapsed','hover']){
   const tag=lang+' '+theme+' '+state;
   if(state==='collapsed'){await js('pref.verticalTabsIcons=true;save();kex.sync();render();1');await until(tag,()=>js('document.body.classList.contains("kx-vertical-icons")'));move(500,520);await pause(900)}
   let lateHover=null;
   if(state==='hover'){
    await pause(400);const prev=await screen(),oldR=pageView().getBounds();
    const tile=JSON.parse(await js(`JSON.stringify((()=>{const b=document.querySelector('#verticalTabs #tabs .tab').getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})())`));
    // Windows: the real cursor or a slow first frame can swallow one synthetic move; enter again every 600ms (owner 2026-12-13).
    let lastEnter=0;
    await until(tag+' open',async()=>{if(Date.now()-lastEnter>600){lastEnter=Date.now();win.focus();move(tile.x+(lang==='ar'?6:-6),tile.y);await pause(20);move(tile.x,tile.y)}
     return js('document.body.classList.contains("kx-vtabs-peek")&&!document.body.classList.contains("kx-vtabs-peek-glide")')},12000);await pause(700);
    const [W,H]=win.getContentSize();lateHover=lateGap(prev,oldR,pageView().getBounds(),W,H);
    if(lateHover.bad)failures.push(tag+': as the list opens, '+lateHover.bad+'/'+lateHover.n+' points between the page and the rail are clear in the shell frame Windows may still show (black there) '+JSON.stringify(lateHover.worst));
   }
   const rail=JSON.parse(await js(`JSON.stringify((()=>{const k=1,v=document.getElementById('verticalTabs'),r=v.getBoundingClientRect();
     const box=e=>{const b=e.getBoundingClientRect();return{l:b.left,t:b.top,r:b.right,b:b.bottom}};
     return{W:innerWidth,rail:box(v),rows:[...v.querySelectorAll('#tabs .tab')].map(box),icons:[...v.querySelectorAll('#tabs .tab :is(img,svg)')].slice(0,6).map(box),
      head:[...v.querySelectorAll('.vtabs-head button')].map(box),add:[...v.querySelectorAll('button')].filter(b=>/new-?tab|newtab/i.test(b.id+' '+b.className+' '+(b.dataset.action||''))).map(box)}})())`));
   const k=win.getContentSize()[0]/rail.W,R=rail.rail;
   // 1. The rail over the blue page and over the orange page: the same pixels.
   const blue=await screen();await setOrange(true);await pause(450);const orange=await screen();await setOrange(false);await pause(250);
   let differ=0,total=0,clear=0,worst=0;
   for(let y=R.t+2;y<R.b-2;y+=3)for(let x=R.l+2;x<R.r-2;x+=3){const X=x*k,Y=y*k,d=dist(blue.px(X,Y),orange.px(X,Y));total++;if(d>8)differ++;worst=Math.max(worst,d);if(blue.alpha(X,Y)<250)clear++}
   const bar=JSON.parse(await js(`JSON.stringify((()=>{const b=document.getElementById('browserChrome').getBoundingClientRect();return{l:b.left,t:b.top,r:b.right,b:b.bottom}})())`));
   let barDiffer=0,barTotal=0;for(let y=bar.t+2;y<bar.b-2;y+=3)for(let x=bar.l+2;x<bar.r-2;x+=5){barTotal++;if(dist(blue.px(x*k,y*k),orange.px(x*k,y*k))>8||blue.alpha(x*k,y*k)<250)barDiffer++}
   if(barDiffer)failures.push(tag+': '+barDiffer+'/'+barTotal+' toolbar and tab-strip pixels change with the website colour or are see-through');
   const rowsDiffer=rail.rows.concat(rail.icons,rail.head,rail.add).filter(b=>{const X=(b.l+b.r)/2*k,Y=(b.t+b.b)/2*k;return dist(blue.px(X,Y),orange.px(X,Y))>8}).length;
   if(differ)failures.push(tag+': '+differ+'/'+total+' rail pixels change with the website colour (worst '+worst+')');
   if(clear)failures.push(tag+': '+clear+'/'+total+' rail pixels are see-through in the shell');
   if(rowsDiffer)failures.push(tag+': '+rowsDiffer+' tab rows, icons or buttons change with the website colour');
   // 2. The window edge after a shrink and a grow: what Windows shows there while resizing is the backing.
   const before=win.getBounds(),prevR=await screen(),oldPage=pageView().getBounds();
   win.setBounds({...before,width:before.width-260,height:before.height-120});await pause(500);
   const [sw,sh]=win.getContentSize(),lateResize=lateGap(prevR,oldPage,pageView().getBounds(),sw,sh);
   if(lateResize.bad)failures.push(tag+': after a shrink, '+lateResize.bad+'/'+lateResize.n+' points where the page was are clear in the shell frame Windows may still show (black there) '+JSON.stringify(lateResize.worst));
   // The shrunk window's shell frame, as Windows may still show it while the window grows back: every pixel painted.
   const small=await screen();let smallClear=0,smallN=0;for(let y=1;y<small.H-1;y+=9)for(let x=1;x<small.W-1;x+=9){smallN++;if(small.alpha(x,y)<250)smallClear++}
   if(smallClear)failures.push(tag+': under the page the shell leaves '+smallClear+'/'+smallN+' points clear (black on Windows while the window grows)');
   win.setBounds(before);await pause(300);
   const backBlue=await settledBacking(),shotBlue=await screen();
   await setOrange(true);await pause(300);win.setBounds({...before,width:before.width-200});await pause(400);win.setBounds(before);
   const backOrange=await settledBacking();await screen();await setOrange(false);
   const own=ownColour(shotBlue),site=siteColour(shotBlue),edgeX=lang==='ar'?shotBlue.W-2:1;
   const edge=hexOf([0,1,2].map(c=>{let s=0,n=0;for(let y=rail.rail.t*k+20;y<rail.rail.b*k-20;y+=11){s+=shotBlue.px(edgeX,y)[c];n++}return s/n}));
   numbers.push(tag+': backing blue '+backBlue+' / orange '+backOrange+', KINAN own '+own+', rail edge '+edge+', site '+site+', rail pixels changed '+differ+'/'+total+', see-through '+clear+', toolbar changed '+barDiffer+'/'+barTotal+', late gap after shrink '+lateResize.bad+'/'+lateResize.n+', clear under the page '+smallClear+'/'+smallN+(lateHover?', late gap as it opens '+lateHover.bad+'/'+lateHover.n:''));
   if(dist(backBlue,backOrange)>12)failures.push(tag+': the window edge colour follows the website ('+backBlue+' over blue, '+backOrange+' over orange)');
   if(own&&dist(backBlue,own)>16)failures.push(tag+': the window edge colour '+backBlue+' is not KINAN\'s own colour '+own);
   if(site&&own&&dist(backBlue,site)<dist(backBlue,own))failures.push(tag+': the window edge colour '+backBlue+' is nearer the website '+site+' than KINAN '+own);
   await save(lang+'-'+theme+'-'+state,shotBlue);
   if(state==='pinned'){
    // 3. The tab menu opened on a vertical tab over the page.
    const id=await js('browser.activeId'),at=rail.rows[0];
    await js(`showTabContext(${id},${Math.round(lang==='ar'?at.l-4:at.r+4)},${Math.round(at.b)});1`);
    const m=JSON.parse(await until('tab menu',()=>js(`(()=>{const m=document.querySelector('.tab-context-menu:not([hidden])');if(!m)return '';const b=m.getBoundingClientRect();return b.width>40?JSON.stringify({l:b.left,t:b.top,r:b.right,b:b.bottom}):''})()`),4000));
    await pause(400);const mb=await screen();await setOrange(true);await pause(400);const mo=await screen();await setOrange(false);
    let md=0,mc=0,mt=0;for(let y=m.t+14;y<m.b-14;y+=3)for(let x=m.l+14;x<m.r-14;x+=3){mt++;if(dist(mb.px(x*k,y*k),mo.px(x*k,y*k))>8)md++;if(mb.alpha(x*k,y*k)<250)mc++}
    const pr=pageView().getBounds();let shown=0,seen=0;for(let y=pr.y+30;y<pr.y+pr.height-30;y+=23)for(let x=pr.x+30;x<pr.x+pr.width-30;x+=23){if(x>=m.l*k-20&&x<=m.r*k+20&&y>=m.t*k-20&&y<=m.b*k+20)continue;seen++;if(dist(mb.px(x,y),mo.px(x,y))>40)shown++}
    if(shown<seen*0.9)failures.push(tag+': with the tab menu open the page is hidden under the shell ('+shown+'/'+seen+' page points show it)');
    if(md||mc)failures.push(tag+': the tab menu shows the website: '+md+'/'+mt+' pixels change with it, '+mc+' see-through');
    await save(lang+'-'+theme+'-menu',mb);
    await js('closeTabContext();1');await pause(300);
   }
   if(state==='hover'){move(500,520);await until(tag+' folded',()=>js('!document.body.classList.contains("kx-vtabs-peek")'),4000);await pause(500)}
  }
  await js('pref.verticalTabsIcons=false;save();kex.sync();render();1');await pause(400);
 }
 for(const n of numbers)console.log('measured '+n);
 for(const f of failures)console.log('FAIL '+f);
 console.log('vtabs site colour: '+failures.length+' failures over '+numbers.length+' states');
 assert.deepEqual(failures,[]);
 console.log('PASS vtabs site colour: the vertical tab list (pinned, collapsed, hover-opened), its rows, icons and the tab menu keep KINAN\'s colour over a blue and an orange website, and the window edge after a resize is KINAN\'s own colour, Arabic and English, light and dark.');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.log('FAIL vtabs site colour:',e.stack||e.message||e);clearTimeout(deadline);app.exit(1)}})();
