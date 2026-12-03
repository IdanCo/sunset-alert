const countryNames = new Intl.DisplayNames('en', { type: 'region' });
const popularCityCount = 5;
const resultLimit = 6;

function normalize(text) {
  return text.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '').match(/[\p{Letter}\p{Number}]+/gu)?.join(' ') ?? '';
}

async function suggestedOffice() {
  const response = await fetch('https://get.geojs.io/v1/ip/geo.json', {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) return null;

  const { city, region, country, latitude, longitude, timezone, accuracy } = await response.json();
  const name = typeof city === 'string' ? city.trim() : '';
  if (!name || name.length > 80 || !latitude?.trim() || !longitude?.trim() ||
      !(Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180) ||
      !timezone || typeof accuracy !== 'number' || accuracy > 100) return null;

  // Ignore suggestions with a missing or unsupported time zone.
  Intl.DateTimeFormat('en', { timeZone: timezone });
  return {
    office: { name, latitude: Number(latitude), longitude: Number(longitude), timezone },
    label: [...new Set([name, region, country].filter(Boolean))].join(', '),
  };
}

export function officeLocation(form, onChange) {
  const city = form.querySelector('#city');
  const results = form.querySelector('#city-results');
  const custom = form.querySelector('#custom');
  const manual = form.querySelector('#enter-coordinates');
  const findMe = form.querySelector('#find-me');
  const suggestion = form.querySelector('#location-suggestion');
  const useSuggestion = form.querySelector('#use-suggestion');
  const status = form.querySelector('#location-status');
  const officeName = form.elements.namedItem('name');
  let catalog;
  let matches = [];
  let active = -1;
  let searching = false;
  let selected = null;
  let locationRequest = null;

  function setManual(enabled) {
    custom.hidden = !enabled;
    custom.disabled = !enabled;
    city.required = !enabled;
    manual.setAttribute('aria-expanded', String(enabled));
  }

  function cancelLocationRequest() {
    locationRequest = null;
    findMe.removeAttribute('aria-disabled');
  }

  function closeResults() {
    searching = false;
    active = -1;
    results.hidden = true;
    city.setAttribute('aria-expanded', 'false');
    city.removeAttribute('aria-activedescendant');
  }

  function selectOffice(office, label) {
    cancelLocationRequest();
    selected = office;
    city.value = label;
    city.setCustomValidity('');
    setManual(false);
    status.textContent = '';
    suggestion.hidden = true;
    closeResults();
    onChange();
  }

  function showCoordinates(position) {
    selected = null;
    city.value = '';
    city.setCustomValidity('');
    setManual(true);
    suggestion.hidden = true;
    closeResults();
    if (position) {
      officeName.value = 'Current location';
      form.elements.latitude.value = position.latitude.toFixed(5);
      form.elements.longitude.value = position.longitude.toFixed(5);
      form.elements.timezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    }
    onChange();
  }

  function getCatalog() {
    catalog ??= import('./assets/cities.js').then(({ default: rows }) =>
      rows.map(([name, code, region, latitude, longitude, timezone, aliases = '']) => {
        const country = countryNames.of(code);
        const area = [region, country].filter(Boolean).join(', ');
        return {
          office: { name, latitude, longitude, timezone },
          label: `${name}, ${area}`,
          area,
          searchName: normalize(name),
          searchText: normalize(`${name} ${aliases} ${area} ${code} ${code === 'GB' ? 'UK' : ''}`),
        };
      }),
    );
    return catalog;
  }

  async function searchCities() {
    searching = true;
    status.textContent = '';
    try {
      const cities = await getCatalog();
      if (!searching) return;

      const query = normalize(city.value);
      if (query) {
        const words = query.split(' ');
        const found = cities.filter(({ searchText }) => words.every(word => searchText.includes(word)));
        const startsWithQuery = ({ searchName }) => searchName.startsWith(query);
        matches = [...found.filter(startsWithQuery), ...found.filter(match => !startsWithQuery(match))].slice(0, resultLimit);
      } else {
        matches = cities.slice(0, popularCityCount);
      }
      active = -1;
      city.removeAttribute('aria-activedescendant');
      results.replaceChildren(...matches.map(({ office, area }, index) => {
        const item = document.createElement('li');
        item.id = `city-option-${index}`;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', 'false');
        const detail = document.createElement('span');
        detail.textContent = area;
        item.append(office.name, detail);
        return item;
      }));
      results.hidden = matches.length === 0;
      city.setAttribute('aria-expanded', String(!results.hidden));
      if (!matches.length) status.textContent = 'No matching cities. Try a nearby city or enter coordinates.';
    } catch {
      if (searching) status.textContent = 'City search is unavailable. You can use Find me or enter coordinates.';
    }
  }

  function moveActive(step) {
    if (active >= 0) results.children[active].setAttribute('aria-selected', 'false');
    active = active < 0 && step < 0 ? matches.length - 1 : (active + step + matches.length) % matches.length;
    const item = results.children[active];
    item.setAttribute('aria-selected', 'true');
    city.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  }

  city.addEventListener('focus', () => {
    if (!selected && custom.hidden && !locationRequest) void searchCities();
  });
  city.addEventListener('input', () => {
    cancelLocationRequest();
    selected = null;
    city.setCustomValidity('');
    setManual(false);
    suggestion.hidden = true;
    onChange();
    void searchCities();
  });
  city.addEventListener('blur', closeResults);
  city.addEventListener('keydown', async (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && searching) {
      event.preventDefault();
      closeResults();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.hidden) await searchCities();
      if (!results.hidden) moveActive(event.key === 'ArrowDown' ? 1 : -1);
    }
    if (event.key === 'Enter' && !results.hidden && active >= 0) {
      event.preventDefault();
      const { office, label } = matches[active];
      selectOffice(office, label);
    }
  });
  results.addEventListener('mousedown', event => event.preventDefault());
  results.addEventListener('click', event => {
    const item = event.target.closest('[role="option"]');
    if (!item) return;
    const { office, label } = matches[Array.from(results.children).indexOf(item)];
    selectOffice(office, label);
  });

  manual.addEventListener('click', () => {
    cancelLocationRequest();
    status.textContent = '';
    showCoordinates();
    officeName.focus();
  });

  findMe.addEventListener('click', () => {
    if (locationRequest) return;
    if (!navigator.geolocation) {
      status.textContent = 'Device location is unavailable. Search for a city or enter coordinates.';
      return;
    }

    const request = Symbol();
    locationRequest = request;
    findMe.setAttribute('aria-disabled', 'true');
    status.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (locationRequest !== request) return;
      cancelLocationRequest();
      showCoordinates(coords);
      status.textContent = 'Location found. Check the office name and your device’s time zone before registering.';
      if (document.activeElement === findMe) officeName.focus();
    }, ({ code }) => {
      if (locationRequest !== request) return;
      cancelLocationRequest();
      status.textContent = code === 1
        ? 'Location access was denied. Search for a city or enter coordinates.'
        : 'Couldn’t find your location. Search for a city or enter coordinates.';
    }, { timeout: 8000 });
  });

  suggestedOffice().then(estimate => {
    if (!estimate || selected || !custom.hidden || city.value || locationRequest) return;
    useSuggestion.textContent = `Use ${estimate.label}`;
    useSuggestion.addEventListener('click', () => {
      selectOffice(estimate.office, estimate.label);
      city.focus();
    });
    suggestion.hidden = false;
  }).catch(() => {});

  return {
    name: () => selected?.name || (!custom.hidden && officeName.value.trim()) || 'Your office',
    value: (data) => {
      if (selected) return selected;
      if (!custom.hidden) return {
        name: data.get('name'),
        latitude: Number(data.get('latitude')),
        longitude: Number(data.get('longitude')),
        timezone: data.get('timezone').trim(),
      };
      city.setCustomValidity('Choose a city from the list, use Find me, or enter coordinates.');
      city.reportValidity();
      return null;
    },
  };
}
