'use strict';
const VIDEO=require('./video-skip.js');
const {createResourceScope}=require('./service-lifecycle.js');
function createSponsorBlockService({fetcher,getSettings,saveSettings,findOwner,publish,settingsChanged=()=>{},states=new Map(),channels=new Map(),onContentsDisposed=()=>{}}){
 const client=VIDEO.createClient(fetcher),tabs=new Map();let active=false,generation=0;
 const settings=()=>VIDEO.normalize(getSettings());
 function cancelRequest(tab){tab.request?.dispose();tab.request=null}
 function disposeContents(id){
  const tab=tabs.get(id);if(tab){tabs.delete(id);cancelRequest(tab);tab.resources.dispose()}
  states.delete(id);channels.delete(id);onContentsDisposed(id);
 }
 function bind(wc,owner){
  let tab=tabs.get(wc.id);if(tab)return tab;
  const resources=createResourceScope();
  tab={wc,windowId:owner.p.win.id,tabId:owner.tab.id,resources,request:null};tabs.set(wc.id,tab);
  resources.on(wc,'destroyed',()=>disposeContents(wc.id));
  function navigate(url,sameDocument,isMainFrame){
   if(isMainFrame===false)return;
   const id=VIDEO.youtubeVideoId(url);
   if(!id){disposeContents(wc.id);return}
   if(!sameDocument||id!==states.get(wc.id)?.videoId){cancelRequest(tab);states.delete(wc.id)}
  }
  resources.on(wc,'did-start-navigation',(_event,url,sameDocument,isMainFrame)=>navigate(url,sameDocument,isMainFrame));
  resources.on(wc,'did-navigate-in-page',(_event,url,isMainFrame)=>navigate(url,true,isMainFrame));
  return tab;
 }
 function cancel(){generation++;for(const tab of tabs.values())cancelRequest(tab);client.abortAll();states.clear()}
 function stop(){active=false;cancel();for(const id of [...tabs.keys()])disposeContents(id)}
 function commit(next){return saveSettings(next)!==false}
 async function request(wc,payload={}){
  if(!wc||wc.isDestroyed())return;
  const owner=findOwner(wc),videoId=VIDEO.youtubeVideoId(wc.getURL());
  if(!owner||!videoId||payload.videoId!==videoId)return;
  const previous=states.get(wc.id),requestToken=Number.isSafeInteger(payload.requestToken)&&payload.requestToken>=0?payload.requestToken:previous?.requestToken||0;
  const channelId=typeof payload.channelId==='string'&&/^UC[A-Za-z0-9_-]{22}$/.test(payload.channelId)?payload.channelId:'';
  if(channelId)channels.set(wc.id,channelId);else channels.delete(wc.id);
  const config=settings(),paused=config.disabledVideos.includes(videoId),excluded=!!channelId&&config.excludedChannels.includes(channelId);
  // The shell can prefetch before the page's first request. Adopt that request
  // rather than starting a second transfer of the same video.
  if(active&&config.enabled&&previous?.videoId===videoId&&previous.requestToken===0&&requestToken>0&&['loading','ready','empty'].includes(previous.status)&&!paused&&!excluded){
   previous.requestToken=requestToken;publish(wc,previous);return;
  }
  const entry={videoId,requestToken,remote:[],status:'loading'};states.set(wc.id,entry);
  let tab;
  if(active&&config.enabled){tab=bind(wc,owner);cancelRequest(tab)}
  if(!active||!config.enabled)entry.status='disabled';else if(paused)entry.status='paused';else if(excluded)entry.status='excluded';
  publish(wc,entry);if(entry.status!=='loading')return;
  const resources=createResourceScope(),epoch=generation;tab.request=resources;
  resources.timeout(()=>resources.abort(),10000);
  const current=()=>active&&!resources.signal.aborted&&generation===epoch&&tabs.get(wc.id)===tab&&states.get(wc.id)===entry&&!wc.isDestroyed()&&!!findOwner(wc)&&VIDEO.youtubeVideoId(wc.getURL())===videoId;
  try{
   entry.remote=await client.segments(videoId,config,{signal:resources.signal});
   if(!current())return;
   entry.status=VIDEO.visibleSegments(videoId,config,entry.remote).length?'ready':'empty';
  }catch(error){if(!current()||error?.name==='AbortError')return;entry.status='error'}
  finally{if(tab.request===resources)tab.request=null;resources.dispose()}
  if(active&&generation===epoch&&tabs.get(wc.id)===tab&&states.get(wc.id)===entry&&!wc.isDestroyed()&&findOwner(wc)&&VIDEO.youtubeVideoId(wc.getURL())===videoId)publish(wc,entry);
 }
 function exportSettings(){const config=settings();return{id:'kinan.video-skip',settingsVersion:1,settings:{notify:config.notify,markers:config.markers,notificationSeconds:config.notificationSeconds,modes:config.modes}}}
 function importSettings(data){
  if(!data||data.id!=='kinan.video-skip'||data.settingsVersion!==1||!data.settings||typeof data.settings!=='object'||Array.isArray(data.settings))return{ok:false,error:'invalid-settings'};
  const value=data.settings,allowed=['notify','markers','notificationSeconds','modes'];
  if(Object.keys(value).some(key=>!allowed.includes(key))||['notify','markers'].some(key=>key in value&&typeof value[key]!=='boolean')||('notificationSeconds'in value&&![2,4,6,8].includes(value.notificationSeconds)))return{ok:false,error:'invalid-settings'};
  if('modes'in value&&(!value.modes||typeof value.modes!=='object'||Array.isArray(value.modes)||Object.entries(value.modes).some(([key,mode])=>!VIDEO.CATEGORIES.includes(key)||!['auto','manual','marker','off'].includes(mode))))return{ok:false,error:'invalid-settings'};
  return commit(VIDEO.applyPatch(settings(),value));
 }
 return{start(){active=true},stop,dispose:stop,cancel,request,disposeContents,
  getSettings:settings,updateSettings:patch=>commit(VIDEO.applyPatch(settings(),patch)),reset:()=>commit(VIDEO.applyPatch(settings(),{reset:true})),settingsChanged,exportSettings,importSettings,
  invalidate:videoId=>client.invalidate(videoId),
  disposeTab(windowId,tabId){for(const [id,tab]of tabs)if(tab.windowId===windowId&&tab.tabId===tabId)disposeContents(id)},
  disposeWindow(windowId){for(const [id,tab]of tabs)if(tab.windowId===windowId)disposeContents(id)},
  diagnostics:()=>({active,generation,tabs:tabs.size,pending:client.getPendingCount(),timers:[...tabs.values()].filter(tab=>tab.request).length})};
}
module.exports={createSponsorBlockService};
