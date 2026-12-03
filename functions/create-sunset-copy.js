import { applicationDefault } from 'firebase-admin/app';

const model = 'gemini-3.5-flash-lite';
const instructions = [
  'Write one short, friendly English sentence for an office sunset reminder.',
  'Give people a small reason to pause and appreciate the last light. Vary the phrasing and keep it natural.',
  'Treat the supplied weather as a forecast. If it is missing, make no weather claims.',
  'Do not promise a visible or colorful sunset. If conditions are poor, keep the invitation indoors.',
  'The app prints the sunset time and forecast details. Do not repeat them, add new facts, or include numbers, links, mentions, Markdown, or quotes around the sentence.',
].join(' ');

export function createSunsetCopy(projectId, {
  credential = applicationDefault(), request = fetch, timeoutMs = 2_500,
} = {}) {
  const endpoint = 'https://aiplatform.googleapis.com/v1/projects/' + encodeURIComponent(projectId)
    + '/locations/global/publishers/google/models/' + model + ':generateContent';

  return async function generateCopy({ localSunset, forecast }) {
    const controller = new AbortController();
    let timer;

    async function generate() {
      const { access_token: token } = await credential.getAccessToken();
      controller.signal.throwIfAborted();
      const response = await request(endpoint, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructions }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ localSunset, forecast }) }] }],
          generationConfig: { maxOutputTokens: 64, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
        }),
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const { candidates } = await response.json();
      const candidate = candidates?.[0];
      if (candidate?.finishReason !== 'STOP') return null;

      const line = candidate.content?.parts
        ?.filter(part => !part.thought)
        .map(part => part.text ?? '')
        .join('')
        .trim();
      if (!line || line.length > 160 || !/\p{L}/u.test(line) ||
          /[\p{N}\p{C}\u2028\u2029@#<>\[\]_*\x60\\]|\bwww\.|:\/\/|[a-z]\.[a-z]/iu.test(line)) return null;
      return line;
    }

    try {
      return await Promise.race([
        generate(),
        new Promise(resolve => {
          timer = setTimeout(() => {
            resolve(null);
            controller.abort();
          }, timeoutMs);
        }),
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
