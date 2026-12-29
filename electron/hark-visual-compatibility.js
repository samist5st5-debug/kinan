'use strict';
// Known Windows compositor interaction on Hark only. Keep KINAN's accepted
// neutral HWND backing and reusable hint view; the tab's view may use the
// page's own opaque colour. No persistent preferences or cross-window cache.
const WHITE='#ffffff',WORLD=1031;
function harkHost(value){
 try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&['hark.com','app.hark.com'].includes(u.hostname)?u.hostname:''}catch{return ''}
}
function opaqueHex(value){return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():''}
// Run in an isolated world. The location guard binds the operation to the
// actual current document, even if another navigation began before execution.
// Read colour properties only, no content, text, requests or user data.
const PROBE='(()=>{'+
 'if(!["http:","https:"].includes(location.protocol)||!["hark.com","app.hark.com"].includes(location.hostname))return null;'+
 'const h=document.documentElement,b=document.body;if(!h)return null;'+
 'const canvas=document.createElement("canvas");canvas.width=canvas.height=1;const ctx=canvas.getContext("2d",{willReadFrequently:true});'+
 'const opaque=c=>{try{if(!ctx||typeof c!=="string"||!CSS.supports("color",c))return "";ctx.clearRect(0,0,1,1);ctx.fillStyle=c;ctx.fillRect(0,0,1,1);const q=ctx.getImageData(0,0,1,1).data;return q[3]===255?"#"+[q[0],q[1],q[2]].map(n=>n.toString(16).padStart(2,"0")).join(""):""}catch{return ""}};'+
 'const meta=[...document.querySelectorAll("meta[name=theme-color]")].find(m=>{try{return !m.media||matchMedia(m.media).matches}catch{return false}});'+
 'const root=getComputedStyle(h),body=b?getComputedStyle(b):null;'+
 'const colour=opaque(root.backgroundColor)||opaque(body?.backgroundColor)||opaque(meta?.content)||"";'+
 'return {origin:location.origin,colour}})()';
function originOf(url){try{return new URL(url).origin}catch{return ''}}
const attached=new WeakSet();
function attachHarkVisual(view,cache=new Map()){
 const wc=view?.webContents;if(!wc||attached.has(view)||wc.isDestroyed?.())return;
 attached.add(view);
 let generation=0,current=WHITE,host='',timer=null;
 function paint(c){
  if(!c||c===current||wc.isDestroyed?.())return;
  try{view.setBackgroundColor(c);current=c}catch{}
 }
 function prepare(url){
  generation++;clearTimeout(timer);
  const next=harkHost(url);
  if(!next){if(host)paint(WHITE);host='';return}
  host=next;
  // Reuse a demonstrated colour for the same Hark host in this window,
  // including a new tab or reload, before its document paints. A fresh
  // unknown document retains the normal white backing until the probe.
  const origin=originOf(url);paint(opaqueHex(cache.get(origin))||WHITE);
 }
 let serial=0;
 async function probe(){
  if(wc.isDestroyed?.())return;
  const url=wc.getURL(),next=harkHost(url);
  if(next!==host)prepare(url);
  if(!next)return;
  const mine=generation,order=++serial,origin=originOf(url);
  let result;
  try{result=await wc.executeJavaScriptInIsolatedWorld(WORLD,[{code:PROBE}])}catch{return}
  if(wc.isDestroyed?.()||mine!==generation||order!==serial||originOf(wc.getURL())!==origin||
     !harkHost(wc.getURL())||result?.origin!==origin)return;
  const c=opaqueHex(result.colour);
  if(c){if(!cache.has(origin)&&cache.size>=8)cache.delete(cache.keys().next().value);cache.set(origin,c);paint(c)}
 }
 function navigation(_event,url,sameDocument,isMainFrame){
  // Electron 45 exposes the legacy arguments and the newer details object.
  const d=typeof url==='object'&&url?url:typeof url!=='string'&&_event&&typeof _event.url==='string'?_event:null;
  if(d){url=d.url;sameDocument=d.isSameDocument;isMainFrame=d.isMainFrame}
  if(typeof url!=='string'||isMainFrame!==true||sameDocument)return;
  prepare(url);
 }
 wc.on('did-start-navigation',navigation);
 wc.on('will-redirect',navigation);
 wc.on('dom-ready',()=>{void probe()});
 wc.on('did-finish-load',()=>{if(!harkHost(wc.getURL()))return;void probe();const mine=generation;clearTimeout(timer);timer=setTimeout(()=>{if(mine===generation)void probe()},1200);timer.unref?.()});
 wc.on('did-navigate-in-page',(_e,_url,isMainFrame)=>{if(isMainFrame!==false)void probe()});
 wc.once('destroyed',()=>{generation++;clearTimeout(timer)});
 // A live Quick Peek adopted as a regular tab already has a document.
 if(harkHost(wc.getURL())){prepare(wc.getURL());void probe()}
}
module.exports={harkHost,opaqueHex,PROBE,attachHarkVisual};