'use strict';
// Floating corners (2026-12-17): every floating window follows the main browser's corner setting (Customize › Corners,
// look.radius: sharp | soft | round; a shape, never a colour) on the main window's own scale (ui/design-v2.css --r-k: ×0.5, ×1,
// ×1.35). The renderers get the setting by name (floating:corners, floating-preload.js) and their CSS reads the same
// --r-* tokens as the main window; main needs the pixel values only for the window shapes it draws natively: the
// click-through region of the transparent sheets (floating-material.js, Windows) and the page window's corners.
const SCALE=Object.freeze({sharp:.5,soft:1,round:1.35});
// The page card corner, the one value the main window's page view (electron/view-layout.js) and the floating page window
// take: ui/kinan-motion.css --zen-r-page, 8px × 1.25 on the same scale, in whole pixels (5/10/14).
const PAGE=10,PAGE_RADIUS=Object.freeze(Object.fromEntries(Object.entries(SCALE).map(([name,k])=>[name,Math.round(PAGE*k)])));
// The token each floating window's sheet takes: the bar and the cards are the main window's popover shell (--r-lg 16px),
// the tab hover card the main window's .tab-preview (--r-md 12px).
const SHEET=16,HOVER_CARD=12;
const cornerName=value=>Object.hasOwn(SCALE,value)?value:'soft';
function cornersOf(value){
 const name=cornerName(value),k=SCALE[name],px=v=>Math.round(v*k*100)/100;
 return Object.freeze({name,scale:k,sheet:px(SHEET),hoverCard:px(HOVER_CARD),page:PAGE_RADIUS[name]});
}
module.exports={cornersOf,cornerName,SCALE,PAGE_RADIUS};
