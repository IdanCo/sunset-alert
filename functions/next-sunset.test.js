import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSunset } from './next-sunset.js';

const telAviv = { latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem', offsetMinutes: 15 };

test('applies the lead time and advances after today’s alert', () => {
  const first = nextSunset(telAviv, new Date('2026-12-01T12:00:00Z'));
  assert.equal(first.sunsetAt - first.fireAt, 900_000);
  assert.match(first.localTime, /1 Dec 2026/);
  const following = nextSunset(telAviv, new Date(first.fireAt));
  assert.match(following.localTime, /2 Dec 2026/);
});

test('finds the next local sunset for a location east of the date line', () => {
  const auckland = { latitude: -36.85, longitude: 174.76, timezone: 'Pacific/Auckland', offsetMinutes: 0 };
  const next = nextSunset(auckland, new Date('2026-12-01T17:00:00Z'));
  assert.match(next.localTime, /2 Dec 2026/);
});

test('looks past polar night for the next sunset', () => {
  const tromso = { latitude: 69.65, longitude: 18.96, timezone: 'Europe/Oslo', offsetMinutes: 15 };
  const next = nextSunset(tromso, new Date('2026-12-01T09:00:00Z'));
  assert.match(next.localTime, /Jan 2027/);
});
