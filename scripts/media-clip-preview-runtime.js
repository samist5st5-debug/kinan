'use strict';
/* Media panel clip preview (owner 2026-12-12): the clip is previewed in the page's own player. Real Electron page with a
   real 8-second video: the panel channel finds it, reads its time and length, seeks it, and plays only the chosen range. */
const {app,BrowserWindow}=require('electron');
const path=require('node:path'),assert=require('node:assert/strict');
const {registerMediaPanelIpc}=require('../electron/media-panel-ipc.js');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
const handlers={};
registerMediaPanelIpc({handle:(n,f)=>{handlers[n]=f},mediaCatalog:{list:()=>[]},saveMedia:async()=>false,clipRecorder:null,
 sessionFetch:async()=>({ok:false}),nativeImage:{},dialog:{},app});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:400,height:300,webPreferences:{sandbox:true,contextIsolation:true}});
 const video='file://'+path.join(__dirname,'fixtures/media/clip-preview.webm').replace(/\\/g,'/');
 const page=path.join(require('node:os').tmpdir(),'kinan-clip-preview.html');
 require('node:fs').writeFileSync(page,'<!doctype html><body style="margin:0"><div style="height:900px"></div><video muted src="'+video+'"></video></body>');
 await win.loadFile(page);
 await win.webContents.executeJavaScript('new Promise(r=>{const v=document.querySelector("video");if(v.readyState>=1)r();else v.onloadedmetadata=()=>r()})',true);
 const p={activeId:1,tabs:[{id:1,view:{webContents:win.webContents}}]};
 const call=a=>handlers['media-panel-video-control'](p,a);
 const where=await call({action:'where',url:'https://elsewhere.example/stream.m3u8'});
 assert.equal(where.ok,true,'finds the page video even when the item is a stream address');assert.ok(Math.abs(where.duration-8)<0.6,'length '+where.duration);
 const seek=await call({action:'seek',at:5});assert.equal(seek.ok,true);
 await wait(300);let now=await call({action:'where'});assert.ok(Math.abs(now.time-5)<0.3,'seeked to 5, at '+now.time);
 const play=await call({action:'play-range',start:2,end:3});assert.equal(play.ok,true);
 await wait(400);now=await call({action:'where'});assert.equal(now.paused,false,'plays the range');
 await wait(2200);now=await call({action:'where'});
 assert.equal(now.paused,true,'pauses at the end of the range');assert.ok(now.time>=2.9&&now.time<3.6,'stopped near 3s, at '+now.time);
 const scrolled=await win.webContents.executeJavaScript('scrollY',true);assert.ok(scrolled>0,'scrolled the player into view');
 await call({action:'play-range',start:0,end:6});await wait(300);now=await call({action:'pause'});assert.equal(now.paused,true,'close pauses the page video');
 const none=await (async()=>{await win.loadURL('data:text/html,<p>no video</p>');return call({action:'where'})})();assert.equal(none.ok,false,'no player: says so');
 const ui=require('node:fs').readFileSync(path.join(__dirname,'../ui/media-panel.js'),'utf8');
 for(const k of['mediaClipFromNow','mediaClipToNow','mediaClipLoop'])assert.ok(ui.includes("'"+k+"'"),k+' button');
 console.log('media-clip-preview-runtime: PASS (finds the page video, length, seek, plays only the range, scrolls into view, pause, no player)');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
