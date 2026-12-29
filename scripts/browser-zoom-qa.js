'use strict';
// One page zoom level for the whole browser (owner's rule 2026-12-04, made Chrome-like 2026-12-07): every website, the
// Home / Settings / bookmarks content and the Hark side panel zoom in and out together and reset together, whatever
// surface the change comes from (a website tab, Settings, Ctrl+0, the menu, the zoom bubble, Ctrl + wheel). The browser
// interface never zooms: its factor is only its «حجم الواجهة / Interface size» (at 500% the toolbar and tabs used to be
// five times as tall). The bug the shared level guards: zoomed on Settings, reset on a website, Settings stayed enlarged. The spatial canvas «اللوح المكاني» keeps its own board zoom: while it is
// open Ctrl + / − zoom the board and Ctrl+0 fits it, and they never change the browser's level. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
assert(fs.existsSync(path.join(root,'electron/browser-zoom.js')),'electron/browser-zoom.js holds the one shared zoom level');
const ZOOM=require('../electron/browser-zoom.js');

// Fake windows: a shell (browser interface), tabs (one asleep, with no page), a Hark side panel.
const contents=(start=1)=>{let f=start,destroyed=false;const sent=[];return{sent,getZoomFactor:()=>f,setZoomFactor:v=>{f=v},isDestroyed:()=>destroyed,send:(c,v)=>sent.push([c,v]),destroy(){destroyed=true}}};
const near=(a,b,m)=>assert(Math.abs(a-b)<1e-9,m+': '+a+' ≠ '+b);
const store={uiPreferences:{dashboardLayout:{fontScale:'large'}}};
const tab=(id,url,live=true)=>({id,url,view:live?{webContents:contents()}:null});
const windowOf=(tabs,hark)=>{const ui={webContents:contents(1.1)};return{ui,win:{isDestroyed:()=>false,get webContents(){return ui.webContents}},tabs,activeId:tabs[0].id,harkCard:hark?{view:{webContents:contents()},frame:{webContents:contents()}}:null}};
const a=windowOf([tab(1,'https://site.example/'),tab(2,'kinan://settings',false),tab(3,'https://other.example/'),tab(4,'https://asleep.example/',false)],true);
const b=windowOf([tab(9,'kinan://home',false),tab(10,'https://b.example/')],false);
const profiles=new Map([[1,a],[2,b]]);
ZOOM.configure({profiles,getStore:()=>store});
const shell=p=>p.ui.webContents.getZoomFactor(),page=t=>t.view.webContents.getZoomFactor();
const everyPage=()=>[a.tabs[0],a.tabs[2],b.tabs[1]];

assert.equal(ZOOM.level(),1,'starts at 100%');
// Zoom in from Settings (the shell): every website AND the Hark panel grow, in every window; the interface does not.
a.activeId=2;
assert.equal(ZOOM.set(1.3),1.3);
near(shell(a),1.1,'interface = interface size only, never the page level');near(shell(b),1.1,'every window\'s interface');
for(const t of everyPage())near(page(t),1.3,'website tab '+t.id);
near(a.harkCard.view.webContents.getZoomFactor(),1.3,'Hark side panel follows the level');
near(a.harkCard.frame.webContents.getZoomFactor(),1,'the Hark card frame is window chrome placed in window pixels: left alone');
assert(a.ui.webContents.sent.some(([c,v])=>c==='kinan:page-zoom'&&v===1.3),'the shell is told the shared level (menu, Settings, bubble)');
// Reset on a website tab: everything goes back together (the reported bug).
a.activeId=1;
assert.equal(ZOOM.reset(a),1);
near(shell(a),1.1,'interface still its own size');near(shell(b),1.1,'other window too');
assert(a.ui.webContents.sent.some(([c,v])=>c==='kinan:page-zoom'&&v===1),'the shell is told the reset (Home/Settings content back to 100%)');
for(const t of everyPage())near(page(t),1,'website tab '+t.id+' back to 100%');
near(a.harkCard.view.webContents.getZoomFactor(),1,'Hark panel back to 100%');
assert(a.ui.webContents.sent.some(([c,v])=>c==='kinan:page-zoom-bubble'&&v===1),'the window that asked shows the bubble');
// Steps, limits and rounding.
// Chrome / Edge levels, 25%–500% (owner 2026-12-06): the same list from every surface.
const CHROME=[.25,.33,.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2,2.5,3,4,5];
assert.deepEqual([...ZOOM.LEVELS],CHROME,'the levels are Chrome\'s: 25 33 50 67 75 80 90 100 110 125 150 175 200 250 300 400 500');
assert.equal(ZOOM.MIN,.25,'floor 25%');assert.equal(ZOOM.MAX,5,'ceiling 500%');
ZOOM.reset();const upward=[];for(let i=0;i<20;i++)upward.push(ZOOM.step(1));
assert.deepEqual(upward,[1.1,1.25,1.5,1.75,2,2.5,3,4,5,5,5,5,5,5,5,5,5,5,5,5],'zoom in walks the levels up to 500% and stays');
ZOOM.reset();const downward=[];for(let i=0;i<10;i++)downward.push(ZOOM.step(-1));
assert.deepEqual(downward,[.9,.8,.75,.67,.5,.33,.25,.25,.25,.25],'zoom out walks the levels down to 25% and stays');
assert.equal(ZOOM.next(1.3,1),1.5,'from a level between steps (an older 130%), in goes to the next level up');assert.equal(ZOOM.next(1.3,-1),1.25,'and out to the next level down');
assert.equal(ZOOM.next(9,-1),4,'from beyond the range, out goes to the highest level below');assert.equal(ZOOM.next(.1,1),.33,'from below, in to the lowest level above');
near(ZOOM.set(7),5,'a value over 500% is clamped');near(ZOOM.set(.1),.25,'a value under 25% is clamped');near(ZOOM.set(1/3),.33,'a third shows as 33%');
ZOOM.set(2);
assert.equal(ZOOM.set(NaN),2,'a bad value changes nothing');assert.equal(ZOOM.set('1.2'),2,'a non-number changes nothing');
ZOOM.set(1.2);
// The interface size never overwrites the level, and the level never overwrites the interface size.
store.uiPreferences.dashboardLayout.fontScale='xl';ZOOM.applyShell(a,'xl');near(shell(a),1.2,'interface size change: the size alone');assert.equal(ZOOM.level(),1.2,'and the page level is kept');
ZOOM.applyShell(a,'nope');near(shell(a),1,'unknown size counts as normal (1)');
for(const v of [.25,1,5]){ZOOM.set(v);near(shell(a),1.2,'the interface stays at its own size (xl) at page zoom '+v*100+'%');near(page(a.tabs[0]),v,'the page takes '+v*100+'%')}
ZOOM.set(1.2);
// A page that loads or navigates later (new tab, woken tab, redirect to another host) takes the shared level.
const late=contents();ZOOM.applyPage(late);near(late.getZoomFactor(),1.2,'a late page takes the level');
const gone=contents();gone.destroy();ZOOM.applyPage(gone);ZOOM.applyPage(null);
ZOOM.reset();

// Every path goes through the shared level.
const tabsIpc=read('electron/window-tabs-ipc.js'),wheel=read('electron/page-channels-ipc.js'),menus=read('electron/context-menus.js');
const tabsCtl=read('electron/tabs-controller.js'),layout=read('electron/view-layout.js'),mainJs=read('electron/main.js'),hark=read('electron/hark-controller.js');
const zoomHandler=/handle\('page-zoom',[\s\S]*?\n\}\);/.exec(tabsIpc)?.[0]||'';
assert(/ZOOM\.set\(/.test(zoomHandler)&&!/localPage/.test(zoomHandler),'page-zoom sets the one level (no Home/Settings-only branch)');
assert(/onPage\('kinan:page-zoom-wheel'[\s\S]*?ZOOM\.step\(/.test(wheel)&&!/setZoomFactor/.test(wheel),'Ctrl + wheel on a website steps the shared level');
assert(/zoomReset[\s\S]{0,400}ZOOM\.(reset|step)\(/.test(menus)&&!/wc\.setZoomFactor\(next\)/.test(menus),'zoom commands (Ctrl+= / Ctrl+- / Ctrl+0, menu, command bar) use the shared level, also on Home and Settings');
assert(/reapplyZoom=\(\)=>[^\n]*ZOOM\.applyPage\(wc\)/.test(tabsCtl)&&!/t\.zoom/.test(tabsCtl),'a page that loads or navigates takes the shared level');
assert(/kinan:page-zoom',ZOOM\.level\(\)/.test(layout)&&!/target\.zoom/.test(layout)&&!/'kinan:page-zoom',p\.win\.webContents\.getZoomFactor\(\)/.test(layout),'switching tabs shows the shared level');
assert(/function applyShellZoom\(p,scale\)\{ZOOM\.applyShell\(p,scale\)\}/.test(mainJs)&&/ZOOM\.configure\(\{profiles/.test(mainJs)&&!/SHELL_ZOOM/.test(mainJs),'the interface size goes through the shared level');
assert(/ZOOM\.applyPage\(view\.webContents\)/.test(hark),'the Hark side panel takes the level when it loads');
// No second zoom channel, and the one there is stays declared.
assert(require('../electron/channel-policy.js').POLICY['page-zoom'],'page-zoom keeps its private-window policy');
// The shell shows the shared level: the bubble keeps it in step with every change, the menu row reads it.
const managers=require('./ui-source.js').partSource('app-managers.js').replace(/\r\n/g,'\n'),kx=read('ui/kinan-experience.js'),events=require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n'),canvas=read('ui/canvas.js');
assert(/api\.onPageZoom\?\.\(level=>[^\n]*zoomBubbleLevel=level/.test(managers),'the bubble follows the shared level');
assert(/api\.onPageZoom\?\.\(level=>\{if\(Number\.isFinite\(level\)\)\{zoom=level/.test(kx),'the menu row follows the shared level');
// The spatial canvas keeps its own zoom.
assert(/kinan-canvas-open[^\n]*\n?[^\n]*KinanCanvas\?\.zoomCommand\?\.\(command\)/.test(events),'with the canvas open the zoom shortcuts go to the board, never the browser');
const boardZoom=/const zoomCommand=cmd=>[^\n]*/.exec(canvas)?.[0]||'';
assert(/cmd==='zoomIn'\)zoomAt\(/.test(boardZoom)&&/cmd==='zoomOut'\)zoomAt\(/.test(boardZoom)&&/cmd==='zoomReset'\)fit\(\)/.test(boardZoom)&&/window\.KinanCanvas=Object\.freeze\(\{[^\n]*zoomCommand,/.test(canvas),'Ctrl + / − zoom the board and Ctrl+0 fits it');
assert(/if\(k==='0'\)\{e\.preventDefault\(\);fit\(\)/.test(canvas)&&/if\(e\.ctrlKey\)\{zoomAt\(/.test(canvas),'the board\'s own keys and Ctrl + wheel stay on the board');
assert(/kinan-canvas-open/.test(/document\.addEventListener\('wheel',e=>\{[^\n]*\n[^\n]*/.exec(kx)?.[0]||''),'Ctrl + wheel over the open canvas never zooms the browser');
assert(!/ZOOM\.|pageZoom/.test(canvas),'the board never touches the browser level');
// Every surface uses those levels: the zoom bubble, the menu row and Ctrl + wheel on Home / Settings ask main for the
// next level (page-zoom-step); none keeps its own ±10% step or 50–200% range, and none rounds to tenths (33%, 67%).
assert(/handle\('page-zoom-step',\(p,direction\)=>[\s\S]*?ZOOM\.step\(direction<0\?-1:1,null,p\)/.test(tabsIpc),'page-zoom-step steps the shared level (private windows not saved)');
assert(require('../electron/channel-policy.js').POLICY['page-zoom-step'],'page-zoom-step has a channel policy');
assert(read('electron/preload.js').includes("'page-zoom-step'"),'page-zoom-step is exposed to the shell');
for(const [name,src] of [['ui/app-managers.js',managers],['ui/kinan-experience.js',kx]]){
  assert(!/Math\.min\(2,Math\.max\(\.5/.test(src),name+': no 50–200% range of its own');
  assert(!/\?\.1:-\.1|\+\.1\*/.test(src),name+': no ±10% zoom step of its own');
  assert(!/round\((?:ok|zoom|level)\*10\)\/10/i.test(src),name+': zoom levels are not rounded to tenths');
  assert(/api\.pageZoomStep\(/.test(src),name+': steps through page-zoom-step');
}
// Home, Settings and the bookmarks page are drawn in the shell: their content (not the frame) takes the level as CSS zoom.
assert(/function applyPageZoomLevel\(level\)\{document\.documentElement\.style\.setProperty\('--kinan-page-zoom'/.test(managers)&&/api\.onPageZoom\?\.\(level=>\{[^\n]*applyPageZoomLevel\(level\)/.test(managers),'the shell sets --kinan-page-zoom from the level');
assert(/#homeView>\.dashboard-main,#settingsView>\*,#bookmarkExplorerView>\*\{zoom:var\(--kinan-page-zoom,1\)\}/.test(read('ui/experience-v2.css')),'Home / Settings / bookmarks content zooms with the level');
console.log('PASS one page zoom level: every tab, Home/Settings content and the Hark panel zoom and reset together; the interface keeps its own size; the canvas keeps its own board zoom.');
