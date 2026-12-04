import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSunset } from './next-sunset.js';
import { sunsetContext, sunsetMessage } from './sunset-message.js';

const telAviv = {
  name: 'Tel Aviv', latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem', offsetMinutes: 15,
};

function scheduledAlert(office, after) {
  return { ...office, next: nextSunset(office, new Date(after)) };
}

test('enriches an existing registration without changing the scheduled sunset or fire time', () => {
  const alert = scheduledAlert(telAviv, '2026-12-01T12:00:00Z');
  const nextBefore = { ...alert.next };
  assert.deepEqual(sunsetContext(alert), { daylightMinutes: 613, duskLocalTime: '17:04' });
  assert.equal(sunsetMessage(alert), [
    '🌅 Tel Aviv — sunset at 16:37 (local time).',
    "You'll have about 27 minutes of civil twilight after sunset (until around 17:04).",
  ].join('\n'));
  assert.deepEqual(alert.next, nextBefore);
  assert.equal(alert.next.sunsetAt - alert.next.fireAt, 900_000);
});

test('describes the scheduled local day east of the date line', () => {
  const auckland = {
    name: 'Auckland', latitude: -36.85, longitude: 174.76, timezone: 'Pacific/Auckland',
    offsetMinutes: 15,
  };
  const alert = scheduledAlert(auckland, '2026-12-01T12:00:00Z');
  assert.match(alert.next.localTime, /2 Dec 2026, 20:26/);
  assert.match(sunsetMessage(alert), /20:26/);
  assert.deepEqual(sunsetContext(alert), { daylightMinutes: 869, duskLocalTime: '20:56' });
});

test('reports twilight in the office timezone across daylight saving changes', () => {
  const london = {
    name: 'London', latitude: 51.51, longitude: -0.12, timezone: 'Europe/London', offsetMinutes: 15,
  };
  assert.equal(sunsetContext(scheduledAlert(london, '2026-03-28T12:00:00Z')).duskLocalTime, '19:00');
  assert.equal(sunsetContext(scheduledAlert(london, '2026-03-29T12:00:00Z')).duskLocalTime, '20:02');
});

test('includes the local date if twilight ends after midnight', () => {
  const reykjavik = {
    name: 'Reykjavík', latitude: 64.15, longitude: -21.94, timezone: 'Atlantic/Reykjavik', offsetMinutes: 15,
  };
  const alert = scheduledAlert(reykjavik, '2026-05-15T12:00:00Z');
  assert.equal(sunsetContext(alert).duskLocalTime, '16 May 2026, 00:18');
});

test('omits civil twilight when the sun never reaches six degrees below the horizon', () => {
  const tromso = {
    name: 'Tromsø', latitude: 69.65, longitude: 18.96, timezone: 'Europe/Oslo', offsetMinutes: 15,
  };
  const alert = scheduledAlert(tromso, '2026-05-10T12:00:00Z');
  assert.deepEqual(sunsetContext(alert), { daylightMinutes: 1231 });
  assert.match(sunsetMessage(alert), /Daylight today: about 20h 31m/);
  assert.doesNotMatch(sunsetMessage(alert), /civil twilight/);
});

test('omits unavailable or mismatched estimates and preserves the original message', () => {
  const alert = scheduledAlert(telAviv, '2026-12-01T12:00:00Z');
  const missingCoordinates = { ...alert, latitude: undefined };
  assert.deepEqual(sunsetContext(missingCoordinates), {});
  assert.equal(sunsetMessage(missingCoordinates), '🌅 Tel Aviv — sunset at 16:37 (local time).');
  assert.deepEqual(sunsetContext({ ...alert, next: { ...alert.next, sunsetAt: alert.next.sunsetAt + 3600_000 } }), {});
  assert.deepEqual(sunsetContext({ ...alert, timezone: 'invalid' }), { daylightMinutes: 613 });
});

test('includes forecast wording and twilight in a three-line reminder when weather is available', () => {
  const alert = scheduledAlert(telAviv, '2026-12-03T12:00:00Z');
  assert.equal(sunsetMessage(alert, { cloud: 50, precipitation: 0, symbol: 'partlycloudy_day' }), [
    '🌅 Tel Aviv — sunset at 16:37 (local time).',
    'Partly cloudy skies are forecast — there may be a colorful sunset.',
    "You'll have about 27 minutes of civil twilight after sunset (until around 17:04).",
  ].join('\n'));
  assert.doesNotMatch(sunsetMessage(alert), /forecast|MET Norway/i);
});

test('preserves the local sunset date when the reminder crosses midnight', () => {
  const alert = scheduledAlert(telAviv, '2026-12-03T12:00:00Z');
  alert.next.fireAt -= 24 * 60 * 60_000;
  assert.equal(sunsetMessage(alert).split('\n')[0],
    '🌅 Tel Aviv — sunset at ' + alert.next.localTime + ' (local time).');
});
