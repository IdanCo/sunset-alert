import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmulatorWebhookCipher, createKmsWebhookCipher, resolveWebhook } from './webhook-credentials.js';

const webhook = 'https://hooks.slack.com/services/T123/B123/TestToken';
const key = 'projects/test/locations/europe-west1/keyRings/alerts/cryptoKeys/webhooks';

test('Cloud KMS encrypts the URL and binds it to its alert document', async () => {
  const encrypted = Buffer.from([255, 0, 1]);
  const client = {
    async encrypt(request) {
      assert.equal(request.name, key);
      assert.equal(request.plaintext.toString(), webhook);
      assert.equal(request.additionalAuthenticatedData.toString(), 'sunset-alerts:webhook:alert-a');
      return [{ ciphertext: encrypted }];
    },
    async decrypt(request) {
      assert.equal(request.name, key);
      assert.deepEqual(request.ciphertext, encrypted);
      assert.equal(request.additionalAuthenticatedData.toString(), 'sunset-alerts:webhook:alert-a');
      return [{ plaintext: Buffer.from(webhook) }];
    },
  };
  const cipher = createKmsWebhookCipher(key, client);
  const stored = await cipher.encrypt(webhook, 'alert-a');
  assert.equal(stored, encrypted.toString('base64'));
  assert.equal(await cipher.decrypt(stored, 'alert-a'), webhook);
});

test('an emulator credential cannot be moved to another alert', async () => {
  const cipher = createEmulatorWebhookCipher('ab'.repeat(32));
  const stored = await cipher.encrypt(webhook, 'alert-a');
  assert.equal(await cipher.decrypt(stored, 'alert-a'), webhook);
  await assert.rejects(cipher.decrypt(stored, 'alert-b'));
});

test('delivery rejects plaintext by default and does not fall back after a decrypt failure', async () => {
  const decrypt = async () => { throw new Error('key unavailable'); };
  await assert.rejects(resolveWebhook({ webhook }, 'alert-a', { decrypt }), /missing/);
  assert.equal(await resolveWebhook({ webhook }, 'alert-a', { decrypt, allowLegacy: true }), webhook);
  await assert.rejects(
    resolveWebhook({ webhook, webhookCiphertext: 'ciphertext' }, 'alert-a', { decrypt, allowLegacy: true }),
    /key unavailable/,
  );
});
