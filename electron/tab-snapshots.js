'use strict';
// Tab hover pictures (review item 3, like Chrome's hover card). Chromium paints nothing for a page view that is out of
// the window, and capturePage() on such a view never answers, so a background tab cannot be pictured when it is
// hovered. The page is pictured while it is still on screen instead: when the user leaves the tab (showTab keeps the
// old view in the window, under the new page, until the picture is taken) and, for the tab in front, when the pointer
// enters the tab strip (the moment before a click on another tab or on Home). Pictures are small JPEG data URLs kept in
// memory only, per window, at most MAX of them (the oldest goes first), and are dropped when the tab or the window
// closes or previews are turned off. Nothing is ever written to disk, in a private window or any other.
const {liveContents}=require('./page-state.js');
const {beginCapture}=require('./capture/capture-backpressure.js');
// The same picture fills the spatial canvas cards, which are far larger than the hover card (more so zoomed in or on a
// scaled Windows display): at 320 px they were stretched and blurred. 24 pictures this size stay a few MB.
const MAX=24,WIDTH=960,QUALITY=85,TIMEOUT_MS=1500;
const MAX_BYTES=6*1024*1024;
// Each window owns the outstanding captures. Clearing the window also invalidates work in flight.
const captures=new WeakMap();
function forget(p,tab){captures.get(p)?.delete(tab);p.tabSnapshots?.delete(tab)}
function clear(p){captures.delete(p);p.tabSnapshots?.clear();p.tabSnapshotsOn=false}
function get(p,tab){return p.tabs.includes(tab)?p.tabSnapshots?.get(tab)||null:null}
// A view under another page can be pictured blank on Windows (the native window is occluded, so Chromium may hand
// back an empty or one-colour frame). A one-colour picture taken that way never replaces a real one.
function uniform(image){
 const {width,height}=image.getSize(),data=image.toBitmap();if(!width||!height||data.length<4)return true;
 const step=Math.max(4,Math.floor(data.length/4/4096)*4);
 for(let i=step;i<data.length-3;i+=step)if(Math.abs(data[i]-data[0])>6||Math.abs(data[i+1]-data[1])>6||Math.abs(data[i+2]-data[2])>6)return false;
 return true;
}
async function take(p,tab,{covered=false}={}){
 const wc=liveContents(tab);if(!p.tabSnapshotsOn||!wc)return null;
 const capture=beginCapture(wc,TIMEOUT_MS);if(!capture)return null;
 let pending=captures.get(p);
 if(!pending){pending=new WeakMap();captures.set(p,pending)}
 const ticket={};
 pending.set(tab,ticket);
 try{
  const image=await capture;
  if(!image||image.isEmpty()||!p.tabSnapshotsOn||!p.tabs.includes(tab))return null;
  if(captures.get(p)!==pending||pending.get(tab)!==ticket||liveContents(tab)!==wc)return null;
  const small=image.resize({width:WIDTH,quality:'good'}),map=p.tabSnapshots||(p.tabSnapshots=new Map());
  if(covered&&map.has(tab)&&uniform(small))return map.get(tab);
  const url='data:image/jpeg;base64,'+small.toJPEG(QUALITY).toString('base64');
  map.delete(tab);map.set(tab,url);
  let bytes=0;
  for(const picture of map.values())bytes+=picture.length;
  while(map.size>MAX||bytes>MAX_BYTES){
   const oldest=map.keys().next().value;
   bytes-=map.get(oldest).length;map.delete(oldest);
  }
  return url;
 }catch{return null}
}
module.exports={take,get,forget,clear,uniform,MAX,WIDTH};
