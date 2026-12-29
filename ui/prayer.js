/* KINAN prayer schedule — pure date/phase functions.
   Dates use the civil day of the city's own time zone (Asia/Riyadh for the Jeddah fallback), never the host device
   time zone. The city is the weather card's (0.9.118); Jeddah only when none is known.
   Sunrise is the end of Fajr and NOT another prayer. */
(function(root){
'use strict';
const ZONE='Asia/Riyadh';
const KEYS=Object.freeze(['Fajr','Sunrise','Dhuhr','Asr','Maghrib','Isha']);
const PRAYERS=Object.freeze(['Fajr','Dhuhr','Asr','Maghrib','Isha']);
const FALLBACK=Object.freeze({city:'Jeddah',country:'SA',timezone:ZONE});
// The zone's offset from UTC at that instant, in ms (daylight saving included).
function zoneOffset(zone,utc){
  const v=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(utc)).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
  return Date.UTC(v.year,v.month-1,v.day,v.hour%24,v.minute,v.second)-Math.floor(utc/1000)*1000;
}
function civilParts(instant,zone=ZONE){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(instant);
  return Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
}
function keyFor(instant,zone=ZONE){
  const p=civilParts(instant,zone);
  return [p.year,String(p.month).padStart(2,'0'),String(p.day).padStart(2,'0')].join('-');
}
function shiftDay(key,days){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key))throw Error('Invalid date key');
  const [y,m,d]=key.split('-').map(Number);
  const shifted=new Date(Date.UTC(y,m-1,d+days));
  return shifted.toISOString().slice(0,10);
}
// place {city,country,timezone}: Saudi cities use Umm al-Qura (method 4); elsewhere AlAdhan picks the local method.
function urlFor(key,place=FALLBACK){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key))throw Error('Invalid date key');
  const [y,m,d]=key.split('-');
  const params=new URLSearchParams({city:place.city,country:place.country});
  if(place.country==='SA')params.set('method','4');
  params.set('timezonestring',place.timezone);params.set('calendarMethod','UAQ');
  return 'https://api.aladhan.com/v1/timingsByCity/'+d+'-'+m+'-'+y+'?'+params.toString();
}
function parseTime(value,key){
  if(typeof value!=='string')throw Error('Missing '+key+' prayer timing');
  const match=/^(\d{1,2}):(\d{2})(?:\s|$|\()/.exec(value.trim());
  if(!match)throw Error('Invalid '+key+' prayer timing format');
  const h=Number(match[1]),m=Number(match[2]);
  if(h>23||m>59)throw Error('Out-of-range '+key+' prayer timing');
  return {hour:h,minute:m};
}
function normalize(key,payload,zone=ZONE){
  if(!payload||payload.code!==200||!payload.data||!payload.data.timings)throw Error('AlAdhan response not successful');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key))throw Error('Invalid response date');
  const times={};
  const [y,m,d]=key.split('-').map(Number);
  const greg=payload.data.date&&payload.data.date.gregorian&&payload.data.date.gregorian.date;
  if(greg&&typeof greg==='string'){
    const parts=greg.split('-');
    if(parts.length===3&&parts[2].length===4&&parts[2]+'-'+parts[1]+'-'+parts[0]!==key)throw Error('Prayer date mismatch');
  }
  for(const prayer of KEYS){
    const {hour,minute}=parseTime(payload.data.timings[prayer],prayer);
    const wall=Date.UTC(y,m-1,d,hour,minute);
    times[prayer]=wall-zoneOffset(zone,wall-zoneOffset(zone,wall));
  }
  for(let i=1;i<KEYS.length;i++){
    if(times[KEYS[i]]<=times[KEYS[i-1]])throw Error('Prayer times are not chronologically ordered');
  }
  if(payload.data.meta&&payload.data.meta.timezone&&payload.data.meta.timezone!==zone)
    throw Error('Unexpected prayer time zone');
  return {date:key,times,source:'AlAdhan',timezone:zone};
}
/* Dhuhr is UPCOMING between sunrise and its actual start, never ACTIVE. */
function phase(yesterday,today,tomorrow,now){
  if(!today||!today.times||!Number.isFinite(now))return null;
  const v=today.times;
  if(now<v.Fajr){
    if(yesterday&&yesterday.times){
      return{mode:'active',prayer:'Isha',start:yesterday.times.Isha,end:v.Fajr,
        next:'Fajr',nextAt:v.Fajr};
    }
    return{mode:'upcoming',prayer:'Fajr',next:'Fajr',nextAt:v.Fajr};
  }
  if(now<v.Sunrise)return{mode:'active',prayer:'Fajr',start:v.Fajr,end:v.Sunrise,next:'Dhuhr',nextAt:v.Dhuhr,endLabel:'Sunrise'};
  if(now<v.Dhuhr)return{mode:'upcoming',prayer:'Dhuhr',next:'Dhuhr',nextAt:v.Dhuhr};
  if(now<v.Asr)return{mode:'active',prayer:'Dhuhr',start:v.Dhuhr,end:v.Asr,next:'Asr',nextAt:v.Asr};
  if(now<v.Maghrib)return{mode:'active',prayer:'Asr',start:v.Asr,end:v.Maghrib,next:'Maghrib',nextAt:v.Maghrib};
  if(now<v.Isha)return{mode:'active',prayer:'Maghrib',start:v.Maghrib,end:v.Isha,next:'Isha',nextAt:v.Isha};
  const nextFajr=tomorrow?.times?.Fajr;
  return{mode:'active',prayer:'Isha',start:v.Isha,end:nextFajr||null,next:'Fajr',nextAt:nextFajr||null};
}
function hhmm(epoch,locale,zone=ZONE){
  if(!Number.isFinite(epoch))return'--:--';
  return new Intl.DateTimeFormat(locale==='en'?'en-US':'ar-SA-u-nu-latn',
    {timeZone:zone,hour:'2-digit',minute:'2-digit',hour12:true}).format(new Date(epoch));
}
function remaining(epoch,now){
  if(!Number.isFinite(epoch))return null;
  const seconds=Math.max(0,Math.ceil((epoch-now)/1000));
  return [Math.floor(seconds/3600),Math.floor((seconds%3600)/60),seconds%60]
    .map(n=>String(n).padStart(2,'0')).join(':');
}
const out=Object.freeze({ZONE,FALLBACK,KEYS,PRAYERS,civilParts,keyFor,shiftDay,urlFor,normalize,phase,hhmm,remaining});
root.KINAN_PRAYER=out;
if(typeof module!=='undefined'&&module.exports)module.exports=out;
})(typeof window==='undefined'?globalThis:window);
