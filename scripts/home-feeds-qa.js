'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),preload=read('electron/preload.js'),app=appSource(),css=read('ui/experience-v2.css');
assert(read('electron/weather-service.js').includes('api.open-meteo.com/v1/forecast')&&main.includes("require('./weather-service.js')"),'Open-Meteo weather service is wired in the main process');
assert(main.includes("handle('weather-data'")&&preload.includes("'weather-data'")&&preload.includes("'weather-locate'")&&preload.includes("'weather-city-search'")&&preload.includes("'weather-city-set'"),'Weather, the device place and the chosen city stay behind restricted IPC');
// Choosing a city came back on the owner's request (2026-11-28); it is never written from a private window.
assert(read('electron/channel-policy.js').includes("'weather-city-set':{private:'deny'"),'a private window cannot change the saved city');
assert(read('electron/league-service.js').includes("'all/teams/'")&&read('electron/league-service.js').includes("'/standings'"),'My clubs feed endpoints (followed team schedules, standings on demand) are present');
for(const channel of ['league-data','league-standings','league-teams','league-search','league-crest'])assert(main.includes("handle('"+channel+"'")&&preload.includes("'"+channel+"'"),'My clubs stays behind restricted IPC: '+channel);
assert(app.includes('function renderWeather')&&app.includes('function renderLeague')&&app.includes('loadWeather')&&app.includes('loadLeague'),'Home feed renderers and refresh loops exist');
assert(css.includes('grid-template-rows:minmax(220px,36vh) auto 1fr'),'Desktop search row is placed above the visual midpoint');
assert(app.includes('dataset.dockActive')&&app.includes("pointermove")&&css.includes('prefers-reduced-motion'),'Local Dock motion has a reduced-motion fallback');
assert(app.includes('readCustomIcon')&&app.includes('site.icon')&&main.includes('customIcon'),'Custom website and application icons are persisted');
console.log('OK Home feeds, above-center search, Dock motion and optional custom icons.');
