import test from 'node:test';
import assert from 'node:assert/strict';
import { registration } from './registration.js';
import { isWebhookUrl, sendWebhook } from './webhook.js';

const slack = 'https://hooks.slack.com/services/T123/B123/TestToken';
const teams = 'https://defaultabcdef12.34.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/20/workflows/00000000000000000000000000000000/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=FakeSignature_ForTest';
const office = { name: ' Tel Aviv ', latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem', offsetMinutes: 15 };

test('registers Teams and Slack and accepts old Slack clients without platform', () => {
  assert.equal(registration({ ...office, webhook: slack }).platform, 'slack');
  assert.equal(registration({ ...office, webhook: slack, platform: 'slack' }).platform, 'slack');
  assert.deepEqual(registration({ ...office, webhook: teams, platform: 'teams' }), {
    ...office, name: 'Tel Aviv', webhook: teams, platform: 'teams',
  });
  assert.equal(registration({ ...office, webhook: teams, platform: 'slack' }), null);
  assert.equal(registration({ ...office, webhook: slack, platform: 'teams' }), null);
  assert.equal(registration({ ...office, webhook: slack, platform: 'email' }), null);
});

test('allows signed Workflows callbacks with or without the scale unit segment', () => {
  assert.ok(isWebhookUrl('teams', teams));
  assert.ok(isWebhookUrl('teams', teams.replace('/cu/20', '')));
  assert.ok(isWebhookUrl('teams', teams.replace(':443', '')));
  assert.ok(isWebhookUrl('teams', teams.replace('FakeSignature_ForTest', 'A'.repeat(300))));
  assert.ok(isWebhookUrl('slack', slack));
});

test('rejects webhook URLs outside the allowed platform endpoints', () => {
  const rejected = [
    'https://example.com',
    teams.replace('https:', 'http:'),
    teams.replace(':443', ':8443'),
    teams.replace('defaultabcdef12.34.environment.api.powerplatform.com', 'example.com'),
    teams.replace('powerplatform.com', 'powerplatform.com.example.com'),
    teams.replace('/powerautomate/', '/other/'),
    teams.replace('sig=FakeSignature_ForTest', 'sig='),
    teams.replace('&sig=FakeSignature_ForTest', ''),
    teams + '&sig=duplicate',
    teams.replace('sp=%2Ftriggers%2Fmanual%2Frun', 'sp=%2Fanything'),
    teams + '#secret',
  ];
  for (const webhook of rejected) assert.equal(isWebhookUrl('teams', webhook), false, webhook);
  assert.equal(isWebhookUrl('slack', teams), false);
  assert.equal(isWebhookUrl('teams', slack), false);
});

test('sends legacy and explicit Slack alerts with identical payloads', async () => {
  const calls = [];
  const mockedSend = async (url, options) => {
    calls.push({ url, options });
    return { ok: true };
  };
  const text = 'Sunset in A & B <Office> at 18:30 (local time).';
  assert.equal(await sendWebhook({ webhook: slack }, text, mockedSend), true);
  assert.equal(await sendWebhook({ webhook: slack, platform: 'slack' }, text, mockedSend), true);
  for (const { url, options } of calls) {
    assert.equal(url, slack);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(JSON.parse(options.body), {
      text: 'Sunset in A &amp; B &lt;Office&gt; at 18:30 (local time).',
      mrkdwn: false, unfurl_links: false, unfurl_media: false,
    });
  }
});

test('sends a Teams workflow Adaptive Card using an unauthenticated HTTPS POST', async () => {
  const text = 'Sunset in Tel Aviv at 18:30 local time.';
  const mock = async (url, options) => {
    assert.equal(url, teams);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(options.headers, { 'content-type': 'application/json' });
    const payload = JSON.parse(options.body);
    assert.equal(payload.type, 'message');
    const attachment = payload.attachments[0];
    assert.equal(attachment.contentType, 'application/vnd.microsoft.card.adaptive');
    assert.equal(attachment.contentUrl, null);
    assert.equal(attachment.content.type, 'AdaptiveCard');
    assert.equal(attachment.content.version, '1.2');
    assert.deepEqual(attachment.content.body, [
      { type: 'TextBlock', text: 'Sunset Alerts', weight: 'Bolder', wrap: true },
      { type: 'TextBlock', text, wrap: true },
    ]);
    return { ok: true, status: 202 };
  };
  assert.equal(await sendWebhook({ webhook: teams, platform: 'teams' }, text, mock), true);
});

test('failed HTTP responses are not successful and invalid destinations are not called', async () => {
  assert.equal(await sendWebhook({ webhook: teams, platform: 'teams' }, 'Hello', async () => ({ ok: false, status: 400 })), false);
  assert.equal(await sendWebhook({ webhook: 'https://example.com', platform: 'teams' }, 'Hello', () => assert.fail('Unexpected HTTP request')), false);
});
