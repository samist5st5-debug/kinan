'use strict';
// Behaviour of the video-skip IPC module on its own (moved out of main.js): the add-on settings,
// changing settings only through the service manager (and never from a private window), the state of the current video,
// the jump to a highlight (only for the same video, never for a paused or excluded one), and external extensions refused.
const assert=require('node:assert/strict');
const {registerVideoSkipIpc}=require('../electron/video-skip-ipc.js');
const VIDEO_SKIP=require('../electron/video-skip.js');
(async()=>{
 const channels={};let settings=VIDEO_SKIP.normalize({}),updates=[],requests=[],invalidated=[];
 const services={updateSettings:async(id,patch)=>{updates.push([id,patch]);if(patch.fail)return{ok:false,error:'save-failed'};settings=VIDEO_SKIP.normalize({...settings,...patch});return{ok:true}}};
 const VIDEO='dQw4w9WgXcQ';const sent=[];
 const wc={id:11,destroyed:false,url:'https://www.youtube.com/watch?v='+VIDEO,isDestroyed(){return this.destroyed},getURL(){return this.url},send:(channel,payload)=>sent.push([channel,payload])};
 const tab={id:1,url:wc.url,view:{webContents:wc}};
 const videoSkipStates=new Map(),videoSkipChannels=new Map();
 const service={invalidate:id=>invalidated.push(id)};
 registerVideoSkipIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},services,videoSkipSettings:()=>settings,liveContents:t=>t?.view?.webContents&&!t.view.webContents.isDestroyed()?t.view.webContents:null,
  videoSkipStates,videoSkipChannels,requestVideoSkip:(target,payload)=>{requests.push([target.id,payload])},getVideoSkipService:()=>service});
 const expected=['video-skip-settings','video-skip-set','video-skip-current','video-skip-jump'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'four channels: no add-on list or external extension channel');
 const normal={private:false,tabs:[tab],activeId:1},priv={private:true,tabs:[tab],activeId:1};
 // Settings.
 assert.deepEqual(channels['video-skip-settings'](),settings);
 // Setting: only objects, never private, only through the service manager.
 for(const bad of [null,undefined,'x',[],5])assert.deepEqual(await channels['video-skip-set'](normal,bad),{ok:false,error:'private-or-invalid'});
 assert.deepEqual(await channels['video-skip-set'](priv,{enabled:false}),{ok:false,error:'private-or-invalid'});assert.equal(updates.length,0,'nothing reached the manager');
 const set=await channels['video-skip-set'](normal,{notify:false});assert.equal(set.ok,true);assert.deepEqual(updates.at(-1),['kinan.video-skip',{notify:false}]);assert.equal(set.settings.notify,false);
 assert.deepEqual(await channels['video-skip-set'](normal,{fail:true}),{ok:false,error:'save-failed'});
 // Current video: asks for segments once, without waiting; refresh invalidates the cache first.
 let state=channels['video-skip-current'](normal);assert.equal(state.supported,true);assert.equal(state.videoId,VIDEO);assert.equal(state.status,'loading');assert.deepEqual(requests,[[11,{videoId:VIDEO,channelId:''}]]);
 videoSkipStates.set(11,{videoId:VIDEO,status:'ready',remote:[]});requests.length=0;channels['video-skip-current'](normal);assert.equal(requests.length,0,'no second request while the state is known');
 channels['video-skip-current'](normal,{refresh:true});assert.deepEqual(invalidated,[VIDEO]);assert.equal(requests.length,1);
 wc.url='https://example.com/';tab.url=wc.url;state=channels['video-skip-current'](normal);assert.equal(state.supported,false);assert.equal(state.status,'unsupported');wc.url='https://www.youtube.com/watch?v='+VIDEO;tab.url=wc.url;
 // Private lookup stays disabled; no shared settings, remote request or segment cache is exposed.
 requests.length=0;invalidated.length=0;
 assert.equal(channels['video-skip-settings'](priv).enabled,false);
 assert.equal(channels['video-skip-current'](priv,{refresh:true}).status,'disabled');
 assert.deepEqual(requests,[]);assert.deepEqual(invalidated,[]);assert.equal(await channels['video-skip-jump'](priv,{}),false);
 // Jump: only for supported, enabled, unpaused, non-excluded videos with a matching segment; the page is sent the time.
 const segment={UUID:'u1',category:'poi_highlight',actionType:'poi',segment:[42,42]};
 videoSkipStates.set(11,{videoId:VIDEO,status:'ready',remote:[segment]});
 assert.equal(await channels['video-skip-jump'](normal,{}),true,'the highlight is found without a key');assert.deepEqual(sent.at(-1),['kinan:video-skip-jump',{videoId:VIDEO,time:42,key:'u1'}]);
 assert.equal(await channels['video-skip-jump'](normal,{key:'nope'}),false,'an unknown key jumps nowhere');
 videoSkipChannels.set(11,'UC'+'a'.repeat(22));settings=VIDEO_SKIP.normalize({excludedChannels:['UC'+'a'.repeat(22)]});assert.equal(await channels['video-skip-jump'](normal,{}),false,'an excluded channel is not jumped');
 settings=VIDEO_SKIP.normalize({disabledVideos:[VIDEO]});assert.equal(await channels['video-skip-jump'](normal,{}),false,'a paused video is not jumped');
 settings=VIDEO_SKIP.normalize({enabled:false});assert.equal(await channels['video-skip-jump'](normal,{}),false,'a disabled add-on does nothing');settings=VIDEO_SKIP.normalize({});videoSkipChannels.delete(11);
 wc.destroyed=true;assert.equal(await channels['video-skip-jump'](normal,{}),false,'a destroyed page is not touched');wc.destroyed=false;
 // External extensions are refused, whatever the old page asks.
 for(const name of ['extensions-list','extension-store-install','extension-store-open','extension-add','extension-remove','extension-open'])assert.equal(channels[name],undefined,name+' has no channel at all');
 console.log('PASS video-skip IPC module: four channels (no add-on list, no external extension channels), settings only through the service manager and never private, current video state with one request, refresh invalidation, jump rules (same video, not paused/excluded/disabled/destroyed), external extensions refused.');
})().catch(error=>{console.error(error);process.exitCode=1});
