import { nextSunset } from './next-sunset.js';
import { buildSunsetMessage } from './build-sunset-message.js';

export const defaultOffice = { name: 'Tel Aviv', latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem' };

export function previewOffice({ name, latitude, longitude, timezone } = {}) {
  if (typeof name !== 'string' || !name.trim() || name.length > 80 ||
      !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      typeof timezone !== 'string' || timezone.length > 80) return null;
  try {
    return { name: name.trim(), latitude, longitude,
      timezone: new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone };
  } catch {
    return null;
  }
}

export function officeFromIp(ip, lookup) {
  try {
    const geo = lookup(ip);
    return previewOffice({ name: geo?.city, latitude: geo?.ll?.[0],
      longitude: geo?.ll?.[1], timezone: geo?.timezone });
  } catch {
    return null;
  }
}

export async function buildPreview(office, offsetMinutes, now, options) {
  const next = nextSunset({ ...office, offsetMinutes }, now);
  if (!next) return { office, next: null, message: null, hasForecast: false };
  const alert = { ...office, offsetMinutes, next };
  return { office, next, ...await buildSunsetMessage(alert, options) };
}
