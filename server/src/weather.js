const LOCATION = { name: 'Khulna, Bangladesh', latitude: 22.8098, longitude: 89.5644, timezone: 'Asia/Dhaka' };
const CACHE_MS = 15 * 60_000;
const RETRY_MS = 2 * 60_000;
const STALE_MS = 2 * 60 * 60_000;

const finite = (value) => Number.isFinite(value) ? value : null;
const at = (values, index) => Array.isArray(values) ? finite(values[index]) : null;

/** Match hourly values by timestamp and preserve unavailable measurements as null. */
function parseForecast(data) {
  const current = data?.current;
  const hourly = data?.hourly;
  if (!Number.isFinite(current?.time) || !Number.isFinite(current.temperature_2m)
      || !Array.isArray(hourly?.time)) {
    throw new Error('Invalid Open-Meteo forecast');
  }
  const hours = hourly.time.flatMap((time, index) => Number.isFinite(time) ? [{
    time,
    temperature: at(hourly.temperature_2m, index),
    condition: at(hourly.weather_code, index),
    precipitationChance: at(hourly.precipitation_probability, index),
    visibility: at(hourly.visibility, index),
  }] : []);
  const visibility = hours.findLast((hour) => hour.time <= current.time)?.visibility
    ?? null;

  return {
    location: { name: LOCATION.name, timezone: LOCATION.timezone },
    current: {
      time: current.time,
      temperature: current.temperature_2m,
      feelsLike: finite(current.apparent_temperature),
      precipitation: finite(current.precipitation),
      interval: finite(current.interval),
      condition: finite(current.weather_code),
      wind: finite(current.wind_speed_10m),
      visibility,
    },
    hourly: hours.filter((hour) => hour.time > current.time).slice(0, 6),
  };
}

async function fetchForecast() {
  const query = new URLSearchParams({
    latitude: LOCATION.latitude,
    longitude: LOCATION.longitude,
    timezone: LOCATION.timezone,
    timeformat: 'unixtime',
    current: 'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,weather_code,precipitation_probability,visibility',
    forecast_days: '2',
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, {
    signal: AbortSignal.timeout(6_000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`Open-Meteo returned HTTP ${response.status}`);
  return response.json();
}

/** Share one forecast request across viewers and bound retries and cached data age. */
export function createWeatherService({ load = fetchForecast, now = Date.now } = {}) {
  let cached = null;
  let fetchedAt = 0;
  let retryAt = 0;
  let pending;

  function snapshot() {
    const age = now() - fetchedAt;
    if (!cached || age >= STALE_MS) return null;
    return { ...cached, stale: age >= CACHE_MS };
  }

  return async function getWeather() {
    if ((cached && now() - fetchedAt < CACHE_MS) || now() < retryAt) return snapshot();
    pending ??= Promise.resolve()
      .then(load)
      .then((data) => {
        cached = parseForecast(data);
        fetchedAt = now();
      })
      .catch(() => { retryAt = now() + RETRY_MS; })
      .finally(() => { pending = undefined; });
    await pending;
    return snapshot();
  };
}
