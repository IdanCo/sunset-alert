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

// Both preview and delivery use this pipeline. Only the caller chooses the
// scheduled sunset; forecast retrieval and deterministic formatting are shared.
export async function buildSunsetMessage(alert, { forecast } = {}) {
  const conditions = await boundedForecast(forecast, alert);
  const phrase = weatherPhrase(conditions);
  return {
    message: sunsetMessage(alert, conditions),
    hasForecast: Boolean(phrase),
  };
}
