'use strict';
// Where this computer is, for the weather card, the prayer times and the price watcher's stores.
// The device decides, never the network path, so a VPN cannot move the weather to the server's country:
//   1. Windows location (the shell asks navigator.geolocation; Chromium reads the Windows location service);
//   2. the IP guess (GeoJS), accepted only when it agrees with the device: same time zone and same Windows region;
//   3. the main city of the device's own time zone, in the Windows region when that region shares the zone;
//   4. the last place that worked.
// The date and the clock already follow the device's time zone; the place only names the city and finds the forecast.
const {ZONES}=require('./zone-places.js');

// Saudi and Gulf cities by name, for when the name service does not answer: [Arabic, English, latitude, longitude].
const CITIES=[["الرياض","Riyadh",24.71,46.68],
 ["جدة","Jeddah",21.54,39.17],
 ["مكة المكرمة","Makkah",21.42,39.83],
 ["المدينة المنورة","Madinah",24.47,39.61],
 ["الطائف","Taif",21.27,40.42],
 ["الدمام","Dammam",26.43,50.1],
 ["الخبر","Khobar",26.28,50.21],
 ["الظهران","Dhahran",26.3,50.13],
 ["الأحساء","Al Ahsa",25.38,49.59],
 ["الجبيل","Jubail",27.01,49.66],
 ["القطيف","Qatif",26.56,49.99],
 ["حفر الباطن","Hafar Al Batin",28.43,45.97],
 ["بريدة","Buraydah",26.33,43.97],
 ["عنيزة","Unaizah",26.09,43.99],
 ["حائل","Hail",27.51,41.72],
 ["تبوك","Tabuk",28.38,36.57],
 ["أبها","Abha",18.22,42.51],
 ["خميس مشيط","Khamis Mushait",18.3,42.73],
 ["جازان","Jazan",16.89,42.55],
 ["نجران","Najran",17.49,44.13],
 ["الباحة","Al Baha",20.01,41.47],
 ["ينبع","Yanbu",24.09,38.06],
 ["رابغ","Rabigh",22.8,39.03],
 ["سكاكا","Sakaka",29.97,40.21],
 ["عرعر","Arar",30.98,41.02],
 ["الخرج","Al Kharj",24.15,47.31],
 ["القنفذة","Al Qunfudhah",19.13,41.08],
 ["الكويت","Kuwait City",29.38,47.99],
 ["المنامة","Manama",26.23,50.59],
 ["الدوحة","Doha",25.29,51.53],
 ["دبي","Dubai",25.2,55.27],
 ["أبوظبي","Abu Dhabi",24.45,54.38],
 ["مسقط","Muscat",23.59,58.41]];
const POSITION_TTL=30*60*1000,NAME_TTL=7*24*60*60*1000;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const cleanCode=v=>/^[A-Za-z]{2}$/.test(String(v||''))?String(v).toUpperCase():'';
const cleanText=(v,max=100)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,'').trim().slice(0,max):'';
function distanceKm(a,b){
  const rad=x=>x*Math.PI/180,dLat=rad(b.latitude-a.latitude),dLon=rad(b.longitude-a.longitude);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dLon/2)**2;
  return 6371*2*Math.asin(Math.sqrt(h));
}
function validPosition(p){
  if(!p||typeof p!=='object')return null;
  const latitude=Number(p.latitude),longitude=Number(p.longitude);
  if(!finite(latitude)||!finite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
  if(latitude===0&&longitude===0)return null;
  return {latitude,longitude};
}
// The zone's offset now, in minutes ("GMT+3" -> 180), to match a Windows region whose own zone has another name.
function offsetOf(zone,now){
  try{
    const name=new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(now).find(x=>x.type==='timeZoneName')?.value||'';
    const m=/GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?/.exec(name);if(!m)return null;
    return m[1]?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3]||0)):0;
  }catch{return null}
}
// Windows names one zone for several countries (Arab Standard Time is Asia/Riyadh for Kuwait and Bahrain too), so the
// Windows region picks the city: its own zone with the same offset, else the device zone's city.
function zonePlace(zone,region,now=new Date()){
  const own=ZONES[zone],code=cleanCode(region);
  let id=own?zone:'';
  if(code&&(!own||own[0]!==code)){
    const offset=offsetOf(zone,now);
    const match=Object.keys(ZONES).find(z=>ZONES[z][0]===code&&offsetOf(z,now)===offset);
    if(match)id=match;
  }
  if(!id)return null;
  const [country,latitude,longitude,nameAr]=ZONES[id];
  const nameEn=id.split('/').pop().replace(/_/g,' ');
  return {zone:id,countryCode:country,latitude,longitude,nameAr:nameAr||nameEn,nameEn};
}
// The IP guess counts only when it says what the device says. A VPN exit elsewhere has another zone or country.
function ipAgrees(ip,zone,region){
  if(!ip||ip.ok===false||!validPosition(ip))return false;
  if(!ip.timezone||ip.timezone!==zone)return false;
  const code=cleanCode(region),ipCode=cleanCode(ip.countryCode);
  return !(code&&ipCode&&code!==ipCode);
}

// A city the person chose: only what the forecast and the prayer times need, checked before it is saved or used.
function cleanCity(v){
  const pos=validPosition(v);if(!pos)return null;
  const city=cleanText(v.city).trim(),timezone=cleanText(v.timezone);
  if(!city||!ZONES[timezone])return null;
  return {city,country:cleanText(v.country),countryCode:cleanCode(v.countryCode),...pos,timezone};
}
function createDeviceLocation({detectIp,searchCity,serviceFetch,deviceZone,region,manual,clock=Date.now}={}){
  let position=null,positionAt=0,lastGood=null;
  const names=new Map();
  const zoneNow=()=>{try{return cleanText(deviceZone?.()||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC')}catch{return 'UTC'}};
  const regionNow=()=>{try{return cleanCode(region?.())}catch{return ''}};
  // The city name of a Windows position. Coordinates are rounded to about a kilometre before they leave the device.
  async function nameOf(pos,language){
    const lat=Math.round(pos.latitude*100)/100,lon=Math.round(pos.longitude*100)/100,key=lat+','+lon+','+language;
    const cached=names.get(key);if(cached&&cached.expires>clock())return cached.value;
    let value=null;
    try{
      const url='https://api.bigdatacloud.net/data/reverse-geocode-client?latitude='+lat+'&longitude='+lon+'&localityLanguage='+(language==='en'?'en':'ar');
      const response=await serviceFetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000),redirect:'error'});
      if(response.ok){
        const data=await response.json();
        const city=cleanText(data.city)||cleanText(data.locality)||cleanText(data.principalSubdivision);
        if(city)value={city,country:cleanText(data.countryName),countryCode:cleanCode(data.countryCode)};
      }
    }catch{}
    if(value){names.set(key,{value,expires:clock()+NAME_TTL});if(names.size>32)names.delete(names.keys().next().value)}
    return value;
  }
  // GeoJS names places in English; in Arabic the nearest result of the city search gives the Arabic name.
  async function arabicName(place){
    if(!searchCity||!/[A-Za-z]/.test(place.city))return place;
    try{
      const found=await searchCity(place.city,{language:'ar'});
      const near=(found?.results||[]).find(r=>validPosition(r)&&distanceKm(r,place)<60);
      if(near)return {...place,city:cleanText(near.name)||place.city,country:cleanText(near.country)||place.country};
    }catch{}
    return place;
  }
  function remember(pos){const v=validPosition(pos);if(v){position=v;positionAt=clock()}return v}
  // The name of the last position that was named, per language: kept for a failed lookup nearby.
  const lastNamed=new Map();
  async function nameFor(pos,language){
    const named=await nameOf(pos,language)||await nameOf(pos,language);
    if(named){lastNamed.set(language,{...pos,named});return named}
    const kept=lastNamed.get(language);
    return kept&&distanceKm(kept,pos)<30?kept.named:null;
  }
  async function resolve({position:given,language='ar'}={}){
    const zone=zoneNow(),code=regionNow(),ar=language!=='en';
    let own=null;try{own=cleanCity(manual?.())}catch{}
    if(own){if(given)remember(given);return {ok:true,source:'manual',...own}}
    const pos=remember(given)||(position&&clock()-positionAt<POSITION_TTL?position:null);
    let place=null;
    if(pos){
      const named=await nameFor(pos,ar?'ar':'en');
      const fallback=zonePlace(zone,code);
      // The zone's city names a position only when the position is actually there: a time zone covers a whole country.
      const zoneName=fallback&&distanceKm(fallback,pos)<60?(ar?fallback.nameAr:fallback.nameEn):'';
      // The nearest listed city the position is actually in (35 km), so a real name shows without the name service.
      let near=null,best=35;for(const c of CITIES){const d=distanceKm({latitude:c[2],longitude:c[3]},pos);if(d<best){best=d;near=c}}
      const listed=near?(ar?near[0]:near[1]):'';
      place={source:'windows',latitude:pos.latitude,longitude:pos.longitude,
        city:named?.city||listed||zoneName||(ar?'موقعك الحالي':'Your location'),country:named?.country||'',countryCode:named?.countryCode||code||fallback?.countryCode||''};
    }
    if(!place){
      const ip=await Promise.resolve(detectIp?.()).catch(()=>null);
      if(ipAgrees(ip,zone,code)){
        place={source:'ip',latitude:ip.latitude,longitude:ip.longitude,city:cleanText(ip.city),country:cleanText(ip.country),countryCode:cleanCode(ip.countryCode)};
        if(ar)place=await arabicName(place);
      }
    }
    if(!place){
      const z=zonePlace(zone,code);
      if(z)place={source:'zone',latitude:z.latitude,longitude:z.longitude,city:ar?z.nameAr:z.nameEn,country:'',countryCode:z.countryCode};
    }
    if(place){place={ok:true,...place,timezone:zone};lastGood=place;return place}
    return lastGood?{...lastGood,stale:true}:{ok:false,error:'location-unknown',timezone:zone};
  }
  return {resolve,remember,zone:zoneNow,region:regionNow};
}
module.exports={createDeviceLocation,zonePlace,ipAgrees,validPosition,cleanCity};
