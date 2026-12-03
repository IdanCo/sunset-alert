const slackWebhook = /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]+\/[A-Z0-9]+\/[A-Za-z0-9]+$/;

// Only accept signed public-cloud Workflows callbacks, not arbitrary URLs or
// legacy Office 365 connectors. Power Automate added /cu/<id>/ in June 2026.
const teamsHost = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+environment\.api\.powerplatform\.com$/;
const teamsPath = /^\/powerautomate\/automations\/direct\/(?:cu\/\d+\/)?workflows\/[a-f0-9-]{32,36}\/triggers\/manual\/paths\/invoke$/i;

export function isWebhookUrl(platform, webhook) {
  if (typeof webhook !== 'string' || /[\s\\]/.test(webhook)) return false;
  if (platform === 'slack') return webhook.length <= 200 && slackWebhook.test(webhook);
  if (platform !== 'teams' || webhook.length > 2048 || !webhook.startsWith('https://')) return false;

  try {
    const url = new URL(webhook);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
        !teamsHost.test(url.hostname) || !teamsPath.test(url.pathname)) return false;
    const params = url.searchParams;
    const signature = params.getAll('sig');
    return signature.length === 1 && /^[A-Za-z0-9_-]+={0,2}$/.test(signature[0]) &&
      params.getAll('sp').length === 1 && params.get('sp') === '/triggers/manual/run';
  } catch {
    return false;
  }
}

function escapeSlack(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeTeams(text) {
  // TextBlocks render a subset of Markdown. Prevent the office name from
  // injecting formatting, links, or mention markup into the card.
  return escapeSlack(text).replace(/[\\`*_\[\]()]/g, '\\$&');
}

export function webhookPayload(platform, text) {
  if (platform === 'slack') {
    return { text: escapeSlack(text), mrkdwn: false, unfurl_links: false, unfurl_media: false };
  }
  if (platform !== 'teams') throw new Error('Unsupported alert platform');
  // https://learn.microsoft.com/en-us/connectors/teams/#request-body-schema
  return {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      contentUrl: null,
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.2',
        body: [
          { type: 'TextBlock', text: 'Sunset Alerts', weight: 'Bolder', wrap: true },
          { type: 'TextBlock', text: escapeTeams(text), wrap: true },
        ],
      },
    }],
  };
}

export async function sendWebhook(alert, text, send = fetch) {
  // Existing registrations have no platform and are Slack-only.
  const platform = alert.platform === undefined ? 'slack' : alert.platform;
  if (!isWebhookUrl(platform, alert.webhook)) return false;
  const response = await send(alert.webhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(webhookPayload(platform, text)),
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  return response.ok;
}
