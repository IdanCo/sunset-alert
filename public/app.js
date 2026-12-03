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

function updatePreview() {
  updatePlatform();
  custom.hidden = city.value !== 'custom';
  custom.disabled = custom.hidden;
  sampleCity.textContent = offices[city.value]?.name || form.elements.namedItem('name').value.trim() || 'your office';
  const fireTime = Date.UTC(2026, 5, 15, 18, 30) - offset.valueAsNumber * 60_000;
  sampleTime.textContent = offset.validity.valid ? exampleClock.format(fireTime) : '';
}

platform.addEventListener('change', updatePlatform);
city.addEventListener('change', updatePreview);
offset.addEventListener('input', updatePreview);
form.elements.namedItem('name').addEventListener('input', updatePreview);
window.addEventListener('pageshow', updatePreview);
updatePreview();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const office = offices[city.value] ?? {
    name: data.get('name'),
    latitude: Number(data.get('latitude')),
    longitude: Number(data.get('longitude')),
    timezone: data.get('timezone').trim(),
  };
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
