'use strict';
// The browser's one zoom level is remembered across restarts (owner, 2026-12-05). It lives in the profile's settings
// store (kinan-data.json → store.browserZoom), so each KINAN profile (its own user-data folder) keeps its own level.
// A change made from a private window still applies to the session (one level for every window) but is never written:
// a private window leaves no trace in the profile. 100% is stored as "nothing" (the key is removed). Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const fresh=()=>{delete require.cache[require.resolve('../electron/browser-zoom.js')];return require('../electron/browser-zoom.js')};
const contents=(start=1)=>{let f=start;return{getZoomFactor:()=>f,setZoomFactor:v=>{f=v},isDestroyed:()=>false,send(){}}};
const windowOf=(isPrivate=false)=>{const ui={webContents:contents()};return{private:isPrivate,ui,win:{isDestroyed:()=>false,get webContents(){return ui.webContents}},tabs:[{id:1,view:{webContents:contents()}}],harkCard:null}};

// 1. A normal window's change is written to the store and saved.
{
  const ZOOM=fresh(),store={},normal=windowOf(),profiles=new Map([[1,normal]]);let saves=0;
  ZOOM.configure({profiles,getStore:()=>store,persist:()=>{saves++;return true}});
  assert.equal(typeof ZOOM.restore,'function','browser-zoom.js restores the saved level');
  ZOOM.step(1,normal);ZOOM.step(1,normal);
  assert.equal(store.browserZoom,1.25,'the level is kept in the profile store (100 → 110 → 125, Chrome\'s steps)');
  assert(saves>=1,'the store is saved after a change');
  ZOOM.set(1.5,null,normal);assert.equal(store.browserZoom,1.5,'the shell\'s own control (menu row, bubble) is saved too');
  ZOOM.reset(normal);assert(!('browserZoom' in store),'100% leaves no key behind');
}
// 2. A restart (a fresh module, the same store) starts at the saved level and applies it to new windows.
{
  const ZOOM=fresh(),store={browserZoom:1.3},w=windowOf();let saves=0;
  ZOOM.configure({profiles:new Map([[1,w]]),getStore:()=>store,persist:()=>{saves++;return true}});
  assert.equal(ZOOM.level(),1,'before the profile is read the level is 100%');
  assert.equal(ZOOM.restore(),1.3,'restore returns the saved level');
  assert.equal(ZOOM.level(),1.3,'the saved level is the session\'s level after restart');
  assert.equal(saves,0,'restoring writes nothing');
  ZOOM.applyWindow(w);assert(Math.abs(w.tabs[0].view.webContents.getZoomFactor()-1.3)<1e-9,'a restored window\'s pages take the saved level');
}
// 3. Bad or out-of-range saved values: clamped into 25%–500%, or ignored; a saved level between steps is kept.
for(const [saved,want] of [[7,5],[.1,.25],[5.5,5],[.2,.25],[1.3,1.3],[4.99,4.99],['1.4',1],[null,1],[NaN,1],[undefined,1]]){
  const ZOOM=fresh(),store=saved===undefined?{}:{browserZoom:saved};
  ZOOM.configure({profiles:new Map(),getStore:()=>store,persist:()=>true});
  assert.equal(ZOOM.restore(),want,'saved '+String(saved)+' → '+want);
}
// 4. A private window changes the session's level but never writes it.
{
  const ZOOM=fresh(),store={browserZoom:1.1},normal=windowOf(),priv=windowOf(true);let saves=0;
  ZOOM.configure({profiles:new Map([[1,normal],[2,priv]]),getStore:()=>store,persist:()=>{saves++;return true}});
  ZOOM.restore();
  ZOOM.step(1,priv);ZOOM.set(1.8,null,priv);ZOOM.reset(priv);
  assert.equal(ZOOM.level(),1,'the private window still zooms the session');
  assert.equal(store.browserZoom,1.1,'a private window never writes the level');
  assert.equal(saves,0,'a private window never saves the store');
  ZOOM.step(1,normal);assert.equal(store.browserZoom,1.1,'the next normal change is saved (100 → 110)');
}
// 5. Wiring: main restores it once the profile is read, gives the module the saver, and the shell's zoom channel names
//    the window it came from (so a private window's change is not written).
const mainJs=read('electron/main.js'),tabsIpc=read('electron/window-tabs-ipc.js');
assert(/ZOOM\.configure\(\{profiles,getStore:\(\)=>store,persist(,relayout:p=>resizeView\(p\))?\}\)/.test(mainJs),'main gives browser-zoom.js the store and persist()');
// The page views move with a zoom change in the same turn (owner 2026-12-06, scripts/resize-flash-runtime.js).
assert(/ZOOM\.configure\(\{[^}]*relayout:p=>resizeView\(p\)/.test(mainJs),'main gives browser-zoom.js resizeView, so pages move with the shell on a zoom change');
const ready=mainJs.indexOf('profileReady=true;'),restoreAt=mainJs.indexOf('ZOOM.restore()');
assert(restoreAt>ready,'the level is restored after the profile is read');
assert(restoreAt<mainJs.indexOf('setupPending=setupDue('),'… before the first window is made');
assert(/handle\('page-zoom',\(p,level\)=>\{[\s\S]*?ZOOM\.set\(level,null,p\)/.test(tabsIpc),'the shell\'s zoom channel passes its window (private windows do not write)');
console.log('PASS browser zoom persists: saved per profile, restored at start (clamped), 100% removes the key, private windows never write.');
