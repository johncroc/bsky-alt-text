'use strict';

// Calls the Anthropic Messages API for the content script. The API key stays
// in this background context; the page and the content script never see it.
//
// Raw fetch, not the Anthropic SDK: the extension is loaded unbundled and the
// SDK needs an npm build step.

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MAX_ALT_TEXT = 2000; // Bluesky's limit

const DEFAULTS = {
  apiKey: '',
  model: 'claude-opus-5-5',
  extra: '',
};

const SYSTEM = `You write alt text for images posted on Bluesky, for people who use screen readers.

Output only the alt text itself: plain text, no quotation marks around it, no preamble, no markdown.

- Describe what matters about the image to someone who cannot see it, most important thing first. Do not open with "Image of" or "Picture of".
- Screenshot or text-heavy graphic: say what it is a screenshot of, then give the text that carries the meaning. Transcribe short text in full; summarize long text and skip boilerplate interface elements.
- Chart or diagram: give its type, what the axes or parts are, and the main trend or takeaway, with the key values.
- Photo: the subject, the setting, and the details that matter.
- Do not identify real people from their appearance. Name a person only when the image's own text or the post text names them.
- The post text, when given, tells you what the author cares about in the image. Use it to decide what to emphasize; do not repeat it, and do not add interpretation that is not visible in the image.
- Usually one to three sentences. Go longer only when text has to be transcribed, and never beyond 1,500 characters.`;

async function generate({ image, postText }) {
  const cfg = await browser.storage.local.get(DEFAULTS);
  if (!cfg.apiKey) {
    throw new Error('No Anthropic API key set. Open the extension options.');
  }

  const ask = postText
    ? `Post text that will accompany this image (context only):\n<post>\n${postText}\n</post>\n\nWrite the alt text.`
    : 'Write the alt text.';

  const body = {
    model: cfg.model,
    max_tokens: 4096,
    output_config: { effort: 'low' },
    system: cfg.extra ? `${SYSTEM}\n\nAdditional instructions from the author:\n${cfg.extra}` : SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: image.mediaType, data: image.data },
          },
          { type: 'text', text: ask },
        ],
      },
    ],
  };

  const headers = {
    'content-type': 'application/json',
    'x-api-key': cfg.apiKey,
    'anthropic-version': API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };

  // If the model declines, let the API re-run the request on its fallback
  // model inside the same call. Haiku has no server-side fallback.
  if (!cfg.model.startsWith('claude-haiku')) {
    body.fallbacks = 'default';
    headers['anthropic-beta'] = FALLBACK_BETA;
  }

  const res = await fetch(API_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  let data = null;
  try {
    data = await res.json();
  } catch (_) {
    // non-JSON error body; handled below
  }

  if (!res.ok) {
    const detail = (data && data.error && data.error.message) || res.statusText;
    if (res.status === 401) throw new Error('Anthropic rejected the API key.');
    if (res.status === 429) throw new Error('Anthropic rate limit hit. Try again shortly.');
    throw new Error(`Anthropic API error ${res.status}: ${detail}`);
  }

  if (data.stop_reason === 'refusal') {
    throw new Error('The model declined to describe this image.');
  }

  const text = (data.content || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();

  if (!text) {
    throw new Error(`No alt text came back (stop reason: ${data.stop_reason}).`);
  }
  return { text: text.slice(0, MAX_ALT_TEXT) };
}

browser.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== 'alt') return undefined;
  return generate(msg).catch((err) => ({ error: String((err && err.message) || err) }));
});
