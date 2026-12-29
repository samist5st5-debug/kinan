'use strict';
// Windows feedback 2, item 3 (owner, 0.9.167): «a flash of light and colours when the toolbar tips appear; the shaking is
// still there». A toolbar tip opens below its button (recorded decision, sami 2026-12-05), so it lies over the website's
// view. It used to raise the whole shell (a window-sized, transparent view) above the page for that: each sweep over the
// icons reordered the window's native views, which on Windows repaints the layers (flash) and the bars (shake).
// Now such a tip is drawn in ONE small view per window, made the first time a tip needs it and kept until the window
// closes: opaque in the theme's popup colour from its first frame (no transparent surface to flash), drawn in the
// window's last corner and then moved onto the screen with setBounds only (see park below). The shell's view never moves for a tip. The tip view runs no preload and no Node,
// cannot navigate or open windows, and sends nothing: main fills it with executeJavaScript (ui/hint-view.js render).
// The shell asks over kinan:hint-view (main's handle() wrapper: KINAN shell windows only; channel-policy.js).
const MAX_TEXT=600,MAX_LINES=8;
const COLOR=/^(#[0-9a-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
const LENGTH=/^\d{1,3}(\.\d+)?px$/;
const PADDING=/^\d{1,3}(\.\d+)?px( \d{1,3}(\.\d+)?px){0,3}$/;
const FONT=/^[\w\s"',.-]{1,300}$/;
const finite=(n,min,max)=>Number.isFinite(Number(n))&&Number(n)>=min&&Number(n)<=max;
// What the shell sends, reduced to plain checked values; anything else is refused (the tip stays hidden).
function cleanHint(data){
 if(!data||typeof data!=='object')return null;
 const lines=(Array.isArray(data.lines)?data.lines:[]).slice(0,MAX_LINES).map(line=>String(line||'').slice(0,MAX_TEXT)).filter(Boolean);
 const r=data.rect||{};
 if(!lines.length||!finite(r.x,-4000,20000)||!finite(r.y,-4000,20000)||!finite(r.width,1,2000)||!finite(r.height,1,2000))return null;
 const s=data.style||{},pick=(value,re,fallback)=>typeof value==='string'&&re.test(value.trim())?value.trim():fallback;
 const style={
  fg:pick(s.fg,COLOR,'rgb(0, 0, 0)'),bg:pick(s.bg,COLOR,'rgb(255, 255, 255)'),border:pick(s.border,COLOR,'rgb(200, 200, 200)'),
  borderWidth:pick(s.borderWidth,LENGTH,'1px'),radius:pick(s.radius,LENGTH,'0px'),padding:pick(s.padding,PADDING,'7px 10px'),
  fontFamily:pick(s.fontFamily,FONT,'system-ui, sans-serif'),fontSize:pick(s.fontSize,LENGTH,'12px'),lineHeight:pick(s.lineHeight,LENGTH,'normal'),
  fontWeight:/^[1-9]00$/.test(String(s.fontWeight||''))?String(s.fontWeight):'400',nowrap:s.nowrap===true};
 return {lines,dir:data.dir==='ltr'?'ltr':'rtl',rect:{x:Number(r.x),y:Number(r.y),width:Number(r.width),height:Number(r.height)},style,glide:cleanGlide(data.glide)};
}
// Agreed motion 3f (owner 2026-12-09): the shell hands over its spring curve (--ease-spring through KinanMotion) and its
// duration (0 under reduced motion); anything else means no glide.
function cleanGlide(g){
 if(!g||typeof g!=='object'||!finite(g.ms,1,1000))return null;
 const m=/^cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)$/.exec(String(g.curve||'').trim());
 if(!m)return null;const [x1,y1,x2,y2]=m.slice(1).map(Number);
 if(!finite(x1,0,1)||!finite(x2,0,1)||!finite(y1,-2,3)||!finite(y2,-2,3))return null;
 return {ms:Number(g.ms),curve:[x1,y1,x2,y2]};
}
const {bezier}=require('../ui/motion-curve.js'); // one solver with the shell (ui/kinan-motion.js)
// Owner O2 (tips cut off): the tip view takes the size its words need (render() answers it, shell pixels), grown about the
// same middle, and stays inside the window on every side (Arabic and English ends alike). An answer without a size keeps
// the shell's rect.
function fitTip(rect,need,content,zoom=1){
 const r={...rect};
 if(need&&typeof need==='object'){
  if(finite(need.width,1,4000)&&need.width>r.width){r.x-=(need.width-r.width)/2;r.width=Math.ceil(need.width)}
  if(finite(need.height,1,4000)&&need.height>r.height)r.height=Math.ceil(need.height);
 }
 if(Array.isArray(content)&&finite(content[0],1,100000)&&finite(content[1],1,100000)){
  const W=content[0]/zoom,H=content[1]/zoom;
  r.width=Math.min(r.width,W);r.height=Math.min(r.height,H);
  r.x=Math.max(0,Math.min(r.x,W-r.width));r.y=Math.max(0,Math.min(r.y,H-r.height));
 }
 r.x=Math.round(r.x);r.y=Math.round(r.y);
 return r;
}
const hex=color=>{const m=/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(color);if(!m)return color;return '#'+m.slice(1).map(n=>Math.min(255,+n).toString(16).padStart(2,'0')).join('')};
function createHintViews({WebContentsView,path,uiDir}){
 function ensure(p){
  if(p.hintView&&!p.hintView.webContents.isDestroyed()&&!p.hintView.webContents.isCrashed?.())return p.hintView;
  drop(p); // a crashed or destroyed tip view leaves the window and is made again (audit 2026-12-06)
  const view=new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:true,spellcheck:false,
   backgroundThrottling:false,partition:'kinan-hint',devTools:false,webgl:false,images:false}});
  const wc=view.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  // Its page crashed or it was destroyed: forget it, so the next tip makes a fresh one.
  wc.on('render-process-gone',()=>{if(p.hintView===view)drop(p)});
  wc.on('destroyed',()=>{if(p.hintView===view)drop(p)});
  view.setVisible(false);view.setBackgroundColor('#ffffff');view.kinanTransient=true; // never in the window's backing average
  p.hintView=view;p.hintSeq=0;p.hintBg='#ffffff';p.hintRadius=null;
  p.hintReady=Promise.resolve().then(()=>wc.loadFile(path.join(uiDir,'hint-view.html')))
   .then(()=>true,()=>{if(p.hintView===view)drop(p);return false});
  // It goes into the window once, above everything; later page views added on top are passed by onLayout / show.
  try{p.win.contentView.addChildView(view)}catch{}
  // Owner 2026-12-12 («وميض أبيض عند التصغير إلى شريط المهام»): the minimise button's own tip was on screen when it was
  // pressed, and Windows' minimise animation took a frame with that light view in it. The tip leaves before the window
  // minimises (window-minimize calls p.hideHint first) and on any other minimise (the taskbar, Win+Down).
  p.hideHint=()=>hide(p);
  if(!p.hintMinimizeHook){p.hintMinimizeHook=true;try{p.win.on('minimize',()=>hide(p))}catch{}}
  if(!p.hintClosedHook){p.hintClosedHook=true;p.win.once('closed',()=>{try{const v=p.hintView;if(v&&!v.webContents.isDestroyed())v.webContents.close()}catch{}})}
  return view;
 }
 function drop(p){
  const view=p.hintView;if(!view)return;
  clearTimeout(p.hintGlide);p.hintView=null;p.hintReady=null;p.hintSeq=(p.hintSeq||0)+1;p.hintOnScreen=false;p.hintSize=null;p.hintBox=null;
  try{if(!p.win.isDestroyed())p.win.contentView.removeChildView(view)}catch{}
  try{if(!view.webContents.isDestroyed())view.webContents.close()}catch{}
 }
 function onTop(p){
  const view=p.hintView;if(!view||p.win.isDestroyed())return;
  const kids=p.win.contentView.children;
  // Only the tip view itself moves (a small opaque view); the shell and the pages keep their order.
  if(kids[kids.length-1]!==view){try{p.win.contentView.addChildView(view)}catch{}}
 }
 // Owner 2026-12-09 («a light shows when hovering the icons and their tips appear; it was fixed and came back»): the
 // view was put on screen before it had drawn the new tip. It was laid out at its old size, made visible and only then
 // resized (or, for the next icon of a sweep, redrawn and resized while on screen), so its first frames on screen were
 // the old box: the tip colour filling the new size around the last tip's words, or cutting them. Now every change
 // happens in the window's last corner (park): only the view's own rounded corner touches the window there, one pixel
 // that its corner radius leaves empty. Chromium resizes and draws a view that touches the window (one moved wholly
 // outside, or hidden, is not resized), so the new words, the new size and two frames are drawn there, and then one
 // move puts the finished tip on screen. On screen the view is never resized or redrawn.
 // scripts/tip-steady-runtime.js logs every frame the view draws.
 const frames='new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))';
 function park(p,view,size){
  const [W,H]=p.win.getContentSize?.()||[1,1];clearTimeout(p.hintGlide);p.hintOnScreen=false;
  view.setBounds({x:Math.max(0,W-1),y:Math.max(0,H-1),width:Math.max(1,size?.width||1),height:Math.max(1,size?.height||1)});
  if(view.getVisible?.()===false)view.setVisible(true);
 }
 async function show(p,raw){
  // Only a KINAN browser window (its shell and tab views); anything else draws its tips itself.
  if(!p?.win||p.win.isDestroyed()||!p.ui||!Array.isArray(p.tabs)||!p.win.contentView)return false;
  const data=cleanHint(raw);
  if(!data){hide(p);return false}
  const view=ensure(p),seq=++p.hintSeq,wc=view.webContents;p.hintActiveAt=Date.now();
  if(!(await p.hintReady)||wc.isDestroyed()||p.win.isDestroyed())return false;
  if(p.hintView!==view||seq!==p.hintSeq)return 'stale';
  const zoom=p.win.webContents.getZoomFactor?.()||1;
  // Agreed motion 3f: where the tip on screen is drawn now (mid-glide too), for the next one to glide from.
  const from=p.hintOnScreen&&p.hintBox?{...p.hintBox}:null;
  // The tip on screen (the last icon of a sweep) leaves before the view is redrawn: never new words in the old box.
  // Its colour first (owner 2026-12-12): the parked view never shows the last tip's colour, or white, for a frame.
  // Only when it changes (owner 2026-12-13, hover flash): the tip view's own colour and corner are set once per theme.
  const bg=hex(data.style.bg);
  if(p.hintBg!==bg){
   try{view.setBackgroundColor(bg);p.hintBg=bg}catch{hide(p);return false}
  }
  park(p,view,p.hintSize);
  try{if(wc.getZoomFactor()!==zoom)wc.setZoomFactor(zoom)}catch{}
  let drawn=false;
  try{drawn=await wc.executeJavaScript('typeof render==="function"&&render('+JSON.stringify({lines:data.lines,dir:data.dir,style:data.style,width:data.rect.width})+')',true)}catch{}
  if(p.hintView!==view||seq!==p.hintSeq)return 'stale';
  if(wc.isDestroyed()||p.win.isDestroyed())return false;
  if(!drawn){hide(p);return false}
  const r=fitTip(data.rect,drawn,p.win.getContentSize?.(),zoom);
  const box={x:Math.round(r.x*zoom),y:Math.round(r.y*zoom),width:Math.max(1,Math.round(r.width*zoom)),height:Math.max(1,Math.round(r.height*zoom))};
  // Its final size, still parked, and two frames drawn at it (capped: a view that draws nothing never holds a tip back).
  const radius=Math.max(1,Math.round(parseFloat(data.style.radius)*zoom));
  if(p.hintRadius!==radius){
   try{view.setBorderRadius?.(radius);p.hintRadius=radius}catch{hide(p);return false}
  }
  park(p,view,box);p.hintSize={width:box.width,height:box.height};
  try{await Promise.race([wc.executeJavaScript(frames,true),new Promise(resolve=>setTimeout(resolve,150))])}catch{}
  if(p.hintView!==view||seq!==p.hintSeq)return 'stale';
  if(wc.isDestroyed()||p.win.isDestroyed())return false;
  // One move onto the screen, the size unchanged: what arrives is the frame just drawn.
  onTop(p);p.hintOnScreen=true;
  // Agreed motion 3f (owner 2026-12-09): straight from one button to the next while a tip shows, the new tip (already drawn
  // at its final size, above) starts on the last tip's middle and glides to its own place on the shell's spring curve.
  // The view only moves on screen (the size never changes there, nothing is redrawn), like a transform; a new tip or a
  // hide stops it where it is. First show, hide and reduced motion (no glide sent) place it at once, as before.
  if(from&&data.glide&&(Math.abs(from.x+from.width/2-(box.x+box.width/2))>=2||Math.abs(from.y+from.height/2-(box.y+box.height/2))>=2))glideTo(p,view,from,box,data.glide,seq);
  else{view.setBounds(box);p.hintBox=box}
  return true;
 }
 function glideTo(p,view,from,box,g,seq){
  const ease=bezier(...g.curve),t0=Date.now();
  // From the last tip's middle, kept inside the window like every tip (fitTip).
  const [W,H]=p.win.getContentSize?.()||[box.x+box.width,box.y+box.height],inside=(v,size,max)=>Math.max(0,Math.min(v,max-size));
  const x0=inside(from.x+from.width/2-box.width/2,box.width,W),y0=inside(from.y+from.height/2-box.height/2,box.height,H);
  const step=()=>{
   if(seq!==p.hintSeq||view.webContents.isDestroyed()||p.win.isDestroyed())return;
   const k=Math.min(1,(Date.now()-t0)/g.ms),e=ease(k);
   const b={x:Math.round(x0+(box.x-x0)*e),y:Math.round(y0+(box.y-y0)*e),width:box.width,height:box.height};
   view.setBounds(b);p.hintBox=b;
   if(k<1)p.hintGlide=setTimeout(step,16);
  };
  step();
 }
 function hide(p){
  if(!p||!p.win)return false;
  p.hintSeq=(p.hintSeq||0)+1;if(p.hintOnScreen)p.hintActiveAt=Date.now();p.hintOnScreen=false;clearTimeout(p.hintGlide);
  const view=p.hintView;
  if(view&&!view.webContents.isDestroyed()&&view.getVisible?.()!==false)view.setVisible(false);
  return true;
 }
 // After every layout (a page view added or restacked): a shown tip stays above it.
 function onLayout(p){if(p?.hintView&&p.hintOnScreen&&p.hintView.getVisible?.()!==false)onTop(p)}
 return {show,hide,onLayout,ensure};
}
module.exports={createHintViews,cleanHint,fitTip,cleanGlide};
