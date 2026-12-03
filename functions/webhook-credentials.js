import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { KeyManagementServiceClient } from '@google-cloud/kms';

const aad = id => Buffer.from(`sunset-alerts:webhook:${id}`);

export function createKmsWebhookCipher(name, client = new KeyManagementServiceClient()) {
  if (!/^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/.test(name)) {
    throw new Error('Configure WEBHOOK_KMS_KEY with a Cloud KMS key resource name.');
  }
  const options = { timeout: 5_000 };
  return {
    async encrypt(webhook, id) {
      const [{ ciphertext }] = await client.encrypt({
        name, plaintext: Buffer.from(webhook), additionalAuthenticatedData: aad(id),
      }, options);
      if (!ciphertext?.length) throw new Error('Webhook encryption returned no ciphertext.');
      return Buffer.from(ciphertext, 'base64').toString('base64');
    },
    async decrypt(value, id) {
      const [{ plaintext }] = await client.decrypt({
        name, ciphertext: Buffer.from(value, 'base64'), additionalAuthenticatedData: aad(id),
      }, options);
      if (!plaintext?.length) throw new Error('Webhook decryption returned no plaintext.');
      return Buffer.from(plaintext, 'base64').toString('utf8');
    },
  };
}

export function createEmulatorWebhookCipher(hexKey) {
  if (!/^[a-f0-9]{64}$/i.test(hexKey)) {
    throw new Error('Set WEBHOOK_EMULATOR_KEY to a 32-byte hex key for the local emulator.');
  }
  const key = Buffer.from(hexKey, 'hex');
  return {
    async encrypt(webhook, id) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(aad(id));
      const encrypted = Buffer.concat([cipher.update(webhook, 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64');
    },
    async decrypt(value, id) {
      const bytes = Buffer.from(value, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(aad(id));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

export async function resolveWebhook({ webhookCiphertext, webhook }, id, {
  decrypt, allowLegacy = false,
}) {
  if (webhookCiphertext !== undefined) return decrypt(webhookCiphertext, id);
  if (allowLegacy && typeof webhook === 'string') return webhook;
  throw new Error('Encrypted webhook credential is missing.');
}
