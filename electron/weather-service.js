'use strict';
/**
 * KINAN Browser — Weather Service
 *
 * Provides weather forecasts, air quality readings, IP-based auto-detection,
 * and geocoding search for Arab & international cities.
 *
 * External API Guidelines & Terms:
 *
 * 1. GeoJS IP Geolocation (https://www.geojs.io/):
 *    - Free, open IP geolocation lookup API requiring no API key.
 *    - Suitable for client applications and fair-use traffic.
 *    - Responses are cached locally for 24 hours to minimize unnecessary network calls.
 *    - Terms & privacy: https://www.geojs.io/terms-and-privacy/
 *
 * 2. Open-Meteo Weather & Geocoding APIs (https://open-meteo.com/):
 *    - Free for non-commercial use with fair usage policies. No API key required.
 *    - Open data under Creative Commons Attribution 4.0 International (CC BY 4.0).
 *    - Provides high-resolution weather, hourly, daily, and air quality forecasts.
 *
 * 3. MET Norway Locationforecast (https://api.met.no/weatherapi/locationforecast/2.0/):
 *    - Fallback provider when Open-Meteo is temporarily unreachable.
 *    - Open government data licensed under NLOD (Norwegian Licence for Open Government Data) and CC BY 4.0.
 *    - Mandatory Requirement: A descriptive User-Agent header must identify the application
 *      and provide contact info (e.g. project URL or maintainer email).
 *    - User-Agent used: "KINAN-Browser github.com/kinanbrowser/windows"
 *      NOTE: This header is temporary pending final maintainer contact / domain decisions.
 */

const DEFAULT_COORDS = Object.freeze({
  latitude: 21.5433,
  longitude: 39.1728,
  city: 'Jeddah',
  country: 'Saudi Arabia'
});

const LOCATION_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours
const FRESH_CACHE_TTL = 15 * 60 * 1000;         // 15 minutes
const STALE_CACHE_MAX_AGE = 2 * 60 * 60 * 1000; // 2 hours
const MET_NORWAY_USER_AGENT = 'KINAN-Browser github.com/kinanbrowser/windows';

/**
 * Maps MET Norway weather symbol codes to standard WMO weather codes.
 * @param {string} symbol
 * @returns {number} WMO weather code (0-99)
 */
function metSymbolToWeatherCode(symbol) {
  if (!symbol || typeof symbol !== 'string') return 1;
  const base = symbol.split('_')[0].toLowerCase();
  switch (base) {
    case 'clearsky':
      return 0;
    case 'fair':
      return 1;
    case 'partlycloudy':
      return 2;
    case 'cloudy':
      return 3;
    case 'fog':
      return 45;
    case 'lightrain':
    case 'drizzle':
      return 51;
    case 'rain':
      return 63;
    case 'heavyrain':
      return 65;
    case 'rainshowers':
      return 80;
    case 'heavyrainshowers':
      return 82;
    case 'lightsleet':
    case 'sleet':
      return 68;
    case 'lightsnow':
      return 71;
    case 'snow':
      return 73;
    case 'heavysnow':
      return 75;
    case 'snowshowers':
      return 85;
    case 'thunder':
    case 'thunderstorm':
    case 'rainandthunder':
    case 'lightrainandthunder':
    case 'heavyrainandthunder':
      return 95;
    default:
      return 1;
  }
}

/**
 * Format coordinate pair to a consistent cache key rounded to 4 decimals.
 */

// City search ranking (stress 0.9.119): the geocoder lists small US towns before Mecca or Medina and finds
// nothing for «المدينة المنورة». Well-known names are searched under the geocoder's own spelling as well,
// Arabic is normalized, results are ranked by population and, for an Arabic interface, Saudi cities first.
const CITY_ALIASES = [
  [['mecca', 'makkah', 'makka', 'mekka', 'makkah al mukarramah', 'مكة', 'مكه', 'مكة المكرمة', 'مكه المكرمه'], 'مكة المكرمة'],
  [['medina', 'madinah', 'madina', 'al madinah', 'al-madinah', 'medinah', 'المدينة', 'المدينه', 'المدينة المنورة', 'المدينه المنوره', 'مدينة المنورة', 'المدينة النبوية'], 'المدينة'],
  [['riyadh', 'riyad', 'الرياض'], 'الرياض'],
  [['jeddah', 'jidda', 'jiddah', 'jedda', 'جدة', 'جده'], 'جدة'],
  [['dammam', 'الدمام'], 'الدمام']
];
function normalizeCityQuery(text) {
  return String(text || '').normalize('NFKC').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625]/g, '\u0627').replace(/\u0649/g, '\u064A')
    .replace(/[\s\u00A0]+/g, ' ').trim();
}
const ALIAS_INDEX = new Map();
for (const [names, term] of CITY_ALIASES) for (const n of names) ALIAS_INDEX.set(normalizeCityQuery(n), term);
function cityQueryVariants(query) {
  const norm = normalizeCityQuery(query), out = [query.trim()];
  const alias = ALIAS_INDEX.get(norm) || ALIAS_INDEX.get(norm.replace(/\u0629/g, '\u0647')) ||
    ALIAS_INDEX.get(norm.replace(/\u0647(?=\s|$)/g, '\u0629'));
  if (alias) out.push(alias);
  if (/[\u0600-\u06FF]/.test(norm)) {
    const words = norm.split(' ');
    if (words.length > 1) out.push(words[0]);
    const bare = words.map(w => w.replace(/^\u0627\u0644(?=..)/, '')).join(' ');
    if (bare !== norm) out.push(bare);
  }
  return [...new Set(out.filter(Boolean))].slice(0, 4);
}
function rankCities(results, language = 'ar') {
  const score = r => Math.log10((r.population || 0) + 1) + (language === 'ar' && r.countryCode === 'SA' ? 3 : 0);
  return results.map((r, i) => ({ r, i, s: score(r) })).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.r);
}

function coordKey(latitude, longitude) {
  const lat = Number(latitude).toFixed(4);
  const lon = Number(longitude).toFixed(4);
  return `${lat},${lon}`;
}

/**
 * Create a weather service instance.
 *
 * @param {object} options
 * @param {function} [options.serviceFetch] Network fetch function
 * @param {object} [options.app] Electron app instance (optional)
 * @param {object} [options.path] Node.js path module (optional)
 * @param {function} [options.clock] Clock function returning ms timestamp (default Date.now)
 */
function createWeatherService({ serviceFetch = global.fetch, app = null, path = null, clock = Date.now } = {}) {
  // 24-hour location cache
  let locationCache = {
    value: null,
    expires: 0,
    pending: null
  };

  // Weather coordinate caches: key -> { value, expires, lastGood, lastGoodAt }
  const coordCache = new Map();
  const coordPending = new Map();

  /**
   * Auto-detect location by client IP using GeoJS.
   * Cached for 24 hours unless force is true.
   *
   * @param {boolean} [force=false] Force fresh lookup
   * @returns {Promise<object>} Detected location object or failure result
   */
  async function detectLocation(force = false) {
    const now = clock();
    if (!force && locationCache.value && locationCache.expires > now) {
      return locationCache.value;
    }
    if (locationCache.pending) {
      return locationCache.pending;
    }

    locationCache.pending = (async () => {
      try {
        const response = await serviceFetch('https://get.geojs.io/v1/ip/geo.json', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(9000),
          redirect: 'error'
        });

        if (!response.ok) {
          throw new Error(`GeoJS HTTP ${response.status}`);
        }

        const data = await response.json();
        const latitude = parseFloat(data.latitude);
        const longitude = parseFloat(data.longitude);

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          throw new Error('GeoJS returned invalid coordinates');
        }

        const value = {
          ok: true,
          ip: String(data.ip || ''),
          city: String(data.city || ''),
          country: String(data.country || ''),
          countryCode: String(data.country_code || data.countryCode || ''),
          latitude,
          longitude,
          timezone: String(data.timezone || '')
        };

        locationCache.value = value;
        locationCache.expires = now + LOCATION_CACHE_TTL;
        return value;
      } catch (err) {
        // Return stale cached location if available
        if (locationCache.value) {
          return { ...locationCache.value, stale: true };
        }
        return {
          ok: false,
          error: err.message || 'location-detect-failed'
        };
      } finally {
        locationCache.pending = null;
      }
    })();

    return locationCache.pending;
  }

  /**
   * Search city by name (Arabic or English) using Open-Meteo Geocoding API.
   *
   * @param {string} query Search term
   * @returns {Promise<object>} Search results
   */
  async function searchCity(query, { language = 'ar' } = {}) {
    if (!query || typeof query !== 'string' || !query.trim()) {
      return { ok: true, results: [] };
    }
    const lang = language === 'en' ? 'en' : 'ar';
    const fetchOne = async name => {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=20&language=ar&format=json`;
      const response = await serviceFetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(9000),
        redirect: 'error'
      });
      if (!response.ok) throw new Error(`Geocoding HTTP ${response.status}`);
      const data = await response.json();
      return Array.isArray(data?.results) ? data.results : [];
    };

    try {
      const variants = cityQueryVariants(query);
      const lists = [];
      let firstError = null;
      // The typed name first; a known alias always; the shortened Arabic forms only when nothing was found.
      for (const [index, name] of variants.entries()) {
        if (index > 1 && lists.some(l => l.length)) break;
        try { lists.push(await fetchOne(name)); } catch (err) { firstError = firstError || err; }
      }
      if (!lists.length && firstError) throw firstError;
      const seen = new Set();
      const results = lists.flat()
        .map(item => {
          const latitude = Number(item.latitude);
          const longitude = Number(item.longitude);
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
          const key = item.id ?? `${latitude},${longitude}`;
          if (seen.has(key)) return null;
          seen.add(key);
          return {
            id: item.id,
            name: String(item.name || ''),
            country: String(item.country || ''),
            countryCode: String(item.country_code || ''),
            latitude,
            longitude,
            timezone: String(item.timezone || ''),
            admin1: item.admin1 ? String(item.admin1) : '',
            elevation: Number.isFinite(Number(item.elevation)) ? Number(item.elevation) : null,
            population: Number.isFinite(Number(item.population)) ? Number(item.population) : null
          };
        })
        .filter(Boolean);

      return { ok: true, results: rankCities(results, lang).slice(0, 10) };
    } catch (err) {
      return {
        ok: false,
        error: err.message || 'geocoding-search-failed',
        results: []
      };
    }
  }

  /**
   * Fetch air quality data from Open-Meteo Air Quality API.
   * Fails soft without throwing so main forecast can still proceed.
   */
  async function fetchAirQuality(latitude, longitude) {
    const lat = Number(latitude).toFixed(4);
    const lon = Number(longitude).toFixed(4);
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=dust,pm10,us_aqi`;

    try {
      const response = await serviceFetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
      });

      if (!response.ok) return null;
      const data = await response.json();
      const cur = data?.current;
      if (!cur) return null;

      const dust = Number.isFinite(Number(cur.dust)) ? Number(cur.dust) : null;
      const pm10 = Number.isFinite(Number(cur.pm10)) ? Number(cur.pm10) : null;
      const usAqi = Number.isFinite(Number(cur.us_aqi)) ? Number(cur.us_aqi) : null;

      return {
        dust,
        pm10,
        us_aqi: usAqi,
        usAqi
      };
    } catch {
      return null;
    }
  }

  /**
   * Fetch Open-Meteo forecast.
   */
  async function fetchOpenMeteoForecast(latitude, longitude) {
    const lat = Number(latitude).toFixed(4);
    const lon = Number(longitude).toFixed(4);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,uv_index&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max&timezone=auto`;

    const response = await serviceFetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(9000),
      redirect: 'error'
    });

    if (!response.ok) {
      throw new Error(`Open-Meteo HTTP ${response.status}`);
    }

    const data = await response.json();
    const cur = data?.current;
    if (!cur || !Number.isFinite(Number(cur.temperature_2m))) {
      throw new Error('Open-Meteo missing current conditions');
    }

    // 6-hour forecast (next 6 hours hourly temperature, weather_code)
    const hourly = [];
    if (data.hourly && Array.isArray(data.hourly.time)) {
      const times = data.hourly.time;
      const temps = data.hourly.temperature_2m || [];
      const codes = data.hourly.weather_code || [];
      const rains = data.hourly.precipitation_probability || [];
      let startIdx = 0;
      if (cur.time) {
        const prefix = cur.time.slice(0, 13);
        const idx = times.findIndex(t => t.startsWith(prefix) || t >= prefix);
        if (idx !== -1) startIdx = idx;
      }
      for (let i = startIdx; i < Math.min(startIdx + 6, times.length); i++) {
        const code = Number(codes[i] ?? 0);
        const temp = Number(temps[i]);
        hourly.push({
          time: times[i],
          temperature: temp,
          temperature_2m: temp,
          code,
          weather_code: code,
          rainChance: Number.isFinite(Number(rains[i])) ? Number(rains[i]) : null
        });
      }
    }

    // 5-day forecast (the expanded card shows five days)
    const daily = [];
    if (data.daily && Array.isArray(data.daily.time)) {
      const dTimes = data.daily.time;
      const dCodes = data.daily.weather_code || [];
      const dMax = data.daily.temperature_2m_max || [];
      const dMin = data.daily.temperature_2m_min || [];
      const dSunrise = data.daily.sunrise || [];
      const dSunset = data.daily.sunset || [];
      const dUvMax = data.daily.uv_index_max || [];
      const dRain = data.daily.precipitation_probability_max || [];

      for (let i = 0; i < Math.min(5, dTimes.length); i++) {
        const code = Number(dCodes[i] ?? 0);
        const tempMax = Number(dMax[i]);
        const tempMin = Number(dMin[i]);
        const uvIndexMax = Number(dUvMax[i] ?? 0);

        daily.push({
          date: dTimes[i],
          time: dTimes[i],
          code,
          weather_code: code,
          tempMax,
          tempMin,
          temperature_2m_max: tempMax,
          temperature_2m_min: tempMin,
          sunrise: dSunrise[i] || null,
          sunset: dSunset[i] || null,
          uvIndexMax,
          uv_index_max: uvIndexMax,
          rainChance: Number.isFinite(Number(dRain[i])) ? Number(dRain[i]) : null
        });
      }
    }

    const uvIndex = Number(cur.uv_index ?? daily[0]?.uvIndexMax ?? 0);

    return {
      source: 'open-meteo',
      current: {
        temperature_2m: Number(cur.temperature_2m),
        apparent_temperature: Number(cur.apparent_temperature ?? cur.temperature_2m),
        relative_humidity_2m: Number(cur.relative_humidity_2m ?? 0),
        wind_speed_10m: Number(cur.wind_speed_10m ?? 0),
        weather_code: Number(cur.weather_code ?? 0),
        uv_index: uvIndex
      },
      temperature: Number(cur.temperature_2m),
      apparent: Number(cur.apparent_temperature ?? cur.temperature_2m),
      humidity: Number(cur.relative_humidity_2m ?? 0),
      wind: Number(cur.wind_speed_10m ?? 0),
      code: Number(cur.weather_code ?? 0),
      uvIndex,
      uv_index: uvIndex,
      sunrise: daily[0]?.sunrise || null,
      sunset: daily[0]?.sunset || null,
      hourly,
      daily,
      time: cur.time || new Date(clock()).toISOString()
    };
  }

  /**
   * Fallback: Fetch forecast from MET Norway Locationforecast.
   */
  async function fetchMetNorwayForecast(latitude, longitude) {
    const lat = Number(latitude).toFixed(4);
    const lon = Number(longitude).toFixed(4);
    const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;

    const response = await serviceFetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': MET_NORWAY_USER_AGENT
      },
      signal: AbortSignal.timeout(9000),
      redirect: 'error'
    });

    if (!response.ok) {
      throw new Error(`MET Norway HTTP ${response.status}`);
    }

    const data = await response.json();
    const series = data?.properties?.timeseries;
    if (!Array.isArray(series) || series.length === 0) {
      throw new Error('MET Norway missing timeseries data');
    }

    const first = series[0];
    const details = first?.data?.instant?.details || {};
    const temp = Number(details.air_temperature);
    const humidity = Number(details.relative_humidity ?? 0);
    const windMs = Number(details.wind_speed ?? 0);
    const windKmh = Number((windMs * 3.6).toFixed(1));

    const symbol =
      first?.data?.next_1_hours?.summary?.symbol_code ||
      first?.data?.next_6_hours?.summary?.symbol_code ||
      '';
    const code = metSymbolToWeatherCode(symbol);

    // Extract next 6 hours from timeseries
    const hourly = series.slice(0, 6).map(entry => {
      const d = entry?.data?.instant?.details || {};
      const t = Number(d.air_temperature);
      const sym =
        entry?.data?.next_1_hours?.summary?.symbol_code ||
        entry?.data?.next_6_hours?.summary?.symbol_code ||
        symbol;
      const c = metSymbolToWeatherCode(sym);
      return {
        time: entry.time,
        temperature: t,
        temperature_2m: t,
        code: c,
        weather_code: c
      };
    });

    return {
      source: 'met-norway',
      current: {
        temperature_2m: temp,
        apparent_temperature: temp,
        relative_humidity_2m: humidity,
        wind_speed_10m: windKmh,
        weather_code: code,
        uv_index: 0
      },
      temperature: temp,
      apparent: temp,
      humidity,
      wind: windKmh,
      code,
      uvIndex: 0,
      uv_index: 0,
      sunrise: null,
      sunset: null,
      hourly,
      daily: [],
      time: first.time || new Date(clock()).toISOString()
    };
  }

  /**
   * Fetch forecast with Open-Meteo primary, MET Norway fallback, and air quality.
   */
  async function fetchForecastData(latitude, longitude) {
    let forecast = null;
    let airQuality = null;

    try {
      // Primary: Open-Meteo Forecast + Air Quality in parallel
      const [fcResult, aqResult] = await Promise.allSettled([
        fetchOpenMeteoForecast(latitude, longitude),
        fetchAirQuality(latitude, longitude)
      ]);

      if (fcResult.status === 'fulfilled') {
        forecast = fcResult.value;
        airQuality = aqResult.status === 'fulfilled' ? aqResult.value : null;
      } else {
        throw fcResult.reason || new Error('Open-Meteo forecast failed');
      }
    } catch {
      // Fallback: MET Norway Locationforecast
      forecast = await fetchMetNorwayForecast(latitude, longitude);
    }

    return {
      ...forecast,
      airQuality
    };
  }

  /**
   * Get forecast with coordinate caching (15 min fresh, 2 hr stale fallback).
   */
  async function getForecast({ latitude, longitude, city, country } = {}) {
    const lat = Number(latitude);
    const lon = Number(longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { ok: false, error: 'invalid-coordinates' };
    }

    const key = coordKey(lat, lon);
    const now = clock();
    const cached = coordCache.get(key);

    if (cached && cached.expires > now) {
      return {
        ...cached.value,
        city: city || cached.value.city,
        country: country || cached.value.country,
        stale: false
      };
    }

    if (coordPending.has(key)) {
      return coordPending.get(key);
    }

    const pendingPromise = (async () => {
      try {
        const rawForecast = await fetchForecastData(lat, lon);
        const result = {
          ok: true,
          city: city || '',
          country: country || '',
          latitude: lat,
          longitude: lon,
          ...rawForecast,
          stale: false,
          updatedAt: new Date(now).toISOString()
        };

        coordCache.set(key, {
          value: result,
          expires: now + FRESH_CACHE_TTL,
          lastGood: result,
          lastGoodAt: now
        });

        return result;
      } catch (err) {
        // Stale cache fallback up to 2 hours
        if (cached && cached.lastGood && now - cached.lastGoodAt < STALE_CACHE_MAX_AGE) {
          const staleResult = {
            ...cached.lastGood,
            city: city || cached.lastGood.city,
            country: country || cached.lastGood.country,
            stale: true
          };
          coordCache.set(key, {
            ...cached,
            value: staleResult,
            expires: now + 2 * 60 * 1000 // Retry in 2 minutes
          });
          return staleResult;
        }

        return {
          ok: false,
          error: err.message || 'weather-service-unavailable'
        };
      } finally {
        coordPending.delete(key);
      }
    })();

    coordPending.set(key, pendingPromise);
    return pendingPromise;
  }

  /**
   * Get comprehensive weather object. Auto-detects location if coordinates are omitted.
   *
   * @param {object} [options]
   * @param {number} [options.latitude]
   * @param {number} [options.longitude]
   * @param {string} [options.city]
   * @param {string} [options.country]
   * @returns {Promise<object>} Weather object with current, hourly, daily, airQuality, location, stale
   */
  async function getWeather({ latitude, longitude, city, country } = {}) {
    let lat = Number(latitude);
    let lon = Number(longitude);
    let cityName = typeof city === 'string' ? city : '';
    let countryName = typeof country === 'string' ? country : '';

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      const detected = await detectLocation();
      if (detected.ok && Number.isFinite(detected.latitude) && Number.isFinite(detected.longitude)) {
        lat = detected.latitude;
        lon = detected.longitude;
        if (!cityName) cityName = detected.city;
        if (!countryName) countryName = detected.country;
      } else {
        // Fallback to default coordinates (Jeddah)
        lat = DEFAULT_COORDS.latitude;
        lon = DEFAULT_COORDS.longitude;
        if (!cityName) cityName = DEFAULT_COORDS.city;
        if (!countryName) countryName = DEFAULT_COORDS.country;
      }
    }

    const forecast = await getForecast({
      latitude: lat,
      longitude: lon,
      city: cityName,
      country: countryName
    });

    if (!forecast.ok) {
      return forecast;
    }

    return {
      ...forecast,
      city: cityName || forecast.city,
      country: countryName || forecast.country
    };
  }

  /**
   * Clear all in-memory caches (for tests and resets).
   */
  function clearCache() {
    locationCache = { value: null, expires: 0, pending: null };
    coordCache.clear();
    coordPending.clear();
  }

  return {
    detectLocation,
    searchCity,
    getForecast,
    getWeather,
    clearCache
  };
}

module.exports = {
  createWeatherService,
  metSymbolToWeatherCode,
  coordKey
};
