// MET Norway Locationforecast 2.0. The service requires identification,
// local caching, at most four decimal places and fewer than 20 requests/sec.
const endpoint = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const userAgent = 'SunsetAlerts/1.0 https://github.com/IdanCo/sunset-alert';
const hour = 3_600_000;
const minCacheAge = hour;
const requestSpacing = 100;
const maxQueueWait = 2_000;

function coordinates({ latitude, longitude }) {
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  // MET Norway permits at most four decimals. Two are sufficient for a
  // regional weather forecast and avoid exposing an exact office address.
  const truncate = (value) => String(Math.trunc(value * 100) / 100);
  return { lat: truncate(latitude), lon: truncate(longitude) };
}

function normalize(data) {
  const timeseries = data?.properties?.timeseries;
  if (!Array.isArray(timeseries)) return [];
  return timeseries.flatMap(({ time, data } = {}) => {
    const at = Date.parse(time);
    const cloud = data?.instant?.details?.cloud_area_fraction;
    const period = data?.next_1_hours;
    const precipitation = period?.details?.precipitation_amount;
    const symbol = period?.summary?.symbol_code;
    if (!Number.isFinite(at)) return [];
    return [{
      at,
      cloud: Number.isFinite(cloud) && cloud >= 0 && cloud <= 100 ? cloud : null,
      precipitation: Number.isFinite(precipitation) && precipitation >= 0 ? precipitation : null,
      symbol: typeof symbol === 'string' ? symbol : null,
    }];
  }).sort((a, b) => a.at - b.at);
}

// Choose the nearest hourly cloud estimate, and the precipitation interval
// containing the actual scheduled sunset. Never substitute daily/current weather.
export function forecastAt(samples, sunsetAt) {
  if (!Number.isFinite(sunsetAt) || !Array.isArray(samples)) return null;
  const nearest = samples.reduce((best, sample) =>
    Math.abs(sample.at - sunsetAt) < Math.abs((best?.at ?? Infinity) - sunsetAt) ? sample : best, null);
  if (!nearest || Math.abs(nearest.at - sunsetAt) > hour) return null;
  const period = samples.find((sample) => sample.at <= sunsetAt && sunsetAt < sample.at + hour);
  if (nearest.cloud === null && period?.precipitation == null && !period?.symbol) return null;
  return { cloud: nearest.cloud, precipitation: period?.precipitation ?? null, symbol: period?.symbol ?? null };
}

// Only concise, deterministic, qualified copy. Cloud cover alone cannot predict
// sunset colors, so no guaranteed visibility or sky-color claims are made.
export function weatherPhrase(forecast) {
  if (!forecast) return null;
  const { cloud, precipitation, symbol } = forecast;
  if (/thunder/i.test(symbol ?? '')) return 'Thunderstorms are forecast around sunset — enjoy the view from indoors.';
  if (/snow|sleet/i.test(symbol ?? '')) return 'Wintry weather is forecast around sunset — the view may be limited.';
  if (/rain/i.test(symbol ?? '')) return 'Rain is forecast around sunset — the view may be limited.';
  if (precipitation >= 0.1) return 'Precipitation is forecast around sunset — the view may be limited.';
  if (/fog/i.test(symbol ?? '')) return 'Fog is forecast around sunset — the view may be limited.';
  if (!Number.isFinite(cloud)) return null;
  if (cloud <= 20) return 'Mostly clear skies are forecast — a good reason to look up.';
  if (cloud <= 65) return 'Partly cloudy skies are forecast — there may be a colorful sunset.';
  if (cloud < 85) return 'Mostly cloudy skies are forecast — keep an eye out for breaks in the clouds.';
  return 'Overcast skies are forecast — the sun may be hidden behind clouds.';
}

// The durable cache survives cold starts. In-flight coalescing prevents
// duplicate requests for the same rounded location within this worker.
export function createWeatherForecast({ request = fetch, readCache, writeCache, reserveCache, clock = Date.now, sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const pending = new Map();
  let nextRequestAt = 0;

  async function getSamples(location) {
    const key = location.lat + ',' + location.lon;
    try {
      const old = await readCache(key);
      if (old?.expiresAt > clock()) return old.samples ?? [];
      if (nextRequestAt - clock() > maxQueueWait) return [];

      // Reserve the cache window before making the request, even if the HTTP
      // request fails or the instance stops before persisting its response.
      const checkedAt = clock();
      const reservation = { expiresAt: checkedAt + minCacheAge, samples: [], lastModified: null };
      if (reserveCache) {
        if (!await reserveCache(key, reservation, checkedAt)) {
          return (await readCache(key))?.samples ?? [];
        }
      } else {
        await writeCache(key, reservation);
      }
      // Space actual request starts after the asynchronous cache reservation.
      const wait = Math.max(0, nextRequestAt - clock());
      if (wait > maxQueueWait) return [];
      nextRequestAt = clock() + wait + requestSpacing;
      if (wait) await sleep(wait);
      const url = new URL(endpoint);
      url.search = new URLSearchParams(location);
      const headers = { 'user-agent': userAgent };
      if (old?.lastModified && old.samples?.length) headers['if-modified-since'] = old.lastModified;
      const response = await request(url, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(2_000),
      });
      const expiry = Date.parse(response.headers.get('expires'));
      const expiresAt = Math.max(clock() + minCacheAge, Number.isFinite(expiry) ? expiry : 0);
      if (response.status === 304 && old?.samples?.length) {
        await writeCache(key, { expiresAt, samples: old.samples, lastModified: old.lastModified });
        return old.samples;
      }
      if (!response.ok) {
        const retryAfter = response.headers.get('retry-after');
        const retryAt = retryAfter && /^\d+$/.test(retryAfter)
          ? clock() + Number(retryAfter) * 1000 : Date.parse(retryAfter);
        await writeCache(key, {
          expiresAt: Math.max(expiresAt, Number.isFinite(retryAt) ? retryAt : 0),
          samples: [],
          lastModified: null,
        });
        return [];
      }
      const samples = normalize(await response.json());
      await writeCache(key, {
        expiresAt,
        samples,
        lastModified: response.headers.get('last-modified'),
      });
      return samples;
    } catch {
      // Weather is optional. Never log request URLs or block sunset alerts.
      return [];
    }
  }

  return async (alert) => {
    const location = coordinates(alert);
    if (!location || !Number.isFinite(alert.next?.sunsetAt)) return null;
    const key = location.lat + ',' + location.lon;
    if (!pending.has(key)) {
      pending.set(key, getSamples(location).finally(() => pending.delete(key)));
    }
    return forecastAt(await pending.get(key), alert.next.sunsetAt);
  };
}
