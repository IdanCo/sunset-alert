import SunCalc from 'suncalc';

// Scan solar days around UTC noon. The local date comes from each calculated sunset.
export function nextSunset({ latitude, longitude, timezone, offsetMinutes }, after) {
  const noon = new Date(after);
  noon.setUTCHours(12, 0, 0, 0);
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  for (let day = -2; day <= 370; day++) {
    const anchor = new Date(noon.getTime() + day * 86_400_000);
    const { sunset } = SunCalc.getTimes(anchor, latitude, longitude);
    const fireAt = sunset.getTime() - offsetMinutes * 60_000;
    if (fireAt > after.getTime()) {
      return { fireAt, sunsetAt: sunset.getTime(), localTime: clock.format(sunset) };
    }
  }
  return null;
}
