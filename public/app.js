import { officeLocation } from './office-location.js';

const form = document.querySelector('form');
const platform = form.elements.platform;
const webhook = form.elements.webhook;
const setupGuide = document.querySelector('#setup-guide');
const sampleCard = document.querySelector('.message-card');
const result = document.querySelector('#result');
const submit = form.querySelector('[type=submit]');

const sampleCity = document.querySelector('#sample-city');
const sampleTime = document.querySelector('#sample-time');
const offset = form.elements.offsetMinutes;
const exampleClock = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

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

const locationPicker = officeLocation(form, updatePreview);

function updatePreview() {
  updatePlatform();
  sampleCity.textContent = locationPicker.name();
  const fireTime = Date.UTC(2026, 5, 15, 18, 30) - offset.valueAsNumber * 60_000;
  sampleTime.textContent = offset.validity.valid ? exampleClock.format(fireTime) : '';
}

platform.addEventListener('change', updatePlatform);
offset.addEventListener('input', updatePreview);
form.elements.namedItem('name').addEventListener('input', updatePreview);
window.addEventListener('pageshow', updatePreview);
updatePreview();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const office = locationPicker.value(data);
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
