import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const { hosting } = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
const publicDirectory = resolve(fileURLToPath(new URL('..', import.meta.url)), hosting.public);
const baseline = process.env.HOSTING_BASELINE ?? 'https://sunset-alert.fyi';
const contentTypes = {
  css: 'text/css', html: 'text/html', js: 'text/javascript', png: 'image/png',
  svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2',
};
const ipOffice = { name: 'Tel Aviv', latitude: 32.08, longitude: 34.78, timezone: 'Asia/Jerusalem' };
let servingCandidate = false;

function sendJson(response, value) {
  response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

const server = createServer(async (request, response) => {
  try {
    const { pathname, search, searchParams } = new URL(request.url, 'http://localhost');
    if (pathname === '/api/office-suggestion') return sendJson(response, { office: ipOffice });
    if (pathname === '/api/preview') {
      const name = searchParams.get('name') ?? ipOffice.name;
      return sendJson(response, { office: { name }, message: `${name} sunset preview` });
    }
    if (pathname.startsWith('/api/')) return response.writeHead(404).end();

    if (!servingCandidate) {
      const upstream = new URL(baseline);
      upstream.pathname = pathname;
      upstream.search = search;
      const asset = await fetch(upstream, { signal: AbortSignal.timeout(10_000) });
      response.writeHead(asset.status, {
        'Content-Type': asset.headers.get('content-type') ?? 'application/octet-stream',
        'Cache-Control': asset.headers.get('cache-control') ?? 'no-cache',
      });
      return response.end(Buffer.from(await asset.arrayBuffer()));
    }

    const filename = resolve(publicDirectory, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!filename.startsWith(publicDirectory + sep)) return response.writeHead(404).end();
    const data = await readFile(filename);
    const headers = hosting.headers
      .filter(rule => rule.regex && new RegExp(rule.regex).test(pathname))
      .flatMap(rule => rule.headers);
    const cacheControl = headers.find(header => header.key.toLowerCase() === 'cache-control');
    response.writeHead(200, {
      'Content-Type': contentTypes[filename.split('.').at(-1)] ?? 'application/octet-stream',
      'Cache-Control': cacheControl?.value ?? 'max-age=3600',
    });
    response.end(data);
  } catch (error) {
    if (!response.headersSent) response.writeHead(error.code === 'ENOENT' ? 404 : 502);
    response.end();
  }
});

server.listen(0, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
  const context = await browser.newContext({
    geolocation: { latitude: 32.0824, longitude: 34.8108 },
    permissions: ['geolocation'],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const city = page.getByRole('combobox', { name: 'Office location' });
  const preview = name => page.getByText(`${name} sunset preview`, { exact: true }).waitFor();

  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await city.fill('London');
  await page.getByRole('option', { name: 'London United Kingdom', exact: true }).click();
  await preview('London');

  // Keep real browser caching enabled. Switching only the document URL forces new HTML.
  const startupErrors = [];
  page.on('pageerror', error => startupErrors.push(error.message));
  servingCandidate = true;
  try {
    await page.goto(`${origin}/?hosting-upgrade`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Estimated from your IP. You can change the city.').waitFor();
    assert.equal(await city.inputValue(), 'Tel Aviv, Israel');
    await preview('Tel Aviv');
    await page.getByRole('button', { name: 'Find me' }).click();
    await preview('Ramat Gan');
    assert.equal(await city.inputValue(), 'Ramat Gan, Israel');
  } finally {
    assert.deepEqual(startupErrors, [], 'The candidate threw an uncaught browser error after upgrading.');
  }
  console.log('Hosting upgrade passed with a warm browser cache. Preview, IP autofill and Find me work.');
} finally {
  try {
    await browser?.close();
  } finally {
    server.close();
  }
}
