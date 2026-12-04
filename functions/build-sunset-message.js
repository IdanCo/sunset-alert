import { sunsetMessage } from './sunset-message.js';
import { weatherPhrase } from './weather-forecast.js';

async function boundedForecast(forecast, alert) {
  if (!forecast) return null;
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => forecast(alert)),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 4_000); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Both preview and delivery use the same forecast and reminder format.
export async function buildSunsetMessage(alert, { forecast, generateCopy } = {}) {
  const conditions = await boundedForecast(forecast, alert);
  const phrase = weatherPhrase(conditions);
  const hasForecast = Boolean(phrase);
  const base = sunsetMessage(alert, conditions);

  let copy;
  try {
    copy = await generateCopy?.({ forecast: phrase?.split(' — ', 1)[0] ?? null });
  } catch {
    // The deterministic reminder still applies when Gemini is unavailable.
  }

  return { message: copy ? base + '\n' + copy : base, hasForecast };
}
