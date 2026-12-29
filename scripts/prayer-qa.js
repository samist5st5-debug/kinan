'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const p=require(path.join(root,'ui','prayer.js'));
const code=appSource();
const html=fs.readFileSync(path.join(root,'ui','index.html'),'utf8');
// The daily widget styles live in the active stylesheet (the old prayer-calendar.css was removed).
const css=fs.readFileSync(path.join(root,'ui','experience-v2.css'),'utf8');
const experience=fs.readFileSync(path.join(root,'ui','experience-v2.css'),'utf8');
const main=fs.readFileSync(path.join(root,'electron','main.js'),'utf8')+require('./ipc-modules-source.js');
const preload=fs.readFileSync(path.join(root,'electron','preload.js'),'utf8');
const locales=require(path.join(root,'ui','i18n.js'));

assert.equal(p.ZONE,'Asia/Riyadh');
assert.equal(p.keyFor(new Date('2026-10-20T21:30:00Z')),'2026-10-21','Use the Jeddah calendar day, not device day');
assert.equal(p.shiftDay('2026-12-31',1),'2027-01-01');
const url=new URL(p.urlFor('2026-10-20'));
assert.equal(url.hostname,'api.aladhan.com');
assert(url.pathname.endsWith('/20-10-2026'));
assert.equal(url.searchParams.get('city'),'Jeddah');
assert.equal(url.searchParams.get('country'),'SA');
assert.equal(url.searchParams.get('method'),'4');
assert.equal(url.searchParams.get('timezonestring'),'Asia/Riyadh');
const times={Fajr:'05:00',Sunrise:'06:00',Dhuhr:'12:10',Asr:'15:30',Maghrib:'18:00',Isha:'19:20'};
function day(key){
  const date=key.slice(8)+'-'+key.slice(5,7)+'-'+key.slice(0,4);
  return p.normalize(key,{code:200,data:{timings:times,date:{gregorian:{date}},
    meta:{timezone:'Asia/Riyadh'}}});
}
const yesterday=day('2026-10-19'),today=day('2026-10-20'),tomorrow=day('2026-10-21');
const local=(key,h,m=0)=>{
  const [y,mo,d]=key.split('-').map(Number);
  return Date.UTC(y,mo-1,d,h-3,m);
};
const v=(h,m=0)=>p.phase(yesterday,today,tomorrow,local('2026-10-20',h,m));
assert.equal(v(4,30).prayer,'Isha','Isha remains current before next Fajr');
assert.equal(v(5,30).prayer,'Fajr');
assert.equal(v(5,30).mode,'active');
assert.equal(v(5,30).end,today.times.Sunrise,'Fajr ends at sunrise, not Dhuhr');
assert.equal(v(6,0).prayer,'Dhuhr','Dhuhr follows Fajr at sunrise');
assert.equal(v(6,0).mode,'upcoming','Dhuhr must not claim to have started at sunrise');
assert.equal(v(12,9).mode,'upcoming');
assert.equal(v(12,10).mode,'active');
assert.equal(v(12,10).prayer,'Dhuhr');
assert.equal(v(15,30).prayer,'Asr');
assert.equal(v(18,0).prayer,'Maghrib');
assert.equal(v(19,20).prayer,'Isha');
assert.equal(v(23,58).next,'Fajr');
assert.equal(p.phase(today,tomorrow,null,local('2026-10-21',0,45)).prayer,'Isha');
assert.equal(p.remaining(local('2026-10-20',6,0),local('2026-10-20',5,59)),'00:01:00');
assert.throws(()=>p.normalize('2026-10-20',{code:400,data:{}}));
assert.throws(()=>p.normalize('2026-10-20',{code:200,data:{timings:{...times,Dhuhr:'04:00'}}}));
assert.throws(()=>p.normalize('2026-10-20',{code:200,data:{timings:times,meta:{timezone:'America/New_York'}}}));

for(const key of ['prayerHeading','prayerNow','prayerUpcoming','prayerFajr','prayerDhuhr','prayerAsr','prayerMaghrib','prayerIsha','prayerRemaining','prayerUnavailable','prayerMethod','prayerRefresh']){
  assert(locales.translations.ar[key]&&locales.translations.en[key],'Missing bilingual prayer label '+key);
}
assert(code.includes('function loadJeddahPrayers('));
assert(code.includes('function updatePrayerUI('));
assert(code.includes('PRAYER.phase('));
assert(code.includes('lastCalendarDay=PRAYER.keyFor('),'Jeddah day rollover must be handled');
// One date design since 0.9.151: compact lines or the calendar tile (app-widgets.js), never a «Gregorian» label.
assert(code.includes('function homeDateColumn(')&&code.includes('HW.calendarHtml(')&&code.includes('HW.compactDateHtml(')&&!code.includes("t('dateGregorian')"));
assert(html.includes('src="prayer.js"')&&html.indexOf('src="prayer.js"')<html.indexOf('src="app.js"'));
assert(!html.includes('href="prayer-calendar.css"'),'Daily styles are consolidated into the active visual system');
assert(html.includes('id="settingsView"')&&html.includes('id="mainmenu"'),
  'Settings must remain a first-party tab opened through the rebuilt browser menu');
assert(!html.includes('id="settingsShortcut"'),
  'Rebuilt shell must not restore the separate settings shortcut removed from the reference-style tab strip');
assert(html.includes('id="quickSites"')&&!code.includes("slice(0,6)"),
  'Home must keep a compact bounded top-sites row in the rebuilt experience');
assert(experience.includes('.home-center-stage')&&experience.includes('.quick-access-tile'),
  'Top sites/search must be owned by the fresh Home experience stylesheet');
// The Home dates are the date-line rows (app-widgets.js, home-widgets-qa); the old big-day and Hijri-sub rules had no markup (B-M7).
assert(!/\.date-(?:big-day|hijri-sub)\b/.test(css),'unmounted big-day and Hijri-sub date rules stay removed');
assert(main.includes("handle('prayer-timings'")&&preload.includes("'prayer-timings'"),'Prayer API must be restricted to Electron IPC');
assert(code.includes('lastPrayerAttempt')&&code.includes("prayerStatus==='unavailable'"),
  'Failed prayer fetch should retry when internet connectivity returns');
assert(code.includes('display.dataset.prayerPhase===phaseSignature'),
  'Countdown should not rebuild prayer UI every second');
assert(!css.includes('.widget[data-widget="date"]{grid-column:span 6;'),
  'Date widget must preserve the chosen size');
assert(experience.includes('html[dir="rtl"] .tabstrip')&&experience.includes('direction:rtl;padding:3px 10px 0 158px')&&main.includes("appendSwitch('force-ui-direction','ltr')"),
  'Arabic rebuilt title strip must reserve the native caption area');
assert(experience.includes('html[dir="ltr"] .tabstrip{direction:ltr;padding:3px 158px 0 10px')&&experience.includes('html[dir="ltr"] .window-controls{left:auto;right:0;flex-direction:row-reverse}'),
  'English mirrors Arabic: the title strip follows LTR and reserves the physical-right caption area');
const home=fs.readFileSync(path.join(root,'ui','index.html'),'utf8');
assert(/id="homeClock" class="hb-clock"/.test(home)&&/id="homeDate" class="hb-dates"/.test(home)&&/id="homePrayer" class="hb-prayer"/.test(home),
  'The live prayer, clock and date mounts stay in the Home corner');
assert(!/\.(?:home-clock|home-date|clock-face)\b/.test(experience),'unmounted legacy clock and date rules stay removed');

console.log('OK Jeddah prayer transitions, Gregorian/Hijri calendar, rebuilt Home daily module and first-party settings access.');
