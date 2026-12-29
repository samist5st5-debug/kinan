'use strict';
// Video-skip IPC (the built-in SponsorBlock add-on's settings, the controls of the current video and the jump to a highlight;
// external extensions were cancelled and have no channel at all), moved out of main.js with the handler code unchanged. The add-on itself is the\n// managed service kinan.video-skip; publishing results to pages stays in main.js with the service wiring.
const VIDEO_SKIP=require('./video-skip.js');

// handle(name,fn)   main's channel wrapper;  services  the service manager;  videoSkipSettings()  the add-on's saved settings
// liveContents(tab)  the page of a tab if it is alive;  videoSkipStates, videoSkipChannels  per-page state Maps owned by main.js
// requestVideoSkip(wc,payload)  asks the service for a video's segments;  getVideoSkipService()  the service (read when needed)

function registerVideoSkipIpc({handle,services,videoSkipSettings,liveContents,videoSkipStates,videoSkipChannels,requestVideoSkip,getVideoSkipService}){
 handle('video-skip-settings',p=>p?.private?VIDEO_SKIP.normalize({enabled:false}):videoSkipSettings());
 handle('video-skip-set',async(p,patch)=>{
   if(!patch||typeof patch!=='object'||Array.isArray(patch))return{ok:false,error:'private-or-invalid'};
   const result=await services.updateSettings('kinan.video-skip',patch);
   return result.ok?{ok:true,settings:videoSkipSettings()}:{ok:false,error:result.error};
 });
 function videoSkipSnapshot(p){
   const settings=p.private?VIDEO_SKIP.normalize({enabled:false}):videoSkipSettings(),tab=p.tabs.find(t=>t.id===p.activeId),wc=liveContents(tab);
   if(p.private)return{supported:!!VIDEO_SKIP.youtubeVideoId(wc?.getURL()||tab?.url||''),settings,videoId:'',channelId:'',paused:false,excluded:false,status:'disabled',segments:[]};
   const videoId=VIDEO_SKIP.youtubeVideoId(wc?.getURL()||tab?.url||'');
   const channelId=wc?videoSkipChannels.get(wc.id)||'':'';
   const entry=wc?videoSkipStates.get(wc.id):null;
   const paused=settings.disabledVideos.includes(videoId),excluded=!!channelId&&settings.excludedChannels.includes(channelId);
   const supported=!!videoId;
   const status=!supported?'unsupported':!settings.enabled?'disabled':paused?'paused':excluded?'excluded':
     entry?.videoId===videoId?entry.status:'loading';
   const segments=supported&&settings.enabled&&!paused&&!excluded?
     VIDEO_SKIP.visibleSegments(videoId,settings,entry?.videoId===videoId?entry.remote:[]):[];
   return{supported,settings,videoId,channelId,paused,excluded,status,segments};
 }
 handle('video-skip-current',(p,options={})=>{
   const tab=p.tabs.find(t=>t.id===p.activeId),wc=liveContents(tab),videoId=VIDEO_SKIP.youtubeVideoId(wc?.getURL()||'');
   const entry=wc?videoSkipStates.get(wc.id):null;
   if(!p.private&&wc&&videoId&&(options?.refresh===true||!entry||entry.videoId!==videoId)){
     if(options?.refresh===true)getVideoSkipService()?.invalidate(videoId);
     void requestVideoSkip(wc,{videoId,channelId:videoSkipChannels.get(wc.id)||''});
   }
   return videoSkipSnapshot(p); // Controls never wait for the network.
 });
 handle('video-skip-jump',async(p,options={})=>{
   const state=videoSkipSnapshot(p),tab=p.tabs.find(t=>t.id===p.activeId),wc=liveContents(tab);
   if(!state.supported||!wc||!state.settings.enabled||state.paused||state.excluded)return false;
   const selected=typeof options?.key==='string'?state.segments.find(item=>
     (item.UUID||item.category+':'+item.segment.join(':'))===options.key):
     state.segments.find(item=>item.category==='poi_highlight'&&item.actionType==='poi');
   if(!selected)return false;
   const time=selected.actionType==='poi'?selected.segment[0]:selected.segment[1]+.05;
   if(wc.isDestroyed()||VIDEO_SKIP.youtubeVideoId(wc.getURL())!==state.videoId)return false;
   wc.send('kinan:video-skip-jump',{videoId:state.videoId,time,key:selected.UUID||selected.category+':'+selected.segment.join(':')});return true;
 });
}
module.exports={registerVideoSkipIpc};
