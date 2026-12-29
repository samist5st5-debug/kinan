'use strict';
// One page zoom level for the whole browser, zooming only the pages like Chrome (owner 2026-12-07; the 2026-12-04 rule
// zoomed the interface too, so at 500% the toolbar and tabs were five times as tall and the page got ~150px). Every
// website, Home, Settings and the bookmarks page, and the Hark side panel, zoom in and out together and go back to 100%
// together, whichever surface the change comes from (a website, Home, Settings, Ctrl + / − / 0, the menu row, the zoom
// bubble, the command bar, Ctrl + mouse wheel), in every window. The browser interface (toolbar, tabs, menus) never
// zooms: its factor is only its «حجم الواجهة / Interface size» setting. Home, Settings and the bookmarks page are drawn
// in the shell, so the shell zooms their content itself (CSS zoom from --kinan-page-zoom, set on kinan:page-zoom). The
// spatial canvas «اللوح المكاني» has its own board zoom (ui/canvas.js) and never comes here. The level is remembered across restarts (owner, 2026-12-05) in the profile's
// settings store (store.browserZoom; each profile folder keeps its own; 100% = no key). A private window still zooms the
// session but never writes it.
const {liveContents}=require('./page-state.js');
// Chrome / Edge page zoom levels, 25%–500% (owner 2026-12-06), used by every surface: Ctrl + wheel, Ctrl + / −, the
// menu row, the zoom bubble and the command bar step through them (the shell asks main for the next one).
const LEVELS=Object.freeze([.25,.33,.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2,2.5,3,4,5]);
const MIN=LEVELS[0],MAX=LEVELS[LEVELS.length-1];
const INTERFACE_SIZE=Object.freeze({small:.9,normal:1,large:1.1,xl:1.2});
let level=1,profiles=null,getStore=()=>null,persist=()=>false,relayout=()=>{};

const tidy=v=>Math.round(Math.max(MIN,Math.min(MAX,v))*100)/100;
// The next level up or down from any value: one between two levels (an older saved 130%) goes to the neighbour.
function next(value,direction){
  const v=tidy(Number.isFinite(value)?value:1);
  if(direction<0){for(let i=LEVELS.length-1;i>=0;i--)if(LEVELS[i]<v-1e-9)return LEVELS[i];return MIN}
  for(const l of LEVELS)if(l>v+1e-9)return l;return MAX;
}
function configure(options={}){
  if(options.profiles)profiles=options.profiles;
  if(typeof options.getStore==='function')getStore=options.getStore;
  if(typeof options.persist==='function')persist=options.persist;
  if(typeof options.relayout==='function')relayout=options.relayout; // view-layout.js resizeView
}
// Once the profile is read (main.js, before the first window): the saved level becomes the session's. Writes nothing.
function restore(){
  const saved=getStore()?.browserZoom;
  level=typeof saved==='number'&&Number.isFinite(saved)?tidy(saved):1;
  return level;
}
// The level is the profile's setting; a private window leaves no trace in the profile.
function remember(origin){
  if(origin?.private)return;
  const store=getStore();if(!store||typeof store!=='object')return;
  const before=store.browserZoom;
  if(level===1)delete store.browserZoom;else store.browserZoom=level;
  if(before!==store.browserZoom)try{persist()}catch{}
}
function interfaceSize(scale){
  const name=scale===undefined?getStore()?.uiPreferences?.dashboardLayout?.fontScale:scale;
  return INTERFACE_SIZE[name]||1;
}
function setFactor(wc,factor){
  try{if(wc&&!wc.isDestroyed()&&Math.abs(wc.getZoomFactor()-factor)>1e-6)wc.setZoomFactor(factor)}catch{}
}
function tell(p,channel,value){
  try{const wc=p?.win?.webContents;if(wc&&!wc.isDestroyed?.())wc.send(channel,value)}catch{}
}
// The browser interface of one window: only its interface size, never the page level. It is told the level, which
// zooms the content of Home, Settings and the bookmarks page drawn in it (ui/app-managers.js --kinan-page-zoom).
function applyShell(p,scale){
  if(!p||p.win?.isDestroyed?.())return;
  setFactor(p.ui?.webContents||p.win?.webContents,interfaceSize(scale));
  // The page views move with the shell in the same turn (resizeView reads the shell's factor), not when the shell
  // reports its layout a moment later: until then a size change uncovered a band of the window's background (owner 2026-12-06).
  try{relayout(p)}catch{}
  tell(p,'kinan:page-zoom',level);
}
// A website, or the Hark side panel: the level itself (a sleeping tab has no page and takes it when it loads).
function applyPage(wc){setFactor(wc,level)}
function applyWindow(p){
  if(!p||p.win?.isDestroyed?.())return;
  applyShell(p);
  for(const tab of p.tabs||[])applyPage(liveContents(tab));
  applyPage(p.harkCard?.view?.webContents);
}
function windows(extra){
  const all=new Set(profiles?[...profiles.values()]:[]);
  if(extra)all.add(extra);
  return all;
}
// from: the window that asked, which shows the zoom bubble (null when the shell shows its own).
// origin: the window the change came from (defaults to from); a private one is not saved.
function set(value,from=null,origin=from){
  if(typeof value!=='number'||!Number.isFinite(value))return level;
  level=tidy(value);
  remember(origin);
  for(const p of windows(from))applyWindow(p);
  if(from)tell(from,'kinan:page-zoom-bubble',level);
  return level;
}
const step=(direction,from=null,origin=from)=>set(next(level,direction<0?-1:1),from,origin);
const reset=(from=null)=>set(1,from);

module.exports={configure,restore,level:()=>level,set,step,next,reset,applyShell,applyPage,applyWindow,interfaceSize,INTERFACE_SIZE,LEVELS,MIN,MAX};
