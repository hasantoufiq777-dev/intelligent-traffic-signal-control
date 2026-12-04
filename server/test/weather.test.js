import { describe, expect, it, vi } from 'vitest';
import { createWeatherService } from '../src/weather.js';

const HOUR = 3600;
const time = 1_800_000_000;
const data = {
  current: { time: time + 900, temperature_2m: 24, precipitation: 0, weather_code: 0, interval: 900 },
  hourly: {
    time: Array.from({ length: 10 }, (_, index) => time + index * HOUR),
    visibility: [800],
    precipitation_probability: [null, 0, 40],
  },
};

describe('weather forecast cache', () => {
  it('shares concurrent requests and preserves zero and missing forecast values', async () => {
    const load = vi.fn().mockResolvedValue(data);
    const getWeather = createWeatherService({ load });
    const [first, second] = await Promise.all([getWeather(), getWeather()]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(first.current).toMatchObject({ precipitation: 0, visibility: 800, wind: null });
    expect(first.hourly).toHaveLength(6);
    expect(first.hourly[0]).toMatchObject({ time: time + HOUR, precipitationChance: 0, temperature: null });
    expect(first.hourly[2].precipitationChance).toBeNull();
    await getWeather();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('backs off failures, serves stale data, and rejects expired or invalid data', async () => {
    let clock = 0;
    const load = vi.fn().mockResolvedValueOnce(data).mockResolvedValue({ current: {} });
    const getWeather = createWeatherService({ load, now: () => clock });
    expect((await getWeather()).stale).toBe(false);
    clock += 15 * 60_000;
    expect((await getWeather()).stale).toBe(true);
    await getWeather();
    expect(load).toHaveBeenCalledTimes(2);
    clock += 2 * HOUR * 1000;
    expect(await getWeather()).toBeNull();
    expect(load).toHaveBeenCalledTimes(3);
  });
});
