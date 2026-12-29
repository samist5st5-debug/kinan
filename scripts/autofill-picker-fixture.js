'use strict';
const {session}=require('electron');
const origin='https://autofill.invalid';
async function fixture(html,ses=session.defaultSession){
 await ses.protocol.handle('https',request=>{
  const url=new URL(request.url);
  if(url.origin!==origin)return Response.error();
  return new Response(html(url.pathname),{headers:{'Content-Type':'text/html; charset=utf-8'}});
 });
 return origin;
}
function picker(win){
 const child=()=>win.getChildWindows().find(w=>w.isVisible()&&w.webContents.session===session.fromPartition('kinan-offer'));
 async function visible(){
  const popup=child();
  if(!popup)return false;
  try{return await popup.webContents.executeJavaScript('!!document.querySelector("button")')}
  catch(error){if(!popup.isDestroyed())throw error;return false}
 }
 const selected=async()=>!!(await child()?.webContents.executeJavaScript('!!document.querySelector("button[aria-selected=true]")'));
 async function click(){
  const wc=child().webContents;
  const point=await wc.executeJavaScript('(()=>{const r=document.querySelector("button").getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');
  for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...point,button:'left',clickCount:1});
 }
 return {visible,click,selected,child};
}
module.exports={fixture,picker};
