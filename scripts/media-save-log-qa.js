'use strict';
// Exercise the two real media-save error paths with fake paths and no downloads.
const assert=require('node:assert/strict');
const {createPageActions}=require('../electron/page-actions');
const eventLog=[];
const syntheticPath=String.raw`D:\Synthetic Person\private video.mp4`;
const link='https://media.invalid/video.mp4',playlist='https://media.invalid/clip.m3u8';
const osError=Object.assign(new Error('open '+syntheticPath+' https://example.invalid/?token=synthetic'),{code:'EACCES'});
let error=osError;
const wc={id:42,isDestroyed:()=>false,getURL:()=>link,getTitle:()=>'fixture',downloadURL(){throw error}};
const p={win:{isDestroyed:()=>false,webContents:{send:(...args)=>eventLog.push(args)}}};
const t={view:{webContents:wc}};p.tabs=[t];
const page=createPageActions({getStore:()=>({}),forcedImageDownloads:new Map(),mediaCatalog:{list:()=>[]},
 sessionFetch:async()=>{throw error},trackDownload:()=>{assert.fail('No synthetic media should be written')}});
(async()=>{
 const messages=[],warn=console.warn;console.warn=(...args)=>messages.push(args);
 try{
  assert.equal(await page.saveMedia(p,t,link),false);
  assert.deepEqual(messages.shift(),['Media save failed:','EACCES']);
  assert.equal(await page.saveTracks(p,t,link,'https://media.invalid/audio.mp4'),false);
  assert.deepEqual(messages.shift(),['Media save failed:','EACCES']);
  assert.deepEqual(eventLog.splice(0),[['kinan:media-save-error','mediaSaveFailed'],['kinan:media-save-error','mediaSaveFailed']]);
  error=Error('media-encrypted');
  assert.equal(await page.saveMedia(p,t,playlist),false);
  assert.deepEqual(messages.shift(),['Media save failed:','UNKNOWN']);
  assert.deepEqual(eventLog,[['kinan:media-save-error','mediaSaveDrm']]);
  assert.deepEqual(messages,[]);
 }finally{console.warn=warn}
 console.log('PASS media save warnings: system code only; private path absent; ordinary and DRM notices preserved.');
})().catch(e=>{console.error(e);process.exitCode=1});
