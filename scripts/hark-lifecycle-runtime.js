'use strict';
// Native Electron contents/session lifecycle. All sites and cookies are fixtures.
// No authenticated production Hark, Windows device or real VPN acceptance.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hark-lifecycle-')));app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const registry=require('../electron/service-registry.js'),original=registry.registerHarkWindow,instances=new Map();let manager;
registry.registerHarkWindow=(value,windowId,options)=>{manager=value;const instance=original(value,windowId,options);instances.set(windowId,{...instance,getCard:options.getCard});return instance};
require('../electron/main.js');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),js=(win,code)=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout '+label)}
async function ready(win){await until('shell ready',()=>!win.isDestroyed()&&js(win,'typeof browser!=="undefined"&&!!browser.activeId'))}
const fixture=()=>new Response('<!doctype html><meta charset=utf-8><title>Hark isolated fixture</title><h1>Fixture</h1><input id=sample>',{headers:{'content-type':'text/html; charset=utf-8'}});
async function open(win){assert.equal(await js(win,'kinan.harkToggle()'),true);const instance=instances.get(win.id);await until('card native ready',()=>instance.getCard()?.view&&!instance.getCard().view.webContents.isLoading()&&!instance.getCard().frame.webContents.isLoading());return instance}
const deadline=setTimeout(()=>{console.error('FAIL Hark lifecycle Electron deadline');app.exit(1)},90000);
(async()=>{try{
 await app.whenReady();const normalSession=session.fromPartition('persist:hark');await normalSession.protocol.handle('https',fixture);await session.defaultSession.protocol.handle('https',fixture);
 await normalSession.cookies.set({url:'https://app.hark.com/',name:'hark-fixture',value:'normal-retained'});await session.defaultSession.cookies.set({url:'https://app.hark.com/',name:'browser-fixture',value:'browser-retained'});
 let first;await until('first shell',()=>{first=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return first});await ready(first);first.setBounds({x:0,y:0,width:1440,height:1000});
 assert.equal(instances.size,0,'Hark remains lazy before its first use');const one=await open(first),card=one.getCard(),page=card.view.webContents,frame=card.frame.webContents;
 assert.equal(one.service.diagnostics().contents,2);assert.equal(page.session,normalSession);assert.equal(manager.getState(one.id).state,'ready');
 assert.deepEqual(await page.executeJavaScript('({node:typeof require,bridge:typeof kinan})'),{node:'undefined',bridge:'undefined'});
 await frame.executeJavaScript('harkCard.close()');await until('close hides only',()=>js(first,'kinan.harkState().then(s=>!s)'));assert(!page.isDestroyed());assert.equal(one.getCard(),card);assert.equal(manager.getState(one.id).state,'ready');
 await js(first,'kinan.harkToggle()');const beforeHooks=page.listenerCount('before-input-event');for(let i=0;i<4;i++)await js(first,'kinan.harkToggle()');assert.equal(one.getCard(),card);assert.equal(page.listenerCount('before-input-event'),beforeHooks);assert.equal(one.service.diagnostics().contents,2);await js(first,'Promise.all([kinan.harkToggle(),kinan.harkToggle()])');assert.equal(one.getCard(),card);assert.equal(one.service.diagnostics().contents,2);
 await js(first,'kinan.newWindow()');let second;await until('second shell',()=>{second=BrowserWindow.getAllWindows().find(w=>w.id!==first.id&&w.webContents.getURL().endsWith('/ui/index.html'));return second});await ready(second);const two=await open(second);assert.equal(two.getCard().view.webContents.session,normalSession);assert.notEqual(two.getCard().view.webContents.id,page.id);
 await page.executeJavaScript('void window.open("https://accounts.google.com/signin/v2/identifier","oauth-fixture","width=400,height=500")');await until('OAuth tracked',()=>one.service.diagnostics().contents===3);
 const oauth=BrowserWindow.getAllWindows().find(w=>w.id!==first.id&&w.id!==second.id);assert(oauth);assert.equal(oauth.webContents.session,normalSession);
 await frame.executeJavaScript('harkCard.pop()');await until('pop-out tracked',()=>one.service.diagnostics().contents===4);assert.equal(await js(first,'kinan.harkState()'),false);
 await page.executeJavaScript('void (window.onbeforeunload=()=>true)');assert.equal((await manager.stop(one.id)).ok,true);
 assert(page.isDestroyed()&&frame.isDestroyed()&&oauth.isDestroyed());assert.equal(one.getCard(),null);assert.equal(one.service.diagnostics().contents,0);assert.equal(await js(first,'kinan.harkState()'),false);
 assert(!first.contentView.children.includes(card.frame)&&!first.contentView.children.includes(card.view),'Stopped native views are detached');assert.equal(two.service.diagnostics().contents,2,'Other window is unaffected');
 assert.equal((await normalSession.cookies.get({name:'hark-fixture'}))[0].value,'normal-retained');assert.equal((await session.defaultSession.cookies.get({name:'browser-fixture'}))[0].value,'browser-retained');
 await open(first);assert.notEqual(one.getCard().view.webContents.id,page.id);assert.equal(one.service.diagnostics().contents,2);assert.equal((await manager.reset(one.id)).error,'unsupported');
 // Destroyed frame/view is recovered as one unit on the next open.
 const crashed=one.getCard().view.webContents,brokenFrame=one.getCard().frame.webContents;brokenFrame.close({waitForBeforeUnload:false});await until('frame failure cleaned',()=>brokenFrame.isDestroyed()&&one.getCard()===null&&one.service.diagnostics().contents===0);assert.equal(await js(first,'kinan.harkState()'),false);await js(first,'kinan.harkToggle()');assert(crashed.isDestroyed());assert.notEqual(one.getCard().view.webContents.id,crashed.id);assert.equal(one.service.diagnostics().contents,2);
 const privateSessions=[];const fromPartition=session.fromPartition;session.fromPartition=function(partition,...args){const value=fromPartition.call(this,partition,...args);if(partition.startsWith('kinan-private-'))privateSessions.push(value);return value};
 const privateWindows=[];
 for(let i=0;i<2;i++){
  const previous=new Set(BrowserWindow.getAllWindows().map(w=>w.id));await js(second,'kinan.private()');let win;await until('private shell',()=>{win=BrowserWindow.getAllWindows().find(w=>!previous.has(w.id)&&w.webContents.getURL().endsWith('/ui/index.html'));return win&&privateSessions[0]});await ready(win);if(!i)await privateSessions[0].protocol.handle('https',fixture);privateWindows.push(win);await open(win);
 }
 session.fromPartition=fromPartition;assert.equal(privateSessions.length,1);
 await privateSessions[0].cookies.set({url:'https://app.hark.com/',name:'private-fixture',value:'private-one'});
 assert.equal((await privateSessions[0].cookies.get({name:'private-fixture'})).length,1);assert.equal((await normalSession.cookies.get({name:'private-fixture'})).length,0);assert.equal((await privateSessions[0].cookies.get({name:'hark-fixture'})).length,0);
 for(let i=0;i<2;i++)assert.equal(instances.get(privateWindows[i].id).getCard().view.webContents.session,privateSessions[0]);
 const privateOne=instances.get(privateWindows[0].id),privatePage=privateOne.getCard().view.webContents;
 const stopping=manager.stop(privateOne.id);privateWindows[0].close();await stopping;await until('private scope removed',()=>!manager.list().some(s=>s.id===privateOne.id));assert(privatePage.isDestroyed());assert.equal(privateOne.service.diagnostics().contents,0);assert.equal(two.service.diagnostics().contents,2);
 privateWindows[1].close();await until('second private cleaned',()=>instances.get(privateWindows[1].id).service.diagnostics().contents===0);
 const oldSecond=two.getCard().view.webContents;second.close();await until('normal scope cleaned',()=>!manager.list().some(s=>s.id===two.id));assert(oldSecond.isDestroyed());assert.equal(one.service.diagnostics().contents,2);
 assert.equal((await normalSession.cookies.get({name:'hark-fixture'}))[0].value,'normal-retained');assert.equal((await js(first,'kinan.adblockStatus()')).enabled,true);assert.equal((await js(first,'kinan.videoSkipSettings()')).enabled,true);
 await manager.stop(one.id);assert.equal(one.service.diagnostics().contents,0);
 console.log('PASS Hark lifecycle Electron: lazy one-per-window service, native frame hide/pop-out/OAuth, awaited destruction and detachment, retained sign-in cookies, broken-frame recovery, shared ephemeral private session, close/stop race and unchanged peer services.');
 clearTimeout(deadline);await pause(150);app.exit(0);
 }catch(error){console.error('FAIL Hark lifecycle Electron:',error.stack);clearTimeout(deadline);await pause(150);app.exit(1)}})();
