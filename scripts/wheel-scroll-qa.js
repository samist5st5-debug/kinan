'use strict';
// Mouse wheel on websites (sami, 2026-12-04: «the wheel scrolls a bit and stops midway, then only the scrollbar drags it»,
// haraj.com.sa listings and other sites). While a panel raises the shell above the page, the page's helper
// (page-preload.js) takes every wheel event (preventDefault) and hands it to the shell (kinan:chrome-overlay-wheel); it
// does so only while main has told that document 'kinan:chrome-overlay' true. A document that is told true when the shell
// is NOT raised over it, or never hears false again, loses the wheel for good: main drops the forwarded wheel (no panel),
// and the page itself never scrolls, while the scrollbar (mouse events, not wheel) still drags it.
// This drives view-layout.js with fake views and checks, after every step, that a page forwards the wheel exactly when
// the shell is raised over it as the active page.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createViewLayout}=require('../electron/view-layout.js');
const root=path.join(__dirname,'..');
let nextId=1;
function contents(name){
 const handlers={};
 const wc={id:nextId++,name,flag:false,heard:[],destroyed:false,
  isDestroyed(){return this.destroyed},on(event,fn){(handlers[event]||(handlers[event]=[])).push(fn);return this},
  once(event,fn){return this.on(event,fn)},
  send(channel,value){if(channel==='kinan:chrome-overlay'){this.flag=value===true;this.heard.push(value)}},
  emit(event,...args){for(const fn of handlers[event]||[])fn({preventDefault(){}},...args)},
  focus(){},getZoomFactor(){return 1},executeJavaScript(){return Promise.resolve(false)}};
 return wc;
}
function view(name){
 let bounds={x:0,y:0,width:1,height:1},visible=true;
 return{name,webContents:contents(name),getBounds:()=>({...bounds}),setBounds(b){bounds={...b}},getVisible:()=>visible,setVisible(v){visible=v},setBorderRadius(){}};
}
const ui=view('shell');
const children=[];
const win={isDestroyed:()=>false,getContentSize:()=>[1200,800],isMinimized:()=>false,isFullScreen:()=>false,webContents:ui.webContents,
 contentView:{children,getBounds:()=>({x:0,y:0,width:1200,height:800}),
  addChildView(v,index){const at=children.indexOf(v);if(at>=0)children.splice(at,1);if(Number.isInteger(index))children.splice(index,0,v);else children.push(v)},
  removeChildView(v){const at=children.indexOf(v);if(at>=0)children.splice(at,1)}}};
const layout=createViewLayout({getStore:()=>({uiPreferences:{},history:[]}),getVideoSkipService:()=>null,attachView(){},harkCardReady:()=>false,
 localPage:url=>String(url||'').startsWith('kinan://'),notify(){},pageOwners:new Map(),persistSoon(){},safeWebURL:()=>true});
const pageA=view('pageA'),pageB=view('pageB');
const p={win,ui,tabs:[{id:1,url:'https://haraj.com.sa/',view:pageA},{id:2,url:'https://example.com/',view:pageB}],activeId:1,bounds:{y:100,viewportWidth:1200},overlayOpen:false,overlayPassive:false};
children.push(ui,pageA);
const raised=()=>!!p.overlayOpen&&!p.overlayPassive;
const panel=state=>{p.overlayOpen=!!state;p.overlayPassive=state==='passive';layout.resizeView(p)};
function expect(step){
 for(const page of [pageA,pageB]){
  const shouldForward=raised()&&p.tabs.find(t=>t.id===p.activeId)?.view===page&&children.includes(page);
  assert.equal(page.webContents.flag,shouldForward,step+': '+page.name+' forwards the wheel '+(page.webContents.flag?'although the shell is not raised over it':'although a panel is open over it'));
 }
}
layout.resizeView(p);expect('no panel');
panel(true);expect('a panel raises the shell');
panel(false);expect('the panel closes');
// 1. The page finishes its DOM while only a passive layer (tab hover card, a rail tip, the expanded rail, the zoom bubble)
//    is drawn above it: the page keeps its wheel then. dom-ready used to tell it true, and nothing ever told it false.
panel('passive');expect('passive layer');
pageA.webContents.emit('dom-ready');expect('dom-ready under a passive layer');
panel(false);expect('passive layer gone after dom-ready');
// 2. dom-ready while a panel is open, then the panel closes.
panel(true);pageA.webContents.emit('dom-ready');expect('dom-ready under a panel');panel(false);expect('panel closed after dom-ready');
// 3. A page beside the active one (split view partner, Quick Peek, a page held for its snapshot) is never the wheel
//    target: one that reached dom-ready while a panel was open was told true and never false.
children.push(pageB);panel(true);pageB.webContents.emit('dom-ready');expect('dom-ready of a second page under a panel');
panel(false);expect('panel closed, second page');
// 4. A document that comes back without a new dom-ready (Back/Forward from the back-forward cache keeps the page's script
//    state, including a forwarding flag it held when it was left) hears the current state when it is shown again.
panel(true);expect('panel open before leaving');
pageA.webContents.flag=true; // the restored document still holds the flag it had when it was left
panel(false);pageA.webContents.flag=true;pageA.webContents.emit('did-navigate');expect('a restored document');
// 5. Source contracts: the page helper only swallows a wheel while main says so, and main heals a page that forwards a
//    wheel it will not use (page-channels-ipc.js answers kinan:chrome-overlay with the real state).
const preload=fs.readFileSync(path.join(root,'electron/page-preload.js'),'utf8');
const wheelListeners=preload.match(/addEventListener\('wheel'/g)||[];
assert.equal(wheelListeners.length,2,'the page helper has two wheel listeners: the overlay forwarder and Ctrl+wheel zoom');
assert(/window\.addEventListener\('wheel',event=>\{\s*if\(!event\.isTrusted\|\|!event\.ctrlKey\|\|!event\.deltaY\)return;\s*event\.preventDefault\(\)/.test(preload),'the zoom listener takes only a Ctrl+wheel');
assert(/function forwardChromeWheel\(event\)\{\s*if\(!chromeOverlayOpen\|\|!event\.isTrusted\)return;/.test(preload),'the forwarder takes a wheel only while main says a panel is raised over the page');
const channels=fs.readFileSync(path.join(root,'electron/page-channels-ipc.js'),'utf8');
assert(/onPage\('kinan:chrome-overlay-wheel'[\s\S]{0,700}send\('kinan:chrome-overlay'/.test(channels),'a refused overlay wheel tells the page to stop forwarding');
console.log('PASS wheel scroll: a page forwards its wheel to the shell only while a panel raises the shell over it as the active tab (dom-ready under a passive layer, a second page, a restored document and a refused wheel all leave the page its own wheel).');
