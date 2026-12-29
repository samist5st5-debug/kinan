'use strict';
// The Home day and weather cards (ui/app-widgets.js) on their own, 0.9.151: the sky scenes by code and time of day,
// Celsius and km/h, the compact card (scene, condition, next four hours) and the expanded one (sun path, five facts,
// six hours with the rain chance, five days), the "location unknown" state, the clock's one design with seconds and a
// sun or moon for the day half, and the compact date and the calendar tile in the device's time zone.
const assert=require('node:assert/strict');
const W=require('../ui/app-widgets.js');
const I18N=require('../ui/i18n.js');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ctx=(locale,hour12=true)=>({locale,esc,hour12,t:key=>I18N.t(locale,key)});

// Scenes: one per condition, inline and decorative, and every gradient they use is defined.
assert.equal(W.iconKey(0,true,null),'sun');assert.equal(W.iconKey(0,false,null),'moon');
assert.equal(W.iconKey(2,false,null),'partNight');assert.equal(W.iconKey(95,true,null),'thunder');
assert.equal(W.iconKey(45,true,null),'fog');assert.equal(W.iconKey(0,true,200),'dust','heavy dust replaces a clear sky');
assert.equal(W.iconKey(61,true,200),'rain','rain still wins over dust');
assert.deepEqual(Object.keys(W.SCENES).sort(),['cloud','dust','fog','moon','partDay','partNight','rain','snow','sun','thunder']);
assert.match(W.ICONS.pin,/^<svg [^>]*aria-hidden="true"/);
assert.equal(W.isDaytime({sunrise:'2026-11-12T06:20',sunset:'2026-11-12T17:40'},new Date('2026-11-12T12:00')),true);
assert.equal(W.isDaytime({sunrise:'2026-11-12T06:20',sunset:'2026-11-12T17:40'},new Date('2026-11-12T21:00')),false);
// Units: Celsius and km/h only.
assert.equal(W.temp(30.4),'30°');assert.equal(W.temp(null),'—');assert.equal(W.wind(36.4),'36');
assert.equal(W.dustKey(null),'');assert.equal(W.dustKey(20),'wxDustLow');assert.equal(W.dustKey(80),'wxDustMid');assert.equal(W.dustKey(400),'wxDustHigh');
// Day half: a sun 06:00-17:59, a moon otherwise; an hour and the same hour twelve hours later never share it.
for(let h=0;h<12;h++)assert.notEqual(W.halfOf(h),W.halfOf(h+12),h+' and '+(h+12)+' read differently');
assert.equal(W.halfOf(6),'sun');assert.equal(W.halfOf(17),'sun');assert.equal(W.halfOf(18),'moon');assert.equal(W.halfOf(5),'moon');

const hour=i=>new Date(Date.UTC(2026,10,12,9+i)).toISOString();
const data={ok:true,city:'جدة',temperature:31.4,apparent:35,humidity:60,wind:18,code:0,uvIndex:8,sunrise:'2000-01-01T00:00',sunset:'2999-01-01T00:00',
 airQuality:{dust:220},hourly:[0,1,2,3,4,5].map(i=>({time:hour(i),code:i<3?0:61,temperature:30+i,rainChance:i<3?0:60})),
 daily:[{date:'2026-11-12',code:0,tempMax:33,tempMin:24,rainChance:30},{date:'2026-11-13',code:61,tempMax:30,tempMin:23},{date:'2026-11-14',code:3,tempMax:31,tempMin:23},{date:'2026-11-15',code:0,tempMax:32,tempMin:23},{date:'2026-11-16',code:95,tempMax:29,tempMin:22}]};
const compact=W.weatherHtml({status:'ready',data},'compact',ctx('ar'));
assert.match(compact,/wx-compact/);assert.match(compact,/31°/);assert.match(compact,/جدة/);assert.match(compact,/data-sky="dust"/);
assert.match(compact,/class="wx-cond"><b>الغبار/,'heavy dust says dust, not clear');
assert.match(compact,/wx-arrow[^]*33°/);assert.match(compact,/30%/,'today\'s rain chance shows from 20%');
assert.equal((compact.match(/<li>/g)||[]).length,4,'the next four hours');assert.doesNotMatch(compact,/wx-days|wx-arc/,'compact has no days and no sun path');
const full=W.weatherHtml({status:'ready',data},'full',ctx('ar'));
assert.match(full,/wx-full/);assert.match(full,/wx-arc/);assert.match(full,/18 كم\/س/);assert.match(full,/الأشعة/);
assert.equal((full.match(/class="wx-hours"/g)||[]).length,1);assert.equal((full.match(/wx-pc/g)||[]).length,6,'rain chances shown under all six hours when any is wet');
assert.equal((full.slice(full.indexOf('wx-days')).match(/<li>/g)||[]).length,5,'five days');
const dry=W.weatherHtml({status:'ready',data:{...data,hourly:data.hourly.map(h=>({...h,rainChance:0}))}},'full',ctx('ar'));
assert.doesNotMatch(dry,/wx-pc/,'no rain row on a dry day');
assert.match(W.weatherHtml({status:'ready',data},'full',ctx('ar',true)),/half-mark/,'12-hour times carry a sun or a moon');
assert.doesNotMatch(W.weatherHtml({status:'ready',data},'full',ctx('ar',false)),/half-mark/,'24-hour times do not');
assert.doesNotMatch(full,/ ص| م<|AM|PM/,'no AM/PM letters in the hours');
const night=W.weatherHtml({status:'ready',data:{...data,airQuality:{},sunrise:'2999-01-01T00:00',sunset:'2999-01-02T00:00'}},'compact',ctx('ar'));
assert.match(night,/data-sky="night"/);assert.match(night,/ليلاً/);
const lost=W.weatherHtml({status:'unavailable',data:null,locateFailed:true},'compact',ctx('ar'));
assert.match(lost,/wx-empty/);assert.doesNotMatch(lost,/data-weather-pick-city/,'no city to choose any more');
assert.doesNotMatch(W.weatherHtml({status:'ready',data:{...data,city:'<img src=x>'}},'compact',ctx('en')),/<img/,'the city name is escaped');

// Clock: one design, seconds always, the day half only in 12-hour time.
const at=new Date(2026,10,12,22,5,9);
const p12=W.timeParts(at,{hour12:true},'ar'),p24=W.timeParts(at,{hour12:false},'ar');
assert.equal(p12.hm,'10:05');assert.equal(p12.seconds,'09');assert.ok(p12.period,'12-hour time keeps the letters for the tooltip');assert.equal(p12.half,'moon');
assert.equal(p24.hm,'22:05');assert.equal(p24.period,'');
const c24=W.clockHtml({hour12:false},ctx('ar')),c12=W.clockHtml({hour12:true},ctx('ar'));
assert.match(c24,/digitalSeconds/);assert.doesNotMatch(c24,/digitalPeriod/);assert.match(c12,/digitalPeriod/);assert.doesNotMatch(c12,/clock-style-/,'one design');

// Date, in the device's time zone.
const lines=W.dateLines('ar',false,at),first=W.dateLines('ar',true,at);
assert.deepEqual(lines.map(x=>x.kind),['gregorian','hijri']);assert.deepEqual(first.map(x=>x.kind),['hijri','gregorian']);
assert.match(first[0].text,/1448/,'Umm al-Qura year');
const onlyHijri=W.compactDateHtml(ctx('ar'),false,false,true);
assert.match(onlyHijri,/date-line-hijri date-line-lead/);assert.doesNotMatch(onlyHijri,/date-line-gregorian/);
const cal=W.calendarHtml(ctx('ar'),true,true,false,at);
assert.match(cal,/cal-tile/);assert.match(cal,/<strong>12<\/strong>/);assert.match(cal,/1448/);
assert.doesNotMatch(W.calendarHtml(ctx('ar'),false,true,false,at),/cal-tile/,'no tile without the Gregorian date');
const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','ui','app-widgets.js'),'utf8');
assert.doesNotMatch(src,/Asia\/Riyadh/,'no fixed time zone: the clock and date follow the device');
console.log('PASS home widgets: ten sky scenes, Celsius and km/h, compact (four hours) and expanded (sun path, facts, six hours with rain, five days) weather, sun/moon day half, one clock design with seconds, compact date and calendar tile in the device time zone.');
