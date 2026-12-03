import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPreview, defaultOffice, officeFromIp, previewOffice } from './preview.js';

const now = new Date('2026-12-03T12:00:00Z');

test('uses city-level IP location only when coordinates and time zone are usable', () => {
  const lookup = ip => {
    assert.equal(ip, '192.0.2.1');
    return { city: 'London', ll: [51.51, -0.12], timezone: 'Europe/London' };
  };
  assert.deepEqual(officeFromIp('192.0.2.1', lookup), {
    name: 'London', latitude: 51.51, longitude: -0.12, timezone: 'Europe/London',
  });
  assert.equal(officeFromIp('127.0.0.1', () => null), null);
  assert.equal(officeFromIp('192.0.2.1', () => ({ city: '', ll: [0, 0], timezone: 'UTC' })), null);
  assert.equal(previewOffice({ ...defaultOffice, timezone: 'Invalid' }), null);
  assert.equal(previewOffice({ ...defaultOffice, latitude: 101 }), null);
});

test('preview uses forecast at the actual next sunset and reflects reminder lead time', async () => {
  const result = await buildPreview(defaultOffice, 15, now, { forecast: alert => {
    assert.equal(alert.next.sunsetAt - alert.next.fireAt, 15 * 60_000);
    assert.equal(alert.name, 'Tel Aviv');
    return { cloud: 55, precipitation: 0 };
  } });
  assert.ok(result.hasForecast);
  assert.match(result.message, /Tel Aviv — sunset at 16:3\d/);
  assert.match(result.message, /Partly cloudy/);
  assert.match(result.message, /civil twilight/);
  assert.match(result.message, /MET Norway/);
  const tomorrow = await buildPreview(defaultOffice, 15, new Date('2026-12-03T15:00:00Z'));
  assert.ok(tomorrow.next.sunsetAt > result.next.sunsetAt);
  assert.equal(tomorrow.hasForecast, false);
});

test('falls back to honest astronomical-only copy when the forecast fails', async () => {
  const result = await buildPreview(defaultOffice, 15, now, { forecast: async () => { throw new Error('offline'); } });
  assert.equal(result.hasForecast, false);
  assert.match(result.message, /sunset at/);
  assert.doesNotMatch(result.message, /forecast|MET Norway/);
});

test('Gemini receives no weather claims when the forecast fails, and its own failure is optional', async () => {
  const result = await buildPreview(defaultOffice, 15, now, {
    forecast: async () => { throw new Error('offline'); },
    generateCopy: async facts => {
      assert.equal(facts.forecast, null);
      assert.match(facts.localSunset, /3 Dec 2026/);
      return 'Take a moment to look outside.';
    },
  });
  assert.equal(result.hasForecast, false);
  assert.match(result.message, /Take a moment to look outside/);
  assert.doesNotMatch(result.message, /MET Norway/);

  const fallback = await buildPreview(defaultOffice, 15, now, {
    forecast: async () => ({ cloud: 55, precipitation: 0 }),
    generateCopy: async () => { throw new Error('Gemini offline'); },
  });
  assert.equal(fallback.hasForecast, true);
  assert.match(fallback.message, /Partly cloudy/);
  assert.match(fallback.message, /MET Norway/);
});
