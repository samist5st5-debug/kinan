'use strict';
// Owner 2026-12-13 (KINAN's own recording and a phone video of a Windows screen): hovering the toolbar icons, each with
// its Arabic tip under it, made the whole page area flat grey for about two frames, and the window's edges «glowed».
// The grey is the window's backing colour (the measured average of the window, window-backing.js): the frame held no
// view, only the backing. On Windows BrowserWindow.setBackgroundColor also sets the HWND class brush and invalidates the
// whole window with erase (Electron's NativeWindowViews::SetBackgroundColor), so every repaint of the backing is a full
// window repaint in that flat colour. The backing was measured again ~0.7 s after each settle (a title change, a layout,
// a tip restacked) with the tip view in the average, and repainted on any change above 2 levels: a sweep over the icons
// of a live page repainted it again and again.
// This check: a website that keeps changing its title and, slightly, its colour (as a live page does) while real mouse
// moves sweep the toolbar icons and rest on them (tips shown). FAILS when the window's backing is repainted while tips
// are being shown, or when a tip changes the measured colour. Also, under X, the whole screen is captured at 30 fps
// (ffmpeg x11grab) and no frame may show the page area flat. Arabic and English. The backing must still follow a real
// change of KINAN's own colour once the pointer has left the icons (the minimise colour keeps working).
// Run: npm run check:toolbar-hover-no-flash
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{spawn}=require('node:child_process');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hover-flash-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
// A live page: a big pattern (so a flat frame is unmistakable), a title that changes and a colour that drifts a little.
const PAGE=`<!doctype html><title>Live 0</title><style>body{margin:0;height:100vh;background:repeating-linear-gradient(45deg,#1d4ed8 0 40px,#f59e0b 40px 80px)}#d{position:fixed;inset:0;background:#fff;opacity:0}</style><div id=d></div><script>
let n=0;window.__drift=true;setInterval(()=>{if(!window.__drift)return;n++;document.title='Live '+n;document.getElementById('d').style.opacity=n%2?'.35':'0'},350)</script>`;
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(req.url==='/dark'?'<!doctype html><title>Dark</title><body style="margin:0;height:100vh;background:#0b0b0b">':PAGE)}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;const failures=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL toolbar-hover-no-flash deadline');app.exit(1)},200000);
// Whole-screen capture under X (the window sits at 0,0): every frame's page area, its spread of grey levels.
function startCapture(W,H,box){
 const display=process.env.DISPLAY;if(!display||process.platform!=='linux')return null;
 let proc;try{proc=spawn('ffmpeg',['-v','error','-f','x11grab','-framerate','30','-video_size',W+'x'+H,'-i',display+'+0,0','-f','rawvideo','-pix_fmt','gray','pipe:1'],{stdio:['ignore','pipe','ignore']})}catch{return null}
 const size=W*H,frames=[];let buf=Buffer.alloc(0),ok=true;
 proc.on('error',()=>{ok=false});
 proc.stdout.on('data',d=>{buf=Buffer.concat([buf,d]);while(buf.length>=size){const f=buf.subarray(0,size);buf=buf.subarray(size);
  let s=0,s2=0,c=0;for(let y=box.y;y<box.y+box.h;y+=6)for(let x=box.x;x<box.x+box.w;x+=6){const v=f[y*W+x];s+=v;s2+=v*v;c++}
  const m=s/c;frames.push(Math.sqrt(Math.max(0,s2/c-m*m)))}});
 return {stop:async()=>{try{proc.kill('SIGINT')}catch{}await pause(300);return ok?frames:null}};
}
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(700);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=true;save();renderBrowser();true');
 const base='http://127.0.0.1:'+server.address().port;
 // Every repaint of the backing (the window's colour, which on Windows is a full erase of the window).
 const paints=[];const own=win.setBackgroundColor.bind(win);win.setBackgroundColor=c=>{paints.push({t:Date.now(),c});return own(c)};
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js(`kinan.state().then(s=>kinan.navigate(s.activeId,${JSON.stringify(base+'/')}))`);
  await until('page '+lang,()=>js('/^Live/.test(browser.tabs.find(t=>t.id===browser.activeId)?.title||"")'));
  const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
  move({x:640,y:600});await pause(3800); // the page's first settle and measure, before the sweep
  const icons=await js(`[...document.querySelectorAll('#toolbarOptional .toolbar-button, #mainmenu, #downloadsToolbar, #reload, #back')].map(b=>{const r=b.getBoundingClientRect();return r.width&&!b.hidden?{id:b.id,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null}).filter(Boolean)`);
  if(icons.length<5)throw Error(lang+': toolbar icons found '+icons.length);
  const pageBox=await js('(()=>{const r=document.querySelector(".kx-page-frame,#viewport,.viewport")?.getBoundingClientRect();return r&&r.height>100?{x:Math.round(r.x+20),y:Math.round(r.y+60),w:Math.round(r.width-40),h:Math.round(r.height-120)}:null})()')||{x:60,y:200,w:1160,h:560};
  const cap=startCapture(1280,820,pageBox);
  const t0=Date.now();
  // A sweep (straight from icon to icon) and rests on icons (tips shown for 1.2 s each), for about 12 s.
  for(const ic of icons){move(ic);await pause(200)}
  for(const ic of icons.slice(0,8)){move(ic);await pause(1200)}
  for(const ic of [...icons].reverse()){move(ic);await pause(150)}
  const t1=Date.now();
  const during=paints.filter(p=>p.t>=t0&&p.t<=t1);
  if(during.length)failures.push(lang+': the window backing was repainted '+during.length+'x while the toolbar tips were shown ('+during.map(p=>p.c).join(', ')+'); on Windows each is a full-window erase in that colour (the grey frames)');
  const frames=cap?await cap.stop():null;
  if(frames&&frames.length>20){
   const sorted=[...frames].sort((a,b)=>a-b),median=sorted[sorted.length>>1];
   const flat=frames.map((v,i)=>[i,v]).filter(([,v])=>v<median*0.35);
   if(flat.length)failures.push(lang+': '+flat.length+' captured frame(s) show the page area flat (spread '+flat.slice(0,4).map(([i,v])=>i+':'+v.toFixed(1)).join(' ')+', median '+median.toFixed(1)+')');
   console.log(lang+': X frames '+frames.length+', page spread median '+median.toFixed(1)+', lowest '+sorted[0].toFixed(1));
  }else console.log(lang+': X capture not available, frames not checked');
  // The backing still follows a real change once the pointer has left the icons. Since 2026-12-13 (owner: hark.com's
  // blue at the window edges, scripts/vtabs-site-colour-runtime.js) the backing is KINAN's own colour, never the page's,
  // so the real change is KINAN's: the theme switches between light and dark.
  move({x:640,y:600});const before=paints.length,was=win.getBackgroundColor();
  await js(`pref.theme=pref.theme==='midnight'?'soft':'midnight';save();applyTheme();applyWallpaper();render();1`);
  const far=c=>{const a=parseInt(String(c).slice(-6),16),b=parseInt(String(was).slice(-6),16);return [16,8,0].some(k=>Math.abs((a>>k&255)-(b>>k&255))>10)};
  try{await until('backing follows the theme',()=>paints.slice(before).some(p=>far(p.c)),7000)}catch{failures.push(lang+': the backing no longer follows KINAN\'s colour after the pointer left the icons')}
  console.log(lang+': '+during.length+' backing repaint(s) during the hover sweep; '+(paints.length-before)+' after a real change');
 }
 clearTimeout(deadline);
 if(failures.length){for(const f of failures)console.error('FAIL '+f);app.exit(1)}
 else{console.log('PASS toolbar-hover-no-flash (ar, en)');app.exit(0)}
}catch(e){console.error('FAIL',e.stack||e);app.exit(1)}})();
