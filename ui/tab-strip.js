(function(root){
'use strict';
// Tabs shrink the way Chrome's do: every tab stays in the strip and they share its width evenly, from the full
// width down to a favicon-only minimum. Only when even the minimum no longer fits does the strip scroll, and the
// tab search lists every tab. gapPx: the real space between tabs for the chosen tab style (pill tabs leave more);
// computing with a smaller gap than the stylesheet made the tabs wider than the strip and clipped the last close button.
// A tab marked folded (the hidden members of a collapsed group) is kept in order but takes no room.
const PIN=44,MIN=36,MAX=230,NARROW=100,TINY=72,GROUP=44,PIN_FRAME=8;
// Islands (the horizontal strip's shape): every background tab is an icon circle of ISLAND px and the current tab
// expands to ISLAND_ON px with its name, so the strip only scrolls when those no longer fit.
const ISLAND=40,ISLAND_ON=40,ISLAND_SITE=40; // every tab is a square tile (the current one is a small pill, not a full row) // a site with several accounts also carries its account stack
// The open tab is a pill OPEN× the tile (zen-sheet.css: calc(var(--tab-tile) * 1.75)), just over half the width it takes
// when it opens in place; the strip counts that extra room or the last tile would slide under the search/new-tab buttons.
const OPEN=1.75;
function layout(tabs,width,gapPx=3,opts={}){
 const items=Array.isArray(tabs)?tabs:[],gap=Number.isFinite(gapPx)&&gapPx>=0&&gapPx<=40?gapPx:3;
 const available=Math.max(0,Number(width)||0);
 if(!available)return{visible:[],overflow:items.slice(),tabWidth:MIN,scroll:false,density:'tiny'};
 const pins=items.filter(t=>t.pinned),normal=items.filter(t=>!t.pinned),shown=normal.filter(t=>!t.folded);
 const groups=new Set(normal.filter(t=>t.groupId).map(t=>t.groupId)).size;
 let groupWidth=groups*GROUP;
 let rest=available-pins.length*(PIN+gap)-groupWidth;
 if(opts&&opts.island){
  const tile=Number(opts.tile)>0?Number(opts.tile):ISLAND; // measured from the stylesheet, so the two cannot drift apart again
  // A group is a tile of its own (tile + gap), and the pinned block has its own frame (PIN_FRAME: the room after it, zen-sheet.css),
  // or the strip counted 2px per group and 8px for the block too few and cut its last tile (sami, 2026-12-05).
  groupWidth=groups*(tile+gap);rest=available-(pins.length?pins.length*(PIN+gap)+PIN_FRAME:0)-groupWidth;
  const current=shown.find(t=>t.id===opts.activeId),open=current?Math.max(tile,Math.round(tile*OPEN)):0;
  // A pinned tab that is open takes the same pill, so the container is wider than PIN by that much.
  const pinOpen=pins.some(t=>t.id===opts.activeId)?Math.max(0,Math.round(tile*OPEN)-PIN):0;
  const need=shown.length*(tile+gap)+(current?open-tile:0)+pinOpen;
  const scroll=need>rest;
  let overflow=[];
  if(scroll){
   const pinFit=Math.min(pins.length,Math.floor(available/(PIN+gap)));
   // Use the same pinned frame and active pill allowance as the scroll decision.
   const fit=Math.max(0,Math.floor((rest-pinOpen-(current?open+gap:0))/(tile+gap)));
   overflow=[...pins.slice(pinFit),...shown.filter(t=>t!==current).slice(fit)];
  }
  return{visible:items.slice(),overflow,tabWidth:tile,scroll,density:'normal',island:true};
 }
 const count=shown.length;
 let tabWidth=count?Math.min(MAX,Math.floor(rest/count)-gap):MAX;
 const scroll=rest<0||(count>0&&tabWidth<MIN);
 if(tabWidth<MIN)tabWidth=MIN;
 // What still fits in view at the minimum width; the rest is reached by scrolling the strip or by tab search.
 let overflow=[];
 if(scroll){
  const pinFit=Math.min(pins.length,Math.floor(available/(PIN+gap)));
  const fit=Math.max(0,Math.floor((available-pinFit*(PIN+gap)-groupWidth)/(MIN+gap)));
  overflow=[...pins.slice(pinFit),...shown.slice(fit)];
 }
 const density=tabWidth<TINY?'tiny':tabWidth<NARROW?'narrow':'normal';
 return{visible:items.slice(),overflow,tabWidth,scroll,density};
}
const api={layout,MIN,MAX,PIN,ISLAND,ISLAND_ON,ISLAND_SITE};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KINAN_TAB_STRIP=api;
})(typeof window!=='undefined'?window:globalThis);
