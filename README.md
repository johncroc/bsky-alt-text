# Bluesky Alt Text — Firefox Extension

Writes alt text for images in the Bluesky composer with Claude. Click **Post**
on bsky.app with an image that has no alt text: the extension holds the post,
sends the image and the post text to the Anthropic API, and types the result
into Bluesky's own alt text dialog.

---

## Installation

1. Open Firefox → `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…** → select `manifest.json` in this folder
3. Open `about:addons` → **Bluesky Alt Text** → **Preferences**
4. Paste an Anthropic API key (https://console.anthropic.com/) and click **Save**

A temporary add-on is removed when Firefox restarts. Release Firefox only keeps
signed add-ons; to install permanently, sign this folder as an unlisted add-on
at https://addons.mozilla.org/developers/ and install the resulting `.xpi`.

---

## Usage

1. Write a post on https://bsky.app and attach images as usual
2. Click **Post** (or press Ctrl+Enter)
3. A box at the bottom right shows progress, then the alt text it wrote
4. Click **Post** again to publish

Images that already have alt text are left alone. To change generated text,
click **ALT** on the image before the second click.

If generation fails, the box says why and the next click on Post publishes
without alt text.

## Options

| Option | Default | Effect |
|---|---|---|
| Anthropic API key | none | Required. Stored unencrypted in the Firefox profile. |
| Model | `claude-opus-5-5` | Also `claude-sonnet-5-5`, `claude-haiku-5-5` (cheapest). |
| Post automatically | off | On: publishes as soon as the alt text is filled in, no second click. |
| Extra instructions | empty | Appended to the prompt (length, style). |

## Limits

- Still images only: GIFs and video are not handled.
- bsky.app only, not other clients.
- Depends on Bluesky's page structure (`composePostView`, `composerPublishBtn`,
  `altTextButton` test IDs); a Bluesky redesign can break it.
- Images are scaled to at most 1568 px on the long side and sent as JPEG.

## Requirements

- Firefox 115 or later
- An Anthropic API key (API usage is billed separately from a Claude subscription)

## License

MIT. See `LICENSE`.
