'use strict';
// Widget preferences, version 2 (0.9.151): the day and weather cards follow the device (time zone and place) and use the
// units Arab countries use, so only 12/24-hour time and the date order are kept. Older keys are dropped when read, and
// an old «Full» view becomes the expanded card through legacyShape (read once by home-preferences.js).
const assert = require('node:assert/strict');
const WIDGETS = require('../ui/widget-preferences.js');
globalThis.KINAN_WIDGETS = WIDGETS;
const HOME = require('../ui/home-preferences.js');
const { sanitizeUiPreferences, projectUiPreferences, mergeUiPreferences, LAYOUT_FIELDS, STAMPED } = require('../electron/ui-preferences.js');

// 1. API
for(const name of ['defaults', 'normalize', 'normalizeClock', 'normalizeDate', 'normalizeWeather', 'legacyShape', 'migrate'])
  assert.equal(typeof WIDGETS[name], 'function', name);

// 2. Defaults: 12-hour time, Gregorian first, nothing to choose for the weather.
assert.deepEqual(WIDGETS.defaults(), { version: 2, clock: { hour12: true }, date: { hijriFirst: false }, weather: {} });

// 3. A version-1 save keeps what still means something and drops the rest.
const old = {
  version: 1,
  clock: { hour12: false, showSeconds: false, amPmMarker: 'x', additionalCities: [{ id: 'c', timezone: 'Africa/Cairo' }] },
  date: { mode: 'full', hijriFirst: true },
  weather: { mode: 'full', tempUnit: 'f', windUnit: 'ms', autoLocation: false, discoveryBlocked: true, manualCity: { name: 'جدة', latitude: 21.5, longitude: 39.2 } }
};
assert.deepEqual(WIDGETS.normalize(old), { version: 2, clock: { hour12: false }, date: { hijriFirst: true }, weather: {} });
assert.deepEqual(WIDGETS.normalize({ clock: { hour12: 'yes' }, date: { hijriFirst: 1 } }), WIDGETS.defaults(), 'only booleans count');
assert.deepEqual(WIDGETS.normalize(null), WIDGETS.defaults());
assert.deepEqual(WIDGETS.migrate({ clock: { hour12: false } }).widgets.clock, { hour12: false }, 'the flat legacy shape migrates');
assert.deepEqual(WIDGETS.migrate(null).widgets, WIDGETS.defaults());

// 4. The old views become the card shapes, once.
assert.equal(WIDGETS.legacyShape(old, 'daily'), 'full');
assert.equal(WIDGETS.legacyShape(old, 'weather'), 'full');
assert.equal(WIDGETS.legacyShape({ date: { mode: 'compact' } }, 'daily'), 'compact');
assert.equal(WIDGETS.legacyShape(null, 'weather'), 'compact');
const migratedHome = HOME.migrate({ home: { ...HOME.defaults(), cards: { ...HOME.defaults().cards, size: { daily: 'auto', weather: 'auto', sports: 'full' } } }, widgetsLegacy: old });
assert.deepEqual([migratedHome.home.cards.size.daily, migratedHome.home.cards.size.weather, migratedHome.home.cards.size.sports], ['full', 'full', 'full']);
assert(!('widgetsLegacy' in migratedHome), 'the legacy hint is not kept');
assert.equal(HOME.normalize({ cards: { size: { daily: 'auto', weather: 'huge' } } }).cards.size.daily, 'compact', 'no auto for the day card');
assert.equal(HOME.normalize({ cards: { size: { daily: 'full' } } }).cards.size.daily, 'full', 'a chosen shape stays');

// 5. The main process keeps the same thing (electron/ui-preferences.js).
assert(LAYOUT_FIELDS.includes('widgets') && STAMPED.includes('widgets'));
assert(!LAYOUT_FIELDS.includes('styles'), 'the clock and date designs are no longer kept');
const sanitized = sanitizeUiPreferences({ theme: 'soft', dashboardLayout: { widgets: old, home: { ...HOME.defaults(), cards: { ...HOME.defaults().cards, size: { daily: 'auto', weather: 'compact' } } } } });
assert.deepEqual(sanitized.dashboardLayout.widgets, { version: 2, clock: { hour12: false }, date: { hijriFirst: true }, weather: {} });
assert.equal(sanitized.dashboardLayout.home.cards.size.daily, 'full', 'an old «Full» date view expands the day card');
assert.equal(sanitized.dashboardLayout.home.cards.size.weather, 'compact', 'a chosen shape wins over the old view');
const projected = projectUiPreferences({ theme: 'soft', widgets: sanitized.dashboardLayout.widgets });
assert.deepEqual(projected.dashboardLayout.widgets, sanitized.dashboardLayout.widgets);
let merged = mergeUiPreferences(null, { dashboardLayout: { widgets: sanitized.dashboardLayout.widgets }, stamps: { widgets: 100 } });
assert.equal(merged.dashboardLayout.widgets.clock.hour12, false);
merged = mergeUiPreferences(merged, { dashboardLayout: { widgets: WIDGETS.defaults() }, stamps: { widgets: 200 } });
assert.equal(merged.dashboardLayout.widgets.clock.hour12, true, 'newer stamped widgets update');

console.log('OK Widget preferences v2: 12/24-hour and date order only, old keys dropped, old views become card shapes, main process agrees.');
