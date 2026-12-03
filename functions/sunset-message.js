import SunCalc from 'suncalc';
import { weatherPhrase } from './weather-forecast.js';

const minute = 60_000;

// Use the scheduled sunset, not the worker's current clock, so delayed deliveries
// and registrations scheduled across the date line describe the right solar day.
export function sunsetContext({ latitude, longitude, timezone, next }) {
  if (!Number.isFinite(next?.sunsetAt) || !Number.isFinite(latitude) ||
      !Number.isFinite(longitude)) return {};

  // Six hours before sunset lies near solar noon even at the extremes of day length.
  const anchor = new Date(next.sunsetAt - 6 * 60 * minute);
  const { sunrise, sunset, dusk } = SunCalc.getTimes(anchor, latitude, longitude);
  // If we cannot match the stored sunset, avoid reporting context for a different day.
  if (!Number.isFinite(sunset.getTime()) || Math.abs(sunset.getTime() - next.sunsetAt) > minute) return {};

  const context = {};
  const daylight = Math.round((sunset.getTime() - sunrise.getTime()) / minute);
  if (Number.isFinite(daylight) && daylight > 0 && daylight <= 24 * 60) {
    context.daylightMinutes = daylight;
  }
  if (Number.isFinite(dusk.getTime()) && dusk > sunset && typeof timezone === 'string') {
    try {
      const calendar = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, dateStyle: 'medium' });
      const nextDay = calendar.format(dusk) !== calendar.format(sunset);
      const clock = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, timeStyle: 'short', ...(nextDay ? { dateStyle: 'medium' } : {}),
      });
      context.duskLocalTime = clock.format(dusk);
    } catch {
      // If the timezone is no longer valid, omit local twilight time.
    }
  }
  return context;
}

export function sunsetMessage(alert, forecast = null) {
  const name = alert.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const { daylightMinutes, duskLocalTime } = sunsetContext(alert);
  const facts = [];
  let sunsetTime = alert.next.localTime;
  // Ordinary daily alerts don't need a date; retain it across midnight.
  try {
    const calendar = new Intl.DateTimeFormat('en-GB', { timeZone: alert.timezone, dateStyle: 'medium' });
    const sunset = new Date(alert.next.sunsetAt);
    const fire = new Date(alert.next.fireAt);
    if (calendar.format(sunset) === calendar.format(fire)) {
      sunsetTime = new Intl.DateTimeFormat('en-GB', { timeZone: alert.timezone, timeStyle: 'short' }).format(sunset);
    }
  } catch {
    // Stored localTime is authoritative if formatting fails.
  }
  const base = '🌅 ' + name + ' — sunset at ' + sunsetTime + ' (local time).';
  const phrase = weatherPhrase(forecast);
  if (phrase) facts.push(phrase);
  if (duskLocalTime !== undefined) {
    const { dusk } = SunCalc.getTimes(new Date(alert.next.sunsetAt - 6 * 60 * minute), alert.latitude, alert.longitude);
    const twilight = Math.round((dusk.getTime() - alert.next.sunsetAt) / minute);
    if (twilight > 0) {
      facts.push("You'll have about " + twilight + ' minutes of civil twilight after sunset (until around ' + duskLocalTime + ').');
    }
  } else if (daylightMinutes !== undefined) {
    facts.push('Daylight today: about ' + Math.floor(daylightMinutes / 60) + 'h ' + daylightMinutes % 60 + 'm.');
  }
  if (phrase) facts.push('Forecast phrasing based on MET Norway data (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/');
  return [base, ...facts].join('\n');
}
