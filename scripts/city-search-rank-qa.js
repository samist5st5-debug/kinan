'use strict';
// City search: Mecca/Medina find the Saudi cities first, «المدينة المنورة» finds Medina (stress 0.9.119 P2).
// Offline: the geocoder is replaced by recorded answers (open-meteo, 2026-11-21).
const assert=require('node:assert/strict');
const {createWeatherService}=require('../electron/weather-service.js');
const c=(id,name,cc,population)=>({id,name,country_code:cc,population,latitude:1+id/1000,longitude:2,timezone:'UTC'});
const MECCA_SA=c(1,'مكة المكرمة','SA',1578722),MEDINA_SA=c(2,'المدينة','SA',1300000);
const answers={
 'Mecca':[c(10,'مكة','US',8577),c(11,'Mecca','US',320),c(12,'Mecca','IT',25)],
 'مكة المكرمة':[MECCA_SA],
 'Medina':[c(20,'مدينا','US',26339),c(21,'Medina','CO',7281),c(22,'Medina','PH',9201)],
 'المدينة':[MEDINA_SA,c(23,'المدينة','IQ',255000),c(24,'المدينة','YE',15)],
 'المدينة المنورة':[],
 'Paris':[c(30,'Paris','US',25000),c(31,'Paris','FR',2138551)],
};
const asked=[];
const serviceFetch=async url=>{const name=new URL(url).searchParams.get('name');asked.push(name);
 return {ok:true,json:async()=>({results:answers[name]||[]})}};
(async()=>{
 const w=createWeatherService({serviceFetch});
 const first=async(q,o)=>(await w.searchCity(q,o)).results[0];
 const before={Mecca:answers.Mecca[0].country_code,Medina:answers.Medina[0].country_code,'المدينة المنورة':'none'};
 assert.equal((await first('Mecca')).countryCode,'SA','Mecca -> Mecca, SA');
 assert.equal((await first('Medina')).countryCode,'SA','Medina -> Medina, SA');
 assert.equal((await first('المدينة المنورة')).id,2,'المدينة المنورة -> Medina, SA');
 assert.equal((await first('المدينه المنوره')).id,2,'ه/ة spelling');
 assert.equal((await first('مَكَّة')).id,1,'diacritics stripped');
 assert.equal((await first('Paris',{language:'en'})).countryCode,'FR','ranked by population');
 const ar=(await w.searchCity('المدينة')).results;assert.equal(ar[0].countryCode,'SA');assert.equal(ar[1].countryCode,'IQ');
 asked.length=0;await w.searchCity('Paris');assert.deepEqual(asked,['Paris'],'one request for a plain name');
 console.log('city-search-rank-qa ok: first result before '+JSON.stringify(before)+' -> after Mecca SA, Medina SA, المدينة المنورة SA');
})().catch(e=>{console.error(e);process.exit(1)});
