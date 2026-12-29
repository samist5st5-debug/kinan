'use strict';
// Video subtitles IPC (Settings › Add-ons › Arabic subtitles, and the state of the current tab). The page itself has no
// channel: main reaches it in an isolated world (video-subtitles-page.js). Keys and the OpenSubtitles sign-in come IN
// through video-subtitles-set and are never sent back out: every answer is publicSettings(), which says only whether
// each one is set. A private window is refused every change (channel-policy.js).
const SUBS=require('./video-subtitles.js');

// handle(name,fn)   main's channel wrapper;  getSettings()/saveSettings(next)  store.videoSubtitles
// secrets  the encrypted secret store;  getService()  the running service;  liveContents(tab)  a tab's page if alive
function registerVideoSubtitlesIpc({handle,getSettings,saveSettings,secrets,getService,liveContents}){
 const answer=()=>SUBS.publicSettings(getSettings(),secrets.read(),secrets.available());
 handle('video-subtitles-settings',()=>answer());
 handle('video-subtitles-set',async(p,patch)=>{
  if(!patch||typeof patch!=='object'||Array.isArray(patch))return {ok:false,error:'invalid'};
  const secretPatch={};
  for(const field of ['subdlKey','osKey','osUser','osPassword'])if(typeof patch[field]==='string')secretPatch[field]=patch[field];
  if(Object.keys(secretPatch).length){const r=await secrets.write(secretPatch);if(!r.ok)return {ok:false,error:r.error,settings:answer()}}
  const next=SUBS.applyPatch(getSettings(),patch);
  if(!saveSettings(next))return {ok:false,error:'save-failed',settings:answer()};
  getService()?.settingsChanged();
  return {ok:true,settings:answer()};
 });
 handle('video-subtitles-clear-cache',()=>({ok:!!getService()?.clearCache()}));
}
module.exports={registerVideoSubtitlesIpc};
