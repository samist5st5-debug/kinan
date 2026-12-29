'use strict';
// Snap layouts (the Windows 11 flyout over the maximize button, drawn by KINAN because its window controls are its
// own HTML): which layouts a display offers, and the exact bounds of each zone. Pure: no Electron, no state, so
// scripts/snap-layouts-qa.js checks every case directly.
//
// Zones are physical: 'left' is the left of the screen in Arabic and in English alike. Arabic only changes which
// mirrored layout is offered first (the large part on the reading side) and the order the zones are read in.
// A zone is a rectangle in fractions of the work area (l,t,r,b). Bounds are cut at whole DIP edges computed once per
// fraction, so neighbouring zones share their edge exactly: no gap, no overlap, and the last zone takes the remainder.
// The browser window's minimum size, shared with window-controller.js (BrowserWindow minWidth/minHeight). Small
// enough that a 1920x1040 work area offers the whole Windows 11 set (a 640px third, a 960x520 quarter) and a
// 1366x728 one keeps halves and 2/3 + 1/3; the snap code itself always reads the live win.getMinimumSize().
const WINDOW_MIN=Object.freeze({width:560,height:400});
const T1=1/3,T2=2/3;
const z=(id,name,l,t,r,b)=>Object.freeze({id,name,l,t,r,b});
const LAYOUTS=Object.freeze({
 halves:Object.freeze({name:'snapLayoutHalves',zones:[z('left','snapZoneLeftHalf',0,0,.5,1),z('right','snapZoneRightHalf',.5,0,1,1)]}),
 'two-thirds-left':Object.freeze({name:'snapLayoutTwoThirds',zones:[z('left','snapZoneLeftTwoThirds',0,0,T2,1),z('right','snapZoneRightThird',T2,0,1,1)]}),
 'two-thirds-right':Object.freeze({name:'snapLayoutTwoThirds',zones:[z('left','snapZoneLeftThird',0,0,T1,1),z('right','snapZoneRightTwoThirds',T1,0,1,1)]}),
 thirds:Object.freeze({name:'snapLayoutThirds',zones:[z('left','snapZoneLeftThird',0,0,T1,1),z('center','snapZoneCenterThird',T1,0,T2,1),z('right','snapZoneRightThird',T2,0,1,1)]}),
 'half-quarters-left':Object.freeze({name:'snapLayoutHalfQuarters',zones:[z('left','snapZoneLeftHalf',0,0,.5,1),z('top-right','snapZoneTopRight',.5,0,1,.5),z('bottom-right','snapZoneBottomRight',.5,.5,1,1)]}),
 'half-quarters-right':Object.freeze({name:'snapLayoutHalfQuarters',zones:[z('top-left','snapZoneTopLeft',0,0,.5,.5),z('bottom-left','snapZoneBottomLeft',0,.5,.5,1),z('right','snapZoneRightHalf',.5,0,1,1)]}),
 grid:Object.freeze({name:'snapLayoutGrid',zones:[z('top-left','snapZoneTopLeft',0,0,.5,.5),z('top-right','snapZoneTopRight',.5,0,1,.5),z('bottom-left','snapZoneBottomLeft',0,.5,.5,1),z('bottom-right','snapZoneBottomRight',.5,.5,1,1)]}),
 'center-wide':Object.freeze({name:'snapLayoutCenterWide',zones:[z('left','snapZoneLeftQuarter',0,0,.25,1),z('center','snapZoneCenterHalf',.25,0,.75,1),z('right','snapZoneRightQuarter',.75,0,1,1)]}),
 'halves-stacked':Object.freeze({name:'snapLayoutHalvesStacked',zones:[z('top','snapZoneTopHalf',0,0,1,.5),z('bottom','snapZoneBottomHalf',0,.5,1,1)]}),
 'two-thirds-top':Object.freeze({name:'snapLayoutTwoThirdsStacked',zones:[z('top','snapZoneTopTwoThirds',0,0,1,T2),z('bottom','snapZoneBottomThird',0,T2,1,1)]}),
 'thirds-stacked':Object.freeze({name:'snapLayoutThirdsStacked',zones:[z('top','snapZoneTopThird',0,0,1,T1),z('middle','snapZoneMiddleThird',0,T1,1,T2),z('bottom','snapZoneBottomThird',0,T2,1,1)]})
});
// Work-area aspect classes, as Windows 11 picks its set: portrait (taller than wide) gets stacked layouts and fewer
// of them, a wide screen (16:9 and wider, the usual laptop and desktop) shows 2/3 + 1/3 both ways, and an ultrawide
// (2:1 and wider, 21:9) adds 25/50/25.
const WIDE=1.6,ULTRAWIDE=2;
function classify(area){
 const aspect=area.width/area.height;
 return aspect<1?'portrait':aspect>=ULTRAWIDE?'ultrawide':aspect>=WIDE?'wide':'standard';
}
// The layouts of a class in the flyout's order. Arabic offers the large part on the right first; a standard screen
// has room for one 2/3 + 1/3 and one half + quarters, so it shows the one that starts on the reading side.
function catalogue(kind,rtl){
 const start=rtl?'right':'left',end=rtl?'left':'right';
 if(kind==='portrait')return['halves-stacked','two-thirds-top','thirds-stacked'];
 const both=kind==='wide'||kind==='ultrawide';
 return['halves','two-thirds-'+start,...(both?['two-thirds-'+end]:[]),'thirds','half-quarters-'+start,'grid',...(kind==='ultrawide'?['center-wide']:[])];
}
const validArea=a=>!!a&&[a.x,a.y,a.width,a.height].every(Number.isFinite)&&a.width>=1&&a.height>=1;
function intArea(a){return{x:Math.round(a.x),y:Math.round(a.y),width:Math.round(a.width),height:Math.round(a.height)}}
function edge(start,size,f){return f>=1?start+size:start+Math.round(size*f)}
function zoneBounds(area,zone){
 const a=intArea(area);
 const x=edge(a.x,a.width,zone.l),y=edge(a.y,a.height,zone.t);
 return{x,y,width:edge(a.x,a.width,zone.r)-x,height:edge(a.y,a.height,zone.b)-y};
}
// Reading order: top row first, then from the reading side (right first in Arabic).
function readingOrder(zones,rtl){
 return zones.slice().sort((a,b)=>a.t-b.t||(rtl?b.r-a.r:a.l-b.l));
}
function minimum(min){
 const w=Number(min?.width??min?.[0]),h=Number(min?.height??min?.[1]);
 return{width:Number.isFinite(w)&&w>0?Math.ceil(w):0,height:Number.isFinite(h)&&h>0?Math.ceil(h):0};
}
// Every layout the display offers, each zone with its bounds and whether it is too small for the window's minimum
// size. A layout none of whose zones can hold the window is left out; a layout with some is shown with the others
// disabled (the window is never made smaller than its minimum, as Windows does).
function layoutsFor(area,{rtl=false,minSize=null}={}){
 if(!validArea(area))return[];
 const min=minimum(minSize);
 const out=[];
 for(const id of catalogue(classify(area),!!rtl)){
  const def=LAYOUTS[id];
  const zones=readingOrder(def.zones,!!rtl).map(zone=>{
   const bounds=zoneBounds(area,zone);
   return{id:zone.id,name:zone.name,frame:{l:zone.l,t:zone.t,r:zone.r,b:zone.b},bounds,disabled:bounds.width<min.width||bounds.height<min.height};
  });
  if(zones.some(zone=>!zone.disabled))out.push({id,name:def.name,zones});
 }
 return out;
}
// The bounds of one zone, or null when the display does not offer that layout or the zone cannot hold the window.
// Both mirrored variants count as offered, so a request does not depend on the language the flyout was drawn in.
function resolve(area,layout,zone,{minSize=null}={}){
 if(!validArea(area)||!Object.hasOwn(LAYOUTS,layout))return null;
 const kind=classify(area);
 if(!catalogue(kind,false).includes(layout)&&!catalogue(kind,true).includes(layout))return null;
 const def=LAYOUTS[layout].zones.find(item=>item.id===zone);
 if(!def)return null;
 const bounds=zoneBounds(area,def),min=minimum(minSize);
 return bounds.width<min.width||bounds.height<min.height?null:bounds;
}
// The renderer's request, checked field by field: plain short names only.
const NAME=/^[a-z][a-z-]{0,31}$/;
function parseRequest(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const {layout,zone}=raw;
 if(typeof layout!=='string'||typeof zone!=='string'||!NAME.test(layout)||!NAME.test(zone))return null;
 if(!Object.hasOwn(LAYOUTS,layout)||!LAYOUTS[layout].zones.some(item=>item.id===zone))return null;
 return{layout,zone};
}
// Whether a window still sits where it was snapped (a hand move or resize clears the snapped state). Windows can
// round a DIP rectangle by a pixel at fractional scaling, so a pixel either way still counts as in place.
function sameBounds(a,b,slack=2){
 return !!a&&!!b&&['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<=slack);
}
// 0.9.84: the zones Windows' own snap can reach from the keyboard (Win+Left/Right a half, then Win+Up/Down a quarter).
// Those are handed to Windows (windows/snap-assist.cs), so the window is really snapped and Snap Assist offers the
// other apps for the rest of the screen. Thirds, 2/3 + 1/3, 25/50/25 and the stacked layouts have no key in Windows,
// so KINAN keeps placing those itself.
const NATIVE_STEPS=Object.freeze({
 halves:{left:['left'],right:['right']},
 grid:{'top-left':['left','up'],'top-right':['right','up'],'bottom-left':['left','down'],'bottom-right':['right','down']},
 'half-quarters-left':{left:['left'],'top-right':['right','up'],'bottom-right':['right','down']},
 'half-quarters-right':{right:['right'],'top-left':['left','up'],'bottom-left':['left','down']}
});
function nativeSteps(layout,zone){
 const steps=Object.hasOwn(NATIVE_STEPS,layout)&&Object.hasOwn(NATIVE_STEPS[layout],zone)?NATIVE_STEPS[layout][zone]:null;
 return steps?[...steps]:null;
}
module.exports={WINDOW_MIN,LAYOUTS,classify,catalogue,layoutsFor,resolve,parseRequest,sameBounds,nativeSteps};
