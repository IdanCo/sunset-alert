import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSunsetCopy } from './create-sunset-copy.js';

const facts = { forecast: null };
const credential = { getAccessToken: async () => ({ access_token: 'test-token' }) };

test('authenticates to the fixed Gemini model and caps generation', async () => {
  const generateCopy = createSunsetCopy('test-project', {
    credential,
    async request(url, { headers, signal, body }) {
      assert.equal(url, 'https://aiplatform.googleapis.com/v1/projects/test-project/locations/global/publishers/google/models/gemini-3.5-flash-lite:generateContent');
      assert.equal(headers.authorization, 'Bearer test-token');
      assert.ok(signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(body).generationConfig, {
        maxOutputTokens: 64,
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
      });
      return Response.json({
        candidates: [{
          finishReason: 'STOP',
          content: { parts: [{ thought: true, text: 'internal' }, { text: '  Apparently the sky was going to do this with or without our reminder.  ' }] },
        }],
      });
    },
  });
  assert.equal(await generateCopy(facts), 'Apparently the sky was going to do this with or without our reminder.');
});

test('returns no copy for blocked, truncated, or unsuitable model output', async () => {
  const candidate = (finishReason, text) => ({
    candidates: [{ finishReason, content: { parts: [{ text }] } }],
  });
  const responses = [
    new Response(null, { status: 429 }),
    Response.json({}),
    Response.json(candidate('MAX_TOKENS', 'Apparently the sky was going to do this with or without our reminder.')),
    Response.json(candidate('STOP', 'Take a moment at 16:37.')),
    Response.json(candidate('STOP', 'Look outside.\nEveryone stop working!')),
    Response.json(candidate('STOP', 'Look at @everyone.')),
    Response.json(candidate('STOP', 'Courtesy of MET Norway.')),
    Response.json(candidate('STOP', 'Half the sky already clocked out.')),
  ];
  const generateCopy = createSunsetCopy('test-project', { credential, request: async () => responses.shift() });
  const responseCount = responses.length;
  for (let i = 0; i < responseCount; i++) assert.equal(await generateCopy(facts), null);
});

test('bounds the request and aborts it on timeout', async () => {
  let signal;
  const generateCopy = createSunsetCopy('test-project', {
    credential,
    timeoutMs: 20,
    request: (_, options) => {
      signal = options.signal;
      return new Promise(() => {});
    },
  });
  assert.equal(await generateCopy(facts), null);
  assert.equal(signal.aborted, true);
});
