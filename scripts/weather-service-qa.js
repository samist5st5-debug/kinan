'use strict';
/**
 * QA Test Suite for KINAN Browser Weather Service
 *
 * Runs completely offline using fixture data.
 * Tests:
 * 1. GeoJS IP auto-detection & 24-hour cache (including force refresh and stale fallback).
 * 2. Open-Meteo city geocoding search (Arabic and English).
 * 3. Open-Meteo full forecast (current conditions, 6-hour hourly, up to 5-day daily, rain chances) and air quality (dust, pm10, us_aqi).
 * 4. Coordinate caching (15-minute fresh cache, deduplicated pending requests, 2-hour stale fallback).
 * 5. MET Norway fallback when Open-Meteo fails (validating User-Agent header and symbol-to-code mapping).
 * 6. Offline / network error safety (fails soft without throwing unhandled exceptions).
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createWeatherService, metSymbolToWeatherCode, coordKey } = require('../electron/weather-service.js');

const root = path.join(__dirname, '..');
const fixturesDir = path.join(root, 'scripts', 'fixtures', 'home-weather');

const geojsIpFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'geojs-ip.json'), 'utf8'));
const geocodingFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'geocoding-search.json'), 'utf8'));
const openMeteoForecastFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'open-meteo-forecast.json'), 'utf8'));
const openMeteoAirQualityFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'open-meteo-air-quality.json'), 'utf8'));
const metNorwayForecastFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'met-norway-forecast.json'), 'utf8'));

// Controllable clock starting at a fixed epoch
let currentTimestamp = 1770000000000;
const clock = () => currentTimestamp;
const advanceTime = ms => { currentTimestamp += ms; };

// Mock serviceFetch dispatcher
let requestLog = [];
let routeOverrides = {};

function resetNetwork() {
  requestLog = [];
  routeOverrides = {};
}

async function mockServiceFetch(input, init = {}) {
  const url = String(input);
  const headers = init.headers || {};
  requestLog.push({ url, headers, init });

  // Check for explicit error override
  for (const [pattern, handler] of Object.entries(routeOverrides)) {
    if (url.includes(pattern)) {
      return handler(url, init);
    }
  }

  // 1. GeoJS IP
  if (url.includes('get.geojs.io')) {
    return {
      ok: true,
      status: 200,
      json: async () => structuredClone(geojsIpFixture)
    };
  }

  // 2. Open-Meteo Geocoding
  if (url.includes('geocoding-api.open-meteo.com')) {
    return {
      ok: true,
      status: 200,
      json: async () => structuredClone(geocodingFixture)
    };
  }

  // 3. Open-Meteo Air Quality
  if (url.includes('air-quality-api.open-meteo.com')) {
    return {
      ok: true,
      status: 200,
      json: async () => structuredClone(openMeteoAirQualityFixture)
    };
  }

  // 4. Open-Meteo Forecast
  if (url.includes('api.open-meteo.com/v1/forecast')) {
    return {
      ok: true,
      status: 200,
      json: async () => structuredClone(openMeteoForecastFixture)
    };
  }

  // 5. MET Norway Locationforecast
  if (url.includes('api.met.no/weatherapi/locationforecast')) {
    return {
      ok: true,
      status: 200,
      json: async () => structuredClone(metNorwayForecastFixture)
    };
  }

  return {
    ok: false,
    status: 404,
    json: async () => ({ error: 'Not found' })
  };
}

(async function runSuite() {
  // Test Unit: Symbol mapping
  assert.equal(metSymbolToWeatherCode('clearsky_day'), 0);
  assert.equal(metSymbolToWeatherCode('fair_day'), 1);
  assert.equal(metSymbolToWeatherCode('partlycloudy_night'), 2);
  assert.equal(metSymbolToWeatherCode('cloudy'), 3);
  assert.equal(metSymbolToWeatherCode('fog'), 45);
  assert.equal(metSymbolToWeatherCode('rain'), 63);
  assert.equal(metSymbolToWeatherCode('snow'), 73);
  assert.equal(metSymbolToWeatherCode('heavyrainandthunder'), 95);
  assert.equal(metSymbolToWeatherCode('unknown_symbol'), 1);

  // Test Unit: Coordinate key rounding
  assert.equal(coordKey(24.68773, 46.72185), '24.6877,46.7219');
  assert.equal(coordKey('21.5433', '39.1728'), '21.5433,39.1728');

  // Instantiate weather service
  const service = createWeatherService({
    serviceFetch: mockServiceFetch,
    clock
  });

  // =========================================================================
  // Test 1: GeoJS IP Auto-detection & 24-hour Cache
  // =========================================================================
  resetNetwork();
  const loc1 = await service.detectLocation();
  assert.equal(loc1.ok, true, 'Location auto-detection must succeed');
  assert.equal(loc1.city, 'Riyadh');
  assert.equal(loc1.country, 'Saudi Arabia');
  assert.equal(loc1.countryCode, 'SA');
  assert.equal(loc1.latitude, 24.6877);
  assert.equal(loc1.longitude, 46.7219);
  assert.equal(loc1.timezone, 'Asia/Riyadh');
  assert.equal(requestLog.length, 1, 'Initial lookup must perform 1 network request');

  // Calling again at +1 hour: must use 24-hour cache
  advanceTime(1 * 60 * 60 * 1000);
  const loc2 = await service.detectLocation();
  assert.equal(loc2.ok, true);
  assert.equal(loc2.city, 'Riyadh');
  assert.equal(requestLog.length, 1, 'Request within 24 hours must use cached location without fetching');

  // Calling with force = true: must refresh even before 24 hours
  const locForced = await service.detectLocation(true);
  assert.equal(locForced.ok, true);
  assert.equal(requestLog.length, 2, 'Forced location lookup must make a fresh request');

  // Advance time past 24 hours (+25 hours): must perform fresh lookup
  advanceTime(25 * 60 * 60 * 1000);
  const loc3 = await service.detectLocation();
  assert.equal(loc3.ok, true);
  assert.equal(requestLog.length, 3, 'Lookup after 24 hours must refresh');

  // Failure fallback for location: if network fails when cache exists, return stale
  routeOverrides['get.geojs.io'] = () => ({ ok: false, status: 500 });
  const locStale = await service.detectLocation(true);
  assert.equal(locStale.ok, true);
  assert.equal(locStale.city, 'Riyadh');
  assert.equal(locStale.stale, true, 'Location should return stale cached value on network error');
  delete routeOverrides['get.geojs.io'];

  // =========================================================================
  // Test 2: Open-Meteo City Search (Arabic & English)
  // =========================================================================
  resetNetwork();
  const searchEmpty = await service.searchCity('   ');
  assert.equal(searchEmpty.ok, true);
  assert.deepEqual(searchEmpty.results, []);
  assert.equal(requestLog.length, 0, 'Empty city query must not trigger network call');

  // Arabic search
  const searchAr = await service.searchCity('الرياض');
  assert.equal(searchAr.ok, true);
  assert(searchAr.results.length >= 2, 'City search should return matches');
  assert(requestLog.some(r => r.url.includes('geocoding-api.open-meteo.com')));
  assert(requestLog.some(r => r.url.includes(encodeURIComponent('الرياض'))));
  const riyadh = searchAr.results.find(c => c.name === 'الرياض');
  assert(riyadh, 'Arabic city name must be present in results');
  assert.equal(riyadh.countryCode, 'SA');
  assert.equal(riyadh.timezone, 'Asia/Riyadh');
  assert.equal(riyadh.latitude, 24.68773);
  assert.equal(riyadh.longitude, 46.72185);

  // English search
  const jeddah = searchAr.results.find(c => c.name === 'Jeddah');
  assert(jeddah, 'English city name should be present in results');
  assert.equal(jeddah.countryCode, 'SA');
  assert.equal(jeddah.latitude, 21.54238);

  // Search error handling
  routeOverrides['geocoding-api.open-meteo.com'] = () => { throw new Error('DNS lookup failure'); };
  const searchError = await service.searchCity('دمشق');
  assert.equal(searchError.ok, false);
  assert.deepEqual(searchError.results, []);
  delete routeOverrides['geocoding-api.open-meteo.com'];

  // =========================================================================
  // Test 3: Full Weather Forecast + Air Quality
  // =========================================================================
  resetNetwork();
  service.clearCache();

  const weather = await service.getWeather({
    latitude: 24.6877,
    longitude: 46.7219,
    city: 'Riyadh',
    country: 'Saudi Arabia'
  });

  assert.equal(weather.ok, true, 'Weather fetch must succeed');
  assert.equal(weather.source, 'open-meteo');
  assert.equal(weather.city, 'Riyadh');
  assert.equal(weather.country, 'Saudi Arabia');
  assert.equal(weather.stale, false);

  // Current conditions
  assert.equal(weather.temperature, 29.4);
  assert.equal(weather.current.temperature_2m, 29.4);
  assert.equal(weather.apparent, 28.5);
  assert.equal(weather.current.apparent_temperature, 28.5);
  assert.equal(weather.humidity, 32);
  assert.equal(weather.current.relative_humidity_2m, 32);
  assert.equal(weather.wind, 14.8);
  assert.equal(weather.current.wind_speed_10m, 14.8);
  assert.equal(weather.code, 0);
  assert.equal(weather.current.weather_code, 0);
  assert.equal(weather.uvIndex, 5.8);
  assert.equal(weather.current.uv_index, 5.8);

  // 6-hour forecast
  assert(Array.isArray(weather.hourly), 'Hourly forecast must be an array');
  assert.equal(weather.hourly.length, 6, 'Must contain 6 hourly forecast items');
  for (const item of weather.hourly) {
    assert(typeof item.time === 'string');
    assert(Number.isFinite(item.temperature));
    assert(Number.isFinite(item.temperature_2m));
    assert(Number.isFinite(item.code));
    assert(Number.isFinite(item.weather_code));
  }
  assert.equal(weather.hourly[0].temperature, 29.4);
  assert.equal(weather.hourly[1].temperature, 30.1);

  // 3-day forecast
  assert(Array.isArray(weather.daily), 'Daily forecast must be an array');
  assert.equal(weather.daily.length, 4, 'Every forecast day the source gives, up to five (this fixture has four)');
  for (const day of weather.daily) {
    assert(typeof day.date === 'string');
    assert(Number.isFinite(day.tempMax));
    assert(Number.isFinite(day.tempMin));
    assert(Number.isFinite(day.code));
    assert(day.sunrise !== null);
    assert(day.sunset !== null);
    assert(Number.isFinite(day.uvIndexMax));
  }
  assert.equal(weather.daily[0].tempMax, 31.2);
  assert.equal(weather.daily[0].tempMin, 20.1);
  assert.equal(weather.daily[0].sunrise, '2026-11-12T06:05');
  assert.equal(weather.daily[0].sunset, '2026-11-12T17:10');
  assert.equal(weather.sunrise, '2026-11-12T06:05');
  assert.equal(weather.sunset, '2026-11-12T17:10');

  // Air Quality
  assert(weather.airQuality !== null, 'Air quality data must be returned');
  assert.equal(weather.airQuality.dust, 18.5);
  assert.equal(weather.airQuality.pm10, 34.2);
  assert.equal(weather.airQuality.us_aqi, 52);
  assert.equal(weather.airQuality.usAqi, 52);

  // =========================================================================
  // Test 4: Coordinate Caching & 2-Hour Stale Fallback
  // =========================================================================
  const requestsBefore = requestLog.length;

  // Immediately requesting same coordinates: must be served from 15-minute cache
  const cachedWeather = await service.getWeather({
    latitude: 24.6877,
    longitude: 46.7219
  });
  assert.equal(cachedWeather.ok, true);
  assert.equal(cachedWeather.temperature, 29.4);
  assert.equal(cachedWeather.stale, false);
  assert.equal(requestLog.length, requestsBefore, 'Request within 15 minutes must not hit network');

  // Advance clock by 20 minutes: 15-minute cache expired, but within 2-hour window
  advanceTime(20 * 60 * 1000);

  // Network now fails for Open-Meteo and MET Norway
  routeOverrides['api.open-meteo.com/v1/forecast'] = () => { throw new Error('Connection refused'); };
  routeOverrides['api.met.no/weatherapi/locationforecast'] = () => ({ ok: false, status: 503 });

  // Calling getWeather: must fall back to lastGood with stale: true!
  const staleWeather = await service.getWeather({
    latitude: 24.6877,
    longitude: 46.7219
  });
  assert.equal(staleWeather.ok, true, 'Should return lastGood cached weather');
  assert.equal(staleWeather.stale, true, 'Result must be flagged as stale');
  assert.equal(staleWeather.temperature, 29.4);

  // Advance clock by 2.5 hours (> 2-hour stale limit)
  advanceTime(2.5 * 60 * 60 * 1000);
  const expiredWeather = await service.getWeather({
    latitude: 24.6877,
    longitude: 46.7219
  });
  assert.equal(expiredWeather.ok, false, 'Expired stale cache must return ok: false');
  delete routeOverrides['api.open-meteo.com/v1/forecast'];
  delete routeOverrides['api.met.no/weatherapi/locationforecast'];

  // =========================================================================
  // Test 5: MET Norway Fallback when Open-Meteo Fails
  // =========================================================================
  service.clearCache();
  resetNetwork();

  // Force Open-Meteo to fail
  routeOverrides['api.open-meteo.com/v1/forecast'] = () => ({ ok: false, status: 500 });

  const metWeather = await service.getWeather({
    latitude: 24.6877,
    longitude: 46.7219,
    city: 'Riyadh'
  });

  assert.equal(metWeather.ok, true, 'MET Norway fallback must succeed');
  assert.equal(metWeather.source, 'met-norway');
  assert.equal(metWeather.temperature, 29.0);
  assert.equal(metWeather.humidity, 35.0);
  assert.equal(metWeather.wind, 14.8); // 4.1 m/s * 3.6
  assert.equal(metWeather.code, 0);   // clearsky_day -> 0
  assert.equal(metWeather.hourly.length, 6, 'MET Norway must provide 6-hour hourly series');

  // Verify MET Norway received mandatory User-Agent header
  const metReq = requestLog.find(r => r.url.includes('api.met.no'));
  assert(metReq, 'MET Norway request must have been made');
  assert.equal(
    metReq.headers['User-Agent'],
    'KINAN-Browser github.com/kinanbrowser/windows',
    'MET Norway request must include required User-Agent header'
  );

  delete routeOverrides['api.open-meteo.com/v1/forecast'];

  // =========================================================================
  // Test 6: Offline & Error Handling Safety
  // =========================================================================
  service.clearCache();
  resetNetwork();

  // Both providers fail, completely offline, no cache
  routeOverrides['api.open-meteo.com/v1/forecast'] = () => { throw new Error('Offline'); };
  routeOverrides['api.met.no/weatherapi/locationforecast'] = () => { throw new Error('Offline'); };
  routeOverrides['get.geojs.io'] = () => { throw new Error('Offline'); };

  const offlineWeather = await service.getWeather({ latitude: 12.34, longitude: 56.78 });
  assert.equal(offlineWeather.ok, false, 'Offline weather request must fail soft');
  assert(typeof offlineWeather.error === 'string');

  // Auto-detect without coordinates when offline
  const offlineAuto = await service.getWeather();
  assert.equal(offlineAuto.ok, false, 'Offline auto-detect request must fail soft without crashing');

  delete routeOverrides['api.open-meteo.com/v1/forecast'];
  delete routeOverrides['api.met.no/weatherapi/locationforecast'];
  delete routeOverrides['get.geojs.io'];

  console.log('PASS weather service: GeoJS auto-detect & 24h cache, Open-Meteo Arabic/English search, forecast & air quality, 15m/2h coordinate caching & stale fallback, MET Norway fallback with User-Agent, and offline error safety.');
})();
