'use strict';
// navigator.permissions.query in website tabs (hark/permissions): Electron's permission check handler can only answer
// true or false, so a site with no saved answer read "denied" although KINAN would ask on request. The answer a page
// sees comes from one decision (downloads-controller.js permissionState): "granted" when allowed, "denied" when
// blocked or never askable, "prompt" when KINAN would ask. The page channel answers only a tab's own page.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createDownloadsController}=require('../electron/downloads-controller.js');
const harness=require('./page-channels-harness.js');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8').replace(/\r\n/g,'\n');

const store={sitePermissions:{'https://blocked.test':{geolocation:'block',media:'block'},'https://allowed.test':{geolocation:'allow',notifications:'allow'}}};
const privateSession={},privateAnswers={'https://quiet.test|notifications':'block','https://yes.test|notifications':'allow'};
const ASKABLE=new Set(['notifications','geolocation','media','clipboard-read']);
const permissionPrompt={ASKABLE,saved:(ses,origin,permission)=>{const kept=store.sitePermissions?.[origin]?.[permission];if(kept)return kept;return ses===privateSession?privateAnswers[origin+'|'+permission]:undefined}};
const uiContents={id:77,isDestroyed:()=>false};
const profiles=new Map([[1,{ui:{webContents:uiContents}}]]);
const ctl=createDownloadsController({getStore:()=>store,app:{getPath:()=>'/tmp'},dialog:{},permissionPrompt,forcedImageDownloads:new Map(),forcedPositions:new Map(),
 mediaCatalog:{observe(){}},nativeText:k=>k,noteDownloadRoute(){},notify(){},persist(){},persistentSession:{},profiles,recoverForcedDownload(){},safeWebURL:()=>true});
assert.equal(typeof ctl.permissionState,'function','the downloads controller exposes the decision a page query reads');
assert.equal(ctl.permissionState({id:5},'https://new.test','geolocation'),'denied','before any session is prepared nothing is offered');
const fakeSession={on(){},webRequest:{onResponseStarted(){}},setPermissionCheckHandler(fn){this.check=fn},setPermissionRequestHandler(fn){this.request=fn}};ctl.setupDownloads(fakeSession);
assert.equal(fakeSession.check({id:5},'geolocation','https://new.test'),false,'Chromium check unchanged: nothing saved is not granted');
const tab={id:5,session:{}},state=(origin,name,wc=tab)=>ctl.permissionState(wc,origin,name);
assert.equal(state('https://new.test','geolocation'),'prompt','no saved answer: the site reads prompt, as KINAN asks on request');
assert.equal(state('https://new.test','notifications'),'prompt');
assert.equal(state('https://new.test','camera'),'prompt','camera and microphone are KINAN media');
assert.equal(state('https://new.test','microphone'),'prompt');
assert.equal(state('https://new.test','clipboard-read'),'prompt');
assert.equal(state('https://blocked.test','geolocation'),'denied','a saved block reads denied');
assert.equal(state('https://blocked.test','camera'),'denied');
assert.equal(state('https://blocked.test','notifications'),'prompt','a block for one permission does not cover another');
assert.equal(state('https://allowed.test','geolocation'),'granted','a saved allow reads granted');
assert.equal(state('https://allowed.test','notifications'),'granted');
assert.equal(state('https://new.test','midi'),'denied','a permission KINAN never asks about stays denied');
assert.equal(state('https://new.test','push'),'denied');
assert.equal(state('file:///C:/x.html','geolocation'),'denied','only web origins are asked');
assert.equal(state('','geolocation'),'denied');
assert.equal(state('not a url','geolocation'),'denied');
assert.equal(state('https://new.test','geolocation',uiContents),'denied','KINAN own chrome is never a website');
const privateTab={id:6,session:privateSession};
assert.equal(state('https://quiet.test','notifications',privateTab),'denied','a private window block (session only) reads denied');
assert.equal(state('https://yes.test','notifications',privateTab),'granted','a private window allow reads granted');
assert.equal(state('https://quiet.test','notifications'),'prompt','a private answer never leaks into a normal window');

// The page channel: only a tab's own page, only the five names a page can ask about, the frame's own origin.
const listeners={},sender={id:1,getURL:()=>'https://top.test/'},stranger={id:2,getURL:()=>'https://top.test/'};
const calls=[];
harness(listeners,{store,findPageOwner:s=>s===sender?{p:{private:false},tab:{id:5}}:null},{permissionState:(wc,origin,name)=>{calls.push([wc.id,origin,name]);return origin==='https://blocked.test'?'denied':'prompt'}});
const ask=(name,s=sender,origin='https://frame.test')=>{const e={sender:s,senderFrame:{origin,url:origin+'/x'},returnValue:undefined};listeners['kinan:page-permission-state'](e,name);return e.returnValue};
assert.equal(typeof listeners['kinan:page-permission-state'],'function','the page channel is registered');
assert.equal(ask('geolocation'),'prompt');assert.deepEqual(calls.at(-1),[1,'https://frame.test','geolocation'],'the asking frame origin is used (embedded frames)');
assert.equal(ask('camera',sender,'https://blocked.test'),'denied');
const before=calls.length;
assert.equal(ask('geolocation',stranger),'denied','a sender that is not a tab page reads denied (Hark, helpers): unchanged');
assert.equal(ask('midi'),'denied','an unknown name is refused before any lookup');
assert.equal(ask({name:'geolocation'}),'denied','only a plain name is accepted');
assert.equal(ask('geolocation',sender,'null'),'denied','an opaque origin (sandboxed frame) is refused');
assert.equal(calls.length,before,'refused calls never reach the decision');

// The page side: the query wrapper is installed in every frame through the isolated bridge, keeps Chromium's own
// answer unless it is "denied", and keeps "denied" where Chromium itself refuses (insecure page, frame policy).
const preload=read('electron/page-preload.js');
const every=preload.indexOf('// Permission queries in every frame');
assert(every>0&&every<preload.indexOf("const peekRect="),'the wrapper is installed in the every-frame section');
const block=preload.slice(every,preload.indexOf('\n// END permission queries',every));
assert(block.includes('contextBridge.executeInMainWorld(')&&block.includes("ipcRenderer.sendSync('kinan:page-permission-state'"),'main-world wrapper asks main through the page channel');
assert(/status\.state!=='denied'/.test(block)||/native!=='denied'/.test(block),'only a denied answer is ever reconsidered');
assert(block.includes('isSecureContext')&&block.includes('allowsFeature'),'insecure pages and frames without the permission policy keep denied');
console.log('PASS permission query: prompt until answered, denied when blocked, granted when allowed; private answers stay private; page channel owner-checked; every frame wrapped.');
