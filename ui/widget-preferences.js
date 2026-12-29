/* Widget preferences for the Home day and weather cards (KINAN Browser), checked before anything is kept.
   Version 2 (0.9.151): the time, the date and the weather follow the device (its time zone and place), the units are the
   ones Arab countries use (Celsius, km/h), the clock shows seconds and one design. What is left to choose:
   12- or 24-hour time, and which date leads when both show. The card's shape (compact or expanded) lives with the card
   (home-preferences.js cards.size). Older keys (seconds, extra clock cities, units, a chosen city, view modes, the
   clock and date designs) are dropped when read. */
(function(root){
  'use strict';

  const CLOCK_DEFAULTS = Object.freeze({ hour12: true });
  const DATE_DEFAULTS = Object.freeze({ hijriFirst: false });

  function normalizeClock(raw){
    const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return { hour12: typeof c.hour12 === 'boolean' ? c.hour12 : CLOCK_DEFAULTS.hour12 };
  }

  function normalizeDate(raw){
    const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return { hijriFirst: typeof d.hijriFirst === 'boolean' ? d.hijriFirst : DATE_DEFAULTS.hijriFirst };
  }

  // Nothing about the weather is chosen any more: the place is the device's and the units are fixed.
  function normalizeWeather(){
    return {};
  }

  function defaults(){
    return { version: 2, clock: normalizeClock({}), date: normalizeDate({}), weather: normalizeWeather({}) };
  }

  function normalize(value){
    const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return { version: 2, clock: normalizeClock(v.clock), date: normalizeDate(v.date), weather: normalizeWeather(v.weather) };
  }

  // The shape a version-1 save asked for, read once by home-preferences.js when the card size was still "auto":
  // the old «Full» view (date or weather) becomes the expanded card.
  function legacyShape(widgets, id){
    const w = widgets && typeof widgets === 'object' ? widgets : {};
    const mode = id === 'daily' ? w.date?.mode : id === 'weather' ? w.weather?.mode : null;
    return mode === 'full' ? 'full' : 'compact';
  }

  function migrate(pref){
    if(!pref || typeof pref !== 'object') return { widgets: defaults() };
    const out = { ...pref };
    let source = out.widgets;
    if(!source && (out.clock || out.date || out.weather)) source = out;
    out.widgets = normalize(source);
    return out;
  }

  const api = Object.freeze({ defaults, normalize, normalizeClock, normalizeDate, normalizeWeather, legacyShape, migrate });

  root.KINAN_WIDGETS = api;
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
