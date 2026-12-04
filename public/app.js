import { officeLocation } from './office-location.js';

const form = document.querySelector('form');
const city = document.querySelector('#city');
const platform = form.elements.platform;
const webhook = form.elements.webhook;
const setupGuide = document.querySelector('#setup-guide');
const sampleCard = document.querySelector('.message-card');
const custom = document.querySelector('#custom');
const result = document.querySelector('#result');
const submit = form.querySelector('[type=submit]');

const sampleMessage = document.querySelector('#sample-message');
const previewStatus = document.querySelector('#preview-status');
const sampleTime = document.querySelector('#sample-time');
const offset = form.elements.offsetMinutes;
let previewRequest;
let previewTimer;
let generation = 0;
const locationPicker = officeLocation(form, updatePreview);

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
  const locationNote = locationSource === 'fallback' ? 'Example location: ' + office.name + '. ' : '';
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

async function fetchPreview(version, params) {
  const controller = new AbortController();
  previewRequest = controller;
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
  } finally {
    clearTimeout(timeout);
  }
}

function updatePreview() {
  clearTimeout(previewTimer);
  previewRequest?.abort();
  const version = ++generation;
  const office = locationPicker.office();
  const example = !office && custom.hidden && !city.value;
  sampleTime.textContent = '';
  if (!office && !example) {
    sampleMessage.textContent = 'Choose your office location.';
    previewStatus.textContent = custom.hidden ? 'Select a city to see its forecast.' : 'Enter your office details to see its forecast.';
    return;
  }
  if (!offset.validity.valid) {
    sampleMessage.textContent = 'Choose your reminder time.';
    previewStatus.textContent = 'Enter a lead time from 0 to 120 minutes.';
    return;
  }

  const params = new URLSearchParams(office ?? { example: '1' });
  params.set('offset', offset.value);
  sampleMessage.textContent = 'Loading your sunset forecast…';
  previewStatus.textContent = example ? 'Loading the example forecast…' : 'Updating the forecast…';
  previewTimer = setTimeout(() => fetchPreview(version, params), 250);
}

platform.addEventListener('change', updatePlatform);
offset.addEventListener('input', updatePreview);
custom.addEventListener('input', updatePreview);
window.addEventListener('pageshow', updatePreview);
setInterval(updatePreview, 60 * 60_000);
updatePlatform();
updatePreview();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const office = locationPicker.value();
  if (!office) return;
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
