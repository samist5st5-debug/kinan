'use strict';
// «الشريط الجانبي» on «عند المرور» over a website (owner 2026-12-09: «when the sidebar shows, the favourites bar shakes»;
// fixed more than once before and back each time). The revealed bar floats over the page, so it used to raise the whole
// shell (a window-sized view) above the page and lower it again when the bar folded. Each raise and each lower REORDERS
// the window's native views, and on Windows that repaints the shell for a frame: the bars it draws (tab strip, address
// row, favourites bar) shake and flash. The tips had the same fault and were moved into their own small view
// (hint-view.js); this does the same for the bar: the shell's view never moves for the sidebar.
//
// One small view per window, made the first time the bar is revealed and kept until the window closes, transparent,
// sandboxed, no preload, no Node; it cannot navigate or open windows, and sends nothing. What it shows is the shell's own
// bar, pictured by main from the shell itself (capturePage) while the shell lays it out where it will show, UNDER the page
// (so nothing changes on screen): once at rest and once with every button in its real hover look (sidePeekHot). The view draws the rest
// picture, the hover picture under the button the pointer is on, and slides in and out with transform only. Main reads
// the pointer on the view (before-mouse-event) and tells the shell which button it is over, which was pressed and when
// the pointer left (kinan:side-peek-event); the shell runs the real button and shows its tip through the tip view.
// A strip of the view that is not the bar (beside the bar's rounded joint) hands the pointer and the wheel to the page.
// The shell asks over kinan:side-peek (main's handle() wrapper: KINAN shell windows only; channel-policy.js).
// Checked by scripts/side-peek-steady-runtime.js. Do not go back to raising the shell for the sidebar.
const KEYS=new Set(['home','split','canvas','bookmarks','history','downloads','customize','settings']);
const finite=(n,min,max)=>Number.isFinite(Number(n))&&Number(n)>=min&&Number(n)<=max;
// What the shell sends, reduced to plain checked values (shell CSS pixels); anything else is refused.
function cleanPeek(data){
 if(!data||typeof data!=='object')return null;
 const r=data.rect||{},bar=Number(data.barWidth),corner=Number(data.corner||0);
 if(!finite(r.x,-400,20000)||!finite(r.y,0,20000)||!finite(r.width,8,400)||!finite(r.height,8,8000))return null;
 if(!finite(bar,8,200)||bar>Number(r.width)+.5||!finite(corner,0,80))return null;
 const side=data.side==='right'?'right':'left';
 const buttons=(Array.isArray(data.buttons)?data.buttons:[]).slice(0,16)
  .filter(b=>b&&KEYS.has(String(b.key))&&finite(b.x,-1,400)&&finite(b.y,-1,8000)&&finite(b.width,1,200)&&finite(b.height,1,200))
  .map(b=>({key:String(b.key),x:Number(b.x),y:Number(b.y),width:Number(b.width),height:Number(b.height)}));
 return {side,barWidth:bar,corner,buttons,rect:{x:Math.round(Number(r.x)),y:Math.round(Number(r.y)),width:Math.ceil(Number(r.width)),height:Math.ceil(Number(r.height))}};
}
// Where a pointer at (x,y) in the view's own CSS pixels is: on a button, on the bar, on the joint's corner, or on the
// strip of page beside it.
function hitPeek(peek,x,y){
 if(!peek)return {area:'page'};
 const barStart=peek.side==='left'?0:peek.rect.width-peek.barWidth,barEnd=barStart+peek.barWidth;
 if(x>=barStart&&x<barEnd){
  const b=peek.buttons.find(b=>x>=b.x&&x<b.x+b.width&&y>=b.y&&y<b.y+b.height);
  return b?{area:'button',key:b.key}:{area:'bar'};
 }
 if(y<peek.corner)return {area:'corner'};
 return {area:'page'};
}
const frames='new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))';
function createSidePeekViews({WebContentsView,path,uiDir,liveContents=()=>null}){
 function ensure(p){
  if(p.sidePeekView&&!p.sidePeekView.webContents.isDestroyed()&&!p.sidePeekView.webContents.isCrashed?.())return p.sidePeekView;
  drop(p);
  const view=new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,javascript:true,spellcheck:false,
   backgroundThrottling:false,partition:'kinan-side-peek',devTools:false,webgl:false}});
  const wc=view.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  wc.on('render-process-gone',()=>{if(p.sidePeekView===view)drop(p)});
  wc.on('destroyed',()=>{if(p.sidePeekView===view)drop(p)});
  wc.on('before-mouse-event',(event,input)=>pointer(p,view,event,input));
  view.setVisible(false);view.setBackgroundColor('#00000000');view.kinanTransient=true; // never in the window's backing average
  p.sidePeekView=view;p.sidePeekSeq=0;
  p.sidePeekReady=new Promise(resolve=>{wc.once('did-finish-load',()=>resolve(true));wc.once('did-fail-load',()=>resolve(false))});
  void wc.loadFile(path.join(uiDir,'side-peek.html')).catch(()=>{});
  try{p.win.contentView.addChildView(view)}catch{}
  if(!p.sidePeekClosedHook){p.sidePeekClosedHook=true;p.win.once('closed',()=>{try{const v=p.sidePeekView;if(v&&!v.webContents.isDestroyed())v.webContents.close()}catch{}})}
  return view;
 }
 function drop(p){
  const view=p.sidePeekView;if(!view)return;
  p.sidePeekView=null;p.sidePeekReady=null;p.sidePeekSeq=(p.sidePeekSeq||0)+1;p.sidePeekOnScreen=false;p.sidePeek=null;
  try{if(!p.win.isDestroyed())p.win.contentView.removeChildView(view)}catch{}
  try{if(!view.webContents.isDestroyed())view.webContents.close()}catch{}
 }
 const tell=(p,message)=>{try{if(p.ui&&!p.ui.webContents.isDestroyed())p.ui.webContents.send('kinan:side-peek-event',message)}catch{}};
 const zoomOf=p=>{try{const z=p.ui.webContents.getZoomFactor();return Number.isFinite(z)&&z>0?z:1}catch{return 1}};
 // The pointer on the view: the bar's buttons are the shell's (hover, press, leave); the strip beside the joint is the page's.
 function pointer(p,view,event,input){
  const peek=p.sidePeek;if(!peek||!p.sidePeekOnScreen||p.sidePeekView!==view||!input)return;
  const zoom=zoomOf(p),x=Number(input.x)/zoom,y=Number(input.y)/zoom;
  if(input.type==='mouseLeave'){if(p.sidePeekHover!==null){p.sidePeekHover=null;tell(p,{type:'leave'})}return}
  if(!Number.isFinite(x)||!Number.isFinite(y))return;
  const hit=hitPeek(peek,x,y);
  if(hit.area==='page'){
   event.preventDefault();
   if(p.sidePeekHover!==null){p.sidePeekHover=null;tell(p,{type:'leave'})}
   const tab=p.tabs?.find(t=>t.id===p.activeId),wc=liveContents(tab);
   if(!wc||!tab.view||!['mouseDown','mouseUp','mouseMove','mouseWheel'].includes(input.type))return;
   const vb=view.getBounds(),pb=tab.view.getBounds(),out={...input,x:Math.round(Number(input.x)+vb.x-pb.x),y:Math.round(Number(input.y)+vb.y-pb.y)};
   if(out.x<0||out.y<0||out.x>=pb.width||out.y>=pb.height)return;
   try{wc.sendInputEvent(out)}catch{}
   return;
  }
  const key=hit.area==='button'?hit.key:'';
  if(p.sidePeekHover!==key){p.sidePeekHover=key;tell(p,{type:'hover',key});void view.webContents.executeJavaScript('typeof hot==="function"&&hot('+JSON.stringify(key)+')',true).catch(()=>{})}
  if(input.type==='mouseUp'&&input.button==='left'&&key)tell(p,{type:'press',key});
 }
 // The shell's bar pictured where it will show (the shell has laid it out there, under the page): rect in shell CSS px.
 async function picture(p,rect){
  const zoom=zoomOf(p),box={x:Math.round(rect.x*zoom),y:Math.round(rect.y*zoom),width:Math.max(1,Math.round(rect.width*zoom)),height:Math.max(1,Math.round(rect.height*zoom))};
  const image=await p.ui.webContents.capturePage(box);
  return image.isEmpty()?'':image.toDataURL();
 }
 // Off screen in the window's last corner, wholly transparent there until it slides in (ui/side-peek.js «parked»).
 function park(p,view,size){
  const [W,H]=p.win.getContentSize?.()||[1,1];p.sidePeekOnScreen=false;
  view.setBounds({x:Math.max(0,W-1),y:Math.max(0,H-1),width:Math.max(1,size?.width||1),height:Math.max(1,size?.height||1)});
  if(view.getVisible?.()===false)view.setVisible(true);
 }
 function onTop(p){
  const view=p.sidePeekView;if(!view||p.win.isDestroyed())return;
  const kids=p.win.contentView.children;
  // Only this small view moves; the shell and the pages keep their order. A tip on screen stays above it (main's onLayout).
  if(kids[kids.length-1]!==view){try{p.win.contentView.addChildView(view)}catch{}}
 }
 async function show(p,raw){
  if(!p?.win||p.win.isDestroyed()||!p.ui||!Array.isArray(p.tabs)||!p.win.contentView)return false;
  if(p.websiteFullscreen)return false;
  const data=cleanPeek(raw);
  if(!data){hide(p,false);return false}
  const view=ensure(p),seq=++p.sidePeekSeq,wc=view.webContents;
  if(!(await p.sidePeekReady)||wc.isDestroyed()||p.win.isDestroyed())return false;
  if(seq!==p.sidePeekSeq)return 'stale';
  const zoom=zoomOf(p),shell=p.ui.webContents;
  const box={x:Math.round(data.rect.x*zoom),y:Math.round(data.rect.y*zoom),width:Math.max(1,Math.round(data.rect.width*zoom)),height:Math.max(1,Math.round(data.rect.height*zoom))};
  park(p,view,box);
  try{if(wc.getZoomFactor()!==zoom)wc.setZoomFactor(zoom)}catch{}
  let rest='',hover='';
  try{
   rest=await picture(p,data.rect);
   await shell.executeJavaScript('typeof sidePeekHot==="function"&&sidePeekHot(true);'+frames,true);
   hover=await picture(p,data.rect);
  }catch{}finally{try{if(!shell.isDestroyed())await shell.executeJavaScript('typeof sidePeekHot==="function"&&sidePeekHot(false)',true)}catch{}}
  if(seq!==p.sidePeekSeq)return 'stale';
  if(!rest||wc.isDestroyed()||p.win.isDestroyed())return false;
  let drawn=false;
  try{drawn=await wc.executeJavaScript('typeof render==="function"&&render('+JSON.stringify({rest,hover,side:data.side,width:data.rect.width,height:data.rect.height,barWidth:data.barWidth,buttons:data.buttons})+')',true)}catch{}
  if(seq!==p.sidePeekSeq)return 'stale';
  if(!drawn||wc.isDestroyed()||p.win.isDestroyed())return false;
  try{await Promise.race([wc.executeJavaScript(frames,true),new Promise(resolve=>setTimeout(resolve,150))])}catch{}
  if(seq!==p.sidePeekSeq)return 'stale';
  p.sidePeek=data;p.sidePeekHover=undefined;
  onTop(p);view.setBounds(box);p.sidePeekOnScreen=true;
  try{await wc.executeJavaScript('typeof slide==="function"&&slide(true)',true)}catch{}
  return true;
 }
 // Folds the bar (slides out, then leaves the screen). animate false: at once.
 async function hide(p,animate=true){
  if(!p||!p.win)return false;
  const seq=++p.sidePeekSeq,view=p.sidePeekView;p.sidePeek=null;p.sidePeekHover=undefined;
  if(!view||view.webContents.isDestroyed()){p.sidePeekOnScreen=false;return true}
  if(animate&&p.sidePeekOnScreen){try{await view.webContents.executeJavaScript('typeof slide==="function"&&slide(false)',true)}catch{}}
  if(seq!==p.sidePeekSeq)return 'stale';
  p.sidePeekOnScreen=false;
  if(!view.webContents.isDestroyed()&&view.getVisible?.()!==false)view.setVisible(false);
  return true;
 }
 // After every layout: a shown bar stays above the page (a tip, placed after it, stays above the bar); website
 // fullscreen folds it at once.
 function onLayout(p){
  if(!p?.sidePeekView||!p.sidePeekOnScreen)return;
  if(p.websiteFullscreen){void hide(p,false);tell(p,{type:'leave'});return}
  if(p.sidePeekView.getVisible?.()!==false)onTop(p);
 }
 return {show,hide,onLayout,ensure};
}
module.exports={createSidePeekViews,cleanPeek,hitPeek};
