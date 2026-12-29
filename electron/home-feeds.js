'use strict';
// Home feeds: the prayer schedule for the weather card's city (Jeddah only as the fallback), and the league service,
// with their caches. Only the city name, country and time zone are sent to AlAdhan; no coordinates or credentials.
const {fileErrorCode}=require('./error-log.js');const PRAYER=require('../ui/prayer.js');

// serviceFetch   main's network fetch for services; app, path   Electron's app and Node's path (only the cache file location is needed)
// place()        the weather card's {city,country,timezone} (main.js weatherPlace, shared with price watch)
function createHomeFeeds({serviceFetch,app,path,place=async()=>PRAYER.FALLBACK}){
const prayerCache = new Map();
const prayerPending = new Map();
// «My clubs»: followed teams' schedules (every competition), standings, team lists and search, started on demand.
let leagueService=null;
function league(){if(!leagueService)leagueService=require('./league-service.js').createLeagueService({cacheFile:path.join(app.getPath('userData'),'kinan-league-cache.json'),fetcher:serviceFetch});return leagueService}

const validZone=zone=>{try{new Intl.DateTimeFormat('en-US',{timeZone:zone});return true}catch{return false}};
async function prayerPlace(){
  const found=await Promise.resolve().then(place).catch(()=>null);
  const city=String(found?.city||'').trim().slice(0,80),country=String(found?.country||'').trim().toUpperCase(),timezone=String(found?.timezone||'');
  return city&&/^[A-Z]{2}$/.test(country)&&timezone&&validZone(timezone)?{city,country,timezone}:PRAYER.FALLBACK;
}
async function getPrayerDate(dateKey,where){
  const cacheKey=[where.city,where.country,where.timezone,dateKey].join('|');
  const cached=prayerCache.get(cacheKey);
  if(cached && cached.expires>Date.now()){
    if(cached.error)throw Error('Prayer schedule temporarily unavailable');
    return cached.value;
  }
  if(prayerPending.has(cacheKey))return prayerPending.get(cacheKey);
  const task=(async()=>{
    try{
      const response=await serviceFetch(PRAYER.urlFor(dateKey,where),{
        method:'GET',headers:{Accept:'application/json'},
        signal:AbortSignal.timeout(11000),redirect:'error'
      });
      if(!response.ok)throw Error('Prayer API HTTP '+response.status);
      const data=await response.json();
      const normalized=PRAYER.normalize(dateKey,data,where.timezone);
      prayerCache.set(cacheKey,{value:normalized,expires:Date.now()+12*60*60*1000});
      if(prayerCache.size>9){
        for(const key of [...prayerCache.keys()].slice(0,prayerCache.size-9))prayerCache.delete(key);
      }
      return normalized;
    }catch(e){
      console.warn('AlAdhan prayer fetch failed:',fileErrorCode(e));
      prayerCache.set(cacheKey,{error:true,expires:Date.now()+5*60*1000});
      throw Error('Prayer schedule temporarily unavailable');
    }finally{prayerPending.delete(cacheKey)}
  })();
  prayerPending.set(cacheKey,task);
  return task;
}
async function prayerSchedule(){
  const where=await prayerPlace();
  const dateKey=PRAYER.keyFor(new Date(),where.timezone);
  const keys=[PRAYER.shiftDay(dateKey,-1),dateKey,PRAYER.shiftDay(dateKey,1)];
  const result=await Promise.allSettled(keys.map(key=>getPrayerDate(key,where)));
  if(result[1].status!=='fulfilled')return {ok:false,date:dateKey,timezone:where.timezone};
  return {ok:true,date:dateKey,yesterday:result[0].status==='fulfilled'?result[0].value:null,
    today:result[1].value,tomorrow:result[2].status==='fulfilled'?result[2].value:null,
    timezone:where.timezone,city:where.city,method:where.country==='SA'?4:null};
}
return {prayerSchedule,getLeagueService:()=>leagueService,league};
}
module.exports={createHomeFeeds};
