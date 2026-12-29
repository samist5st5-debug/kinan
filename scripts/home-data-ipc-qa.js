'use strict';
// Behaviour of the home data IPC module on its own: prayer and weather pass through, and the «My clubs» channels
// (followed teams, standings, team lists, search, crests) pass their arguments unchanged to one league service.
const assert=require('node:assert/strict');
const {registerHomeDataIpc}=require('../electron/home-data-ipc.js');
(async()=>{
 const saved={};
 const channels={},calls=[];let starts=0,service=null;
 const league=()=>{if(!service){starts++;service={get:async f=>{calls.push(['get',f]);return {follows:f}},standings:async s=>{calls.push(['standings',s]);return {slug:s}},
  teams:async s=>{calls.push(['teams',s]);return {slug:s,teams:[]}},search:async q=>{calls.push(['search',q]);return {query:q,teams:[]}},crestSources:key=>{calls.push(['crest',key]);return []}}}return service};
 registerHomeDataIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=fn},league,
  weatherService:{getWeather:async place=>({temp:31,place}),searchCity:async()=>({ok:true,results:[{name:'جدة',country:'السعودية',countryCode:'SA',latitude:21.49,longitude:39.19,timezone:'Asia/Riyadh',admin1:'مكة',extra:1},{name:'bad',latitude:500,longitude:0,timezone:'Asia/Riyadh'}]})},
  storeWriter:{update:({apply})=>{apply(saved);return{ok:true}}},notifyAll(){},deviceLocation:{resolve:async o=>({ok:true,...o})},
  prayerSchedule:async()=>({fajr:'04:30'}),serviceFetch:async()=>{throw Error('no network in this test')},crestDir:null});
 assert.deepEqual(Object.keys(channels).sort(),['league-crest','league-data','league-search','league-standings','league-teams','prayer-timings','weather-city-search','weather-city-set','weather-data','weather-locate'],'ten home data channels');
 assert.equal(starts,0,'the league service starts only when a channel is used');
 assert.deepEqual(await channels['prayer-timings']({}),{fajr:'04:30'});assert.deepEqual(await channels['weather-data']({}),{temp:31,place:{}},'no place means the detected city');
 assert.deepEqual(await channels['weather-data']({},{latitude:21.5,longitude:39.2,city:'جدة',country:'x',extra:1}),{temp:31,place:{latitude:21.5,longitude:39.2,city:'جدة',country:'x'}},'a chosen city passes only its place');
 assert.deepEqual(await channels['weather-data']({},{latitude:200,longitude:0}),{temp:31,place:{}},'coordinates out of range are dropped');
 assert.deepEqual(await channels['weather-locate']({},'yes'),{ok:true,position:null,language:'ar'},'no Windows position: the device decides');
 assert.deepEqual(await channels['weather-locate']({},{latitude:24.7,longitude:46.7,city:'x'}),{ok:true,position:{latitude:24.7,longitude:46.7},language:'ar'},'a Windows position passes as checked numbers only');
 assert.deepEqual(await channels['weather-locate']({},{latitude:95,longitude:0}),{ok:true,position:null,language:'ar'},'a position out of range is dropped');
 const city={city:'جدة',country:'السعودية',countryCode:'SA',latitude:21.49,longitude:39.19,timezone:'Asia/Riyadh'};
 assert.deepEqual(await channels['weather-city-search']({},'jed'),{ok:true,results:[{...city,region:'مكة'}]},'only usable cities, only the needed fields');
 assert.deepEqual(await channels['weather-city-set']({private:true},city),{ok:false,error:'private'});assert.deepEqual(saved,{},'a private window writes nothing');
 assert.deepEqual(await channels['weather-city-set']({},{...city,latitude:500}),{ok:false,error:'invalid'});
 assert.deepEqual(await channels['weather-city-set']({},city),{ok:true,city});assert.deepEqual(saved,{weatherCity:city});
 await channels['weather-city-set']({},null);assert.equal(saved.weatherCity,null,'null returns to the automatic place');
 const follows=[{id:'929',league:'ksa.1'},{id:'655',league:'fifa.worldq.afc'}];
 assert.deepEqual(await channels['league-data']({},follows),{follows});
 assert.deepEqual(await channels['league-standings']({},'eng.1'),{slug:'eng.1'});
 assert.deepEqual(await channels['league-teams']({},'ksa.1'),{slug:'ksa.1',teams:[]});
 assert.deepEqual(await channels['league-search']({},'barcelona'),{query:'barcelona',teams:[]});
 assert.equal(await channels['league-crest']({},'t:929:d'),'','a crest with no allowed source is empty, never an error');
 assert.equal(starts,1,'one league service serves every channel');
 assert.deepEqual(calls,[['get',follows],['standings','eng.1'],['teams','ksa.1'],['search','barcelona'],['crest','t:929:d']],'arguments reach the service unchanged');
 console.log('PASS home data IPC module: prayer passes through; weather takes only a checked place and the device position; My clubs data, standings, teams, search and crests use one on-demand league service.');
})().catch(error=>{console.error(error);process.exitCode=1});
