'use strict';
const {beginCapture}=require('./capture/capture-backpressure.js');
// The window's own colour (its native backing) follows what the window shows (owner 2026-12-12, «وميض أبيض عند تصغير
// المتصفح إلى شريط المهام», still there after a946c489).
//
// Why it flashed. On Windows a minimise runs Chromium's DesktopWindowTreeHostWin::HandleWindowMinimizedOrRestored(false),
// which hides the window's root (window()->Hide()). From then on the compositor draws no view at all, only its clear
// colour, and Electron sets that colour (NativeWindowViews::SetBackgroundColor: the compositor, the root view and the
// HWND class brush) to the window's backgroundColor. Windows' minimise animation shrinks the window to the taskbar
// while it shows that flat colour (the owner saw it on 2026-12-07 as «yellow» when the backing was the fabric colour).
// Since 0.9.169 the backing is the theme's neutral page colour, #f6f6f6 in the light theme: a white rectangle over a
// window that is a light bar above a coloured website or a wallpaper Home. That is the white flash; the tip view
// (a946c489) was never in that frame, so hiding it changed nothing.
//
// The content cannot be kept in that frame (the root is hidden by Chromium), so the flat colour must be the window's
// own: the average of what is on screen, all its views composited in their order (the shell, the pages, the Hark card,
// a tip). It is measured when the window settles (a load, a tab or layout change, focus, a theme change) and painted
// then, never in the minimise or restore path (the owner's rule, scripts/minimize-colour-qa.js: changing the backing on
// the way down is itself seen). So whatever starts the minimise (the button, the taskbar, Win+Down) the animation and
// the first frame back show the window's own colour. Only a Windows PC shows the animation itself.
const GRID=32;          // the window is averaged on a 32-cell-wide grid
const CAPTURE_MS=400;    // a view that does not answer in time (one that is hidden, or busy) is left out
const SETTLE_MS=700;     // measured once the window has been still this long
const MAX_WAIT_MS=3000;  // and at the latest this long after the first change
const hexOf=rgb=>'#'+rgb.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
const rgbOf=hex=>{const m=/^#?(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(hex||'').trim());if(!m)return null;const n=parseInt(m[1],16);return[n>>16&255,n>>8&255,n&255]};
const timeout=ms=>new Promise(resolve=>setTimeout(()=>resolve(null),ms));
// One captured image composited onto the grid cells its bounds cover (Skia bitmaps are BGRA; premultiplied unless a
// channel exceeds its alpha somewhere).
function compositeImage(grid,gw,gh,cell,image,bounds,cover=null){
 const x0=Math.max(0,Math.round(bounds.x/cell)),y0=Math.max(0,Math.round(bounds.y/cell));
 const x1=Math.min(gw,Math.round((bounds.x+bounds.width)/cell)),y1=Math.min(gh,Math.round((bounds.y+bounds.height)/cell));
 if(x1<=x0||y1<=y0)return false;
 // Only the part of the view inside the window is averaged (a page runs its radius past the bottom edge).
 const size=image.getSize();if(!(size.width>0&&size.height>0))return false;
 const sx=size.width/bounds.width,sy=size.height/bounds.height;
 const crop={x:Math.max(0,Math.round((x0*cell-bounds.x)*sx)),y:Math.max(0,Math.round((y0*cell-bounds.y)*sy))};
 crop.width=Math.max(1,Math.min(size.width-crop.x,Math.round((x1-x0)*cell*sx)));crop.height=Math.max(1,Math.min(size.height-crop.y,Math.round((y1-y0)*cell*sy)));
 let small;
 try{small=image.crop(crop).resize({width:x1-x0,height:y1-y0,quality:'good'})}catch{return false}
 const bmp=small.toBitmap(),w=x1-x0,h=y1-y0;if(bmp.length<w*h*4)return false;
 let premultiplied=true;for(let i=0;i<w*h*4;i+=4){const a=bmp[i+3];if(bmp[i]>a||bmp[i+1]>a||bmp[i+2]>a){premultiplied=false;break}}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,a=bmp[i+3]/255,g=((y0+y)*gw+(x0+x))*3,k=premultiplied?1:a;
  grid[g]=bmp[i+2]*k+grid[g]*(1-a);grid[g+1]=bmp[i+1]*k+grid[g+1]*(1-a);grid[g+2]=bmp[i]*k+grid[g+2]*(1-a);
  if(cover){const c=(y0+y)*gw+(x0+x);cover[c]=a+cover[c]*(1-a)}
 }
 return true;
}
// The average colour of a window's content area: every visible view of its contentView, bottom to top, over the
// current backing. Answers '#rrggbb', or null when nothing could be captured.
// own(view) (owner 2026-12-13, «لون موقع هارك يظهر خلف التبويبات الجانبية وعند حواف النافذة»): only KINAN's own views
// count, and only where they paint. A browser window's backing is what Windows shows at its edges while it is resized
// or shrunk and behind the shell wherever the shell has not drawn its new frame yet (the vertical tab list on the
// window's edge, its rows, its icons), so it must be KINAN's colour (the bars, the rail, Home), never a website's: the
// average over the pages made it hark.com's blue. Answers the painted pixels' average, or base where nothing of KINAN's
// is painted (website fullscreen).
const OWN_MIN_COVER=.02;
async function averageWindow(win,base,own=null){
 if(!win||win.isDestroyed?.())return null;
 const [W,H]=win.getContentSize?.()||[0,0];if(!(W>1&&H>1))return null;
 const cell=W/GRID,gw=GRID,gh=Math.max(1,Math.round(H/cell)),grid=new Float64Array(gw*gh*3),start=rgbOf(base)||[0,0,0];
 for(let i=0;i<grid.length;i+=3){grid[i]=start[0];grid[i+1]=start[1];grid[i+2]=start[2]}
 // A tip or a side peek (kinanTransient) is never part of it: what the pointer happens to rest on must not change the backing.
 const views=(win.contentView?.children||[]).filter(v=>v?.webContents&&!v.webContents.isDestroyed?.()&&v.getVisible?.()!==false&&!v.kinanTransient&&(!own||own(v)));
 const shots=await Promise.all(views.map(v=>{const b=v.getBounds();if(!(b.width>1&&b.height>1))return null;
  return (beginCapture(v.webContents,CAPTURE_MS)||Promise.resolve(null)).then(image=>image&&!image.isEmpty()?{image,b}:null)}));
 if(own){
  // KINAN's own pixels only: composited from clear, weighted by how much of each cell they cover.
  grid.fill(0);const cover=new Float64Array(gw*gh);
  let any=false;for(const shot of shots)if(shot&&compositeImage(grid,gw,gh,cell,shot.image,shot.b,cover))any=true;
  if(!any)return null;
  const sum=[0,0,0];let area=0;for(let c=0;c<cover.length;c++){area+=cover[c];sum[0]+=grid[c*3];sum[1]+=grid[c*3+1];sum[2]+=grid[c*3+2]}
  return area/cover.length<OWN_MIN_COVER?hexOf(start):hexOf(sum.map(v=>v/area));
 }
 let any=false;
 for(const shot of shots)if(shot&&compositeImage(grid,gw,gh,cell,shot.image,shot.b))any=true;
 // A window that is a single page (no child views: a site app, a pop-out) is its own webContents.
 if(!views.length&&win.webContents&&!win.webContents.isDestroyed()){
  const image=await beginCapture(win.webContents,CAPTURE_MS);
  if(image&&!image.isEmpty()&&compositeImage(grid,gw,gh,cell,image,{x:0,y:0,width:W,height:H}))any=true;
 }
 if(!any)return null;
 const sum=[0,0,0],n=gw*gh;for(let i=0;i<grid.length;i+=3){sum[0]+=grid[i];sum[1]+=grid[i+1];sum[2]+=grid[i+2]}
 return hexOf(sum.map(v=>v/n));
}
// Owner 2026-12-13 (toolbar hover flash): on Windows every BrowserWindow.setBackgroundColor also sets the HWND class
// brush and invalidates the whole window with erase (Electron's NativeWindowViews::SetBackgroundColor), so each repaint
// of the backing is a full-window repaint in that flat colour: the grey frames of the owner's recording. The backing is
// only repainted for a change the minimise animation would show (REPAINT_STEP on some channel), never for the small
// drift of a live page.
const REPAINT_STEP=10;
const near=(a,b,step=2)=>{const x=rgbOf(a),y=rgbOf(b);return !!x&&!!y&&x.every((v,i)=>Math.abs(v-y[i])<=step)};
// track(win,{paint,fallback,may}): keeps win's backing on its average. paint(colour) sets it (window and content view);
// fallback() is the theme's neutral colour: the measure always starts from it, never from the colour painted last, so a
// view with a clear part can never feed the backing back into itself. may() (optional, async) answers whether painting
// is safe now. own(view) (optional) keeps the average to KINAN's own views (averageWindow). Answers {schedule,measure,current,reset}.
function trackBacking(win,{paint,fallback,may=null,own=null}){
 let timer=null,seq=0,current=null,due=0;
 const calm=()=>!win.isDestroyed()&&win.isVisible?.()!==false&&!win.isMinimized?.();
 async function measure(){
  if(!calm())return null;
  const mine=++seq,colour=await averageWindow(win,fallback(),own);
  // Painted only if nothing newer started and the window is still on screen: never on the way down or back up.
  if(mine!==seq||!colour||!calm())return null;
  if(may&&!(await may().catch(()=>false)))return null;
  if(mine!==seq||!calm())return null;
  if(!near(colour,current,REPAINT_STEP)){current=colour;paint(colour)}
  return current;
 }
 // Debounced (SETTLE_MS of quiet) with a ceiling: a page that changes its title every second still gets measured.
 function schedule(delay=SETTLE_MS){
  if(win.isDestroyed())return;
  const now=Date.now();if(!timer)due=now+MAX_WAIT_MS;
  clearTimeout(timer);timer=setTimeout(()=>{timer=null;void measure().catch(()=>{})},Math.max(0,Math.min(delay,due-now)));
 }
 // A minimise drops a measure in flight and one still waiting. It paints nothing: the backing stays as it was.
 win.on?.('minimize',()=>{clearTimeout(timer);timer=null;seq++});
 win.once?.('closed',()=>{clearTimeout(timer);seq++});
 return {schedule,measure,current:()=>current,reset:()=>{seq++;current=null}};
}
// A window that is one page has that page's own base colour as its backing (BrowserWindow.setBackgroundColor sets both:
// a page with no background of its own is drawn in the new colour). So its backing may follow the page only while the
// page paints its own opaque background (html or body); a page that has none keeps white.
const OWN_BACKGROUND=`(()=>{const a=c=>{const m=/rgba?\\(([^)]+)\\)/.exec(c||'');if(!m)return 0;const v=m[1].split(/[ ,\\/]+/).filter(Boolean);return v.length<4?1:parseFloat(v[3])};
 const h=document.documentElement,b=document.body;return !!h&&(a(getComputedStyle(h).backgroundColor)>=1||(!!b&&a(getComputedStyle(b).backgroundColor)>=1))})()`;
function ownBackground(wc){
 if(!wc||wc.isDestroyed())return Promise.resolve(false);
 return Promise.race([wc.executeJavaScriptInIsolatedWorld(1019,[{code:OWN_BACKGROUND}]).then(v=>v===true).catch(()=>false),timeout(CAPTURE_MS).then(()=>false)]);
}
// A window that shows one page (a site app, the Hark pop-out, page source): created hidden, shown once it has painted,
// and its backing follows that page from then on.
function followPage(win){
 const wc=win.webContents;
 const t=trackBacking(win,{paint:c=>{try{win.setBackgroundColor(c)}catch{}},fallback:()=>'#ffffff',may:()=>ownBackground(wc)});
 const later=()=>t.schedule();
 win.on('focus',later);win.once('ready-to-show',later);
 try{wc.on('did-stop-loading',later)}catch{}
 // Back to white before a new page draws, so a page with no background of its own never shows the last one's colour.
 try{wc.on('did-start-navigation',details=>{const d=details||{};if(d.isMainFrame===false||d.isSameDocument)return;
  if(t.current()&&t.current()!=='#ffffff'){t.reset();try{win.setBackgroundColor('#ffffff')}catch{}}})}catch{}
 return t;
}
// A window made with show:false appears once its page has painted (ready-to-show), or after a short wait for a page that
// never paints, so it never opens as an empty white rectangle first.
function showWhenPainted(win,ms=1500){
 let done=false;const show=()=>{if(done||win.isDestroyed())return;done=true;clearTimeout(timer);if(!win.isVisible())win.show()};
 const timer=setTimeout(show,ms);win.once('ready-to-show',show);win.once('closed',()=>{done=true;clearTimeout(timer)});
 return show;
}
module.exports={REPAINT_STEP,averageWindow,trackBacking,followPage,showWhenPainted,ownBackground,compositeImage,rgbOf,hexOf,GRID};
