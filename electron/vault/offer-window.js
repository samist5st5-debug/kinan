'use strict';
const path=require('node:path');
const THEME=require('../../ui/theme-preferences.js');
// The motion system (ui/kinan-motion.css tokens, ui/kinan-motion.js highlight) read once: the offer document is an isolated
// data page with no file access, so its sheet is inlined and its highlight script is run in it by the browser.
const shared=new Map();
const motionFile=name=>{if(!shared.has(name))shared.set(name,require('node:fs').readFileSync(path.join(__dirname,'../../ui',name),'utf8'));return shared.get(name)};
// Share the original motion tokens and highlight rules inside the isolated
// field-history shadow root. No separate radius, colour or spring.
let historyMotion;
function historyMotionCSS(){
 if(historyMotion)return historyMotion;
 const css=motionFile('kinan-motion.css');
 const tokens=css.match(/^body\{([^}]+)\}/m)[1];
 const highlight=css.slice(css.indexOf('/* ---------- 4 Shared highlight'),css.indexOf('/* ---------- 5 Expanding'));
 const rules=highlight.slice(highlight.indexOf(':where(.km-hl-host)'),highlight.indexOf('/* (the body:not()'));
 return historyMotion=':host{'+tokens+'}'+rules;
}
const clamp=(n,low,high)=>Math.min(high,Math.max(low,n));
const MARGIN=8,GUTTER=2,POINTER=6,FRAME=POINTER+2*GUTTER+10; // leave transparent space around the rounded panel and tip
const rectOK=r=>r&&[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0;
// Renderer geometry is placement-only. Cross-origin frames keep the browser-owned fallback;
// browser-owned WebContentsView bounds and the parent window constrain the entire offer.
function offerBounds(area,{view,field,zoom=1,rtl=false,count=1,login=false,generate=false}={}){
 const row=login||generate?55.4:38,footer=login?37.15:0;
 const minimum=Math.ceil(FRAME+row);
 if(!rectOK(area)||area.width<104||area.height<minimum+2*MARGIN)return null;
 const wanted=Math.ceil(FRAME+footer+row*Math.min(Math.max(1,count),5));
 if(rectOK(view)&&rectOK(field)&&Number.isFinite(zoom)&&zoom>=.25&&zoom<=5){
  const left=Math.max(area.x,area.x+view.x)+MARGIN,top=Math.max(area.y,area.y+view.y)+MARGIN;
  const right=Math.min(area.x+area.width,area.x+view.x+view.width)-MARGIN;
  const bottom=Math.min(area.y+area.height,area.y+view.y+view.height)-MARGIN;
  const fx=area.x+view.x+field.x*zoom,fy=area.y+view.y+field.y*zoom;
  const fw=field.width*zoom,fh=field.height*zoom;
  if(right-left>=88&&fx>=left-MARGIN&&fx+fw<=right+MARGIN&&fy>=top-MARGIN&&fy+fh<=bottom+MARGIN){
   const below=bottom-Math.ceil(fy+fh),above=Math.floor(fy)-top,useBelow=below>=minimum||below>=above;
   const available=useBelow?below:above;
   if(available>=minimum){
    const width=Math.floor(Math.min(296,Math.max(88,fw),right-left)),height=Math.floor(Math.min(wanted,available));
    const x=Math.round(clamp(rtl?fx+fw-width:fx,left,right-width));
    const y=useBelow?Math.ceil(fy+fh):Math.floor(fy-height);
    return {x:x-GUTTER,y,width:width+2*GUTTER,height};
   }
  }
 }
 // Embedded or out-of-view fields retain the safe browser-owned placement without trusting frame offsets.
 const width=Math.min(296,area.width-2*MARGIN),height=Math.min(wanted,area.height-2*MARGIN);
 return {x:area.x+area.width-width-MARGIN,y:area.y+Math.max(MARGIN,Math.min(72,area.height-height-MARGIN)),width,height};
}
function palette(prefs,systemDark){
 const {look}=THEME.saved(prefs),{dark}=THEME.savedMode(prefs,systemDark);
 const hex=(value,otherwise)=>/^#[0-9a-f]{6}$/i.test(value)?value:otherwise;
 const font={plex:'IBM Plex Sans Arabic',system:'Segoe UI Variable',rubik:'Rubik',almarai:'Almarai',cairo:'Cairo',tahoma:'Tahoma',local:look.fontLocal}[look.font];
 return {dark,font,radius:({sharp:5,round:23}[look.radius]||14),rk:({sharp:.5,round:1.35}[look.radius]||1),reduced:prefs?.dashboardLayout?.reducedMotion===true,surface:dark?'#202b37':'#ffffff',
  accent:look.accent==='firstLight'?(dark?'#97e4cf':'#17695e'):hex(THEME.uiColors(look).accent,dark?'#97e4cf':'#17695e'),high:THEME.highContrast(prefs)};
}
function offerStyle(theme){
 const ink=theme.dark?'#ecf3fa':'#182536';
 return '--offer-surface:'+theme.surface+';--offer-accent:'+theme.accent+';--offer-ink:'+ink+';'+
  '--offer-font:'+JSON.stringify(theme.font||'Segoe UI')+',"Segoe UI",Tahoma,sans-serif;--offer-radius:'+theme.radius+'px;'+
  '--offer-line:'+(theme.dark?'#435367':'#d8e0e8')+';--offer-muted:'+(theme.dark?'#b2c0d1':'#526275')+';'+
  // the motion system's names for the same colours and the corner setting (--km-hl, --zen-r-in follow them)
  '--text:var(--offer-ink);--surface:var(--offer-surface);--accent:var(--offer-accent);--r-k:'+(theme.rk||1)+';'+
  // The in-page field-history shadow root does not load the motion stylesheet, so give both lists its same hover token.
  '--hover-bg:color-mix(in oklch,var(--offer-ink) 7%,transparent)';
}
// The isolated data document cannot inherit the shell's @font-face rules.
const faceCache=new Map();
function bundledFace(font){
 if(faceCache.has(font))return faceCache.get(font);
 const family={Cairo:'cairo',Rubik:'rubik',Almarai:'almarai'}[font];
 const files=font==='IBM Plex Sans Arabic'?['ibm-plex-sans-arabic/IBMPlexSansArabic-Regular']:
  family?['arabic','latin'].map(script=>family+'/'+family+'-'+script+(family==='almarai'?'-400-normal':'-wght-normal')):[];
 if(!files.length)return '';
 const css=files.map(file=>{
  const data=require('node:fs').readFileSync(path.join(__dirname,'../../assets/fonts',file+'.woff2'),'base64');
  return '@font-face{font-family:"'+font+'";src:url(data:font/woff2;base64,'+data+') format("woff2")}';
 }).join('');
 faceCache.set(font,css);return css;
}
function markup(theme,rtl,above){
 return '<!doctype html><html dir="'+(rtl?'rtl':'ltr')+'" data-dark="'+theme.dark+'" data-contrast="'+theme.high+'">'+
 '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; font-src data:; style-src \'unsafe-inline\'">'+
 '<style>'+bundledFace(theme.font)+motionFile('kinan-motion.css')+':root{'+offerStyle(theme)+'}'+
 ':root[data-dark=true]{color-scheme:dark}'+
 '*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}'+
 'html{background:transparent;padding:'+GUTTER+'px;padding-'+(above?'bottom':'top')+':' + (POINTER+GUTTER) + 'px}html::before{content:"";position:fixed;inset-inline-start:21px;'+(above?'bottom:4px;transform:rotate(225deg)':'top:4px;transform:rotate(45deg)')+';width:9px;height:9px;background:var(--offer-surface);border:solid var(--offer-line);border-width:1px 0 0 1px;pointer-events:none;z-index:2}'+
 'body{padding:4px;overflow-y:auto;overscroll-behavior:contain;background:var(--offer-surface);color:var(--offer-ink);border:1px solid var(--offer-line);border-radius:var(--offer-radius);font:16px/1.55 var(--offer-font);scrollbar-width:thin}'+
 'footer{margin:3px 6px 0;padding:5px 5px 0;border-top:1px solid var(--offer-line);line-height:0}footer .manage{padding:4px 3px;color:var(--offer-accent);font-size:13px;line-height:1.55}footer .manage:hover{text-decoration:underline}'+
 'button{border:0;background:none;color:inherit;text-align:'+(rtl?'right':'left')+';font:inherit;cursor:pointer}button[aria-selected]{width:100%;min-height:38px;display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:var(--zen-r-in)}'+
 // hover and the keyboard row: the shared gliding highlight (data-km-hl on the body); the card unfolds from the field as it shows
 'button svg{flex:none;width:19px;height:19px;margin-inline:1px;color:var(--offer-accent)}'+
 '.copy{min-width:0}.copy span,.copy small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.copy small{color:var(--offer-muted);font-size:12px}'+
 'html[data-contrast=true]{--offer-surface:Canvas;--offer-ink:CanvasText;--offer-muted:CanvasText;--offer-accent:CanvasText;--offer-line:CanvasText}'+
 'html[data-contrast=true] button:is(:hover,[aria-selected=true]){color:HighlightText;background:Highlight}'+
 '@media(forced-colors:active){body,button{color:CanvasText;background:Canvas;border-color:CanvasText}button:is(:hover,[aria-selected=true]){color:HighlightText;background:Highlight}}'+
 '</style><body role="listbox" data-km-hl="button[aria-selected]" data-km-hl-list class="'+(theme.reduced?'kx-reduced-motion':'')+'">';
}
// A non-activating owned window keeps the original document focused on Windows.
function showOffer({parent,origin,rows,choose,cancel,manage,view,field,zoom,language,prefs,login,generate}){
 const {BrowserWindow,nativeTheme}=require('electron'),rtl=language==='ar';
 const bounds=parent.getContentBounds();
 const placement=offerBounds(bounds,{view,field,zoom,rtl,count:rows.length,login,generate});
 if(!placement){cancel();return}
 const above=rectOK(view)&&rectOK(field)&&placement.y+placement.height<=bounds.y+view.y+field.y*(zoom??1);
 const popup=new BrowserWindow({parent,transparent:true,roundedCorners:false,hasShadow:true,show:false,frame:false,focusable:false,resizable:false,skipTaskbar:true,...placement,
  webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'kinan-offer',
   preload:path.join(__dirname,'offer-preload.js')}});
 const wc=popup.webContents;
 wc.setWindowOpenHandler(()=>({action:'deny'}));
 wc.on('will-navigate',event=>event.preventDefault());
 wc.ipc.on('offer-choice',(event,index)=>{
  if(event.senderFrame===wc.mainFrame&&popup.isVisible()&&Number.isInteger(index))choose(index);
 });
 if(login)wc.ipc.on('offer-manage',event=>{
  if(event.senderFrame===wc.mainFrame&&popup.isVisible())manage?.();
 });
 popup.once('closed',cancel);
 wc.once('render-process-gone',cancel);
 popup.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(markup(palette(prefs,nativeTheme.shouldUseDarkColors),rtl,above))).then(()=>{
  if(popup.isDestroyed()||parent.isDestroyed())return;
  popup.setBounds(placement);
  const actual=popup.getBounds(),area=parent.getContentBounds();
  if(actual.x<area.x||actual.y<area.y||actual.x+actual.width>area.x+area.width||
   actual.y+actual.height>area.y+area.height)return cancel();
  wc.send('offer-list',{origin,rows,login,generate});
  return wc.executeJavaScript(motionFile('motion-curve.js')+'\n'+motionFile('kinan-motion.js')+';document.body.classList.add('+(above?'"km-unfold","km-unfold-up"':'"km-unfold"')+')').then(()=>{if(!popup.isDestroyed())popup.showInactive()});
 }).catch(cancel);
 const close=()=>{if(!popup.isDestroyed()){popup.removeListener('closed',cancel);popup.destroy()}};
 close.highlight=index=>{
  if(popup.isDestroyed()||!popup.isVisible())return false;
  wc.send('offer-highlight',index);
  return true;
 };
 return close;
}
module.exports={showOffer,offerBounds,palette,offerStyle,historyMotionCSS};
