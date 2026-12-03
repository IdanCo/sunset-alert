import SunCalc from 'suncalc';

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

export function sunsetMessage(alert) {
  const name = alert.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const { daylightMinutes, duskLocalTime } = sunsetContext(alert);
  const facts = [];
  if (daylightMinutes !== undefined) {
    facts.push('Daylight: about ' + Math.floor(daylightMinutes / 60) + 'h ' + daylightMinutes % 60 + 'm.');
  }
  if (duskLocalTime !== undefined) {
    facts.push('Civil twilight ends around ' + duskLocalTime + ' (local time).');
  }
  const base = 'Sunset in ' + name + ' at ' + alert.next.localTime + ' (local time).';
  return facts.length ? base + '\n' + facts.join(' ') + '\nAstronomical estimates; not a weather forecast.' : base;
}
