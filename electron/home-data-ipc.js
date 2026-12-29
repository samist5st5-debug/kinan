'use strict';
// Home data IPC: prayer times, weather and the device's place, and «My clubs» (followed teams, standings, team lists, search and crests).

// handle(name,fn)   main's channel wrapper (rejects any sender that is not a KINAN window)
// weatherService    weather-service.js; league()   the league service, started on first use; crestDir   the profile's crest cache folder
// The renderer sends only coordinates (and the Windows position it read): numbers are range-checked and text is cut short.
function shortText(x){return typeof x==='string'?x.slice(0,100):''}
function placeOf(v){const o=v&&typeof v==='object'&&!Array.isArray(v)?v:{},lat=Number(o.latitude),lon=Number(o.longitude);
 return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180?{latitude:lat,longitude:lon,city:shortText(o.city),country:shortText(o.country)}:{}}
function registerHomeDataIpc({handle,league,weatherService,deviceLocation,prayerSchedule,serviceFetch,crestDir,uiLanguage=()=>'ar',storeWriter,notifyAll}){
const {cleanCity}=require('./device-location.js');
handle('prayer-timings',async()=>prayerSchedule());
handle('weather-data',async(_p,place)=>weatherService.getWeather(placeOf(place)));
// The Windows position (when the shell could read it) leads; without it the device's zone and region decide.
handle('weather-locate',async(_p,position)=>{const p=placeOf(position);return deviceLocation.resolve({position:p.latitude===undefined?null:{latitude:p.latitude,longitude:p.longitude},language:uiLanguage()==='en'?'en':'ar'})});
const leagueCrests=require('./league-crests.js').createLeagueCrests(async key=>league().crestSources(key),serviceFetch,{dir:crestDir});
// The weather card's city, chosen by the person (null: back to the automatic place). It leads for the weather, the
// prayer times and the price watcher. A private window may search but never changes the saved profile.
handle('weather-city-search',async(_p,query)=>{
 const text=shortText(query).trim();if(!text)return{ok:true,results:[]};
 const found=await weatherService.searchCity(text,{language:uiLanguage()==='en'?'en':'ar'});
 return{ok:!!found?.ok,results:(found?.results||[]).map(r=>({city:r.name,country:r.country,countryCode:r.countryCode,latitude:r.latitude,longitude:r.longitude,timezone:r.timezone,region:r.admin1||''})).filter(r=>cleanCity(r))};
});
handle('weather-city-set',(p,value)=>{
 if(p?.private)return{ok:false,error:'private'};
 const city=value===null?null:cleanCity(value);
 if(value!==null&&!city)return{ok:false,error:'invalid'};
 return storeWriter.update({apply:s=>{s.weatherCity=city},notify:notifyAll}).ok?{ok:true,city}:{ok:false,error:'save'};
});
handle('league-data',async(_p,follows)=>league().get(follows));
handle('league-standings',async(_p,slug)=>league().standings(slug));
handle('league-teams',async(_p,slug)=>league().teams(slug));
handle('league-search',async(_p,query)=>league().search(query));
handle('league-crest',async(_p,key)=>leagueCrests.get(key));
}
module.exports={registerHomeDataIpc};
