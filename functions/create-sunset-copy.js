import { applicationDefault } from 'firebase-admin/app';

const model = 'gemini-3.5-flash-lite';
const instructions = [
  'Write only the final aside for a daily office sunset reminder. The reminder already gives the exact time, forecast, and',
  'twilight. You are the AI writing this reminder. Write a dry, funny complaint about having been assigned this job. Aim it',
  'at your own task or the bureaucracy that assigned it. Leave the reader out of the punchline. The reader already has the',
  'facts, so skip all weather descriptions and never claim what the sky is doing now. The forecast can quietly shape the',
  'joke, but never mention it or rephrase it. Use an unexpected thought in ordinary conversational English. Avoid poetic',
  'imagery, invented office scenes, bulletin openings, and pep talk. Tone example: “The sun has been doing this for a',
  'while, but we like to feel involved.” Use the dryness of the example and write a different joke about your own job.',
  'Return only the aside in plain text on one line. Do not include the sunset time, a countdown, numbers, links, emojis, or',
  'credits.',
].join(' ');

export function createSunsetCopy(projectId, {
  credential = applicationDefault(), request = fetch, timeoutMs = 2_500,
} = {}) {
  const endpoint = 'https://aiplatform.googleapis.com/v1/projects/' + encodeURIComponent(projectId)
    + '/locations/global/publishers/google/models/' + model + ':generateContent';

  return async function generateCopy({ forecast }) {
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
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ forecast }) }] }],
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
      if (!line || line.length > 145 || !/\p{L}/u.test(line) ||
          /[\p{N}\p{C}\u2028\u2029@#<>\[\]_*\x60\\]|\bwww\.|:\/\/|[a-z]\.[a-z]|\b(?:MET Norway|CC BY|percent)\b|\b(?:half|third|quarter) (?:of )?the sky\b/iu.test(line)) return null;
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
