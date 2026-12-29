'use strict';
// Windows feedback 2, item 3 (owner, 0.9.167): «a flash of light and colours when the toolbar tips appear, and the
// shaking is still there». A toolbar tip opens below its button (the recorded decision), so it leaves the bars and lies
// over the website's view; it used to raise the whole shell above the page for that (its native view reordered over the
// page each sweep), which on Windows repaints the window's layers: the flash and the shake. Now a tip that leaves the
// bars is drawn in one small tip view that is made once per window and kept: the shell's view is never reordered or taken
// out for a tip, and the tip view is opaque in the theme's popup colour from its first frame.
// Real mouse input on the shell over a website, Arabic and English, horizontal and vertical tabs. Also sampled every
// frame: the bars (tab strip, address field, toolbar, bookmarks bar) do not move while tips show and hide, while a
// popup opens and closes, while a tab's hover card shows, and while the icon rail is hovered.
// Owner 2026-12-09 («a light shows when hovering the icons and their tips appear; it was fixed and came back»): the tip
// view was put on screen before it had drawn the new tip. Hidden between tips it draws no frames, so the frame shown when
// it came back was the last tip's (other words, the old size, cut, or a blank box in the tip colour); between two icons of
// a sweep it was redrawn and resized while on screen. Every time the tip view goes on screen (made visible, moved or
// resized), its last frame drawn before that moment must already hold the new tip's words at the view's new size; logged
// from inside the view, every frame. Over a website and over Home, light and dark.
// Run: npm run check:tip-steady
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tip-steady-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Blue</title><body style="margin:0;background:#2563eb;height:100vh">')}).listen(0,'127.0.0.1');
// Every frame the tip view draws: when, its size (CSS px) and the words in it.
const FRAME_LOG=`(()=>{if(window.__tipFrames)return 1;window.__tipFrames=[];const f=()=>{const t=document.getElementById('tip');__tipFrames.push([performance.timeOrigin+performance.now(),innerWidth,innerHeight,t?t.textContent:'']);if(__tipFrames.length>6000)__tipFrames.splice(0,3000);requestAnimationFrame(f)};requestAnimationFrame(f);return 1})()`;
app.on('web-contents-created',(event,wc)=>wc.on('dom-ready',()=>{if(/\/ui\/hint-view\.html$/.test(wc.getURL()))wc.executeJavaScript(FRAME_LOG,true).catch(()=>{})}));
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const deadline=setTimeout(()=>{console.error('FAIL tip steady deadline');app.exit(1)},170000);
// Every frame, the bars' boxes; a box that changes between two frames is movement.
const sampleStart=(sels=['.tabstrip','#address','.toolbar','#bookmarkBar','#mainmenu','#back','#reload'])=>`(()=>{const q=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r&&r.width?[r.left,r.top,r.width,r.height].map(n=>Math.round(n*10)/10).join(','):''};
 window.__barFrames=[];window.__barSampling=true;const take=()=>{if(!window.__barSampling)return;
 window.__barFrames.push(${JSON.stringify(sels)}.map(q).join('|'));requestAnimationFrame(take)};requestAnimationFrame(take);true})()`;
const SAMPLE_START=sampleStart(),SAMPLE_STOP=`(()=>{window.__barSampling=false;const f=window.__barFrames||[];const changes=[];for(let i=1;i<f.length;i++)if(f[i]!==f[i-1])changes.push(i+': '+f[i-1]+' -> '+f[i]);return{frames:f.length,changes}})()`;
const tipView=()=>win.contentView.children.find(v=>v!==win.contentView&&v.webContents&&!v.webContents.isDestroyed()&&/\/ui\/hint-view\.html$/.test(v.webContents.getURL()));
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(600);
 await js('document.getElementById("kinanSetup")?.remove();pref.bookmarkBarVisible=true;pref.showHints=true;save();kex.refresh();renderBrowser();overlay();true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${server.address().port}/'))`);
 await until('page',()=>js('browser.tabs[0].title==="Blue"'));
 // Every move of the shell's view (reorder or re-add) and every time it leaves the window.
 const root=win.contentView,add=root.addChildView.bind(root),remove=root.removeChildView.bind(root);let shellMoves=[];
 root.addChildView=(view,index)=>{if(view?.webContents===win.webContents)shellMoves.push('add@'+index);return index===undefined?add(view):add(view,index)};
 root.removeChildView=view=>{if(view?.webContents===win.webContents)shellMoves.push('remove');return remove(view)};
 // Every time the tip view goes on screen (made visible, or moved/resized while visible inside the window): when and where.
 const placed=[],wrapped=new WeakSet();
 // Seen: more than its one corner pixel inside the window (hint-view.js parks it with only that pixel, left empty by its
 // rounded corner, touching the window's last corner while it draws).
 const seen=b=>{const [W,H]=win.getContentSize();return Math.min(W,b.x+b.width)-Math.max(0,b.x)>=2&&Math.min(H,b.y+b.height)-Math.max(0,b.y)>=2};
 const watchTipView=()=>{const v=tipView();if(!v||wrapped.has(v))return;wrapped.add(v);
  const on=()=>v.getVisible?.()!==false&&seen(v.getBounds());
  // A move: already on screen at the same size just before (motion 3f, the tip gliding to the next button).
  let last='';const note=()=>{const b=v.getBounds(),key=on()?JSON.stringify(b):'';if(key&&key!==last){const prev=last&&JSON.parse(last);placed.push({t:Date.now(),b,view:v,move:!!prev&&prev.width===b.width&&prev.height===b.height})}last=key};
  for(const name of ['setBounds','setVisible']){const own=v[name].bind(v);v[name]=(...a)=>{const r=own(...a);note();return r}}};
 const watcher=setInterval(watchTipView,5);
 const theme=async dark=>{await js(`pref.theme=${JSON.stringify(dark?'midnight':'light')};save();applyTheme();kex.refresh();renderBrowser();true`);await until('theme',()=>js(`document.body.classList.contains('dark')===${dark}`));await pause(400)};
 // The frames the tip view drew before each placement: the last one holds the new words at the new size.
 const framesCheck=async(name,failures)=>{
  const byView=new Map();for(const p of placed.splice(0)){if(!byView.has(p.view))byView.set(p.view,[]);byView.get(p.view).push(p)}
  let count=0;
  for(const [view,list] of byView){
   if(view.webContents.isDestroyed())continue;
   const frames=await view.webContents.executeJavaScript('window.__tipFrames||[]',true).catch(()=>[]);
   const zoom=view.webContents.getZoomFactor()||1;
   let held=null; // the words the view went on screen with
   for(const p of list){
    const before=frames.filter(f=>f[0]<=p.t),after=frames.find(f=>f[0]>p.t+40);
    const last=before.at(-1),w=p.b.width/zoom,h=p.b.height/zoom;
    // Motion 3f: while it glides on screen the view only moves: it still holds the words and size it went on screen with.
    if(p.move&&held!==null){
     if(!last||last[3]!==held||Math.abs(last[1]-w)>1||Math.abs(last[2]-h)>1)failures.push(name+': the tip view was redrawn on screen while it moved to '+JSON.stringify(p.b)+' («'+(last?.[3])+'», it went on screen with «'+held+'»)');
     continue;
    }
    count++;const want=after?.[3];held=last?last[3]:null;
    if(!last)failures.push(name+': the tip view went on screen at '+JSON.stringify(p.b)+' before it had drawn any frame');
    else if(Math.abs(last[1]-w)>1||Math.abs(last[2]-h)>1||(want!==undefined&&last[3]!==want))
     failures.push(name+': the tip view went on screen at '+JSON.stringify(p.b)+' showing its last frame «'+last[3]+'» '+last[1]+'x'+last[2]+' (the tip is «'+want+'» '+Math.round(w)+'x'+Math.round(h)+')');
   }
  }
  return count;
 };
 const failures=[];let firstTipView=null;
 for(const lang of ['ar','en'])for(const vertical of [false,true]){
  const dark=(lang==='ar')===vertical,name=lang+(vertical?' vertical':' horizontal')+(dark?' dark':' light');
  await theme(dark);
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js(`pref.verticalTabs=${vertical};save();kex.refresh();renderBrowser();true`);await pause(900);
  const icons=await js(`['mainmenu','downloadsToolbar','addons','back','forward','reload'].map(id=>{const b=document.getElementById(id),r=b&&b.getBoundingClientRect();return r&&r.width?{id,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),bottom:r.bottom,left:r.left,right:r.right}:null}).filter(Boolean)`);
  assert(icons.length>=4,name+': toolbar icons found '+icons.length);
  move({x:640,y:600});await pause(700);shellMoves=[];
  await js(SAMPLE_START);placed.length=0;
  // Each icon twice: once straight from the last one (a sweep: the tip is replaced while shown) and once from the page
  // (the tip view comes back after it was hidden).
  for(const [n,icon] of [...icons,...icons].entries()){
   if(n>=icons.length){move({x:640,y:600});await pause(500)}
   move({x:icon.x-3,y:icon.y});await pause(30);move(icon);
   await until(name+' tip on '+icon.id,async()=>{const v=tipView();if(!v||v.getVisible?.()===false)return false;if(!seen(v.getBounds()))return false;return await js(`!!document.getElementById('kHintTip')&&!document.getElementById('kHintTip').hidden`)},2500).catch(e=>failures.push(e.message));
   const v=tipView();
   if(v){
    if(!firstTipView)firstTipView=v;
    if(v!==firstTipView&&lang==='ar'&&!vertical)failures.push(name+': a new tip view for '+icon.id);
    const kids=win.contentView.children;if(kids[kids.length-1]!==v)failures.push(name+': the tip view is not on top for '+icon.id);
    const b=v.getBounds(),zoom=win.webContents.getZoomFactor()||1;
    if(b.y<icon.bottom*zoom)failures.push(name+': the tip of '+icon.id+' is not below its button ('+b.y+' < '+icon.bottom*zoom+')');
    const want=await js(`document.getElementById('kHintTip').textContent`),got=await v.webContents.executeJavaScript('document.getElementById("tip").textContent',true).catch(()=>'');
    if(want!==got)failures.push(name+': the tip view shows «'+got+'», the tip is «'+want+'»');
    // Opaque from its first frame: the view's own background is the theme's popup colour, never transparent.
    const bg=await v.webContents.executeJavaScript('getComputedStyle(document.documentElement).backgroundColor',true).catch(()=>'');
    if(!/^rgb\(\d+, \d+, \d+\)$/.test(bg))failures.push(name+': the tip view background is not opaque: '+bg);
    // In the theme's own brightness: a light box over a dark theme is a flash.
    const lum=(bg.match(/\d+/g)||[]).slice(0,3).reduce((a,n,i)=>a+Number(n)*[.2126,.7152,.0722][i],0);
    if(dark?lum>110:lum<150)failures.push(name+': the tip view background '+bg+' does not follow the '+(dark?'dark':'light')+' theme');
   }
   await pause(200);
  }
  const frames=await js(SAMPLE_STOP);
  const shown=await framesCheck(name,failures);if(shown<icons.length)failures.push(name+': the tip view went on screen '+shown+' times for '+2*icons.length+' tips');
  if(shellMoves.length)failures.push(name+': the shell view moved '+shellMoves.length+' times while tips showed ('+shellMoves.join(',')+')');
  if(frames.changes.length)failures.push(name+': the bars moved while tips showed: '+frames.changes.slice(0,3).join(' ; '));
  // Leaving: the tip view hides; nothing reorders the shell.
  shellMoves=[];move({x:640,y:600});await pause(900);
  const v=tipView();if(v&&v.getVisible?.()!==false&&seen(v.getBounds()))failures.push(name+': the tip view stays after the pointer left');
  if(shellMoves.length)failures.push(name+': the shell view moved after the pointer left ('+shellMoves.join(',')+')');
  // Popups, a tab's hover card and the rail: the bars stay still every frame.
  for(const [what,open,close] of [
   ['main menu',`document.getElementById('mainmenu').click()`,'hideMenu()'],
   ['tab search','openTabOverflow()','closeTabOverflow()']]){
   await js(SAMPLE_START);await js(open+';1');await pause(450);await js(close+';1');await pause(450);
   const f=await js(SAMPLE_STOP);if(f.changes.length)failures.push(name+' '+what+': the bars moved: '+f.changes.slice(0,3).join(' ; '));
  }
  const tab=await js(`(()=>{const b=document.querySelector(${JSON.stringify(vertical?'#verticalTabs [data-activate]':'.tabstrip [data-activate]')})?.getBoundingClientRect();return b?{x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}:null})()`);
  if(tab){await js(SAMPLE_START);move({x:tab.x+4,y:tab.y});await pause(40);move(tab);await pause(1200);move({x:640,y:600});await pause(700);
   const f=await js(SAMPLE_STOP);if(f.changes.length)failures.push(name+' tab hover: the bars moved: '+f.changes.slice(0,3).join(' ; '))}
  console.log('measured '+name+': '+frames.frames+' frames during the tip sweep');
 }
 // Over Home (KINAN's own page), light and dark: the same tip view, the same rule.
 await js(`pref.verticalTabs=false;save();kex.refresh();renderBrowser();kinan.home();true`);await until('home',()=>js(`browser.tabs.some(t=>t.id===browser.activeId&&t.url==='kinan://home')`));await pause(900);
 for(const dark of [false,true]){
  const name='home '+(dark?'dark':'light');await theme(dark);
  const icons=await js(`['mainmenu','downloadsToolbar','addons','back','forward','reload'].map(id=>{const b=document.getElementById(id),r=b&&b.getBoundingClientRect();return r&&r.width?{id,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null}).filter(Boolean)`);
  move({x:640,y:600});await pause(600);placed.length=0;
  for(const [n,icon] of [...icons,...icons].entries()){
   if(n>=icons.length){move({x:640,y:600});await pause(500)}
   move({x:icon.x-3,y:icon.y});await pause(30);move(icon);await pause(450);
  }
  move({x:640,y:600});await pause(600);
  const shown=await framesCheck(name,failures);console.log('measured '+name+': the tip view went on screen '+shown+' times');
 }
 await theme(false);
 // The vertical icon rail hovered (expand on hover): the toolbar and bookmarks bar stay still.
 await js(`pref.verticalTabs=true;pref.verticalTabsIcons=true;save();kex.refresh();renderBrowser();true`);await pause(900);
 const rail=await js(`(()=>{const b=document.getElementById('verticalTabs')?.getBoundingClientRect();return b&&b.width?{x:Math.round(b.left+b.width/2),y:Math.round(b.top+120)}:null})()`);
 if(rail){await js(sampleStart(['#address','#bookmarkBar','#mainmenu']));move({x:rail.x+2,y:rail.y});await pause(40);move(rail);await pause(1300);move({x:640,y:600});await pause(1000);
  const f=await js(SAMPLE_STOP);
  if(f.changes.length)failures.push('rail hover: the bars moved: '+f.changes.slice(0,3).join(' ; '))}
 assert.deepEqual(failures,[]);
 console.log('PASS tip steady: tips over the page come from one kept tip view, the shell never moves for them, the bars stay still, and the tip view goes on screen only after it drew the new tip at its new size (website and Home, light and dark).');
 clearInterval(watcher);
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL tip steady:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
