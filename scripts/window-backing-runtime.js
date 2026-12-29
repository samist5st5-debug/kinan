'use strict';
// Owner 2026-12-12 («وميض أبيض عند تصغير المتصفح إلى شريط المهام», still there after a946c489). On Windows a minimise hides
// the window's root and Windows' animation shows only the window's backing (window-backing.js says where in Chromium).
// That backing was the light theme's neutral #f6f6f6 over whatever the window showed. This check:
//  1. a dark website in the light theme: the backing becomes the average of KINAN's own pixels, the shell's (an oracle
//     computed here, independently of window-backing.js), never the website's colour (owner 2026-12-13: hark.com's blue
//     showed at the window edges and behind the vertical tab list; scripts/vtabs-site-colour-runtime.js);
//  2. minimise and restore never change it (scripts/minimize-colour-qa.js keeps the rule in the code);
//  3. a theme change keeps the measured colour until the window is measured again, then follows it;
//  4. page source and site-app windows are never on screen before they have painted;
//  5. a dark site app's backing follows its page; a site app with no page background stays white (its page is unchanged).
// Evidence: KINAN_BACKING_SHOTS=dir writes <dir>/window-backing-*.png (left: the window, right: its minimise colour).
// Only a Windows PC shows the minimise animation itself. Run: npm run check:window-backing
const {app,BrowserWindow,session,nativeImage,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-window-backing-'));
app.setPath('userData',profile);
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar',uiPreferences:{theme:'light',dashboardLayout:{look:{accent:'goldenHour'}}}}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const SHOTS=process.env.KINAN_BACKING_SHOTS||'';
const DARK='https://www.dark-site.com',PLAIN='https://www.plain-site.com';
const PAGES={
 'www.dark-site.com':'<!doctype html><meta charset=utf-8><title>Dark</title><style>html{background:#14181f;color:#cfd6e0;font:16px sans-serif}'+
  'header{height:64px;background:#222a36}main{padding:24px}.card{height:120px;margin:16px 0;border-radius:12px;background:#1c232e}</style>'+
  '<header></header><main><h1>Dark site</h1><div class=card></div><div class=card></div><p>text</p></main>',
 'www.plain-site.com':'<!doctype html><meta charset=utf-8><title>Plain</title><p style="font:16px sans-serif">no background of its own</p>'};
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=12000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL window backing: deadline');app.exit(1)},150000);
const rgb=hex=>{const m=/^#?(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(hex||''));assert(m,'colour '+hex);const n=parseInt(m[1],16);return[n>>16&255,n>>8&255,n&255]};
const dist=(a,b)=>{const x=rgb(a),y=rgb(b);return Math.max(...x.map((v,i)=>Math.abs(v-y[i])))};
const luma=hex=>{const [r,g,b]=rgb(hex);return (0.2126*r+0.7152*g+0.0722*b)/255};
// The oracle: every visible view of the window, full resolution, laid over the neutral colour in its stacking order,
// averaged over the content area. Straight from Electron, not from window-backing.js.
async function oracle(w,base){
 const [W,H]=w.getContentSize(),acc=new Float64Array(W*H*3),b=rgb(base);
 for(let i=0;i<acc.length;i+=3){acc[i]=b[0];acc[i+1]=b[1];acc[i+2]=b[2]}
 const views=w.contentView.children.filter(v=>v.webContents&&!v.webContents.isDestroyed()&&v.getVisible()!==false);
 const list=views.length?views.map(v=>({wc:v.webContents,r:v.getBounds()})):[{wc:w.webContents,r:{x:0,y:0,width:W,height:H}}];
 for(const {wc,r} of list){
  if(!(r.width>1&&r.height>1))continue;
  let img=await Promise.race([wc.capturePage(),pause(1500).then(()=>null)]);if(!img||img.isEmpty())continue;
  img=img.resize({width:r.width,height:r.height});const bmp=img.toBitmap();
  for(let y=Math.max(0,r.y);y<Math.min(H,r.y+r.height);y++)for(let x=Math.max(0,r.x);x<Math.min(W,r.x+r.width);x++){
   const i=((y-r.y)*r.width+(x-r.x))*4,a=bmp[i+3]/255,g=(y*W+x)*3;
   // Skia hands premultiplied BGRA.
   acc[g]=bmp[i+2]+acc[g]*(1-a);acc[g+1]=bmp[i+1]+acc[g+1]*(1-a);acc[g+2]=bmp[i]+acc[g+2]*(1-a);
  }
 }
 const s=[0,0,0];for(let i=0;i<acc.length;i+=3){s[0]+=acc[i];s[1]+=acc[i+1];s[2]+=acc[i+2]}
 return '#'+s.map(v=>Math.round(v/(W*H)).toString(16).padStart(2,'0')).join('');
}
// KINAN's own colour: the shell's capture alone, its painted pixels weighted by their alpha.
async function ownOracle(w){
 const shell=w.contentView.children.find(v=>v.webContents===w.webContents);assert(shell,'the shell view');
 const r=shell.getBounds(),img=(await w.webContents.capturePage()).resize({width:r.width,height:r.height}),bmp=img.toBitmap(),sum=[0,0,0];let area=0;
 for(let i=0;i<bmp.length;i+=4){area+=bmp[i+3]/255;sum[0]+=bmp[i+2];sum[1]+=bmp[i+1];sum[2]+=bmp[i]}
 return '#'+sum.map(v=>Math.round(v/area).toString(16).padStart(2,'0')).join('');
}
async function shot(name,w){
 if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});
 const [W,H]=w.getContentSize(),half=Math.round(W/2);
 // Left half: the window's views composited over its backing. Right half: the backing alone (the minimise frame).
 const views=w.contentView.children.filter(v=>v.webContents&&v.getVisible()!==false);
 const bmp=Buffer.alloc(W*H*4),[br,bg,bb]=rgb(w.getBackgroundColor());
 for(let i=0;i<W*H;i++){bmp[i*4]=bb;bmp[i*4+1]=bg;bmp[i*4+2]=br;bmp[i*4+3]=255}
 for(const v of (views.length?views:[{webContents:w.webContents,getBounds:()=>({x:0,y:0,width:W,height:H})}])){
  const r=v.getBounds();if(!(r.width>1&&r.height>1))continue;
  let img=await v.webContents.capturePage().catch(()=>null);if(!img||img.isEmpty())continue;
  const src=img.resize({width:r.width,height:r.height}).toBitmap();
  for(let y=Math.max(0,r.y);y<Math.min(H,r.y+r.height);y++)for(let x=Math.max(0,r.x);x<Math.min(half,r.x+r.width);x++){
   const i=((y-r.y)*r.width+(x-r.x))*4,o=(y*W+x)*4,a=src[i+3]/255;
   for(let c=0;c<3;c++)bmp[o+c]=Math.round(src[i+c]+bmp[o+c]*(1-a));
  }
 }
 fs.writeFileSync(path.join(SHOTS,'window-backing-'+name+'.png'),nativeImage.createFromBitmap(bmp,{width:W,height:H}).toPNG());
}
(async()=>{try{
 await app.whenReady();
 const created=[];
 app.on('browser-window-created',(_e,w)=>{const rec={w,atCreate:w.isVisible(),url:''};created.push(rec);setImmediate(()=>{rec.nextTick=!w.isDestroyed()&&w.isVisible()})});
 await session.defaultSession.protocol.handle('https',request=>{const u=new URL(request.url);const page=PAGES[u.hostname];
  return page?new Response(page,{headers:{'content-type':'text/html; charset=utf-8'}}):new Response('',{status:404})});
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:800});await pause(1500);
 const neutral='#f6f6f6';
 // 1. A dark website in the light theme.
 await js('kinan.newTab('+JSON.stringify(DARK+'/')+');1');
 await until('dark page shown',()=>webContents.getAllWebContents().some(w=>w.getURL().startsWith(DARK)&&!w.isLoading()));
 await pause(1500);
 await until('backing measured',async()=>dist(win.getBackgroundColor(),neutral)>8,6000).catch(()=>{});
 const want=await ownOracle(win),all=await oracle(win,neutral),got=win.getBackgroundColor().toLowerCase();
 await shot('dark-site-light-theme',win);
 console.log('INFO dark site: backing',got,'KINAN\'s own average',want,'whole window',all,'luma',luma(got).toFixed(2));
 assert(dist(got,neutral)>8,'the backing is no longer the neutral near-white colour over a dark website ('+got+')');
 assert(dist(got,want)<=14,'the backing is the average of KINAN\'s own pixels ('+got+' vs '+want+')');
 assert(luma(got)>0.5,'the dark website does not darken the light theme\'s backing ('+got+')');
 console.log('OK backing is KINAN\'s own colour: dark website in the light theme');
 // 2. Minimise and restore never change it.
 const steady=win.getBackgroundColor();
 for(let i=0;i<10;i++){
  win.minimize();await pause(80);assert.equal(win.getBackgroundColor(),steady,'minimise must not repaint the backing');
  win.restore();await pause(80);assert.equal(win.getBackgroundColor(),steady,'restore must not repaint the backing');
 }
 console.log('OK 10 minimise/restore cycles left the backing as it was');
 // 3. A theme change keeps the measured colour, then the window is measured again.
 await js(`pref.theme='midnight';save();applyTheme();applyWallpaper();render();1`);
 assert.equal(win.getBackgroundColor(),steady,'a theme change does not drop the measured colour for the neutral one');
 await pause(3500);
 const dark=await ownOracle(win),after=win.getBackgroundColor().toLowerCase();
 console.log('INFO dark theme: backing',after,'average',dark);
 assert(dist(after,dark)<=14,'measured again after the theme change ('+after+' vs '+dark+')');
 await shot('home-dark-theme',win);
 console.log('OK theme change: measured again once the window settled');
 // 4. Page source window: not on screen before it has painted.
 await js('kinan.newTab('+JSON.stringify(DARK+'/source')+');1');await pause(1500);
 const n=created.length;
 await js('kinan.shortcutRun("viewSource");1');
 await until('page source window',()=>created.length>n);
 const src=created[n];
 assert.equal(src.atCreate,false,'the page source window is not shown at creation (an empty white window)');
 await until('page source shown once painted',()=>src.w.isVisible(),8000);
 console.log('OK page source window: shown once painted');
 src.w.close();
 // 5. Site apps: a dark one follows its page; one with no background keeps white and its page stays white.
 // (Back to the light theme: in a dark theme KINAN darkens a site with no background of its own, site-dark.js.)
 await js(`pref.theme='light';save();applyTheme();applyWallpaper();render();1`);await pause(500);
 async function appFor(url){
  await js('kinan.newTab('+JSON.stringify(url)+');1');await pause(1200);
  const made=await js('kinan.siteAppsInstallCurrent()');assert(made&&made.ok!==false,'installed '+url+' '+JSON.stringify(made));
  const list=await js('kinan.siteAppsList()'),entry=list.apps.find(a=>new URL(a.url).origin===new URL(url).origin);
  const before=created.length;await js('kinan.siteAppsOpen('+JSON.stringify(entry.id)+');1');
  await until('app window '+url,()=>created.length>before);const rec=created[before];
  await until('app window shown '+url,()=>rec.w.isVisible(),8000);
  rec.w.focus();await pause(2500);return rec;
 }
 const darkApp=await appFor(DARK+'/app');
 assert.equal(darkApp.atCreate,false,'a site app window is not shown before it paints');
 const darkWant=await oracle(darkApp.w,'#ffffff'),darkGot=darkApp.w.getBackgroundColor().toLowerCase();
 console.log('INFO dark site app: backing',darkGot,'average',darkWant);
 await shot('dark-site-app',darkApp.w);
 assert(dist(darkGot,darkWant)<=14&&luma(darkGot)<0.4,'a dark site app\'s backing follows its page ('+darkGot+' vs '+darkWant+')');
 const plainApp=await appFor(PLAIN+'/app');
 const plainGot=plainApp.w.getBackgroundColor().toLowerCase();
 const px=(await plainApp.w.webContents.capturePage({x:600,y:500,width:1,height:1})).toBitmap();
 console.log('INFO plain site app: backing',plainGot,'page pixel',[px[2],px[1],px[0]].join(','));
 assert.equal(plainGot,'#ffffff','a page with no background of its own keeps a white backing');
 assert(px[0]>=250&&px[1]>=250&&px[2]>=250,'and its page is still drawn white');
 console.log('OK site apps: backing follows a page that paints its own background, white otherwise');
 console.log('PASS window backing runtime (the minimise animation itself needs a Windows PC)');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
