# Sunset Alerts

Send a daily reminder to Slack or Microsoft Teams shortly before sunset at your office. [Open Sunset Alerts](https://sunset-alert-idan.web.app) · [GitHub repository](https://github.com/IdanCo/sunset-alert)

Firebase Hosting serves the registration form. Cloud Functions register channels and deliver reminders, and Firestore stores scheduling data. See [weather and forecast setup](WEATHER.md) for optional message enrichment.

## Webhook credentials

A webhook URL authorizes posting to its configured destination. Registration encrypts the URL with Cloud KMS before writing it to Firestore. The database stores ciphertext and alert settings. The scheduled worker decrypts the URL in memory before delivery and checks the destination before posting. The encrypted value is bound to its alert document. Application responses and logs omit the URL.

### Configure production

Create a symmetric Cloud KMS key for webhooks, and create two dedicated service accounts for registration and delivery. Set the following Firebase Functions parameters in the project's Functions environment or at deployment.

| Parameter | Value |
| --- | --- |
| `WEBHOOK_KMS_KEY` | Full Cloud KMS key resource name, ending in `/cryptoKeys/KEY_NAME` |
| `REGISTER_SERVICE_ACCOUNT` | Registration runtime service account email |
| `DELIVERY_SERVICE_ACCOUNT` | Scheduler runtime service account email |
| `ALLOW_LEGACY_WEBHOOKS` | Defaults to `false`. Set to `true` on the scheduler temporarily during an existing-data migration. |

Grant the registration account `roles/cloudkms.cryptoKeyEncrypter` and the delivery account `roles/cloudkms.cryptoKeyDecrypter` on that key. Each account needs Firestore document access for its work. Use `roles/datastore.user` scoped to the app database where supported. Leave the project Editor role off both accounts. If Gemini copy is enabled, grant the scheduler the Vertex AI permission described in [WEATHER.md](WEATHER.md). Restrict who can deploy as or impersonate the delivery identity. Keep the deployed Firestore client rules set to deny access.

### Migrate existing registrations

1. Provision the key and service accounts. Set `ALLOW_LEGACY_WEBHOOKS=true` and deploy the scheduler first so it can deliver existing alerts and read encrypted records.
2. Deploy registration so new writes use ciphertext. Wait for the prior registration revision to finish serving.
3. From `functions/`, use a temporary operator identity with Firestore read/write and key encrypt permission. Run the migration and then the count check. Both commands report counts only.

   ```sh
   node migrate-webhooks.js PROJECT_ID KMS_KEY_RESOURCE --apply
   node migrate-webhooks.js PROJECT_ID KMS_KEY_RESOURCE --check
   ```

   Rerun the migration if a concurrent write caused a conflict. Investigate invalid records before removing legacy support.
4. After the count reaches zero, disable legacy reads and redeploy the scheduler. Remove the migration identity's temporary access. Review retention of older backups and exports that may contain plaintext webhook URLs.
5. Verify delivery to a dedicated test channel. Confirm that registration writes ciphertext, the registration identity is denied decryption, and the scheduler can still send. Deploy Hosting after production registration uses encryption.

### Run locally

Use Node.js 22 and the Firebase CLI. Install dependencies and run the test suite with `npm --prefix functions ci` and `npm --prefix functions test`.

Set `WEBHOOK_EMULATOR_KEY` in the shell to a locally generated 32-byte hex key (`openssl rand -hex 32`). Use the same key in both processes for the lifetime of emulator registrations. The demo Functions emulator and local scheduler use this key for local encryption. Run `firebase emulators:start --only hosting,functions,firestore --project demo-sunset-alert` and use `npm --prefix functions run scheduler:local` in another terminal. Use synthetic credentials for local registration and a dedicated test channel whenever testing a real delivery.
