import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { isWebhookUrl } from './webhook.js';
import { createKmsWebhookCipher } from './webhook-credentials.js';

async function migrate() {
  const [projectId, key, mode] = process.argv.slice(2);
  if (!projectId || !key || !['--check', '--apply'].includes(mode) || process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('Usage: node migrate-webhooks.js PROJECT_ID KMS_KEY --check|--apply');
    process.exitCode = 1;
    return;
  }
  const db = getFirestore(initializeApp({ credential: applicationDefault(), projectId }));
  const legacyAlerts = db.collection('alerts').where('webhook', '!=', null);
  if (mode === '--check') {
    const { count } = (await legacyAlerts.count().get()).data();
    console.log(`Plaintext webhook records remaining: ${count}`);
    process.exitCode = count === 0 ? 0 : 1;
    return;
  }

  const cipher = createKmsWebhookCipher(key);
  let migrated = 0;
  let remaining = 0;
  for await (const doc of legacyAlerts.stream()) {
    try {
      const { webhook, platform = 'slack' } = doc.data();
      if (!isWebhookUrl(platform, webhook)) {
        remaining++;
        continue;
      }
      const webhookCiphertext = await cipher.encrypt(webhook, doc.id);
      // A concurrent registration or scheduler update wins. Rerun to migrate any remaining record.
      await doc.ref.update({ webhookCiphertext, webhook: FieldValue.delete() }, { lastUpdateTime: doc.updateTime });
      migrated++;
    } catch {
      remaining++;
    }
  }
  console.log(`Migrated: ${migrated}. Skipped or failed: ${remaining}.`);
  process.exitCode = remaining === 0 ? 0 : 1;
}

migrate().catch(() => {
  console.error('Webhook migration failed. Check project configuration, permissions, and connection.');
  process.exitCode = 1;
});
