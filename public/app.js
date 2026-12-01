const offices = {
  'tel-aviv': { name: 'Tel Aviv', latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem' },
  london: { name: 'London', latitude: 51.51, longitude: -0.12, timezone: 'Europe/London' },
  'new-york': { name: 'New York', latitude: 40.71, longitude: -74.01, timezone: 'America/New_York' },
  'san-francisco': { name: 'San Francisco', latitude: 37.77, longitude: -122.42, timezone: 'America/Los_Angeles' },
  sydney: { name: 'Sydney', latitude: -33.87, longitude: 151.21, timezone: 'Australia/Sydney' },
};
const form = document.querySelector('form');
const city = document.querySelector('#city');
const custom = document.querySelector('#custom');
const result = document.querySelector('#result');
const submit = form.querySelector('button');

const sampleCity = document.querySelector('#sample-city');
const sampleTime = document.querySelector('#sample-time');
const offset = form.elements.offsetMinutes;
const exampleClock = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
});

function updatePreview() {
  custom.hidden = city.value !== 'custom';
  custom.disabled = custom.hidden;
  sampleCity.textContent = offices[city.value]?.name || form.elements.namedItem('name').value.trim() || 'your office';
  const fireTime = Date.UTC(2026, 5, 15, 18, 30) - offset.valueAsNumber * 60_000;
  sampleTime.textContent = offset.validity.valid ? exampleClock.format(fireTime) : '';
}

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
      body: JSON.stringify({ ...office, webhook: data.get('webhook').trim(), offsetMinutes: Number(data.get('offsetMinutes')) }),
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
