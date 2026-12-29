'use strict';
/* No light flash when minimising to the taskbar (owner 2026-12-12): the minimise button's tip view was on screen when the
   button was pressed and Windows' minimise animation captured it. The tip leaves before minimise() and on any minimise. */
const assert=require('node:assert/strict');const path=require('node:path');const {EventEmitter}=require('node:events');
const {createHintViews}=require('../electron/hint-view.js');
const order=[];
class View{constructor(){this.visible=true;const wc=new EventEmitter();Object.assign(wc,{isDestroyed:()=>false,isCrashed:()=>false,setWindowOpenHandler(){},loadFile:async()=>{},close(){},once:wc.once.bind(wc)});this.webContents=wc}
 setVisible(v){this.visible=v;if(!v)order.push('tip-hidden')}getVisible(){return this.visible}setBackgroundColor(){}setBounds(){}}
const win=new EventEmitter();Object.assign(win,{isDestroyed:()=>false,minimize(){order.push('minimize');win.emit('minimize')},contentView:{children:[],addChildView(v){this.children.push(v)},removeChildView(){}}});
const hv=createHintViews({WebContentsView:View,path,uiDir:'/x'});
const p={win,tabs:[],ui:{}};
const view=hv.ensure(p);view.visible=true;order.length=0; // a tip is on screen
assert.equal(typeof p.hideHint,'function','the window can hide its tip');
// The shell's minimise button (window-minimize).
const src=require('node:fs').readFileSync(path.join(__dirname,'../electron/window-tabs-ipc.js'),'utf8');
const line=/handle\('window-minimize',(p=>\{[^\n]*?return true\})\)/.exec(src);assert.ok(line,'window-minimize handler');
const run=new Function('return '+line[1])();run(p);
assert.deepEqual(order.slice(0,2),['tip-hidden','minimize'],'the tip leaves before the window minimises: '+order.join(','));
// Any other minimise (taskbar click, Win+Down): the tip leaves too.
order.length=0;view.visible=true;win.emit('minimize');assert.equal(view.visible,false,'minimise event hides the tip');
console.log('minimize-tip-qa: PASS (the tip leaves before minimise and on every minimise)');
