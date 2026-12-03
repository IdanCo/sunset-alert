import { isWebhookUrl } from './webhook.js';

export function registration(body) {
  const { platform = 'slack', webhook, name, latitude, longitude, timezone, offsetMinutes } = body ?? {};
  if (!isWebhookUrl(platform, webhook) ||
      typeof name !== 'string' || !name.trim() || name.length > 80 ||
      typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isInteger(offsetMinutes) || offsetMinutes < 0 || offsetMinutes > 120 ||
      typeof timezone !== 'string' || timezone.length > 80) return null;
  try {
    const timeZone = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone;
    return { platform, webhook, name: name.trim(), latitude, longitude, timezone: timeZone, offsetMinutes };
  } catch {
    return null;
  }
}
