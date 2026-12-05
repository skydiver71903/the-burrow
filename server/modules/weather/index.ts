/**
 * THE DÉISE: the weather, from Open-Meteo (https://open-meteo.com), free for
 * non-commercial use with no key. Its data is CC BY 4.0, so the wall credits
 * "Weather data by Open-Meteo" wherever the forecast is shown.
 *
 * Every WEATHER_REFRESH_MS the server reads, for home (Bethlehem, PA 18018):
 * the weather now, the next HOURS_AHEAD hours and DAYS_AHEAD days; and for
 * Dungarvan the weather now. All of it is held in memory: nothing stored,
 * nothing exported. The wall gets it as the `weather` block of /api/panel
 * (the Weather page under THE DAY and the header), and the Map's older
 * `weather` field is filled from it too when no Home Assistant weather entity
 * is named (map/weather.ts), so the newspaper and the month view see it.
 *
 * To move house: change HOME below (latitude, longitude, the name printed and
 * the IANA time zone).
 */
import type { BurrowModule } from '../../module.ts';

export const HOME = { name: 'Bethlehem, PA', latitude: 40.6259, longitude: -75.3705, timeZone: 'America/New_York' } as const;
export const AWAY = { name: 'Dungarvan', latitude: 52.0845, longitude: -7.625, timeZone: 'Europe/Dublin' } as const;

export const WEATHER_REFRESH_MS = 15 * 60_000;
const FETCH_TIMEOUT_MS = 20_000;
const HOURS_AHEAD = 16;
const DAYS_AHEAD = 10;
/** A reading older than this is not shown as current. */
const STALE_MS = 2 * 60 * 60_000;

/** Home Assistant's condition words, which the rest of the wall already draws. */
export type SkyCondition =
  | 'sunny' | 'clear-night' | 'partlycloudy' | 'cloudy' | 'fog' | 'rainy' | 'pouring'
  | 'snowy' | 'snowy-rainy' | 'lightning-rainy' | 'hail';

/** A WMO weather code (Open-Meteo's `weather_code`) as a condition and a word. */
export function sky(code: number | null | undefined, isDay = true): { condition: SkyCondition; word: string } {
  switch (code) {
    case 0: return { condition: isDay ? 'sunny' : 'clear-night', word: 'Clear' };
    case 1: return { condition: isDay ? 'sunny' : 'clear-night', word: 'Mostly clear' };
    case 2: return { condition: 'partlycloudy', word: 'Partly cloudy' };
    case 3: return { condition: 'cloudy', word: 'Cloudy' };
    case 45: case 48: return { condition: 'fog', word: 'Fog' };
    case 51: case 53: case 55: return { condition: 'rainy', word: 'Drizzle' };
    case 56: case 57: return { condition: 'snowy-rainy', word: 'Freezing drizzle' };
    case 61: return { condition: 'rainy', word: 'Light rain' };
    case 63: return { condition: 'rainy', word: 'Rain' };
    case 65: return { condition: 'pouring', word: 'Heavy rain' };
    case 66: case 67: return { condition: 'snowy-rainy', word: 'Freezing rain' };
    case 71: return { condition: 'snowy', word: 'Light snow' };
    case 73: return { condition: 'snowy', word: 'Snow' };
    case 75: return { condition: 'snowy', word: 'Heavy snow' };
    case 77: return { condition: 'snowy', word: 'Snow grains' };
    case 80: return { condition: 'rainy', word: 'Showers' };
    case 81: return { condition: 'rainy', word: 'Rain showers' };
    case 82: return { condition: 'pouring', word: 'Heavy showers' };
    case 85: case 86: return { condition: 'snowy', word: 'Snow showers' };
    case 95: return { condition: 'lightning-rainy', word: 'Thunderstorms' };
    case 96: case 99: return { condition: 'hail', word: 'Storms with hail' };
    default: return { condition: 'cloudy', word: '' };
  }
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export const compass = (deg: number | null) => (deg === null ? '' : COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!);

export type WeatherHour = { time: string; temp: number | null; precip: number | null; condition: SkyCondition };
export type WeatherDay = { day: string; high: number | null; low: number | null; precip: number | null; snow: number | null; condition: SkyCondition; word: string };
export type WeatherPanelBlock = {
  place: string;
  unit: '°F';
  /** When home's weather last answered. */
  fetchedAt: string | null;
  now: { temp: number | null; feels: number | null; humidity: number | null; windMph: number | null; windFrom: string; condition: SkyCondition; word: string; at: string } | null;
  today: { high: number | null; low: number | null; precip: number | null; sunrise: string | null; sunset: string | null } | null;
  hours: WeatherHour[];
  days: WeatherDay[];
  away: { place: string; timeZone: string; temp: number | null; condition: SkyCondition; word: string } | null;
  problem: string | null;
  credit: 'Weather data by Open-Meteo';
};

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round = (v: unknown): number | null => { const n = num(v); return n === null ? null : Math.round(n); };
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function forecastUrl(place: { latitude: number; longitude: number; timeZone: string }, full: boolean): string {
  const q = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    timezone: place.timeZone,
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    current: full
      ? 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,is_day'
      : 'temperature_2m,weather_code,is_day',
  });
  if (full) {
    q.set('hourly', 'temperature_2m,precipitation_probability,weather_code,is_day');
    q.set('forecast_hours', String(HOURS_AHEAD + 2));
    q.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,snowfall_sum,sunrise,sunset');
    q.set('forecast_days', String(DAYS_AHEAD));
  } else {
    q.set('forecast_days', '1');
  }
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

async function getJson(url: string): Promise<Raw> {
  const res = await fetch(url, { headers: { 'user-agent': 'TheDeise/1.0 (family kitchen wall)' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  return (await res.json()) as Raw;
}

/** Home's answer as the wall block (without `away`, `problem` or `fetchedAt`). Exported for the test. */
export function homeFrom(json: Raw): Pick<WeatherPanelBlock, 'now' | 'today' | 'hours' | 'days'> {
  const cur = (json.current ?? {}) as Raw;
  const curSky = sky(num(cur.weather_code), cur.is_day !== 0);
  const now = cur.time
    ? {
        temp: round(cur.temperature_2m),
        feels: round(cur.apparent_temperature),
        humidity: round(cur.relative_humidity_2m),
        windMph: round(cur.wind_speed_10m),
        windFrom: compass(num(cur.wind_direction_10m)),
        condition: curSky.condition,
        word: curSky.word,
        at: String(cur.time),
      }
    : null;

  const h = (json.hourly ?? {}) as Raw;
  const times = arr(h.time).map(String);
  const nowHour = now ? now.at.slice(0, 13) : '';
  const start = Math.max(0, times.findIndex((t) => t.slice(0, 13) >= nowHour));
  const hours: WeatherHour[] = times.slice(start, start + HOURS_AHEAD).map((time, i) => ({
    time,
    temp: round(arr(h.temperature_2m)[start + i]),
    precip: round(arr(h.precipitation_probability)[start + i]),
    condition: sky(num(arr(h.weather_code)[start + i]), arr(h.is_day)[start + i] !== 0).condition,
  }));

  const d = (json.daily ?? {}) as Raw;
  const days: WeatherDay[] = arr(d.time).map(String).slice(0, DAYS_AHEAD).map((day, i) => {
    const s = sky(num(arr(d.weather_code)[i]));
    const snow = num(arr(d.snowfall_sum)[i]);
    return {
      day,
      high: round(arr(d.temperature_2m_max)[i]),
      low: round(arr(d.temperature_2m_min)[i]),
      precip: round(arr(d.precipitation_probability_max)[i]),
      snow: snow === null ? null : Math.round(snow * 10) / 10,
      condition: s.condition,
      word: s.word,
    };
  });
  const today = days[0]
    ? { high: days[0].high, low: days[0].low, precip: days[0].precip, sunrise: arr(d.sunrise)[0] ? String(arr(d.sunrise)[0]) : null, sunset: arr(d.sunset)[0] ? String(arr(d.sunset)[0]) : null }
    : null;
  return { now, today, hours, days };
}

let block: WeatherPanelBlock = { place: HOME.name, unit: '°F', fetchedAt: null, now: null, today: null, hours: [], days: [], away: null, problem: null, credit: 'Weather data by Open-Meteo' };

export async function refreshWeather(): Promise<void> {
  const [home, away] = await Promise.allSettled([getJson(forecastUrl(HOME, true)), getJson(forecastUrl(AWAY, false))]);
  if (home.status === 'fulfilled') {
    block = { ...block, ...homeFrom(home.value), fetchedAt: new Date().toISOString(), problem: null };
  } else {
    console.warn(`[weather] Open-Meteo could not be read: ${home.reason instanceof Error ? home.reason.message : home.reason}`);
    block = { ...block, problem: 'The weather could not be reached just now; the wall will try again shortly.' };
  }
  if (away.status === 'fulfilled') {
    const cur = (away.value.current ?? {}) as Raw;
    const s = sky(num(cur.weather_code), cur.is_day !== 0);
    block = { ...block, away: { place: AWAY.name, timeZone: AWAY.timeZone, temp: round(cur.temperature_2m), condition: s.condition, word: s.word } };
  }
}

/** The block as the wall gets it; a reading over two hours old is not passed on as now. */
export function weatherBlock(at = Date.now()): WeatherPanelBlock {
  const fresh = block.fetchedAt !== null && at - Date.parse(block.fetchedAt) <= STALE_MS;
  return fresh ? block : { ...block, now: null, hours: [], away: null };
}

/**
 * The same weather in the Map's older shape (map/weather.ts `WeatherView`), so
 * the header, the newspaper and the month view read it with no change. Null
 * until the first answer, or when it is over two hours old.
 */
export function mapShapedWeather(at = Date.now()): {
  now: { condition: string; temperature: number | null; unit: string | null; observed_at: string | null; stale: boolean } | null;
  forecast: { day: string; condition: string; high: number | null; low: number | null }[];
  forecast_at: string | null;
} | null {
  const view = weatherBlock(at);
  if (!view.fetchedAt || !view.now) return null;
  return {
    now: { condition: view.now.condition, temperature: view.now.temp, unit: '°F', observed_at: view.fetchedAt, stale: false },
    forecast: view.days.map((d) => ({ day: d.day, condition: d.condition, high: d.high, low: d.low })),
    forecast_at: view.fetchedAt,
  };
}

export const weather: BurrowModule = {
  id: 'weather',
  title: 'Weather',
  nav: { label: 'Weather', glyph: '☀', href: '/weather', order: 86 },
  migrations: [],
  routes: [],
  widget: () => null,
  panel: () => weatherBlock(),
  start: () => {
    void refreshWeather();
    setInterval(() => void refreshWeather(), WEATHER_REFRESH_MS);
  },
  exportContent: () => [],
};
