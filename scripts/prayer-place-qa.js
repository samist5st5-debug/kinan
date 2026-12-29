'use strict';
// Prayer times follow the weather card's place (0.9.151: the device's place, device-location.js; the same place price
// watch uses); Jeddah only as the fallback. Times are read in that city's own time
// zone (daylight saving included); Saudi cities keep Umm al-Qura (method 4).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const P=require('../ui/prayer.js');
const {createHomeFeeds}=require('../electron/home-feeds.js');
// Jeddah stays the default.
let url=new URL(P.urlFor('2026-10-20'));
assert.equal(url.searchParams.get('city'),'Jeddah');assert.equal(url.searchParams.get('method'),'4');assert.equal(url.searchParams.get('timezonestring'),'Asia/Riyadh');
// Another city: its name, country and zone; no Umm al-Qura outside Saudi Arabia (AlAdhan picks the local authority).
url=new URL(P.urlFor('2026-07-01',{city:'London',country:'GB',timezone:'Europe/London'}));
assert.equal(url.searchParams.get('city'),'London');assert.equal(url.searchParams.get('country'),'GB');
assert.equal(url.searchParams.get('timezonestring'),'Europe/London');assert.equal(url.searchParams.get('method'),null);
url=new URL(P.urlFor('2026-07-01',{city:'Riyadh',country:'SA',timezone:'Asia/Riyadh'}));assert.equal(url.searchParams.get('method'),'4');
// Wall-clock times in the city's zone (London is UTC+1 in July).
const times={Fajr:'03:00',Sunrise:'04:45',Dhuhr:'13:05',Asr:'17:25',Maghrib:'21:20',Isha:'22:50'};
const day=P.normalize('2026-07-01',{code:200,data:{timings:times,date:{gregorian:{date:'01-07-2026'}},meta:{timezone:'Europe/London'}}},'Europe/London');
assert.equal(day.times.Dhuhr,Date.UTC(2026,6,1,12,5),'13:05 London summer time is 12:05 UTC');
assert.equal(day.timezone,'Europe/London');
assert.throws(()=>P.normalize('2026-07-01',{code:200,data:{timings:times,meta:{timezone:'Asia/Riyadh'}}},'Europe/London'),/time zone/);
assert.equal(P.keyFor(new Date(Date.UTC(2026,6,1,23,30)),'Europe/London'),'2026-07-02','the city\'s own calendar day');
assert.equal(P.keyFor(new Date(Date.UTC(2026,6,1,23,30))),'2026-07-02');
assert.match(P.hhmm(day.times.Dhuhr,'en','Europe/London'),/01:05/);
(async()=>{
 const asked=[];
 const fetcher=async u=>{asked.push(new URL(u));const q=new URL(u),[d,m,y]=q.pathname.split('/').pop().split('-');
  return new Response(JSON.stringify({code:200,data:{timings:{Fajr:'05:00',Sunrise:'06:20',Dhuhr:'12:00',Asr:'15:20',Maghrib:'17:45',Isha:'19:05'},date:{gregorian:{date:d+'-'+m+'-'+y}},meta:{timezone:q.searchParams.get('timezonestring')}}}),{headers:{'content-type':'application/json'}})};
 const feeds=place=>createHomeFeeds({serviceFetch:fetcher,app:{getPath:()=>'/tmp'},path,place});
 let r=await feeds(async()=>({city:'Cairo',country:'EG',timezone:'Africa/Cairo'})).prayerSchedule();
 assert.equal(r.ok,true);assert.equal(r.timezone,'Africa/Cairo');assert.equal(r.city,'Cairo');
 assert(asked.every(u=>u.searchParams.get('city')==='Cairo'&&u.searchParams.get('timezonestring')==='Africa/Cairo'),'the weather card city is asked for');
 for(const bad of [async()=>({city:'',country:'',timezone:''}),async()=>{throw Error('offline')},async()=>({city:'X',country:'EG',timezone:'Not/AZone'})]){
  asked.length=0;r=await feeds(bad).prayerSchedule();
  assert.equal(r.ok,true);assert.equal(r.city,'Jeddah','Jeddah only as the fallback');assert(asked.every(u=>u.searchParams.get('city')==='Jeddah'));
 }
 const main=fs.readFileSync(path.join(__dirname,'..','electron','main.js'),'utf8');
 assert(/createHomeFeeds\(\{[^}]*place:weatherPlace/.test(main)&&/place:weatherPlace/.test(main.slice(main.indexOf('registerPriceWatchIpc('))),'prayer times and price watch read the same weather-card place');
 const appSrc=fs.readFileSync(path.join(__dirname,'..','ui','app.js'),'utf8');
 assert(/found\.source==='windows'&&!weatherPositionDone\)\{[^}]*loadJeddahPrayers\(true\)/.test(appSrc),'the first Windows position moves the prayer times too');
 assert(/deviceLocation\.resolve\(/.test(main.slice(main.indexOf('async function weatherPlace'))),'the weather place is the device place (device-location.js)');
 console.log('PASS prayer place: the device place (Windows, matching IP, time zone city), its own time zone and DST, Umm al-Qura in Saudi Arabia, Jeddah only as fallback.');
})().catch(e=>{console.error(e);process.exit(1)});
