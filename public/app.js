const offices = {
  'tel-aviv': { name: 'Tel Aviv', latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem' },
  london: { name: 'London', latitude: 51.51, longitude: -0.12, timezone: 'Europe/London' },
  'new-york': { name: 'New York', latitude: 40.71, longitude: -74.01, timezone: 'America/New_York' },
  'san-francisco': { name: 'San Francisco', latitude: 37.77, longitude: -122.42, timezone: 'America/Los_Angeles' },
  sydney: { name: 'Sydney', latitude: -33.87, longitude: 151.21, timezone: 'Australia/Sydney' },
};
const form = document.querySelector('form');
const city = document.querySelector('#city');
const platform = form.elements.platform;
const webhook = form.elements.webhook;
const setupGuide = document.querySelector('#setup-guide');
const sampleCard = document.querySelector('.message-card');
const custom = document.querySelector('#custom');
const result = document.querySelector('#result');
const submit = form.querySelector('button');

const sampleMessage = document.querySelector('#sample-message');
const previewStatus = document.querySelector('#preview-status');
const sampleTime = document.querySelector('#sample-time');
const offset = form.elements.offsetMinutes;
let detectedOffice = null;
let previewRequest;
let previewTimer;
let generation = 0;
const autoOption = city.querySelector('[value="auto"]');

function selectedOffice() {
  if (city.value === 'auto') return detectedOffice;
  if (city.value !== 'custom') return offices[city.value];
  const { name, latitude, longitude, timezone } = form.elements;
  if (![name, latitude, longitude, timezone].every(field => field.validity.valid)) return null;
  return { name: name.value.trim(), latitude: latitude.valueAsNumber,
    longitude: longitude.valueAsNumber, timezone: timezone.value.trim() };
}

function updatePlatform() {
  const teams = platform.value === 'teams';
  document.querySelector('#webhook-label').textContent = teams ? 'Teams Workflows webhook URL' : 'Slack webhook URL';
  webhook.maxLength = teams ? 2048 : 200;
  webhook.placeholder = teams ? 'https://…environment.api.powerplatform.com/…' : 'https://hooks.slack.com/services/…';
  document.querySelector('#webhook-hint').textContent = teams
    ? 'Open Workflows in your Teams channel, choose “Send webhook alerts to a channel”, allow Anyone to trigger the workflow, save, then copy its webhook URL. Keep the URL private.'
    : 'Use the incoming webhook for the channel you want to notify.';
  setupGuide.href = teams
    ? 'https://support.microsoft.com/en-us/workflows/send-messages-in-teams-using-incoming-webhooks'
    : 'https://api.slack.com/messaging/webhooks';
  document.querySelector('#setup-guide-title').textContent = teams ? 'Teams setup guide' : 'Slack setup guide';
  sampleCard.dataset.platform = platform.value;
  document.querySelector('#sample-platform-icon').setAttribute('href', teams ? '#teams' : '#slack');
  document.querySelector('#sample-channel').textContent = teams ? 'Teams · Your channel' : '# your-channel';
  document.querySelector('#sample-sender').textContent = teams ? 'Workflows' : 'Sunset Alerts';
  document.querySelector('#sample-app-tag').textContent = teams ? 'BOT' : 'APP';
}

function renderPreview(payload) {
  const { office, next, message, hasForecast, locationSource } = payload;
  if (city.value === 'auto') {
    detectedOffice = office;
    autoOption.textContent = office.name + (locationSource === 'ip' ? ' (approximate)' : ' (default)');
  }
  const locationNote = city.value === 'auto'
    ? (locationSource === 'ip' ? 'Approximate IP location. ' : 'IP location unavailable; using Tel Aviv. ') : '';
  sampleTime.textContent = next ? new Intl.DateTimeFormat('en-US', {
    timeZone: office.timezone, hour: 'numeric', minute: '2-digit',
  }).format(next.fireAt) : '';
  sampleMessage.textContent = message ?? 'No upcoming sunset was found for this location.';
  if (hasForecast) {
    // Link the shared formatter's plain-text license URL without injecting HTML.
    const license = 'https://creativecommons.org/licenses/by/4.0/';
    const suffix = '(CC BY 4.0): ' + license;
    if (message.endsWith(suffix)) {
      sampleMessage.textContent = message.slice(0, -suffix.length) + '(';
      const link = document.createElement('a');
      link.href = license;
      link.textContent = 'CC BY 4.0';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      sampleMessage.append(link, ').');
    }
  }
  const date = next ? new Intl.DateTimeFormat('en-GB', {
    timeZone: office.timezone, dateStyle: 'medium',
  }).format(next.sunsetAt) : '';
  previewStatus.textContent = locationNote + (next
    ? (hasForecast ? 'Forecast for ' + date + ' · Weather cached for at least 1 hour.'
      : 'Sunset on ' + date + ' · Weather forecast unavailable.')
    : 'No upcoming sunset available.');
}

async function fetchPreview(version) {
  const office = selectedOffice();
  if (city.value !== 'auto' && !office) {
    previewStatus.textContent = 'Enter valid office coordinates and a time zone to preview.';
    sampleMessage.textContent = 'Choose your office location.';
    return;
  }
  if (!offset.validity.valid) {
    previewStatus.textContent = 'Enter a lead time from 0 to 120 minutes.';
    sampleMessage.textContent = 'Choose your reminder time.';
    return;
  }
  const params = new URLSearchParams(city.value === 'auto' ? {} : office);
  params.set('offset', offset.value);
  previewRequest = new AbortController();
  const controller = previewRequest;
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch('/api/preview?' + params, { signal: controller.signal });
    if (!response.ok) throw new Error('Preview unavailable');
    const payload = await response.json();
    if (version === generation) renderPreview(payload);
  } catch {
    if (version !== generation) return;
    sampleMessage.textContent = 'Sunset preview is temporarily unavailable.';
    previewStatus.textContent = 'Choose or change your office location to try again.';
    if (city.value === 'auto' && !detectedOffice) autoOption.textContent = 'Detect my location (unavailable)';
  } finally {
    clearTimeout(timeout);
  }
}

function updatePreview() {
  custom.hidden = city.value !== 'custom';
  custom.disabled = custom.hidden;
  clearTimeout(previewTimer);
  previewRequest?.abort();
  const version = ++generation;
  sampleTime.textContent = '';
  sampleMessage.textContent = 'Loading your sunset forecast…';
  previewStatus.textContent = city.value === 'auto' ? 'Finding your approximate location…' : 'Updating the forecast…';
  previewTimer = setTimeout(() => fetchPreview(version), 250);
}

platform.addEventListener('change', updatePlatform);
city.addEventListener('change', updatePreview);
offset.addEventListener('input', updatePreview);
custom.addEventListener('input', updatePreview);
window.addEventListener('pageshow', updatePreview);
setInterval(updatePreview, 60 * 60_000);
updatePlatform();
updatePreview();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const office = selectedOffice();
  if (!office) {
    result.dataset.state = 'error';
    result.textContent = 'Please select an office location or wait for location detection.';
    return;
  }
  submit.disabled = true;
  submit.firstChild.textContent = 'Registering… ';
  result.dataset.state = '';
  result.textContent = 'Saving your alert…';
  try {
    const response = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...office, platform: data.get('platform'), webhook: data.get('webhook').trim(), offsetMinutes: Number(data.get('offsetMinutes')) }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error ?? 'Registration is unavailable. Try again later.');
    const when = new Intl.DateTimeFormat(undefined, {
      timeZone: payload.timezone, dateStyle: 'full', timeStyle: 'short',
    }).format(new Date(payload.nextAlert));
    form.elements.webhook.value = '';
    result.dataset.state = 'success';
    result.textContent = `Channel registered. First alert: ${when} (${payload.timezone}).`;
  } catch (error) {
    result.dataset.state = 'error';
    result.textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.firstChild.textContent = 'Register channel ';
  }
});
