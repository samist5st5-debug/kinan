'use strict';
// The weather card's place comes from the device (electron/device-location.js), so a VPN never moves the weather or
// the prayer times: the Windows position first, the IP only when it matches the device's time zone and Windows region,
// then the main city of the device's own time zone (in the Windows region when that region shares the zone), then the
// last place that worked. Positions are rounded to about a kilometre before a city name is asked for.
const assert=require('node:assert/strict');
const D=require('../electron/device-location.js');
const {ZONES}=require('../electron/zone-places.js');
assert(Object.keys(ZONES).length>400,'every tzdata zone has a city');
for(const z of ['Asia/Riyadh','Asia/Dubai','Asia/Kuwait','Asia/Bahrain','Asia/Qatar','Africa/Cairo','Asia/Amman'])assert(ZONES[z]&&ZONES[z][3],z+' has an Arabic name');
assert.equal(D.zonePlace('Asia/Riyadh','SA').nameAr,'الرياض');
assert.equal(D.zonePlace('Asia/Riyadh','KW').zone,'Asia/Kuwait','Windows names Arab Standard Time Asia/Riyadh; the region picks Kuwait');
assert.equal(D.zonePlace('Asia/Riyadh','').zone,'Asia/Riyadh');
assert.equal(D.zonePlace('Europe/Berlin','SA').zone,'Europe/Berlin','a region in another offset never moves the city');
assert.equal(D.zonePlace('Not/AZone',''),null);
const home={ok:true,latitude:21.5,longitude:39.2,city:'Jeddah',country:'Saudi Arabia',countryCode:'SA',timezone:'Asia/Riyadh'};
assert.equal(D.ipAgrees(home,'Asia/Riyadh','SA'),true);
assert.equal(D.ipAgrees({...home,timezone:'Europe/Amsterdam',countryCode:'NL'},'Asia/Riyadh','SA'),false,'a VPN exit in another zone is ignored');
assert.equal(D.ipAgrees({...home,countryCode:'KW'},'Asia/Riyadh','SA'),false,'same zone, other country: ignored');
assert.equal(D.ipAgrees({...home,timezone:''},'Asia/Riyadh','SA'),false);
assert.equal(D.validPosition({latitude:0,longitude:0}),null);assert.equal(D.validPosition({latitude:91,longitude:1}),null);
(async()=>{
 const asked=[];
 const fetchName=async url=>{asked.push(url);return {ok:true,json:async()=>({city:'جدة',countryName:'السعودية',countryCode:'SA'})}};
 const make=(ip,extra={})=>D.createDeviceLocation({serviceFetch:fetchName,detectIp:async()=>ip,searchCity:async()=>({results:[{name:'جدة',country:'السعودية',latitude:21.49,longitude:39.19}]}),
  deviceZone:()=>'Asia/Riyadh',region:()=>'SA',...extra});
 // 1. Windows position leads, named by reverse geocoding with rounded coordinates.
 let r=await make(home).resolve({position:{latitude:21.543219,longitude:39.172811},language:'ar'});
 assert.deepEqual([r.source,r.city,r.countryCode,r.timezone],['windows','جدة','SA','Asia/Riyadh']);
 assert(asked[0].includes('latitude=21.54&longitude=39.17'),'about a kilometre: '+asked[0]);
 // 2. A matching IP, named in Arabic from the city search.
 r=await make(home).resolve({language:'ar'});assert.deepEqual([r.source,r.city],['ip','جدة']);
 // 3. A VPN elsewhere: the time zone's city in the Windows region.
 r=await make({...home,timezone:'Europe/Amsterdam',countryCode:'NL',latitude:52.37,longitude:4.9}).resolve({language:'ar'});
 assert.deepEqual([r.source,r.city,r.countryCode],['zone','الرياض','SA']);
 r=await make(null).resolve({language:'en'});assert.equal(r.city,'Riyadh');
 // A Windows position is remembered for the main-process readers (prayer times, price watch) for a while.
 const loc=make(null);await loc.resolve({position:{latitude:24.7,longitude:46.7}});r=await loc.resolve({});assert.equal(r.source,'windows');
 // 4. Nothing at all: the last place that worked.
 let zone='Asia/Riyadh';const flaky=make(null,{deviceZone:()=>zone});await flaky.resolve({});zone='Not/AZone';
 r=await flaky.resolve({});assert.equal(r.stale,true);assert.equal(r.source,'zone');
 // A position in Jeddah whose name did not arrive is never labelled with the time zone's city (seen on sami's PC: «الرياض»).
 const jeddah={latitude:20.20,longitude:52.40}; // far from every city in the offline list
 let down=true,calls=0;
 const shaky=make(null,{serviceFetch:async url=>{calls++;if(down)throw Error('offline');return fetchName(url)}});
 r=await shaky.resolve({position:jeddah,language:'ar'});
 assert.deepEqual([r.source,r.city,r.latitude],['windows','موقعك الحالي',20.2],'unnamed, never another city');
 assert.equal(calls,2,'the name is asked once more before giving up');
 assert.equal((await shaky.resolve({position:jeddah,language:'en'})).city,'Your location');
 down=false;assert.equal((await shaky.resolve({position:jeddah,language:'ar'})).city,'جدة','the next refresh names it');
 down=true;assert.equal((await shaky.resolve({position:{latitude:20.26,longitude:52.38},language:'ar'})).city,'جدة','a failed lookup a few km away keeps the last name');
 // Near the time zone's own city the zone name is still right.
 assert.equal((await make(null,{serviceFetch:async()=>({ok:false})}).resolve({position:{latitude:24.70,longitude:46.70},language:'ar'})).city,'الرياض');
 // A city the person chose leads over Windows, the IP and the zone; clearing it returns to automatic.
 let chosen={city:'جدة',country:'السعودية',countryCode:'SA',latitude:21.49,longitude:39.19,timezone:'Asia/Riyadh'};
 const picked=make(null,{manual:()=>chosen});
 r=await picked.resolve({position:{latitude:24.70,longitude:46.70},language:'ar'});assert.deepEqual([r.source,r.city,r.latitude],['manual','جدة',21.49]);
 chosen={city:'x',latitude:200,longitude:1};assert.notEqual((await picked.resolve({position:{latitude:24.70,longitude:46.70}})).source,'manual','a broken saved city is ignored');
 chosen=null;assert.equal((await picked.resolve({position:{latitude:24.70,longitude:46.70}})).source,'windows');
 assert.deepEqual(D.cleanCity({city:' Jeddah ',country:'SA\u0000',countryCode:'sa',latitude:'21.49',longitude:39.19,timezone:'Asia/Riyadh',extra:1}),{city:'Jeddah',country:'SA',countryCode:'SA',latitude:21.49,longitude:39.19,timezone:'Asia/Riyadh'});
 assert.equal(D.cleanCity({city:'',latitude:1,longitude:1}),null);assert.equal(D.cleanCity({city:'x',latitude:1,longitude:1,timezone:'Not/AZone'}),null);
 // The lookup is down and the PC is in a known city: its real name, from the offline list, in both languages.
 const offline=()=>make(null,{serviceFetch:async()=>{throw Error('offline')}});
 for(const [lat,lon,ar,en] of [[21.54,39.17,'جدة','Jeddah'],[21.42,39.83,'مكة المكرمة','Makkah'],[24.47,39.61,'المدينة المنورة','Madinah'],[26.43,50.10,'الدمام','Dammam']]){
  assert.equal((await offline().resolve({position:{latitude:lat,longitude:lon},language:'ar'})).city,ar);
  assert.equal((await offline().resolve({position:{latitude:lat,longitude:lon},language:'en'})).city,en);
 }
 console.log('PASS device location: Windows position, IP only when it matches the device zone and region (VPN-proof), time zone city by Windows region, last good place, rounded coordinates.');
})().catch(e=>{console.error(e);process.exitCode=1});
