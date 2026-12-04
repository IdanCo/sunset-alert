# Sunset Alerts

Send a daily reminder to Slack or Microsoft Teams shortly before sunset at your office. [Open Sunset Alerts](https://sunset-alert-idan.web.app) · [GitHub repository](https://github.com/IdanCo/sunset-alert)

Firebase Hosting serves the registration form. Cloud Functions register channels and deliver reminders, and Firestore stores scheduling data. See [weather and forecast setup](WEATHER.md) for optional message enrichment.

## Hosting releases

On a new release machine, use Node.js 22 and run `npm ci` and `npx playwright install --only-shell chromium`. The Firebase Hosting predeploy hook runs `npm run test:hosting` and cancels the release if the browser check fails. It loads live assets and then the candidate in the same browser session, with local responses for the registration form's preview and IP lookup APIs.

## Webhook credentials

A webhook URL authorizes posting to its configured destination. Registration encrypts the URL with Cloud KMS before writing it to Firestore. The database stores ciphertext and alert settings. The scheduled worker decrypts the URL in memory before delivery and checks the destination before posting. The encrypted value is bound to its alert document. Application responses and logs omit the URL.

### Configure production

Create a symmetric Cloud KMS key for webhooks, and create two dedicated service accounts for registration and delivery. Set the following Firebase Functions parameters in the project's Functions environment or at deployment.

| Parameter | Value |
| --- | --- |
| `WEBHOOK_KMS_KEY` | Full Cloud KMS key resource name, ending in `/cryptoKeys/KEY_NAME` |
| `REGISTER_SERVICE_ACCOUNT` | Registration runtime service account email |
| `DELIVERY_SERVICE_ACCOUNT` | Scheduler runtime service account email |

Grant the registration account `roles/cloudkms.cryptoKeyEncrypter` and the delivery account `roles/cloudkms.cryptoKeyDecrypter` on that key. Each account needs Firestore document access for its work. Use `roles/datastore.user` scoped to the app database where supported. Leave the project Editor role off both accounts. If Gemini copy is enabled, grant the scheduler the Vertex AI permission described in [WEATHER.md](WEATHER.md). Restrict who can deploy as or impersonate the delivery identity. Keep the deployed Firestore client rules set to deny access.

### Rollout

Deploy the registration function, scheduler, and Hosting after configuring the key and service accounts. Re-register each existing channel with the same webhook URL. Registration replaces the plaintext field on the existing record, and the scheduler skips alerts until they have an encrypted credential.

If you create a replacement webhook URL, revoke the old one at Slack or Teams and delete its old registration from Firestore. Review retention of older backups and exports that may still contain plaintext URLs.

Verify delivery to a dedicated test channel. Confirm that registration writes ciphertext, the registration identity is denied decryption, and the scheduler can still send.

### Run locally

Use Node.js 22 and the Firebase CLI. Install dependencies and run the test suite with `npm --prefix functions ci` and `npm --prefix functions test`.

Set `WEBHOOK_EMULATOR_KEY` in the shell to a locally generated 32-byte hex key (`openssl rand -hex 32`). Use the same key in both processes for the lifetime of emulator registrations. The demo Functions emulator and local scheduler use this key for local encryption. Run `firebase emulators:start --only hosting,functions,firestore --project demo-sunset-alert` and use `npm --prefix functions run scheduler:local` in another terminal. Use synthetic credentials for local registration and a dedicated test channel whenever testing a real delivery.
