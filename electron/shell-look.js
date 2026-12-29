'use strict';
// KINAN draws two small windows with no KINAN script of their own: the screen picker and the pinned capture. This
// gives them the shell's look as it is right now (theme colours, corners, font, icon weight, tips on or off) and the
// icons by name from the one list, ui/kinan-icons.js. Their icon button repeats the shell's .k-ib.
require('../ui/kinan-icons.js');
const icon=name=>globalThis.KinanIcons.svg(name,{size:18});

// Colours are read through a probe, so the page receives resolved values rather than the shell's variable chains.
const LOOK_SCRIPT=`(()=>{const body=document.body,style=getComputedStyle(body),probe=document.createElement('i');body.appendChild(probe);
const colour=name=>{probe.style.color='var('+name+')';return getComputedStyle(probe).color};
const value=name=>style.getPropertyValue(name).trim(),contrast=body.classList.contains('kx-high-contrast');
const look={surface:colour('--surface'),text:colour('--text'),muted:colour('--muted'),border:colour('--border'),accent:colour('--accent'),onAccent:colour('--on-accent'),
accentSoft:colour('--accent-soft'),accentText:colour('--accent-text'),contrast,reduced:body.classList.contains('kx-reduced-motion'),rk:value('--r-k'),stroke:contrast?'1.75':value('--ki-stroke'),toneStroke:contrast?'1.75':value('--ki-tone-stroke'),font:style.fontFamily,
bars:document.getElementById('browserChrome')?.getBoundingClientRect().bottom||0,dark:body.matches('.dark,.theme-midnight,.private-mode'),hints:!body.classList.contains('kx-no-hints'),dir:document.documentElement.dir};
probe.remove();return look})()`;

async function shellLook(webContents){
 // bars: where KINAN's tab and address bars end, in window pixels (the shell may be zoomed).
 try{const look=await webContents.executeJavaScript(LOOK_SCRIPT)||{};return{...look,bars:Math.ceil((Number(look.bars)||0)*(webContents.getZoomFactor?.()||1))}}catch{return{}}
}
// A window opened over KINAN stays inside it and under its bars, so it never hides the tabs or the address bar.
function underBars(owner,look,width,height,place='centre'){
 const area=owner?.getContentBounds?.();if(!area)return{width,height};
 const top=area.y+(look.bars||0),room=area.y+area.height-top;
 const w=Math.min(width,area.width-16),h=Math.min(height,room-16);
 if(w<160||h<120)return{width,height};
 const x=place==='corner'?(look.dir==='ltr'?area.x+area.width-w-16:area.x+16):area.x+(area.width-w)/2;
 const y=place==='corner'?area.y+area.height-h-16:top+(room-h)/2;
 return{x:Math.round(x),y:Math.round(y),width:Math.round(w),height:Math.round(h)};
}
// The motion system's sheet (tokens, reduced motion, focus as a tint, the shared tones), read once and put first in every
// sheet lookCss gives: these windows load no shell file.
let motionCss='';
const motion=()=>motionCss||(motionCss=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','ui','kinan-motion.css'),'utf8'));
// The body classes the motion sheet reads: KINAN's high contrast (keeps a focus outline) and reduced motion.
const lookBody=look=>[look.contrast?'kx-high-contrast':'',look.reduced?'kx-reduced-motion':''].filter(Boolean).join(' ');
// Every value goes into a style sheet: anything that could close a rule is replaced by the fallback.
const SAFE=/^[\w\s#(),.%\/"'-]{1,300}$/;
function lookCss(look={}){
 const pick=(value,fallback)=>SAFE.test(String(value||''))?String(value):fallback;
 const tone=look.dark?'.18':'.14';
 return motion()+':root{color-scheme:'+(look.dark?'dark':'light dark')+';--surface:'+pick(look.surface,'Canvas')+';--text:'+pick(look.text,'CanvasText')+';--muted:'+pick(look.muted,'GrayText')+
  ';--border:'+pick(look.border,'GrayText')+';--accent:'+pick(look.accent,'Highlight')+';--on-accent:'+pick(look.onAccent,'HighlightText')+
  ';--accent-soft:'+pick(look.accentSoft,'transparent')+';--accent-text:'+pick(look.accentText,pick(look.accent,'Highlight'))+';--r-k:'+pick(look.rk,'1')+';--ki-stroke:'+pick(look.stroke,'1.25')+';--ki-tone-stroke:'+pick(look.toneStroke,'1.25')+
  '}body{font-family:'+pick(look.font,'system-ui,sans-serif')+'}'+
  '.ki{width:18px;height:18px;stroke-width:var(--ki-stroke);--ki-tone:'+tone+'}.ki-tone-fill{fill:var(--accent);fill-opacity:var(--ki-tone)}.ki-tone-line{stroke:var(--accent);stroke-width:var(--ki-tone-stroke)}'+
  '.ib{box-sizing:border-box;position:relative;display:inline-grid;place-items:center;flex:none;width:34px;height:34px;min-width:0;margin:0;padding:0;border:1px solid transparent;border-radius:calc(9px * var(--r-k));background:transparent;color:var(--text);cursor:pointer}'+
  '.ib:hover{background:var(--km-hl);--ki-tone:.28}.ib:active{background:var(--km-press)}.ib:hover .ki{color:var(--accent);--ki-tone:.28}'+
  // on = the legal switch (surface, accent ink, soft lift); keyboard focus on a wrapped control = the shared tint
  '.ib:has(:checked){background:var(--km-on-bg);box-shadow:var(--km-on-shadow)}.ib:has(:checked) .ki{color:var(--km-on-ink);--ki-tone:.36}'+
  'body:not(.kx-high-contrast) .ib:has(:focus-visible){background-image:linear-gradient(var(--km-focus),var(--km-focus))}'+
  '.ib.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}.ib.primary .ki{color:var(--on-accent);--accent:var(--on-accent)}'+
  (look.hints===false?'':'[data-k-tip]:is(:hover,:focus-visible,:focus-within)::after{content:attr(data-k-tip);position:absolute;z-index:9;bottom:calc(100% + 6px);white-space:nowrap;padding:5px 9px;border:1px solid var(--border);border-radius:calc(9px * var(--r-k));background:var(--surface);color:var(--text);font-size:12px;line-height:1.5;pointer-events:none}'+
   '.tip-start::after{inset-inline-start:0}.tip-end::after{inset-inline-end:0}.tip-below[data-k-tip]::after{bottom:auto;top:calc(100% + 6px)}');
}
module.exports={shellLook,underBars,lookCss,lookBody,icon};
