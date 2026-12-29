'use strict';
// Hark card: one floating card per window, opened from the Home button, the toolbar icon or
// Ctrl+Shift+H. It is two native views: a thin frame (drag bar, resize edges) and, inset inside
// it, the Hark page. Pure geometry helpers live here so they can be unit tested without Electron.
const HARK_URL='https://app.hark.com/';
const HARK_PARTITION='persist:hark';
const CARD={width:360,height:520,minWidth:300,minHeight:360,bar:36,edge:6,grip:14,left:28,bottom:70,bubble:48,shortWindow:640,tabstrip:44};
const finite=(value,fallback)=>Number.isFinite(value)?value:fallback;
function windowSize(win){return{width:Math.max(1,Math.floor(finite(win?.width,1))),height:Math.max(1,Math.floor(finite(win?.height,1)))}}
// Keep the card inside the window and within its size limits (small windows shrink it, never the reverse).
function clampCardRect(rect,win){
 const size=windowSize(win);
 const width=Math.round(Math.min(size.width,Math.max(Math.min(CARD.minWidth,size.width),finite(rect?.width,CARD.width))));
 // A window shorter than the old 640px minimum keeps the card under the tab strip, so the window controls
 // (minimize, maximize, close) are never covered; taller windows are unchanged.
 const top=size.height<CARD.shortWindow?Math.min(CARD.tabstrip,Math.floor(size.height/4)):0,room=size.height-top;
 const height=Math.round(Math.min(room,Math.max(Math.min(CARD.minHeight,room),finite(rect?.height,CARD.height))));
 const x=Math.round(Math.min(Math.max(finite(rect?.x,0),0),size.width-width));
 const y=Math.round(Math.min(Math.max(finite(rect?.y,0),top),size.height-height));
 return{x,y,width,height};
}
// First open of a run: bottom left, at its normal size.
function defaultCardRect(win){
 const size=windowSize(win);
 return clampCardRect({x:CARD.left,y:size.height-CARD.bottom-CARD.height,width:CARD.width,height:CARD.height},size);
}
// edge is one of l, r, b, bl, br. The opposite edges stay where they are.
function resizeCardRect(rect,edge,dx,dy,win){
 const size=windowSize(win);
 let{x,y,width,height}=rect;const right=x+width;
 if(edge.includes('r'))width+=dx;
 if(edge.includes('l'))width-=dx;
 if(edge.includes('b'))height+=dy;
 width=Math.max(Math.min(CARD.minWidth,size.width),Math.min(width,size.width));
 height=Math.max(Math.min(CARD.minHeight,size.height),Math.min(height,size.height));
 if(edge.includes('l'))x=right-width;
 return clampCardRect({x,y,width,height},size);
}
// Where the Hark page sits inside the frame: below the bar, between the edges, above the grip.
function harkViewRect(rect){
 return{x:rect.x+CARD.edge,y:rect.y+CARD.bar,width:Math.max(1,rect.width-2*CARD.edge),height:Math.max(1,rect.height-CARD.bar-CARD.grip)};
}
// Collapsed card: the same frame view shrinks to a round bubble. It starts at the card's bottom left corner,
// and expanding puts the card back with that corner where the bubble is.
function clampBubbleRect(rect,win){
 const size=windowSize(win),b=CARD.bubble;
 return{x:Math.round(Math.min(Math.max(finite(rect?.x,0),0),Math.max(0,size.width-b))),y:Math.round(Math.min(Math.max(finite(rect?.y,0),0),Math.max(0,size.height-b))),width:b,height:b};
}
function bubbleFromCard(rect,win){return clampBubbleRect({x:rect.x,y:rect.y+rect.height-CARD.bubble},win)}
function cardFromBubble(bubble,rect,win){return clampCardRect({x:bubble.x,y:bubble.y+CARD.bubble-rect.height,width:rect.width,height:rect.height},win)}
// Links opened from Hark: sign-in flows (Google, Apple, Microsoft, OAuth requests) and script-opened
// windows with window features stay small pop-ups; everything else opens as a normal browser tab.
const AUTH_HOSTS=/(^|\.)(accounts\.google\.com|accounts\.youtube\.com|appleid\.apple\.com|idmsa\.apple\.com|login\.microsoftonline\.com|login\.live\.com)$/i;
function isAuthUrl(value){
 try{
  const url=new URL(value);
  if(AUTH_HOSTS.test(url.hostname))return true;
  if(/\/(?:o\/oauth2?|oauth2?|authorize)(?:\/|$)/i.test(url.pathname))return true;
  return url.searchParams.has('client_id')&&url.searchParams.has('redirect_uri');
 }catch{return false}
}
function classifyLink(details){
 let url;try{url=new URL(details?.url)}catch{return 'deny'}
 if(url.protocol!=='https:'&&url.protocol!=='http:')return 'deny';
 if(isAuthUrl(url.href))return 'popup';
 return typeof details?.features==='string'&&details.features.trim()?'popup':'tab';
}
function isHarkShortcut(input){
 return !!input&&input.type==='keyDown'&&!input.isAutoRepeat&&input.control&&input.shift&&!input.alt&&!input.meta&&
  String(input.key).toLowerCase()==='h';
}
module.exports={HARK_URL,HARK_PARTITION,CARD,clampCardRect,defaultCardRect,resizeCardRect,harkViewRect,clampBubbleRect,bubbleFromCard,cardFromBubble,classifyLink,isHarkShortcut};
