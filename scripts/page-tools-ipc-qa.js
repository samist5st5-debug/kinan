'use strict';
// Behaviour of the page tools IPC module on its own (moved out of main.js): translate hands the active tab to the page
// translation controller, reader mode toggles, reader preferences are validated and saved, app icons are refreshed, the version is reported.
const assert=require('node:assert/strict');
const {registerPageToolsIpc}=require('../electron/page-tools-ipc.js');
(async()=>{
 const channels={},events=[];let store={language:'en',readerPrefs:{},apps:[{iconVersion:3},{iconVersion:5}]};
 const cache=new Map([['x',1]]);
 const neverSites=['a.example','b.example'];
 const translateHint={info:async p=>{events.push('hint:'+p.activeId);return null},download:async(p,lang,url)=>{events.push('pack:'+lang+':'+url);return {ok:true}},cancel:lang=>{events.push('cancel:'+lang);return true},never:url=>{events.push('never:'+url);return true},
  neverList:()=>neverSites.slice(),forget:host=>{const i=neverSites.indexOf(host);if(i<0)return false;neverSites.splice(i,1);return true}};
 const sent=[];
 const translationModels={list:()=>({builtIn:{lang:'ar',with:'en',builtIn:true},packs:[{lang:'fr'}],total:5,folder:'/packs'}),catalog:async()=>({ok:true,languages:[{lang:'fr'}]}),
  install:async(lang,send)=>{send({lang,received:1,total:2});return {ok:true}},remove:lang=>lang!=='ar'&&lang!=='en'};
 const pageTranslation={isTranslated:()=>false,toggle:async(p,t,lang)=>{events.push('translate:'+(t?t.id:'none')+':'+lang);return t?'translated':false}};
 registerPageToolsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,pageTranslation,translateHint,translationModels,translateInto:()=>store.translation?.target||store.language,openPacksFolder:async()=>{events.push('open:packs');return true},APPLICATION_VERSION:'9.9.9',appIconCache:cache,applyReaderPrefs:async()=>{events.push('apply')},
  enterReader:async(p,t)=>{events.push('enter:'+t.id);return{ok:true}},exitReader:(p,t)=>{events.push('exit:'+t.id);return true},persistSoon:()=>events.push('save'),refreshMissingAppIcons:async()=>{events.push('icons')}});
 assert.deepEqual(Object.keys(channels).sort(),['app-icon-refresh','app-version','reader-prefs','reader-prefs-set','reader-summarize','reader-summary-cancel','reader-toggle','translate-hint','translate-hint-cancel','translate-hint-download','translate-hint-never','translate-never-site-remove','translate-packs-catalog','translate-packs-install','translate-packs-list','translate-packs-open-folder','translate-packs-remove','translate-page','translate-settings','translate-settings-set'],'the six channels from the move, the four of the translation hint and the eight of Settings › translation, and the two reader summary commands');
 assert.equal(channels['app-version'](),'9.9.9');
 const win={tabs:[{id:1,url:'https://example.com/page'}],activeId:1};
 assert.equal(await channels['translate-page'](win,'original'),'restored');
 assert.equal(events.length,0,'show original cannot start a translation on a reloaded page');
 assert.equal(await channels['translate-page'](win),'translated');assert.equal(events[0],'translate:1:en','the active tab and the interface language go to the controller');
 assert.equal(await channels['translate-page']({tabs:[],activeId:9}),false,'no tab, no translation');
 events.length=0;assert.equal(await channels['translate-hint'](win),null);assert.deepEqual(await channels['translate-hint-download'](win,'fr','https://example.com/page'),{ok:true});
 assert.equal(channels['translate-hint-cancel'](win,'fr'),true);assert.equal(channels['translate-hint-never']({...win,private:true},'https://example.com/'),false,'a private window keeps no site');
 assert.equal(channels['translate-hint-never'](win,'https://example.com/'),true);
 assert.deepEqual(events,['hint:1','pack:fr:https://example.com/page','cancel:fr','never:https://example.com/']);
 // Settings › Language and translation.
 assert.deepEqual(channels['translate-settings'](win),{settings:{target:'',always:[],never:[],google:true,selection:true},neverSites:['a.example','b.example']},'defaults: interface language, Google on, selection on');
 events.length=0;
 assert.deepEqual(channels['translate-settings-set'](win,{target:'fr',always:['de','DE','x!'],never:['de','it'],google:false,selection:false,bogus:1}),
  {target:'fr',always:[],never:['de','it'],google:false,selection:false},'one patch: a language put on never leaves always, junk dropped');
 assert.deepEqual(store.translation,{target:'fr',always:[],never:['de','it'],google:false,selection:false});assert.deepEqual(events,['save']);
 assert.deepEqual(channels['translate-settings-set'](win,{always:['it']}).never,['de'],'a language put on always leaves never');
 assert.equal(channels['translate-settings-set']({...win,private:true},{google:true}),false,'a private window changes nothing');assert.equal(store.translation.google,false);
 events.length=0;assert.equal(await channels['translate-page'](win),'translated');assert.equal(events[0],'translate:1:fr','translate goes into the chosen target');
 assert.equal(channels['translate-never-site-remove'](win,'a.example'),true);assert.deepEqual(neverSites,['b.example']);assert.equal(channels['translate-never-site-remove'](win,'zz.example'),false);
 assert.equal(channels['translate-never-site-remove']({...win,private:true},'b.example'),false);
 assert.equal(channels['translate-packs-list'](win).builtIn.builtIn,true);assert.equal((await channels['translate-packs-catalog'](win)).ok,true);
 const sendWin={...win,win:{isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(ch,v)=>sent.push([ch,v])}}};
 assert.deepEqual(await channels['translate-packs-install'](sendWin,'fr'),{ok:true});assert.deepEqual(sent,[['kinan:translate-pack-progress',{lang:'fr',received:1,total:2}]],'progress reaches the window');
 assert.deepEqual(await channels['translate-packs-install']({...win,private:true},'fr'),{ok:false,error:'private'});
 assert.equal(channels['translate-packs-remove'](win,'ar'),false,'the built-in pair is never removed');
 assert.equal(channels['translate-packs-remove'](win,'fr'),true);assert.equal(store.translation.target,'','removing the target language falls back to the interface language');
 assert.equal(channels['translate-packs-remove']({...win,private:true},'de'),false);
 events.length=0;assert.equal(await channels['translate-packs-open-folder'](win),true);assert.deepEqual(events,['open:packs']);
 store.translation=undefined;
 events.length=0;assert.deepEqual(await channels['reader-toggle'](win),{ok:true});assert.deepEqual(events,['enter:1']);
 win.tabs[0].reader={url:'https://example.com/page'};events.length=0;assert.deepEqual(await channels['reader-toggle'](win),{ok:true});assert.deepEqual(events,['exit:1']);assert.deepEqual(await channels['reader-toggle']({tabs:[],activeId:2}),{ok:false});
 events.length=0;const prefs=await channels['reader-prefs-set']({},{fontSize:'not-a-size',bogus:true});assert.equal(JSON.stringify(prefs),JSON.stringify(channels['reader-prefs']()),'saved preferences are the normalised ones');assert(!('bogus' in prefs));assert.deepEqual(events,['save','apply']);
 await channels['reader-prefs-set']({},'not an object');
 assert.equal(await channels['app-icon-refresh']({private:true}),false);assert.equal(cache.size,1,'private windows clear nothing');
 assert.equal(await channels['app-icon-refresh']({private:false}),true);assert.equal(cache.size,0);assert.deepEqual(store.apps.map(a=>a.iconVersion),[0,0]);assert.equal(events.at(-1),'icons');
 console.log('PASS page tools IPC module: six channels as before plus the four of the translation hint (private windows keep no site) and the eight of Settings › translation (target, always/never lists, Google and selection switches, never-sites, models list/catalog/install with progress/remove with the built-in protected/folder; private windows change nothing), translate goes to the page translation controller, reader toggle both ways, preferences normalised then saved and applied, app icons refreshed except in private windows, version reported.');
})().catch(error=>{console.error(error);process.exitCode=1});
