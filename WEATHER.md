# Sunset weather forecasts

Weather enrichment uses the global [MET Norway Locationforecast API](https://api.met.no/weatherapi/locationforecast/2.0/documentation). The service is free for commercial as well as noncommercial use within its limits and requires no API key ([FAQ](https://api.met.no/doc/FAQ)). Operators must review and accept its [terms](https://api.met.no/doc/TermsOfService) themselves before enabling live calls. Data is [CC BY 4.0](https://api.met.no/doc/License); notifications attribute the source, indicate that the phrasing is derived, and link to the licence.

The feature defaults to off. To opt in after reviewing the terms, set the non-secret Firebase Functions environment variable `MET_NORWAY_FORECAST_ENABLED=true` (for example in `functions/.env.sunset-alert-idan`) and deploy normally. No account registration or payment is required. Do not deploy merely to test the preview.

The scheduler retrieves an hourly forecast at the scheduled sunset, not the current time. Only rounded/truncated office coordinates are sent to the provider (two decimals, coarser than MET Norway's four-decimal limit); no office names, Slack webhooks, or client IPs are sent. It sends an identifying User-Agent linked to the public project. A Firestore cache coalesces and persists location requests for at least three hours and honors the API's longer Expires header; conditional requests use Last-Modified. Request starts are paced to respect the provider's rate limit, with a bounded queue and two-second network timeout. Unavailable weather never prevents an astronomical-only reminder. No guaranteed sunset color or visibility is predicted. Increase the provider capacity only after consulting its terms.

The existing `firestore.rules` denies client access to all collections, including the server-only cache. The forecast preview is illustrative, not live. The test suite mocks API responses and never sends Slack or weather requests.

## Optional Gemini copy

Set the non-secret Functions environment variable `GEMINI_SUNSET_COPY_ENABLED=true` to enable one short generated line per alert. Enable `aiplatform.googleapis.com` in the Firebase project and make sure the scheduler's runtime service account has `aiplatform.endpoints.predict`. The worker uses Application Default Credentials and the global Gemini 3.5 Flash-Lite endpoint.

Gemini receives the calculated local sunset and the deterministic forecast description when available. The reminder still prints the exact local time and any MET Norway attribution from application code. The worker makes one attempt with a 2.5-second deadline and a 64-output-token cap. If generation is disabled, fails, times out, or returns unusable text, the worker sends the deterministic reminder.
