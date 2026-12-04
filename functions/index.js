import { createHash } from 'node:crypto';
import { buildPreview, defaultOffice, officeFromIp, previewOffice } from './preview.js';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineString } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { nextSunset } from './next-sunset.js';
import { sendWebhook } from './webhook.js';
import { createEmulatorWebhookCipher, createKmsWebhookCipher } from './webhook-credentials.js';
import { registration } from './registration.js';
import { buildSunsetMessage } from './build-sunset-message.js';
import { createWeatherForecast } from './weather-forecast.js';

const app = initializeApp();
const db = getFirestore();
const alerts = db.collection('alerts');
const region = 'europe-west1';
const projectId = app.options.projectId ?? process.env.GCLOUD_PROJECT;
const emulated = process.env.FUNCTIONS_EMULATOR === 'true';
const registerAccount = emulated ? undefined : defineString('REGISTER_SERVICE_ACCOUNT');
const deliveryAccount = emulated ? undefined : defineString('DELIVERY_SERVICE_ACCOUNT');
const kmsKey = emulated ? undefined : defineString('WEBHOOK_KMS_KEY');
let webhookCipher;

function getWebhookCipher() {
  const emulator = emulated ||
    (projectId?.startsWith('demo-') && process.env.FIRESTORE_EMULATOR_HOST);
  webhookCipher ??= emulator
    ? createEmulatorWebhookCipher(process.env.WEBHOOK_EMULATOR_KEY)
    : createKmsWebhookCipher(kmsKey.value());
  return webhookCipher;
}

const weatherCache = db.collection('weatherForecastCache');
const weatherForecast = createWeatherForecast({
  readCache: async (key) => (await weatherCache.doc(key).get()).data(),
  writeCache: async (key, value) => weatherCache.doc(key).set(value),
  reserveCache: async (key, value, now) => db.runTransaction(async tx => {
    const ref = weatherCache.doc(key);
    const old = (await tx.get(ref)).data();
    if (old?.expiresAt > now) return false;
    tx.set(ref, value);
    return true;
  }),
});

function messageOptions() {
  return {
    forecast: process.env.MET_NORWAY_FORECAST_ENABLED === 'true' ? weatherForecast : null,
  };
}

async function detectOffice(ip) {
  try {
    const { default: geoip } = await import('geoip-lite');
    return officeFromIp(ip, address => geoip.lookup(address));
  } catch {
    // Geolocation is optional when the database is unavailable.
    return null;
  }
}

export const officeSuggestion = onRequest({ region, maxInstances: 2, memory: '512MiB' }, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') return res.set('Allow', 'GET').status(405).end();
  const office = await detectOffice(req.ip);
  return office ? res.json({ office }) : res.status(204).end();
});

export const preview = onRequest({ region, maxInstances: 1, memory: '512MiB' }, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') return res.set('Allow', 'GET').status(405).end();
  const { name, latitude, longitude, timezone, offset = '15' } = req.query;
  if (typeof offset !== 'string' || !/^\d{1,3}$/.test(offset) || Number(offset) > 120) {
    return res.status(400).json({ error: 'Invalid lead time.' });
  }
  const automatic = [name, latitude, longitude, timezone].every(value => value === undefined);
  const detected = automatic && req.query.example !== '1' ? await detectOffice(req.ip) : null;
  const office = automatic ? detected ?? defaultOffice : previewOffice({
    name, latitude: typeof latitude === 'string' && latitude.trim() ? Number(latitude) : NaN,
    longitude: typeof longitude === 'string' && longitude.trim() ? Number(longitude) : NaN, timezone,
  });
  if (!office) return res.status(400).json({ error: 'Invalid location.' });
  const result = await buildPreview(office, Number(offset), new Date(), messageOptions());
  return res.json({ ...result, locationSource: automatic ? detected ? 'ip' : 'fallback' : 'selected' });
});

export const register = onRequest({ region, maxInstances: 2, serviceAccount: registerAccount }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.set('Allow', 'POST').status(405).end();
  if (!req.is('application/json')) return res.status(415).end();
  const alert = registration(req.body);
  if (!alert) return res.status(400).json({ error: 'Check the selected platform webhook, location, and lead time.' });

  const next = nextSunset(alert, new Date());
  if (!next) return res.status(400).json({ error: 'No sunset was found for that location.' });
  const id = createHash('sha256').update(alert.webhook).digest('hex');
  try {
    const { webhook, ...settings } = alert;
    const webhookCiphertext = await getWebhookCipher().encrypt(webhook, id);
    const record = {
      ...settings, webhookCiphertext, webhook: FieldValue.delete(),
      next, updatedAt: FieldValue.serverTimestamp(),
    };
    await alerts.doc(id).set(record, { merge: true });
    return res.json({ nextAlert: new Date(next.fireAt).toISOString(), timezone: alert.timezone });
  } catch {
    logger.error('Could not save alert registration');
    return res.status(503).json({ error: 'Could not save the alert. Try again.' });
  }
});

export async function deliverDue(now, send = fetch, database = db, options = messageOptions()) {
  const due = await database.collection('alerts').where('next.fireAt', '<=', now.getTime()).orderBy('next.fireAt').limit(100).get();
  await Promise.all(due.docs.map(async ({ ref }) => {
    try {
      const claimed = await database.runTransaction(async (tx) => {
        const alert = (await tx.get(ref)).data();
        if (!alert?.next || alert.next.fireAt > now.getTime()) return null;
        const following = nextSunset(alert, now);
        // Webhooks cannot deduplicate requests. Advance before sending to avoid repeat posts.
        tx.update(ref, { next: following, lastDelivery: { at: alert.next.fireAt, status: 'claimed' } });
        return alert;
      });
      if (!claimed) return;

      let status = 'skipped';
      const deadline = Math.min(
        claimed.next.fireAt + 120_000,
        claimed.next.sunsetAt + (claimed.offsetMinutes === 0 ? 60_000 : 0),
      );
      if (now.getTime() < deadline && claimed.webhookCiphertext) {
        status = 'failed';
        try {
          const { message } = await buildSunsetMessage(claimed, options);
          const decrypt = options.decryptWebhook ?? getWebhookCipher().decrypt;
          const webhook = await decrypt(claimed.webhookCiphertext, ref.id);
          if (await sendWebhook({ platform: claimed.platform, webhook }, message, send)) status = 'sent';
        } catch {
          // Network errors may contain the webhook URL. Record the status only.
        }
      }
      await database.runTransaction(async (tx) => {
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

export const scheduleAlerts = onSchedule({
  region, schedule: '* * * * *', maxInstances: 1, serviceAccount: deliveryAccount,
}, async () => {
  await deliverDue(new Date());
});
