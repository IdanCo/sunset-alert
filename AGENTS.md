# Repository Guidelines

## Project Structure

Sunset Alerts registers Slack incoming webhooks and schedules a daily reminder before sunset. Firebase Hosting serves `public/`. The registration API and scheduled worker live in `functions/index.js`. Sunset calculation and its tests live in `functions/next-sunset.js` and `functions/next-sunset.test.js`. Firestore holds registrations and delivery state. Only the server can access it.

## Build, Test, and Local Development

Use Node.js 22 and the Firebase CLI. Run these commands from the repository root.

- `npm --prefix functions ci` installs backend dependencies. The frontend uses static HTML, CSS, and JavaScript.
- `npm --prefix functions test` runs the Node.js test runner.
- `npm ci` and `npx playwright install --only-shell chromium` set up the Hosting release check. Run it directly with `npm run test:hosting`.
- `firebase emulators:start --only hosting,functions,firestore --project demo-sunset-alert` starts the app at `http://127.0.0.1:5018`.
- `npm --prefix functions run scheduler:local` checks the Firestore emulator for due alerts every minute. Only register a Slack channel you intend to receive test messages in.
- `firebase deploy --only firestore:rules,functions,hosting --project sunset-alert-idan` deploys the app. Cloud Functions require the Blaze plan.

## Coding Style and Naming

Use the draft’s field names consistently across storage, scheduling, and tests. For example, `offsetMinutes` is the lead time before sunset, and `next.fireAt` stores UTC epoch milliseconds. Use the office’s IANA timezone, such as `Asia/Jerusalem`, to determine its local date. Use two-space indentation and kebab-case JavaScript filenames.

## Testing Guidelines

Use fixed dates, coordinates, and a controllable clock. Compare sunset times with published NOAA values for at least five cities, including daylight-saving transitions. The draft allows a one-minute difference at latitudes within 65° of the equator. Cover dates without a sunset and overlapping worker runs. Holiday filtering is a later feature. For example, delivering the same `alertId:localDate` twice should produce one Slack post. Keep tests alongside the source as `*.test.js`.

The Firebase Hosting predeploy hook runs the warm-cache check. It loads the live site's assets and then the candidate in the same Chromium context. Preview, IP autofill, and Find me must work without an uncaught startup error. After publishing, verify the live page and JavaScript cache headers.

## Commits and Pull Requests

This workspace has no Git history. Use short, imperative commit subjects such as `Skip alerts after local sunset`. In each pull request, describe the behavior change and how you verified it. Link the relevant spec requirement when available, such as FR-8 for duplicate prevention. Include a screenshot or sample Slack message when the visible output changes.
