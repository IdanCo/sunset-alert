import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWeatherForecast, forecastAt, weatherPhrase } from './weather-forecast.js';

const sunsetAt = Date.parse('2026-12-03T14:37:00Z');
const alert = { latitude: 32.081234, longitude: 34.781234, next: { sunsetAt }, webhook: 'secret', name: 'Private office' };
const entries = {
  properties: {
    timeseries: [
      { time: '2026-12-03T14:00:00Z', data: { instant: { details: { cloud_area_fraction: 30 } }, next_1_hours: { details: { precipitation_amount: 0 }, summary: { symbol_code: 'partlycloudy_day' } } } },
      { time: '2026-12-03T15:00:00Z', data: { instant: { details: { cloud_area_fraction: 55 } } } },
    ],
  },
};
const forecast = { cloud: 55, precipitation: 0, symbol: 'partlycloudy_day' };

function fixture(request) {
  let now = Date.parse('2026-12-03T13:00:00Z');
  const cache = new Map();
  const get = createWeatherForecast({
    request,
    readCache: async (key) => cache.get(key),
    writeCache: async (key, value) => cache.set(key, value),
    clock: () => now,
    sleep: async () => {},
  });
  return { get, cache, advance: (ms) => { now += ms; } };
}

test('uses sunset hourly forecast, rounded location and identifying UA, never names or hooks', async () => {
  let calls = 0;
  const { get } = fixture(async (url, options) => {
    calls++;
    assert.equal(url.hostname, 'api.met.no');
    assert.deepEqual([...url.searchParams], [['lat', '32.08'], ['lon', '34.78']]);
    assert.match(options.headers['user-agent'], /github.com\/IdanCo\/sunset-alert/);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.doesNotMatch(url.toString(), /secret|Private/);
    return Response.json(entries);
  });
  assert.deepEqual(await Promise.all([get(alert), get(alert)]), [forecast, forecast]);
  assert.deepEqual(await get(alert), forecast);
  assert.equal(calls, 1);
});

test('honors expiration and reuses last modified forecast on 304', async () => {
  const expires = 'Thu, 03 Dec 2026 18:00:00 GMT';
  const modified = 'Thu, 03 Dec 2026 12:00:00 GMT';
  let calls = 0;
  const { get, advance } = fixture(async (url, options) => {
    calls++;
    if (calls === 1) return Response.json(entries, { headers: { expires, 'last-modified': modified } });
    assert.equal(options.headers['if-modified-since'], modified);
    return new Response(null, { status: 304 });
  });
  await get(alert);
  advance(4 * 3600_000);
  assert.deepEqual(await get(alert), forecast);
  assert.equal(calls, 1);
  advance(2 * 3600_000);
  assert.deepEqual(await get(alert), forecast);
  assert.equal(calls, 2);
});

test('errors and unavailable forecasts return null and do not retry immediately', async () => {
  let calls = 0;
  const { get } = fixture(async () => { calls++; throw Error('unavailable'); });
  assert.equal(await get(alert), null);
  assert.equal(await get(alert), null);
  assert.equal(calls, 1);
  assert.equal(await get({ ...alert, latitude: 91 }), null);
  assert.equal(forecastAt([{ at: sunsetAt + 7200_000, cloud: 50 }], sunsetAt), null);
});

test('maps weather honestly without promising colors', () => {
  assert.match(weatherPhrase(forecast), /may be a colorful sunset/);
  assert.match(weatherPhrase({ cloud: 10 }), /Mostly clear/);
  assert.match(weatherPhrase({ cloud: 80 }), /Mostly cloudy/);
  assert.match(weatherPhrase({ cloud: 99 }), /Overcast/);
  assert.match(weatherPhrase({ cloud: 10, precipitation: 0.5 }), /Precipitation/);
  assert.match(weatherPhrase({ cloud: 10, symbol: 'rain_day' }), /Rain/);
  assert.match(weatherPhrase({ cloud: 10, symbol: 'rainandthunder_day' }), /Thunderstorms/);
  assert.match(weatherPhrase({ cloud: 10, symbol: 'fog' }), /Fog/);
  assert.equal(weatherPhrase(null), null);
  assert.equal(weatherPhrase({ cloud: null }), null);
});

test('reuses durable cached forecasts across worker instances', async () => {
  const cache = new Map();
  let calls = 0;
  const options = {
    request: async () => { calls++; return Response.json(entries); },
    readCache: async (key) => cache.get(key),
    writeCache: async (key, value) => cache.set(key, value),
    clock: () => Date.parse('2026-12-03T13:00:00Z'),
  };
  await createWeatherForecast(options)(alert);
  assert.deepEqual(await createWeatherForecast(options)(alert), forecast);
  assert.equal(calls, 1);
});

test('respects Retry-After on a throttled forecast response', async () => {
  let calls = 0;
  const { get, advance } = fixture(async () => {
    calls++;
    return new Response(null, { status: 429, headers: { 'retry-after': '18000' } });
  });
  assert.equal(await get(alert), null);
  advance(4 * 3600_000);
  assert.equal(await get(alert), null);
  assert.equal(calls, 1);
  advance(2 * 3600_000);
  await get(alert);
  assert.equal(calls, 2);
});

test('one-hour cache is shared per rounded location and refreshes on expiry', async () => {
  let calls = 0;
  const { get, advance } = fixture(async () => { calls++; return Response.json(entries); });
  await get(alert);
  await get({ ...alert, latitude: 32.089, longitude: 34.789 });
  advance(3_599_999);
  await get(alert);
  assert.equal(calls, 1);
  await get({ ...alert, latitude: 51.51, longitude: -0.12 });
  assert.equal(calls, 2);
  advance(1);
  await get(alert);
  assert.equal(calls, 3);
});

test('separate workers share a transactional reservation before calling MET Norway', async () => {
  const cache = new Map();
  let calls = 0;
  const options = {
    request: async () => { calls++; return Response.json(entries); },
    readCache: async key => cache.get(key),
    writeCache: async (key, value) => cache.set(key, value),
    reserveCache: async (key, value, now) => {
      if (cache.get(key)?.expiresAt > now) return false;
      cache.set(key, value);
      return true;
    },
    clock: () => Date.parse('2026-12-03T13:00:00Z'),
  };
  const first = createWeatherForecast(options);
  const second = createWeatherForecast(options);
  await Promise.all([first(alert), second(alert)]);
  assert.deepEqual(await second(alert), forecast);
  assert.equal(calls, 1);
});
