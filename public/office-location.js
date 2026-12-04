const countryNames = new Intl.DisplayNames('en', { type: 'region' });
const popularCityCount = 5;
const resultLimit = 6;
const radiansPerDegree = Math.PI / 180;

function normalize(text) {
  return text.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '').match(/[\p{Letter}\p{Number}]+/gu)?.join(' ') ?? '';
}

function closestCity(cities, position) {
  const latitude = position.latitude * radiansPerDegree;
  const sinLatitude = Math.sin(latitude);
  const cosLatitude = Math.cos(latitude);
  let closest = null;
  let bestScore = -Infinity;
  for (const city of cities) {
    const cityLatitude = city.office.latitude * radiansPerDegree;
    const longitudeDifference = (city.office.longitude - position.longitude) * radiansPerDegree;
    // A higher cosine means a shorter great-circle distance, including across the date line.
    const score = sinLatitude * Math.sin(cityLatitude) +
      cosLatitude * Math.cos(cityLatitude) * Math.cos(longitudeDifference);
    if (score > bestScore) {
      closest = city;
      bestScore = score;
    }
  }
  return closest;
}

async function suggestedOffice() {
  const response = await fetch('/api/office-suggestion', { signal: AbortSignal.timeout(5000) });
  if (response.status !== 200) return null;
  return (await response.json()).office ?? null;
}

export function officeLocation(form, onChange) {
  const city = form.querySelector('#city');
  const results = form.querySelector('#city-results');
  const findMe = form.querySelector('#find-me');
  const status = form.querySelector('#location-status');
  let catalog;
  let matches = [];
  let active = -1;
  let searching = false;
  let selected = null;
  let locationRequest = null;
  let choosingLocation = false;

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

  function selectOffice(office, label, message = '') {
    cancelLocationRequest();
    selected = office;
    city.value = label;
    city.setCustomValidity('');
    status.textContent = message;
    closeResults();
    onChange();
  }

  function getCatalog() {
    catalog ??= import('./assets/cities.js?v=2').then(({ default: rows }) =>
      rows.map(([name, code, region, latitude, longitude, timezone, aliases = '']) => {
        const country = countryNames.of(code);
        const area = [region, country].filter(Boolean).join(', ');
        return {
          office: { name, latitude, longitude, timezone },
          label: `${name}, ${area}`,
          area,
          searchName: normalize(name),
          searchAlias: normalize(aliases),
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
      if (!matches.length) status.textContent = 'No matching cities. Try a nearby city.';
    } catch {
      if (searching) status.textContent = 'City search is temporarily unavailable.';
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
    choosingLocation = true;
    if (locationRequest) {
      cancelLocationRequest();
      status.textContent = '';
    }
    if (!selected) void searchCities();
  });
  city.addEventListener('input', () => {
    choosingLocation = true;
    cancelLocationRequest();
    selected = null;
    city.setCustomValidity('');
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

  findMe.addEventListener('click', () => {
    choosingLocation = true;
    if (locationRequest) return;
    if (!navigator.geolocation) {
      status.textContent = 'Device location is unavailable. Search for a city.';
      return;
    }

    const request = Symbol();
    locationRequest = request;
    closeResults();
    findMe.setAttribute('aria-disabled', 'true');
    status.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        if (locationRequest !== request) return;
        const cities = await getCatalog();
        if (locationRequest !== request) return;
        const nearest = closestCity(cities, coords);
        if (!nearest) {
          status.textContent = 'Couldn’t find a city near your location. Search for a city.';
          return;
        }
        selectOffice(nearest.office, nearest.label, 'Closest city to your device location. You can change it.');
        if (document.activeElement === findMe) city.focus();
      } catch {
        if (locationRequest === request) status.textContent = 'City lookup is temporarily unavailable.';
      } finally {
        if (locationRequest === request) cancelLocationRequest();
      }
    }, ({ code }) => {
      if (locationRequest !== request) return;
      cancelLocationRequest();
      status.textContent = code === 1
        ? 'Location access was denied. Search for a city.'
        : 'Couldn’t find your location. Search for a city.';
    }, { timeout: 8000 });
  });

  suggestedOffice().then(async suggestion => {
    if (!suggestion || choosingLocation || city.value) return;
    const cities = await getCatalog();
    if (choosingLocation || city.value) return;

    const name = normalize(suggestion.name);
    const timezone = new Intl.DateTimeFormat('en', { timeZone: suggestion.timezone }).resolvedOptions().timeZone;
    const candidates = cities.filter(({ searchName, searchAlias, office }) =>
      name && (name === searchName || name === searchAlias) &&
      new Intl.DateTimeFormat('en', { timeZone: office.timezone }).resolvedOptions().timeZone === timezone,
    );
    if (candidates.length !== 1) return;

    const [{ office, label }] = candidates;
    selectOffice(office, label, 'Estimated from your IP. You can change the city.');
  }).catch(() => {});

  return {
    office: () => selected,
    value() {
      if (!selected) {
        city.setCustomValidity('Choose a city from the list or use Find me.');
        city.reportValidity();
      }
      return selected;
    },
  };
}
