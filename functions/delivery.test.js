import test from 'node:test';
import assert from 'node:assert/strict';
import { deliverDue } from './index.js';
import { nextSunset } from './next-sunset.js';
import { buildPreview } from './preview.js';
import { sunsetMessage } from './sunset-message.js';
import { webhookPayload } from './webhook.js';

test('overlapping workers deliver the Slack aside and the factual Teams reminder once each', async () => {
  const office = {
    name: 'Tel Aviv', latitude: 32.08, longitude: 34.78,
    timezone: 'Asia/Jerusalem', offsetMinutes: 15,
  };
  const next = nextSunset(office, new Date('2026-06-15T00:00:00Z'));
  const records = new Map([
    ['slack', {
      ...office, next, webhook: 'https://hooks.slack.com/services/T123/B123/TestToken',
    }],
    ['teams', {
      ...office, next, platform: 'teams',
      webhook: 'https://example123.45.environment.api.powerplatform.com/powerautomate/automations/direct/cu/20/workflows/00000000000000000000000000000000/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=FakeSignature_ForTest',
    }],
  ]);
  const now = new Date(next.fireAt);
  const rain = { cloud: 100, precipitation: 1, symbol: 'rain' };
  // Model Firestore's serializable transactions; each worker sees a potentially
  // stale due query, but transaction reads see the preceding committed state.
  let tail = Promise.resolve();
  const database = {
    collection(name) {
      assert.equal(name, 'alerts');
      return {
        where: () => ({
          orderBy: () => ({
            limit: () => ({
              get: async () => ({
                docs: [...records.keys()].map((id) => ({ ref: { id } })),
              }),
            }),
          }),
        }),
      };
    },
    runTransaction(callback) {
      const result = tail.then(() => callback({
        get: async ({ id }) => ({ data: () => structuredClone(records.get(id)) }),
        update({ id }, updates) {
          const value = records.get(id);
          if ('lastDelivery.status' in updates) value.lastDelivery.status = updates['lastDelivery.status'];
          else Object.assign(value, updates);
        },
      }));
      tail = result.catch(() => {});
      return result;
    },
  };
  const calls = [];
  const send = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return { ok: true };
  };
  const conditions = { cloud: 50, precipitation: 0, symbol: 'partlycloudy_day' };
  const aside = 'The clouds appear to be negotiating how much of the show we get.';
  const forecasts = [];
  const options = {
    forecast: async alert => alert.platform === 'teams' ? rain : conditions,
    generateCopy: async facts => {
      forecasts.push(facts);
      if (facts.forecast.startsWith('Rain')) throw new Error('Gemini unavailable');
      return aside;
    },
  };
  const beforeAlert = new Date(now.getTime() - 60_000);
  const slackPreview = await buildPreview(office, office.offsetMinutes, beforeAlert, options);
  const teamsPreview = await buildPreview(office, office.offsetMinutes, beforeAlert, {
    ...options, forecast: async () => rain,
  });
  assert.equal(slackPreview.hasForecast, true);
  assert.equal(teamsPreview.hasForecast, true);
  await Promise.all([deliverDue(now, send, database, options), deliverDue(now, send, database, options)]);
  assert.equal(calls.length, 2);
  const slack = calls.find(({ body }) => body.mrkdwn === false);
  assert.equal(slack.body.text, sunsetMessage({ ...office, next }, conditions) + '\n' + aside);
  assert.equal(slack.body.text.split('\n').length, 4);
  assert.equal(forecasts.length, 4);
  for (const facts of forecasts) {
    assert.ok(['Rain is forecast around sunset', 'Partly cloudy skies are forecast'].includes(facts.forecast));
    assert.deepEqual(Object.keys(facts), ['forecast']);
  }
  assert.equal(slack.body.text, slackPreview.message);
  const teams = calls.find(({ body }) => body.type === 'message');
  assert.deepEqual(teams.body, webhookPayload('teams', sunsetMessage({ ...office, next }, rain)));
  assert.deepEqual(teams.body, webhookPayload('teams', teamsPreview.message));
  for (const record of records.values()) {
    assert.ok(record.next.fireAt > now.getTime());
    assert.deepEqual(record.lastDelivery, { at: now.getTime(), status: 'sent' });
  }
});
