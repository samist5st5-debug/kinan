'use strict';
// No preload, IPC bridge, commands or account access in this renderer. It
// mirrors only trusted shell popovers, with its own current CSS and icons.
const ALLOWED=new Set(['menu','downloadsPopover','tabContext','toolbarMoreMenu','bookmarkBarMenu','kxSubmenu']);
const HTML_TAGS=new Set(['div','section','span','button','p','h3','h4','small','kbd','output','strong','b','bdi','bdo','i','em','br','hr','img','label','input']);
const SVG_TAGS=new Set(['svg','path','circle','rect','line','polyline','polygon','g','use','ellipse','defs','clipPath']);
const attrsAllowed=/^(?:class|id|style|role|type|tabindex|title|dir|lang|hidden|disabled|checked|draggable|width|height|alt|src|value|name|viewBox|xmlns|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|opacity|d|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|points|transform|href|xlink:href|clip-path|aria-[a-z0-9-]+|data-[a-z0-9-]+)$/i;
function safeTree(tree,id){
 let count=0;
 function node(t,depth){
  if(!Array.isArray(t)||++count>4500||depth>20)return null;
  if(t.length===1&&typeof t[0]==='string')return document.createTextNode(t[0].slice(0,16384));
  const [tag,svg,attrs,children]=t;
  if(typeof tag!=='string'||!(svg?SVG_TAGS:HTML_TAGS).has(tag)||!attrs||!Array.isArray(children))return null;
  const e=svg?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
   if(!attrsAllowed.test(k)||typeof v!=='string'||v.length>128*1024)continue;const l=k.toLowerCase();
   if((l==='href'||l==='xlink:href')&&!v.startsWith('#')||l==='src'&&!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(v)||l==='style'&&/url\s*\(|(?:javascript|file|https?):/i.test(v))continue;
   try{e.setAttribute(k,v)}catch{}
  }
  for(const t of children){const child=node(t,depth+1);if(child)e.append(child)}
  return e;
 }
 const result=node(tree,0);if(!result||result.id!==id||!ALLOWED.has(id))return null;
 result.classList.add('kinan-menu-mirror');return result;
}
const identity=e=>e.nodeType===1?[e.tagName,e.id,e.getAttribute('data-dl-row'),e.getAttribute('data-id'),e.getAttribute('data-kx-menu'),e.getAttribute('data-recent-download')].join('|'):'';
function patch(old,next){
 if(old.nodeType!==next.nodeType||identity(old)!==identity(next)){old.replaceWith(next);return next}
 if(old.nodeType===3){if(old.data!==next.data)old.data=next.data;return old}
 if(old.nodeType!==1)return old;
 for(const a of [...old.attributes])if(!next.hasAttribute(a.name))old.removeAttribute(a.name);
 for(const a of [...next.attributes])if(old.getAttribute(a.name)!==a.value)old.setAttribute(a.name,a.value);
 let i=0;while(i<next.childNodes.length){const n=next.childNodes[i],o=old.childNodes[i];if(!o)old.append(n.cloneNode(true));else patch(o,n.cloneNode(true));i++}
 while(old.childNodes.length>next.childNodes.length)old.lastChild.remove();
 return old;
}
let lastTheme='';
window.renderMenuSurface=data=>{
 if(!data||!Array.isArray(data.panels))return false;
 const theme=JSON.stringify([data.lang,data.dir,data.classes,data.appearance,data.vars]);
 if(theme!==lastTheme){
  document.documentElement.lang=data.lang==='ar'?'ar':'en';document.documentElement.dir=data.dir==='rtl'?'rtl':'ltr';document.body.className=data.classes||'';
  for(const a of [...document.body.attributes])if(a.name.startsWith('data-'))document.body.removeAttribute(a.name);for(const [k,v] of Object.entries(data.appearance||{}))if(/^(data-look-[a-z-]+|data-font-weight|data-kx-side|data-vtabs-side|data-density)$/.test(k))document.body.setAttribute(k,v);
  document.body.removeAttribute('style');for(const [k,v] of Object.entries(data.vars||{}))if(/^--[a-z0-9-]{1,80}$/i.test(k)&&typeof v==='string'&&v.length<400&&!/url\s*\(|(?:javascript|file|https?):/i.test(v))document.body.style.setProperty(k,v);
  lastTheme=theme;
 }
 const wanted=new Set();
 for(const p of data.panels){
  const el=safeTree(p.tree,p.id);if(!el)return false;wanted.add(p.id);
  for(const [k,v] of Object.entries({left:p.x+'px',top:p.y+'px',width:p.width+'px',height:p.height+'px','max-height':'none','max-width':'none',right:'auto',bottom:'auto'}))el.style.setProperty(k,v,'important');
  const existing=document.getElementById(p.id),node=existing?patch(existing,el):(document.body.appendChild(el),el);
  if(Math.abs(node.scrollTop-p.scroll)>1)node.scrollTop=p.scroll;
  for(const el of node.querySelectorAll('[data-kinan-menu-scroll]')){const top=Number(el.getAttribute('data-kinan-menu-scroll'));if(Number.isFinite(top)&&Math.abs(el.scrollTop-top)>1)el.scrollTop=top;}
 }
 for(const el of document.body.querySelectorAll(':scope>.kinan-menu-mirror'))if(!wanted.has(el.id))el.remove();
 const focus=typeof data.focusKey==='string'&&/^\d{1,16}$/.test(data.focusKey)?document.querySelector('[data-kinan-menu-node="'+data.focusKey+'"]'):null;
 if(focus&&document.activeElement!==focus)focus.focus({preventScroll:true});
 return wanted.size>0;
};
window.menuSurfaceFocusKey=()=>document.activeElement?.getAttribute('data-kinan-menu-node')||'';
window.menuSurfaceHit=(x,y)=>{
 const node=document.elementFromPoint(x,y),panel=node?.closest?.('.kinan-menu-mirror');if(!panel)return null;
 const e=node.closest('button,input,textarea,select,[role=menuitem],[data-drag-download],[tabindex]')||panel;
 if(!panel.contains(e)||e.disabled||e.getAttribute('aria-disabled')==='true')return null;
 const key=e.getAttribute('data-kinan-menu-node');return key?{key,drag:!!e.closest('[data-drag-download]')&&!e.matches('button')}:null;
};
window.clearMenuSurface=()=>{for(const el of document.body.querySelectorAll(':scope>.kinan-menu-mirror'))el.remove();return true};
addEventListener('click',e=>e.preventDefault(),true);
