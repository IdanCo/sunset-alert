import { createHash } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { nextSunset } from './next-sunset.js';
import { sunsetMessage } from './sunset-message.js';
import { createWeatherForecast } from './weather-forecast.js';

initializeApp();
const db = getFirestore();
const alerts = db.collection('alerts');
const region = 'europe-west1';
const weatherCache = db.collection('weatherForecastCache');
const weatherForecast = createWeatherForecast({
  readCache: async (key) => (await weatherCache.doc(key).get()).data(),
  writeCache: async (key, value) => weatherCache.doc(key).set(value),
});
const slackWebhook = /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]+\/[A-Z0-9]+\/[A-Za-z0-9]+$/;

function registration(body) {
  const { webhook, name, latitude, longitude, timezone, offsetMinutes } = body ?? {};
  if (typeof webhook !== 'string' || webhook.length > 200 || !slackWebhook.test(webhook) ||
      typeof name !== 'string' || !name.trim() || name.length > 80 ||
      typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      !Number.isInteger(offsetMinutes) || offsetMinutes < 0 || offsetMinutes > 120 ||
      typeof timezone !== 'string' || timezone.length > 80) return null;
  try {
    const timeZone = new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone;
    return { webhook, name: name.trim(), latitude, longitude, timezone: timeZone, offsetMinutes };
  } catch {
    return null;
  }
}

export const register = onRequest({ region, maxInstances: 2 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.set('Allow', 'POST').status(405).end();
  if (!req.is('application/json')) return res.status(415).end();
  const alert = registration(req.body);
  if (!alert) return res.status(400).json({ error: 'Check the Slack webhook, location, and lead time.' });

  const next = nextSunset(alert, new Date());
  if (!next) return res.status(400).json({ error: 'No sunset was found for that location.' });
  const id = createHash('sha256').update(alert.webhook).digest('hex');
  try {
    const record = { ...alert, next, updatedAt: FieldValue.serverTimestamp() };
    await alerts.doc(id).set(record, { merge: true });
    return res.json({ nextAlert: new Date(next.fireAt).toISOString(), timezone: alert.timezone });
  } catch {
    logger.error('Could not save alert registration');
    return res.status(503).json({ error: 'Could not save the alert. Try again.' });
  }
});

async function boundedForecast(forecast, alert) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => forecast(alert)),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 4_000); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function deliverDue(now, send = fetch, forecast = process.env.MET_NORWAY_FORECAST_ENABLED === 'true' ? weatherForecast : async () => null) {
  const due = await alerts.where('next.fireAt', '<=', now.getTime()).orderBy('next.fireAt').limit(100).get();
  await Promise.all(due.docs.map(async ({ ref }) => {
    try {
      const claimed = await db.runTransaction(async (tx) => {
        const alert = (await tx.get(ref)).data();
        if (!alert?.next || alert.next.fireAt > now.getTime()) return null;
        const following = nextSunset(alert, now);
        // Slack webhooks cannot deduplicate requests. Advance before sending to avoid repeat posts.
        tx.update(ref, { next: following, lastDelivery: { at: alert.next.fireAt, status: 'claimed' } });
        return alert;
      });
      if (!claimed) return;

      let status = 'skipped';
      const deadline = Math.min(
        claimed.next.fireAt + 120_000,
        claimed.next.sunsetAt + (claimed.offsetMinutes === 0 ? 60_000 : 0),
      );
      if (now.getTime() < deadline) {
        status = 'failed';
        try {
          // Keep delivery independent of weather availability.
          const conditions = await boundedForecast(forecast, claimed);
          const response = await send(claimed.webhook, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              text: sunsetMessage(claimed, conditions),
              mrkdwn: false,
              unfurl_links: false,
              unfurl_media: false,
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(8_000),
          });
          if (response.ok) status = 'sent';
        } catch {
          // Network errors may contain the webhook URL. Record the status only.
        }
      }
      await db.runTransaction(async (tx) => {
        const current = (await tx.get(ref)).data();
        if (current?.lastDelivery?.at === claimed.next.fireAt) {
          tx.update(ref, { 'lastDelivery.status': status });
        }
      });
    } catch {
      logger.error('Could not process scheduled alert', { alertId: ref.id });
    }
  }));
}

export const scheduleAlerts = onSchedule({ region, schedule: '* * * * *', maxInstances: 1 }, async () => {
  await deliverDue(new Date());
});
