'use strict';
// Behaviour of the page channels module on its own (moved out of main.js), for the channels the autofill checks do not
// drive: every one answers only its own tab (an unknown sender is ignored), values from a page are checked, and the page
// cannot ask for more than it is allowed (fullscreen/zoom only from the active tab, control clicks acknowledged at once).
const assert=require('node:assert/strict');
const harness=require('./page-channels-harness.js');
const listeners={},events=[];
const sender={id:1,getURL:()=>'https://shop.example/page',getZoomFactor:()=>1,setZoomFactor:v=>events.push('zoom:'+v),send:(c,v)=>events.push(['send',c,v])};
const stranger={id:2,getURL:()=>'https://evil.example/',getZoomFactor:()=>1,setZoomFactor(){},send(){}};
const ZOOM=require('../electron/browser-zoom.js');
const tab={id:5,view:{webContents:Object.assign(sender,{isDestroyed:()=>false})}},p={private:false,activeId:5,tabs:[tab],win:{isDestroyed:()=>false,webContents:{isDestroyed:()=>false,getZoomFactor:()=>1,setZoomFactor:v=>events.push('shell-zoom:'+v),send:(c,v)=>events.push(['shell',c,v])}},overlayOpen:false};
ZOOM.configure({profiles:new Map([[1,p]]),getStore:()=>({})});
const owner={p,tab};
let fieldMemory={memory:{},enabledFor:q=>!!q&&!q.private,readable:true,saves:0,save(){this.saves++;return true}};
harness(listeners,{store:{},findPageOwner:s=>s===sender?owner:null,safeWebURL:u=>/^https?:\/\//.test(u)},{
 fieldMemory,showPageContextMenu:(q,t,info)=>events.push(['menu',info]),setWebsiteFullscreen:(q,active,id)=>events.push('fullscreen:'+active+':'+id),
 blockingOffForPage:()=>false,adBlockOn:()=>true,getAdBlocker:()=>({scripts:()=>['a();',5,'b();'],cosmetics:(url,tokens)=>'.x{}/'+tokens.ids.length})});
const on=(name,payload,s=sender)=>{const e={sender:s,senderFrame:{url:'https://shop.example/frame'},reply:(...a)=>events.push(['reply',...a]),returnValue:undefined};listeners[name](e,payload);return e};
(async()=>{
 for(const name of ['page-media-context','page-adblock-scripts','page-adblock-request','page-fullscreen','page-zoom-wheel','chrome-overlay-wheel','page-control-click','page-link-intent','page-field-history-save','page-field-history-request','page-field-history-remove','page-autofill-request','page-autofill-select','page-login-username','page-autofill-onload','page-form-candidate','page-insecure-password'])assert(listeners['kinan:'+name],'channel '+name);
 // Fullscreen and zoom: the active tab only, with valid values.
 events.length=0;on('kinan:page-fullscreen',{active:true});on('kinan:page-fullscreen',{active:'yes'});on('kinan:page-fullscreen',{active:true},stranger);assert.deepEqual(events,['fullscreen:true:5'],'only a boolean from the owning tab');
 tab.id=6;events.length=0;on('kinan:page-fullscreen',{active:true});assert.deepEqual(events,[],'a background tab cannot go fullscreen');tab.id=5;
 events.length=0;on('kinan:page-zoom-wheel',{direction:1});on('kinan:page-zoom-wheel',{direction:2});on('kinan:page-zoom-wheel',{direction:-1},stranger);assert(events.includes('zoom:1.1')&&events.filter(e=>String(e).startsWith('zoom')).length===1,'one step, from the owner, direction must be 1 or -1');assert.equal(ZOOM.level(),1.1,'the browser\'s one level');assert(!events.some(e=>String(e).startsWith('shell-zoom')),'the interface never zooms with the page (owner 2026-12-07, like Chrome)');assert(events.some(e=>Array.isArray(e)&&e[1]==='kinan:page-zoom'&&e[2]===1.1),'the shell is told the level (Home/Settings content zoom)');assert(events.some(e=>Array.isArray(e)&&e[1]==='kinan:page-zoom-bubble'&&e[2]===1.1),'the bubble shows the level');
 // Control click is answered synchronously, true only for a real tab.
 assert.equal(on('kinan:page-control-click').returnValue.ok,true);assert(tab.controlClickAt>0);assert.equal(on('kinan:page-control-click',null,stranger).returnValue,false);
 // Link intent: web URLs of sane length only.
 on('kinan:page-link-intent',{url:'javascript:alert(1)'});assert.equal(tab.popupIntent,undefined);on('kinan:page-link-intent',{url:'https://ok.example/x'});assert.equal(tab.popupIntent.url,'https://ok.example/x');
 // Media context menu: valid media types and coordinates only.
 events.length=0;const frame={url:'https://shop.example/frame'};on('kinan:page-media-context',{mediaType:'script',x:1,y:1});on('kinan:page-media-context',{mediaType:'image',x:-1,y:1});
 const mediaEvent={sender,senderFrame:frame};listeners['kinan:page-media-context'](mediaEvent,{mediaType:'video',x:10.4,y:20.6,srcURL:'blob:https://shop.example/player',canSave:true});
 assert.equal(events.length,1);assert.deepEqual(events[0][1],{x:10,y:21,srcURL:'blob:https://shop.example/player',mediaType:'video',mediaFlags:{canSave:true},frame,pageCoordinates:true});
 // Ad blocker scripts and cosmetic requests: owner only, strings only, bounded lists.
 {const sent=on('kinan:page-adblock-scripts','https://shop.example/').returnValue;assert.equal(sent.length,1,'scriptlets go to the page as one script');assert(sent[0].includes('try{(function(){a();')&&sent[0].includes('try{(function(){b();'),'each scriptlet runs in its own scope');assert(!sent[0].includes('5'))}
 {let replies=0,first;const event={sender,senderFrame:{url:'https://shop.example/frame'}};Object.defineProperty(event,'returnValue',{set:value=>{replies++;if(replies===1)first=value}});listeners['kinan:page-adblock-scripts'](event,'https://shop.example/');assert.equal(replies,1,'sync IPC replies once: Electron sends the first assigned value');assert(first.length===1&&first[0].includes('b();'))}
 assert.deepEqual(on('kinan:page-adblock-scripts','https://shop.example/',stranger).returnValue,[]);
 events.length=0;on('kinan:page-adblock-request',{ids:['a','b',5,'c'.repeat(300)],classes:'no'});const reply=events.find(e=>e[0]==='reply');assert.equal(reply[1],'kinan:page-adblock-state');assert.deepEqual(reply[2],{enabled:true,css:'.x{}/2'},'only short strings are passed on');
 // Password field on plain http: the "not secure" note text, only for an http page that is not this computer.
 {let url='https://shop.example/page';const s2=sender,keep=sender.getURL;sender.getURL=()=>url;
  events.length=0;on('kinan:page-insecure-password',{requestId:'n1'},s2);assert.deepEqual(events,[],'https: no note');
  url='http://shop.example/login';on('kinan:page-insecure-password',{requestId:'n2'},s2);const n=events.find(e=>e[1]==='kinan:page-insecure-password-notice');assert(n&&n[2].requestId==='n2'&&typeof n[2].text==='string'&&n[2].text.length>5,'http: the note');
  events.length=0;url='http://localhost:8080/';on('kinan:page-insecure-password',{requestId:'n3'},s2);assert.deepEqual(events,[],'localhost: no note');
  url='http://shop.example/';on('kinan:page-insecure-password',{requestId:'n4'},stranger);assert.deepEqual(events,[],'unknown sender: nothing');sender.getURL=keep}
 // Field history: saved only for the page's own origin, suggested back, removable, nothing in private windows.
 on('kinan:page-field-history-save',{origin:'https://other.example',fields:[{key:'email',value:'a@b.example'}]});assert.equal(fieldMemory.saves,0,'another origin is ignored');
 on('kinan:page-field-history-save',{origin:'https://shop.example',fields:[{key:'name',value:'Layla'}]});assert.equal(fieldMemory.saves,1);assert(JSON.stringify(fieldMemory.memory).includes('Layla'));
 events.length=0;on('kinan:page-field-history-request',{requestId:'r1',key:'name',prefix:'La'});const sug=events.find(e=>e[0]==='send');assert.equal(sug[1],'kinan:page-field-history-suggestions');assert.deepEqual(sug[2].values.map(v=>v.value??v),['Layla']);
 on('kinan:page-field-history-remove',{key:'name',value:'Layla'});assert.equal(fieldMemory.saves,2);events.length=0;on('kinan:page-field-history-request',{requestId:'r2',key:'name',prefix:'La'});assert.deepEqual(events.find(e=>e[0]==='send')[2].values,[]);
 p.private=true;const before=fieldMemory.saves;on('kinan:page-field-history-save',{origin:'https://shop.example',fields:[{key:'name',value:'Nora'}]});assert.equal(fieldMemory.saves,before,'private windows remember nothing');p.private=false;
 {
  const framed=[];
  const event={sender,senderFrame:{url:'https://forms.example/profile',send:(channel,payload)=>framed.push([channel,payload])}};
  listeners['kinan:page-field-history-save'](event,{origin:'https://forms.example',fields:[{key:'name',value:'Amal'}]});
  events.length=0;
  listeners['kinan:page-field-history-request'](event,{requestId:'form-frame',key:'name'});
  assert.deepEqual(framed[0][1].values.map(v=>v.value??v),['Amal'],'the frame gets the values it previously saved for its own origin');
  assert.equal(events.length,0,'field history replies stay in their requesting frame');
 }
 // Overlay wheel only while a panel is open, for the active tab.
 events.length=0;on('kinan:chrome-overlay-wheel',{x:1,y:1,deltaX:0,deltaY:1,deltaMode:0});assert.deepEqual(events,[['send','kinan:chrome-overlay',false]],'no panel open: no wheel to the shell, and the page is told to keep its own wheel');
 events.length=0;on('kinan:chrome-overlay-wheel',{x:1,y:1,deltaX:0,deltaY:1,deltaMode:0},stranger);assert.deepEqual(events,[],'an unknown sender is ignored');
 console.log('PASS page channels module: the owner is looked up first, fullscreen/zoom only from the active tab, control click answered at once, link intent and media menu values checked, ad blocker input bounded, field history only for the page origin and never in private windows.');
})().catch(error=>{console.error(error);process.exitCode=1});
